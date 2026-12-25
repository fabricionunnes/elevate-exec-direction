import { createClient } from "@supabase/supabase-js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const MAX_ATTEMPTS = 3;
// Cartão com mais de 30 min de atraso não é publicado sozinho (evita rajada depois de uma pausa).
const MAX_ATRASO_MS = 30 * 60 * 1000;
// Parada automática: 2 Reels seguidos com falha pausam o quadro.
const MAX_FALHAS_SEGUIDAS = 2;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    const now = new Date().toISOString();
    console.log(`[Cron] Starting scheduled publish check at ${now}`);

    // Find all cards in "scheduled" stage where:
    // - scheduled_at is null (publish immediately) OR scheduled_at <= now
    // - publish_attempts < 3
    // - has creative_url (media to publish)
    // - is_locked = true (approved)
    const { data: stages, error: stagesError } = await supabase
      .from("social_content_stages")
      .select("id, board_id, social_content_boards!inner(is_active, auto_publish_paused)")
      .eq("stage_type", "scheduled")
      .eq("social_content_boards.is_active", true)
      .eq("social_content_boards.auto_publish_paused", false);

    if (stagesError) {
      console.error("Error fetching scheduled stages:", stagesError);
      return new Response(JSON.stringify({ error: stagesError.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!stages || stages.length === 0) {
      console.log("[Cron] No scheduled stages found");
      return new Response(JSON.stringify({ message: "No scheduled stages", processed: 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const scheduledStageIds = stages.map((s) => s.id);
    console.log(`[Cron] Found ${scheduledStageIds.length} scheduled stages`);

    // Get cards ready to publish
    const { data: cards, error: cardsError } = await supabase
      .from("social_content_cards")
      .select(`
        id, 
        board_id, 
        publish_error, 
        creative_url, 
        final_caption, 
        hashtags, 
        scheduled_at, 
        publish_attempts,
        suggested_date,
        suggested_time
      `)
      .in("stage_id", scheduledStageIds)
      .eq("is_locked", true)
      .not("creative_url", "is", null)
      .lt("publish_attempts", MAX_ATTEMPTS)
      .is("published_at", null)
      .is("instagram_post_id", null)
      .is("ig_publish_sent_at", null)
      .order("scheduled_at", { ascending: true, nullsFirst: true });

    if (cardsError) {
      console.error("Error fetching cards:", cardsError);
      return new Response(JSON.stringify({ error: cardsError.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!cards || cards.length === 0) {
      console.log("[Cron] No cards ready to publish");
      return new Response(JSON.stringify({ message: "No cards ready", processed: 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    console.log(`[Cron] Found ${cards.length} cards in scheduled stage`);

    // Pronto = sem horário ou horário vencido há no máximo 30 min. Um cartão por quadro por rodada.
    const agoraMs = Date.now();
    const atrasados: string[] = [];
    const porQuadro = new Set<string>();
    const cardsToPublish = cards.filter((card) => {
      if (card.scheduled_at) {
        const t = new Date(card.scheduled_at).getTime();
        if (t > agoraMs) return false;
        if (agoraMs - t > MAX_ATRASO_MS) { atrasados.push(card.id); return false; }
      }
      if (porQuadro.has(card.board_id)) return false;
      porQuadro.add(card.board_id);
      return true;
    });
    if (atrasados.length) {
      await supabase.from("social_content_cards")
        .update({ publish_error: "Horário passou há mais de 30 minutos: não publicado. Reagende para publicar.", publish_attempts: MAX_ATTEMPTS })
        .in("id", atrasados);
    }

    console.log(`[Cron] ${cardsToPublish.length} cards ready to publish now`);

    let processed = 0;
    let succeeded = 0;
    let failed = 0;

    for (const card of cardsToPublish) {
      processed++;

      // Get project_id from board
      const { data: board } = await supabase
        .from("social_content_boards")
        .select("project_id, falhas_seguidas")
        .eq("id", card.board_id)
        .single();

      if (!board?.project_id) {
        console.error(`[Cron] Card ${card.id}: No project found`);
        continue;
      }

      // Reserva atômica: só uma rodada pega o cartão (evita post em dobro com rodadas sobrepostas).
      const { data: reservado } = await supabase.rpc("social_card_reservar", { p_card: card.id });
      if (reservado !== true) {
        console.log(`[Cron] Card ${card.id}: já reservado por outra rodada, pulando`);
        continue;
      }

      console.log(`[Cron] Publishing card ${card.id} (attempt ${(card.publish_attempts || 0) + 1}/${MAX_ATTEMPTS})`);

      try {
        // Call the publish function via direct HTTP to ensure Authorization header is passed
        const publishUrl = `${supabaseUrl}/functions/v1/social-instagram-publish`;
        const publishResponse = await fetch(publishUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${supabaseKey}`,
          },
          body: JSON.stringify({
            cardId: card.id,
            projectId: board.project_id,
          }),
        });

        const publishResult = await publishResponse.json();
        const publishInvokeError = publishResponse.ok ? null : publishResult;

        if (publishInvokeError) {
          console.error(`[Cron] Card ${card.id} publish invoke error:`, publishInvokeError);
        }

        console.log(`[Cron] Card ${card.id} publish result:`, publishResult ?? publishInvokeError);

        if ((publishResult as { success?: boolean } | null)?.success) {
          succeeded++;
          // Clear error on success
          await supabase
            .from("social_content_cards")
            .update({ publish_error: null })
            .eq("id", card.id);
          if (board.falhas_seguidas) {
            await supabase.from("social_content_boards").update({ falhas_seguidas: 0 }).eq("id", card.board_id);
          }
        } else {
          failed++;
          const errorMsg =
            (publishResult as { error?: string } | null)?.error ||
            (publishInvokeError as { message?: string } | null)?.message ||
            "Unknown error";
          
          // Se o pedido de publicação chegou a ir pra Meta e a resposta não voltou, não tenta de novo.
          const { data: depois } = await supabase.from("social_content_cards")
            .select("ig_publish_sent_at, published_at").eq("id", card.id).single();
          const ambiguo = !!depois?.ig_publish_sent_at && !depois?.published_at;
          // Check if max attempts reached
          const newAttempts = ambiguo ? MAX_ATTEMPTS : (card.publish_attempts || 0) + 1;
          if (newAttempts >= MAX_ATTEMPTS) {
            console.error(`[Cron] Card ${card.id}: Max attempts reached, marking as failed`);
            await supabase
              .from("social_content_cards")
              .update({ 
                publish_error: ambiguo
                  ? `Pedido enviado ao Instagram sem confirmação. Confira no perfil antes de repetir: ${errorMsg}`
                  : `Falha após ${MAX_ATTEMPTS} tentativas: ${errorMsg}`,
                publish_attempts: newAttempts,
              })
              .eq("id", card.id);
          } else {
            await supabase
              .from("social_content_cards")
              .update({ publish_error: errorMsg })
              .eq("id", card.id);
          }
        }
      } catch (publishError) {
        failed++;
        console.error(`[Cron] Card ${card.id} publish error:`, publishError);
        await supabase
          .from("social_content_cards")
          .update({ 
            publish_error: publishError instanceof Error ? publishError.message : "Erro desconhecido",
          })
          .eq("id", card.id);
      } finally {
        await supabase.from("social_content_cards").update({ publish_lock_at: null }).eq("id", card.id);
      }

      // Parada automática: conta Reels com falha (não tentativas). 2 seguidos pausam o quadro.
      const { data: fim } = await supabase.from("social_content_cards")
        .select("published_at").eq("id", card.id).single();
      if (!fim?.published_at && !card.publish_error) {
        const n = (board.falhas_seguidas || 0) + 1;
        await supabase.from("social_content_boards")
          .update({ falhas_seguidas: n, ...(n >= MAX_FALHAS_SEGUIDAS ? { auto_publish_paused: true } : {}) })
          .eq("id", card.board_id);
        if (n >= MAX_FALHAS_SEGUIDAS) console.error(`[Cron] Quadro ${card.board_id}: ${n} Reels seguidos com falha, quadro pausado`);
      }
    }

    console.log(`[Cron] Completed: processed=${processed}, succeeded=${succeeded}, failed=${failed}`);

    return new Response(
      JSON.stringify({ 
        message: "Scheduled publish completed",
        processed,
        succeeded,
        failed,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("[Cron] Error:", error);
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
