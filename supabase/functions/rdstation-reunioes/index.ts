// rdstation-reunioes: KPIs "Reunioes agendadas" e "Reunioes realizadas" de cada empresa em rdstation_sync_configs
// (24/12/2026: antes era só a Brasil Importex, fixa no código), a partir das tarefas do tipo reuniao no RD Station.
// agendada = dia em que a tarefa foi criada; realizada = tarefa concluida, no dia da conclusao.
// No fim de cada rodada grava o status da ligação em cockpit_fontes.
// A resposta traz so contagens.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

type Config = {
  id: string; label: string | null; company_id: string; secret_name: string;
  kpi_reunioes_agendadas: string; kpi_reunioes_realizadas: string; reunioes_desde: string | null;
};
const TAG = "[RDSTATION-REUNIOES]";
const json = (b: unknown) => new Response(JSON.stringify(b), { headers: { "Content-Type": "application/json" } });
const norm = (s: string) => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const isoBR = (s: string) => new Date(new Date(s).getTime() - 3 * 3600000).toISOString().slice(0, 10);

// status da ligação pro Cockpit; falha aqui nunca derruba a rodada
// deno-lint-ignore no-explicit-any
async function registrarFonte(db: any, company: string, ok: boolean, erro?: string, detalhe?: unknown) {
  try {
    const { error } = await db.rpc("cockpit_fonte_registrar", {
      p_company: company, p_sistema: "rdstation", p_rotina: "reunioes", p_ok: ok, p_erro: erro ?? null, p_detalhe: detalhe ?? null,
    });
    if (error) console.error("[rdstation-reunioes] cockpit_fonte_registrar:", error.message);
  } catch (e) { console.error("[rdstation-reunioes] cockpit_fonte_registrar:", String(e)); }
}

// deno-lint-ignore no-explicit-any
async function rodar(db: any, cfg: Config) {
  const EMPRESA = cfg.company_id;
  const KPI_AG = cfg.kpi_reunioes_agendadas;
  const KPI_RE = cfg.kpi_reunioes_realizadas;
  const INICIO = cfg.reunioes_desde || "0000-00-00";

  const { data: token, error } = await db.rpc("rdstation_segredo", { p_nome: cfg.secret_name });
  if (error || !token) throw new Error("token indisponível");
  const tk = String(token).trim();
  // deno-lint-ignore no-explicit-any
  const tarefas: any[] = [];
  let completo = false;
  for (let page = 1; page <= 100; page++) {
    const r = await fetch(`https://crm.rdstation.com/api/v1/tasks?${new URLSearchParams({ token: tk, page: String(page), limit: "200" })}`);
    if (!r.ok) throw new Error(`RD Station tasks ${r.status}`);
    const d = await r.json();
    tarefas.push(...(d.tasks || []));
    if (!d.has_more) { completo = true; break; }
  }
  // sem a lista inteira, não apaga o que já estava certo
  if (!completo) throw new Error("lista de tarefas incompleta");

  const { data: sellers, error: sErr } = await db.from("company_salespeople").select("id, name, unit_id, team_id, sector_id").eq("company_id", EMPRESA);
  if (sErr) throw new Error(`vendedoras: ${sErr.message}`);

  const soma = new Map<string, number>();
  let semVendedora = 0, agendadas = 0, realizadas = 0;
  for (const t of tarefas) {
    if (t.type !== "meeting") continue;
    // deno-lint-ignore no-explicit-any
    const nomes = (t.users || []).map((u: any) => norm(u.name).split(" ")[0]);
    // deno-lint-ignore no-explicit-any
    const sp = (sellers || []).find((s: any) => nomes.includes(norm(s.name).split(" ")[0]));
    const eventos: [string, string | undefined][] = [[KPI_AG, t.created_at]];
    if (t.done) eventos.push([KPI_RE, t.done_date || t.date]);
    for (const [kpi, quando] of eventos) {
      if (!quando) continue;
      const dia = isoBR(quando);
      if (dia < INICIO) continue;
      if (!sp) { semVendedora++; continue; }
      if (kpi === KPI_AG) agendadas++; else realizadas++;
      const k = `${sp.id}|${kpi}|${dia}`;
      soma.set(k, (soma.get(k) || 0) + 1);
    }
  }
  const rows = [...soma].map(([k, value]) => {
    const [salesperson_id, kpi_id, entry_date] = k.split("|");
    // deno-lint-ignore no-explicit-any
    const s = sellers!.find((x: any) => x.id === salesperson_id)!;
    return { company_id: EMPRESA, salesperson_id, kpi_id, entry_date, value, unit_id: s.unit_id, team_id: s.team_id, sector_id: s.sector_id, observations: `${TAG} tarefas de reunião no RD Station` };
  });
  const { error: dErr } = await db.from("kpi_entries").delete().eq("company_id", EMPRESA).in("kpi_id", [KPI_AG, KPI_RE]).like("observations", `${TAG}%`);
  if (dErr) throw new Error(`limpeza: ${dErr.message}`);
  if (rows.length) {
    // lançamento feito à mão no mesmo dia prevalece
    const { error: kErr } = await db.from("kpi_entries").upsert(rows, { onConflict: "salesperson_id,kpi_id,entry_date", ignoreDuplicates: true });
    if (kErr) throw new Error(`kpi: ${kErr.message}`);
  }
  return { ok: true, tarefas: tarefas.length, agendadas, realizadas, sem_vendedora: semVendedora, lancamentos: rows.length };
}

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({}));
  let q = db.from("rdstation_sync_configs")
    .select("id, label, company_id, secret_name, kpi_reunioes_agendadas, kpi_reunioes_realizadas, reunioes_desde")
    .not("kpi_reunioes_agendadas", "is", null).not("kpi_reunioes_realizadas", "is", null);
  q = typeof body.company_id === "string" ? q.eq("company_id", body.company_id) : q.eq("enabled", true);
  const { data: configs, error } = await q.order("created_at");
  if (error) {
    console.error("[rdstation-reunioes] configs:", error.message);
    return json({ ok: false, error: `configs: ${error.message}` });
  }
  const empresas: Record<string, unknown> = {};
  let tudoOk = true;
  for (const cfg of (configs || []) as Config[]) {
    const nome = cfg.label || cfg.company_id;
    try {
      const r = await rodar(db, cfg);
      empresas[nome] = r;
      await registrarFonte(db, cfg.company_id, true, undefined, { lancamentos: r.lancamentos });
    } catch (e) {
      const msg = String((e as Error)?.message || e);
      console.error(`[rdstation-reunioes] ${nome}:`, msg);
      empresas[nome] = { ok: false, error: msg };
      tudoOk = false;
      await registrarFonte(db, cfg.company_id, false, msg);
    }
  }
  return json({ ok: tudoOk, empresas });
});
