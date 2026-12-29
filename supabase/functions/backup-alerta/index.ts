// backup-alerta — avisa o Fabrício no WhatsApp quando o backup diário do Nexus falha (29/12/2026).
// Chamado pelo workflow .github/workflows/database-backup-drive.yml no passo "if: failure()".
// Protegido pelo mesmo segredo do drive-access-token (x-backup-secret). Envia para o número pessoal
// dele pela primeira instância conectada da lista: Fabrício Nunnes, Financeiro UNV, Marcelo Almeida
// (em 29/12 a Fabrício Nunnes estava desconectada; o pessoal não serve, cai na conversa "Você").
//
// Três chamadas, todas gravadas em backup_execucoes:
//   { etapa, motivo, run_url }  o backup falhou: grava e avisa.
//   { ok: true, arquivo, ... }  o backup terminou: só grava.
//   { vigia: true }             rotina do meio-dia: se hoje não houve backup feito nem aviso entregue, avisa.
//                               Pega o backup que nem chegou a rodar e a falha cujo aviso não saiu.
// A rotina do vigia entra com o cabeçalho x-rotina-token (segredo BACKUP_VIGIA_TOKEN no Vault).
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SHARED_SECRET = Deno.env.get("BACKUP_SHARED_SECRET")!;
const INSTANCIAS = [
  "2bd0ee05-accb-4d85-b3a4-f48047ef54f5", // Fabrício Nunnes
  "b9973889-9bb1-4e51-8766-64c268f5f5f0", // Financeiro UNV
  "a56216ef-5b93-4ed0-8faa-d60638ac8bc9", // Marcelo Almeida
];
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

const REST = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" };
const resp = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

async function gravar(linha: Record<string, unknown>) {
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/backup_execucoes`, { method: "POST", headers: { ...REST, Prefer: "return=minimal" }, body: JSON.stringify(linha) });
  } catch (_) { /* o registro não pode derrubar o aviso */ }
}

async function tokenDoVigia(): Promise<string> {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/backup_segredo`, { method: "POST", headers: REST, body: JSON.stringify({ p_nome: "BACKUP_VIGIA_TOKEN" }) });
  const v = await r.json().catch(() => null);
  return typeof v === "string" ? v : "";
}

// Envia pelo primeiro número conectado da lista. Devolve quem enviou, ou as falhas de cada um.
async function enviar(texto: string): Promise<{ por?: string; falhas: string[] }> {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/whatsapp_instances?id=in.(${INSTANCIAS.join(",")})&select=id,display_name,instance_name,api_url,api_key`, { headers: REST });
  const lista: any[] = await r.json();
  const falhas: string[] = [];
  for (const id of INSTANCIAS) {
    const inst = Array.isArray(lista) ? lista.find((x) => x.id === id) : null;
    if (!inst?.api_url) continue;
    const base = String(inst.api_url).replace(/\/$/, "");
    try {
      const est = await fetch(`${base}/instance/connectionState/${inst.instance_name}`, { headers: { apikey: inst.api_key } });
      const estado = (await est.json().catch(() => ({})))?.instance?.state;
      if (estado !== "open") { falhas.push(`${inst.display_name}: ${estado ?? "sem estado"}`); continue; }
      const envio = await fetch(`${base}/message/sendText/${inst.instance_name}`, {
        method: "POST",
        headers: { apikey: inst.api_key, "Content-Type": "application/json" },
        body: JSON.stringify({ number: DESTINO, text: texto }),
      });
      if (envio.ok) return { por: inst.display_name, falhas };
      falhas.push(`${inst.display_name}: envio ${envio.status}`);
    } catch (e) {
      falhas.push(`${inst.display_name}: ${String(e).slice(0, 80)}`);
    }
  }
  return { falhas };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204 });
  const b = await req.json().catch(() => ({}));
  const doBackup = req.headers.get("x-backup-secret") === SHARED_SECRET;
  const rotina = req.headers.get("x-rotina-token");
  const doVigia = !doBackup && b?.vigia === true && !!rotina && rotina === (await tokenDoVigia());
  if (!doBackup && !doVigia) return resp({ error: "não autorizado" }, 401);

  try {
    const hoje = new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });
    const runUrl = String(b.run_url || "").slice(0, 300);

    // 1. O backup terminou: só registra.
    if (b?.ok === true) {
      await gravar({ ok: true, origem: "backup", arquivo: String(b.arquivo || "").slice(0, 200) || null, tamanho_mb: Number(b.tamanho_mb) || null, run_url: runUrl || null });
      return resp({ ok: true, registrado: true });
    }

    // 2. Vigia do meio-dia: o backup roda de madrugada, então o dia conta a partir de 00h UTC.
    if (b?.vigia === true) {
      const desde = new Date().toISOString().slice(0, 10) + "T00:00:00Z";
      const r = await fetch(`${SUPABASE_URL}/rest/v1/backup_execucoes?criado_em=gte.${desde}&select=ok,avisado,etapa,motivo,run_url&order=criado_em.desc&limit=20`, { headers: REST });
      const linhas: any[] = await r.json();
      if (!Array.isArray(linhas)) throw new Error("não consegui ler backup_execucoes");
      if (linhas.some((l) => l.ok)) return resp({ ok: true, backup_de_hoje: true });
      if (linhas.some((l) => l.avisado)) return resp({ ok: true, ja_avisado: true });
      const falha = linhas.find((l) => !l.ok && l.etapa !== "vigia");
      const texto = falha
        ? `Backup do Nexus falhou (${hoje}) e o aviso da madrugada não tinha saído.\n\n` +
          `${explicar(String(falha.etapa || ""), String(falha.motivo || ""))}\n\n` +
          `Etapa: ${falha.etapa}\nDetalhe técnico: ${falha.motivo}` + (falha.run_url ? `\n\nExecução: ${falha.run_url}` : "")
        : `Backup do Nexus não rodou hoje (${hoje}).\n\n` +
          `Até o meio-dia não chegou registro de backup feito nem de falha. O GitHub pode não ter disparado a rotina, ou ela foi interrompida no meio. ` +
          `Me chama pra eu rodar na mão e ver o motivo.\n\n` +
          `Execuções: https://github.com/fabricionunnes/elevate-exec-direction/actions/workflows/database-backup-drive.yml`;
      const env = await enviar(texto);
      await gravar({ ok: false, origem: "vigia", etapa: "vigia", motivo: falha ? "falha sem aviso entregue" : "sem registro de backup no dia", avisado: !!env.por, avisado_por: env.por ?? null });
      if (!env.por) throw new Error(`nenhum número conseguiu enviar (${env.falhas.join("; ")})`);
      return resp({ ok: true, avisou: true, por: env.por });
    }

    // 3. O backup falhou: registra e avisa.
    const etapa = String(b.etapa || "não identificada").slice(0, 120);
    const motivo = String(b.motivo || "sem detalhe").slice(0, 400);
    const texto =
      `Backup do Nexus falhou (${hoje}).\n\n` +
      `${explicar(etapa, motivo)}\n\n` +
      `Etapa: ${etapa}\n` +
      `Detalhe técnico: ${motivo}` +
      (runUrl ? `\n\nExecução: ${runUrl}` : "");
    const env = await enviar(texto);
    await gravar({ ok: false, origem: "backup", etapa, motivo, run_url: runUrl || null, avisado: !!env.por, avisado_por: env.por ?? null });
    if (!env.por) throw new Error(`nenhum número conseguiu enviar (${env.falhas.join("; ")})`);
    return resp({ ok: true, por: env.por });
  } catch (e) {
    return resp({ error: String(e) }, 500);
  }
});
