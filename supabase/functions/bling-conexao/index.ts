// bling-conexao: retorno do OAuth do Bling para as empresas com app próprio
// (linha em bling_oauth com client_id e vault_secret). A Simas usa outra função.
// O state é sorteado no banco, vale por tempo limitado e só serve uma vez.
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const HOSTS = ["https://www.bling.com.br/Api/v3", "https://api.bling.com.br/Api/v3"];

const texto = (t: string, s = 200) =>
  new Response(t, { status: s, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

Deno.serve(async (req) => {
  if (req.method !== "GET") return texto("Método não aceito.", 405);
  const q = new URL(req.url).searchParams;
  const code = q.get("code") || "";
  const state = q.get("state") || "";
  if (q.get("error")) return texto("O Bling não autorizou a conexão. Nada foi gravado.", 400);
  if (!code || !/^[0-9a-f]{48}$/.test(state)) return texto("Link inválido. Peça um link novo de conexão.", 400);

  const { data: row, error } = await supabase.from("bling_oauth")
    .select("company_id, label, client_id, state_expires_at").eq("oauth_state", state).maybeSingle();
  if (error) return texto("Falha ao consultar a conexão. Tente de novo.", 500);
  if (!row?.client_id || !row.state_expires_at || new Date(row.state_expires_at).getTime() < Date.now()) {
    return texto("Link vencido ou já usado. Peça um link novo de conexão.", 400);
  }
  const { data: secret } = await supabase.rpc("bling_credencial", { p_company: row.company_id });
  if (!secret) return texto("O client secret desta empresa ainda não foi guardado no Nexus.", 400);

  // O code vale 30 segundos. Só tenta o segundo endereço se o primeiro não
  // responder em JSON (bloqueio de host); recusa de verdade não é repetida.
  let d: any = null, status = 0;
  for (const host of HOSTS) {
    try {
      const r = await fetch(`${host}/oauth/token`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${btoa(`${row.client_id}:${secret}`)}`,
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
          "enable-jwt": "1",
        },
        body: new URLSearchParams({ grant_type: "authorization_code", code }),
        signal: AbortSignal.timeout(10_000),
      });
      status = r.status;
      d = await r.json();
      break;
    } catch {
      d = null;
    }
  }
  if (!d?.access_token || !d?.refresh_token) {
    const motivo = String(d?.error?.description || d?.error_description || d?.error?.type || d?.error || "resposta vazia").slice(0, 200);
    await supabase.from("bling_oauth").update({
      last_error: `conectar: HTTP ${status} ${motivo}`, updated_at: new Date().toISOString(),
    }).eq("company_id", row.company_id);
    return texto("O Bling recusou a conexão. O motivo ficou registrado no Nexus. Abra o mesmo link de novo.", 502);
  }

  const agora = new Date().toISOString();
  const { data: ok, error: e2 } = await supabase.from("bling_oauth").update({
    access_token: d.access_token,
    refresh_token: d.refresh_token,
    expires_at: new Date(Date.now() + (Number(d.expires_in || 21600) - 120) * 1000).toISOString(),
    last_refreshed_at: agora, last_error: null, updated_at: agora,
    oauth_state: null, state_expires_at: null,
  }).eq("company_id", row.company_id).eq("oauth_state", state).select("company_id");
  if (e2 || !ok?.length) return texto("O Bling autorizou, mas não consegui gravar a conexão. Abra o link de novo.", 500);
  return texto(`Conexão do Bling feita: ${row.label}. Pode fechar esta página.`);
});
