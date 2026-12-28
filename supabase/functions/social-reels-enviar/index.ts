// Link de envio (createSignedUploadUrl) pra 2 vídeos do teste dos Reels da @unvholdings que não estão no
// Instagram (28/12/2026). Só os 2 cartões fixos abaixo, só enquanto estiverem sem vídeo e sem publicação.
// Caminho social-content/unvholdings/reels/{cardId}.mp4, sem upsert. Não mexe em cartão e não publica nada.
// Temporária: sai do ar depois que os 2 vídeos subirem.
import { createClient } from "@supabase/supabase-js";

const QUADRO = "910ea1ff-ab48-4af2-a48a-5045bf5ba87d"; // Reels @unvholdings
const CARTOES = new Set([
  "8ec040a8-9d7e-7803-1b68-19b77c14ebb6", // md5('reels100-22')::uuid, sort_order 22
  "c1881b7f-cc09-1f51-03d4-b31dd737bd56", // md5('reels100-78')::uuid, sort_order 78
]);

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
    if (typeof cardId !== "string" || !CARTOES.has(cardId.toLowerCase())) return resp({ error: "cartão não permitido" }, 403);
    const id = cardId.toLowerCase();

    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: c } = await supabase.from("social_content_cards")
      .select("board_id, creative_url, published_at, instagram_post_id, ig_publish_sent_at, publish_lock_at")
      .eq("id", id).maybeSingle();
    if (!c || c.board_id !== QUADRO) return resp({ error: "cartão não encontrado no quadro" }, 404);
    if (c.creative_url || c.published_at || c.instagram_post_id || c.ig_publish_sent_at || c.publish_lock_at) {
      return resp({ error: "cartão já tem vídeo ou está em publicação" }, 409);
    }

    const caminho = `unvholdings/reels/${id}.mp4`;
    const { data, error } = await supabase.storage.from("social-content").createSignedUploadUrl(caminho, { upsert: false });
    if (error || !data) return resp({ error: `não gerei o link: ${error?.message || "sem resposta"}` }, 500);
    const link = supabase.storage.from("social-content").getPublicUrl(caminho).data.publicUrl;
    return resp({ ok: true, path: data.path, token: data.token, signedUrl: data.signedUrl, link_publico: link });
  } catch (e) {
    return resp({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
