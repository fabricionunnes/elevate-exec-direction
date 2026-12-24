// rdstation-abertas: negociações em aberto (com valor) do RD Station da Brasil Importex,
// sem os funis antigos marcados como "não utilizar".
// 1) KPIs "Propostas em aberto" e "Valor em propostas", por vendedora, como foto mais recente
// 2) lista numa tarefa do projeto Sales Acceleration
// A resposta traz só contagens e nomes de funil.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const EMPRESA = "271b9fa4-a6e3-47d8-8fde-37b727b41f93";
const KPI_QTD = "168bcd95-d1e8-4cac-a82e-e51e51f0830e";
const KPI_VALOR = "674c1acc-4b66-4a26-b406-99a530957e9b";
const PROJETO = "fb7494e0-fc0c-4fc4-86a5-bc382402854b";
const TITULO = "Propostas em aberto (RD Station)";
const json = (b: unknown) => new Response(JSON.stringify(b), { headers: { "Content-Type": "application/json" } });
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const norm = (s: string) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const isoBR = (t: number) => new Date(t - 3 * 3600000).toISOString().slice(0, 10);
const br = (iso?: string) => iso ? isoBR(new Date(iso).getTime()).split("-").reverse().join("/") : "-";

Deno.serve(async () => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  try {
    const { data: token, error } = await db.rpc("rdstation_segredo", { p_nome: "rdstation_token_brasilimportex" });
    if (error || !token) throw new Error("token indisponível");
    const tk = String(token).trim();
    // deno-lint-ignore no-explicit-any
    const rd = async (path: string, params: Record<string, string> = {}): Promise<any> => {
      const r = await fetch(`https://crm.rdstation.com/api/v1/${path}?${new URLSearchParams({ token: tk, ...params })}`);
      if (!r.ok) throw new Error(`RD Station ${path} ${r.status}`);
      return await r.json();
    };

    // funis antigos: as etapas deles ficam fora da conta
    const resp = await rd("deal_pipelines");
    // deno-lint-ignore no-explicit-any
    const funis: any[] = Array.isArray(resp) ? resp : (resp.deal_pipelines || []);
    const antigos = funis.filter((f) => norm(f.name).includes("nao utilizar"));
    const etapasFora = new Set<string>();
    for (const f of antigos) for (const s of f.deal_stages || []) etapasFora.add(String(s.id || s._id));
    // sem identificar os funis antigos, não grava (senão o número volta a inflar)
    if (!etapasFora.size) return json({ ok: false, error: "funis antigos não identificados", funis: funis.map((f) => ({ nome: f.name, etapas: (f.deal_stages || []).length })) });

    // deno-lint-ignore no-explicit-any
    const deals: any[] = [];
    for (let page = 1; page <= 50; page++) {
      const d = await rd("deals", { win: "null", page: String(page), limit: "200" });
      deals.push(...(d.deals || []));
      if (!d.has_more) break;
    }
    const todas = deals.filter((d) => d.win === null || d.win === undefined);
    const abertas = todas.filter((d) => !etapasFora.has(String(d.deal_stage?.id || d.deal_stage?._id)));
    const comValor = abertas.filter((d) => Number(d.amount_total) > 0).sort((a, b) => Number(b.amount_total) - Number(a.amount_total));
    const total = comValor.reduce((s, d) => s + Number(d.amount_total), 0);

    // 1) KPIs: uma foto só. A foto anterior é apagada pra não somar em dobro.
    const { data: sellers, error: sErr } = await db.from("company_salespeople").select("id, name, unit_id, team_id, sector_id").eq("company_id", EMPRESA);
    if (sErr) throw new Error(`vendedoras: ${sErr.message}`);
    const hoje = isoBR(Date.now());
    // o painel só soma até ontem: a foto entra com a data de ontem (no dia 1, a de hoje, pra não cair no mês anterior)
    const dataFoto = hoje.endsWith("-01") ? hoje : isoBR(Date.now() - 86400000);
    const porSp = new Map<string, { n: number; v: number }>();
    let semVendedora = 0;
    for (const d of comValor) {
      const sp = (sellers || []).find((s) => norm(s.name).split(" ")[0] === norm(d.user?.name || "").split(" ")[0]);
      if (!sp) { semVendedora++; continue; }
      const c = porSp.get(sp.id) || { n: 0, v: 0 };
      c.n++;
      c.v = Math.round((c.v + Number(d.amount_total)) * 100) / 100;
      porSp.set(sp.id, c);
    }
    const rows = [...porSp].flatMap(([id, c]) => {
      const s = (sellers || []).find((x) => x.id === id)!;
      const base = { company_id: EMPRESA, salesperson_id: id, entry_date: dataFoto, unit_id: s.unit_id, team_id: s.team_id, sector_id: s.sector_id, observations: "[RDSTATION-ABERTAS] foto das propostas em aberto" };
      return [{ ...base, kpi_id: KPI_QTD, value: c.n }, { ...base, kpi_id: KPI_VALOR, value: c.v }];
    });
    const { error: dErr } = await db.from("kpi_entries").delete().eq("company_id", EMPRESA).in("kpi_id", [KPI_QTD, KPI_VALOR]).like("observations", "[RDSTATION-ABERTAS]%");
    if (dErr) throw new Error(`limpeza: ${dErr.message}`);
    if (rows.length) {
      const { error: kErr } = await db.from("kpi_entries").upsert(rows, { onConflict: "salesperson_id,kpi_id,entry_date" });
      if (kErr) throw new Error(`kpi: ${kErr.message}`);
    }

    // 2) lista detalhada na tarefa
    const linhas = comValor.slice(0, 200).map((d, i) =>
      `${i + 1}. ${d.name} | ${brl(Number(d.amount_total))} | ${d.deal_stage?.name || "-"} | ${d.user?.name || "-"} | criada ${br(d.created_at)} | atualizada ${br(d.updated_at)}`);
    const texto = [`${comValor.length} propostas em aberto com valor, somando ${brl(total)}.`,
      `Outras ${abertas.length - comValor.length} negociações abertas estão sem valor no CRM.`,
      `Os funis antigos ("não utilizar") ficam fora desta conta.`,
      `Atualizado em ${br(new Date().toISOString())}.`, "", ...linhas].join("\n");
    const { data: atual } = await db.from("onboarding_tasks").select("id").eq("project_id", PROJETO).eq("title", TITULO).limit(1);
    const q = atual?.length
      ? db.from("onboarding_tasks").update({ description: texto }).eq("id", atual[0].id)
      : db.from("onboarding_tasks").insert({ project_id: PROJETO, title: TITULO, description: texto, status: "pending", priority: "high", is_internal: true });
    const { error: gErr } = await q;
    if (gErr) throw new Error(`tarefa: ${gErr.message}`);
    return json({ ok: true, funis_fora: antigos.map((f) => f.name), abertas_antes: todas.length, abertas: abertas.length, com_valor: comValor.length, sem_vendedora: semVendedora, lancamentos: rows.length });
  } catch (e) {
    console.error("[rdstation-abertas]", String((e as Error)?.message || e));
    return json({ ok: false, error: String((e as Error)?.message || e) });
  }
});
