// Copia o vídeo de um Reel do servidor do Instagram (cdninstagram.com) pro balde público social-content.
// Por quê (28/12/2026): a Meta não baixa vídeo de cdninstagram.com (o robots.txt barra o robô dela),
// então o contêiner do Reel dá ERROR. O vídeo precisa estar num endereço nosso.
//
// Só faz isso: recebe { cardId }, aceita só cartão do quadro "Reels @unvholdings" com creative_url https em
// *.cdninstagram.com, baixa, confere video/mp4 não vazio, grava em social-content/unvholdings/reels/{cardId}.mp4
// e troca o creative_url pelo link público. Não publica e não mexe em etapa, horário, legenda nem tentativas.
import { createClient } from "@supabase/supabase-js";

const QUADRO = "910ea1ff-ab48-4af2-a48a-5045bf5ba87d"; // Reels @unvholdings
const BALDE = "social-content";
const MAX_BYTES = 100 * 1024 * 1024;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const resp = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return resp({ error: "use POST" }, 405);

  try {
    const { cardId } = await req.json().catch(() => ({}));
    if (typeof cardId !== "string" || !/^[0-9a-f-]{36}$/i.test(cardId)) return resp({ error: "cardId inválido" }, 400);

    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: card } = await supabase.from("social_content_cards")
      .select("id, board_id, creative_url, published_at, instagram_post_id, ig_publish_sent_at, publish_lock_at")
      .eq("id", cardId).maybeSingle();
    if (!card) return resp({ error: "cartão não encontrado" }, 404);
    if (card.board_id !== QUADRO) return resp({ error: "cartão fora do quadro Reels @unvholdings" }, 403);
    if (card.published_at || card.instagram_post_id || card.ig_publish_sent_at || card.publish_lock_at) {
      return resp({ error: "cartão já publicado ou em publicação: não mexo" }, 409);
    }

    let origem: URL;
    try { origem = new URL(String(card.creative_url || "")); } catch { return resp({ error: "creative_url inválido" }, 400); }
    if (origem.protocol !== "https:" || !(origem.hostname === "cdninstagram.com" || origem.hostname.endsWith(".cdninstagram.com"))) {
      return resp({ error: "só copio vídeo de https em *.cdninstagram.com" }, 400);
    }

    const r = await fetch(origem.toString(), { redirect: "follow" });
    const final = new URL(r.url || origem.toString());
    if (!final.hostname.endsWith("cdninstagram.com") && !final.hostname.endsWith("fbcdn.net")) {
      return resp({ error: `o download foi redirecionado pra fora do Instagram (${final.hostname})` }, 400);
    }
    if (!r.ok) return resp({ error: `download falhou: HTTP ${r.status}` }, 502);
    const tipo = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (tipo !== "video/mp4") return resp({ error: `não é video/mp4 (veio ${tipo || "sem tipo"})` }, 415);
    const bytes = new Uint8Array(await r.arrayBuffer());
    if (bytes.byteLength === 0) return resp({ error: "vídeo vazio" }, 422);
    if (bytes.byteLength > MAX_BYTES) return resp({ error: `vídeo grande demais (${bytes.byteLength} bytes)` }, 413);

    const caminho = `unvholdings/reels/${cardId}.mp4`;
    const { error: upErr } = await supabase.storage.from(BALDE)
      .upload(caminho, bytes, { contentType: "video/mp4", upsert: true });
    if (upErr) return resp({ error: `gravação no balde falhou: ${upErr.message}` }, 500);
    const link = supabase.storage.from(BALDE).getPublicUrl(caminho).data.publicUrl;

    // Só troca o link, e só se o cartão ainda não entrou em publicação.
    const { data: trocado, error: updErr } = await supabase.from("social_content_cards")
      .update({ creative_url: link })
      .eq("id", cardId).is("published_at", null).is("ig_publish_sent_at", null).is("publish_lock_at", null)
      .select("id");
    if (updErr) return resp({ error: `não troquei o link: ${updErr.message}`, link, bytes: bytes.byteLength }, 500);
    if (!trocado?.length) return resp({ error: "o cartão entrou em publicação durante a cópia: link não trocado", link, bytes: bytes.byteLength }, 409);

    return resp({ ok: true, link, bytes: bytes.byteLength });
  } catch (e) {
    return resp({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
