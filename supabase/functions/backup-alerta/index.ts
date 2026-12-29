// backup-alerta — avisa o Fabrício no WhatsApp quando o backup diário do Nexus falha (29/12/2026).
// Chamado pelo workflow .github/workflows/database-backup-drive.yml no passo "if: failure()".
// Protegido pelo mesmo segredo do drive-access-token (x-backup-secret). Envia pela instância
// Fabrício Nunnes (2bd0ee05) para o número pessoal dele.
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SHARED_SECRET = Deno.env.get("BACKUP_SHARED_SECRET")!;
const INSTANCIA_ID = "2bd0ee05-accb-4d85-b3a4-f48047ef54f5";
const DESTINO = "5531989840003";

function explicar(etapa: string, motivo: string): string {
  const m = motivo.toLowerCase();
  if (/invalid_grant|refresh falhou|refresh_token n|token has been expired|revoked/.test(m))
    return "A conexão do Google no Nexus caiu, então o backup não conseguiu entrar no seu Drive. Reconecte o Google Agenda no Nexus que o backup volta sozinho na próxima noite.";
  if (/storagequotaexceeded|quota|insufficient storage/.test(m))
    return "O Google Drive está sem espaço. Libere espaço na conta pra o backup voltar.";
  if (/pg_dump|dump/.test(etapa.toLowerCase()))
    return "Não consegui copiar o banco do Nexus. Pode ser instabilidade do Supabase; se repetir amanhã, me chama.";
  if (/drive/.test(etapa.toLowerCase()))
    return "A cópia do banco foi feita, mas o envio pro Google Drive falhou. Se repetir amanhã, me chama.";
  return "O backup falhou por um motivo fora do comum. Se repetir amanhã, me chama.";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204 });
  if (req.headers.get("x-backup-secret") !== SHARED_SECRET) {
    return new Response(JSON.stringify({ error: "não autorizado" }), { status: 401 });
  }
  try {
    const b = await req.json().catch(() => ({}));
    const etapa = String(b.etapa || "não identificada").slice(0, 120);
    const motivo = String(b.motivo || "sem detalhe").slice(0, 400);
    const runUrl = String(b.run_url || "");
    const hoje = new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });

    const texto =
      `Backup do Nexus falhou (${hoje}).\n\n` +
      `${explicar(etapa, motivo)}\n\n` +
      `Etapa: ${etapa}\n` +
      `Detalhe técnico: ${motivo}` +
      (runUrl ? `\n\nExecução: ${runUrl}` : "");

    const r = await fetch(`${SUPABASE_URL}/rest/v1/whatsapp_instances?id=eq.${INSTANCIA_ID}&select=instance_name,api_url,api_key`, {
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
    });
    const inst = (await r.json())?.[0];
    if (!inst?.api_url) throw new Error("instância Fabrício Nunnes não encontrada");

    const envio = await fetch(`${String(inst.api_url).replace(/\/$/, "")}/message/sendText/${inst.instance_name}`, {
      method: "POST",
      headers: { apikey: inst.api_key, "Content-Type": "application/json" },
      body: JSON.stringify({ number: DESTINO, text: texto }),
    });
    const corpo = await envio.text();
    if (!envio.ok) throw new Error(`envio falhou (${envio.status}): ${corpo.slice(0, 200)}`);
    return new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), { status: 500 });
  }
});
