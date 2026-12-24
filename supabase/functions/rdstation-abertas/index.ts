// rdstation-abertas: negociações em aberto (com valor) do RD Station de cada empresa em rdstation_sync_configs
// (24/12/2026: antes era só a Brasil Importex, fixa no código), sem os funis antigos (nome com config.funis_fora,
// padrão "não utilizar").
// 1) KPIs "Propostas em aberto" e "Valor em propostas", por vendedora, como foto mais recente
// 2) lista numa tarefa do projeto (config.abertas_projeto), quando houver projeto configurado
// 3) empresas do Cockpit do Diretor: grava os orçamentos em cockpit_orcamentos (sem nome do negócio nem do comprador)
// No fim de cada rodada grava o status da ligação em cockpit_fontes.
// A resposta traz só contagens e nomes de funil.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

type Config = {
  id: string; label: string | null; company_id: string; secret_name: string;
  kpi_abertas_qtd: string; kpi_abertas_valor: string; abertas_projeto: string | null; abertas_titulo: string; funis_fora: string;
};
const json = (b: unknown) => new Response(JSON.stringify(b), { headers: { "Content-Type": "application/json" } });
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const norm = (s: string) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const isoBR = (t: number) => new Date(t - 3 * 3600000).toISOString().slice(0, 10);
const br = (iso?: string) => iso ? isoBR(new Date(iso).getTime()).split("-").reverse().join("/") : "-";

// status da ligação pro Cockpit; falha aqui nunca derruba a rodada
// deno-lint-ignore no-explicit-any
async function registrarFonte(db: any, company: string, ok: boolean, erro?: string, detalhe?: unknown) {
  try {
    const { error } = await db.rpc("cockpit_fonte_registrar", {
      p_company: company, p_sistema: "rdstation", p_rotina: "orcamentos", p_ok: ok, p_erro: erro ?? null, p_detalhe: detalhe ?? null,
    });
    if (error) console.error("[rdstation-abertas] cockpit_fonte_registrar:", error.message);
  } catch (e) { console.error("[rdstation-abertas] cockpit_fonte_registrar:", String(e)); }
}

// deno-lint-ignore no-explicit-any
async function rodar(db: any, cfg: Config) {
  const EMPRESA = cfg.company_id;
  const KPI_QTD = cfg.kpi_abertas_qtd;
  const KPI_VALOR = cfg.kpi_abertas_valor;
  const PROJETO = cfg.abertas_projeto;
  const TITULO = cfg.abertas_titulo || "Propostas em aberto (RD Station)";
  const FORA = norm(cfg.funis_fora || "nao utilizar");

  const { data: token, error } = await db.rpc("rdstation_segredo", { p_nome: cfg.secret_name });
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
  const antigos = funis.filter((f) => norm(f.name).includes(FORA));
  const etapasFora = new Set<string>();
  for (const f of antigos) for (const s of f.deal_stages || []) etapasFora.add(String(s.id || s._id));
  // sem identificar os funis antigos, não grava (senão o número volta a inflar)
  if (!etapasFora.size) return { ok: false, error: "funis antigos não identificados", funis: funis.map((f) => ({ nome: f.name, etapas: (f.deal_stages || []).length })) };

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
  // deno-lint-ignore no-explicit-any
  const vendedoraDe = (d: any) => (sellers || []).find((s: { name: string }) => norm(s.name).split(" ")[0] === norm(d.user?.name || "").split(" ")[0]);
  let semVendedora = 0;
  for (const d of comValor) {
    const sp = vendedoraDe(d);
    if (!sp) { semVendedora++; continue; }
    const c = porSp.get(sp.id) || { n: 0, v: 0 };
    c.n++;
    c.v = Math.round((c.v + Number(d.amount_total)) * 100) / 100;
    porSp.set(sp.id, c);
  }
  const rows = [...porSp].flatMap(([id, c]) => {
    // deno-lint-ignore no-explicit-any
    const s = (sellers || []).find((x: any) => x.id === id)!;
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
  if (PROJETO) {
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
  }

  // 3) Cockpit do Diretor: orçamentos em aberto, só id, vendedora, valor, etapa e datas (o banco recusa empresa fora do Cockpit)
  let orcamentos: unknown = null;
  const { data: cockpit } = await db.rpc("cockpit_empresa_ativa", { p_company: EMPRESA });
  if (cockpit === true) {
    const itens = comValor.map((d) => ({
      id: String(d.id || d._id),
      salesperson_id: vendedoraDe(d)?.id ?? null,
      vendedor_externo: d.user?.id ? String(d.user.id) : (d.user?._id ? String(d.user._id) : null),
      valor: Number(d.amount_total) || 0,
      situacao: d.deal_stage?.name || null,
      aberto: true,
      criado_em: d.created_at || null,
      ultima_mudanca: d.updated_at || d.created_at || null,
    }));
    const { data: g, error: oErr } = await db.rpc("cockpit_orcamentos_gravar", { p_company: EMPRESA, p_sistema: "rdstation", p_itens: itens, p_desde: null });
    if (oErr) throw new Error(`orçamentos: ${oErr.message}`);
    orcamentos = g;
  }
  return { ok: true, funis_fora: antigos.map((f) => f.name), abertas_antes: todas.length, abertas: abertas.length, com_valor: comValor.length, sem_vendedora: semVendedora, lancamentos: rows.length, orcamentos };
}

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({}));
  let q = db.from("rdstation_sync_configs")
    .select("id, label, company_id, secret_name, kpi_abertas_qtd, kpi_abertas_valor, abertas_projeto, abertas_titulo, funis_fora")
    .not("kpi_abertas_qtd", "is", null).not("kpi_abertas_valor", "is", null);
  q = typeof body.company_id === "string" ? q.eq("company_id", body.company_id) : q.eq("enabled", true);
  const { data: configs, error } = await q.order("created_at");
  if (error) {
    console.error("[rdstation-abertas] configs:", error.message);
    return json({ ok: false, error: `configs: ${error.message}` });
  }
  const empresas: Record<string, unknown> = {};
  let tudoOk = true;
  for (const cfg of (configs || []) as Config[]) {
    const nome = cfg.label || cfg.company_id;
    try {
      const r = await rodar(db, cfg);
      empresas[nome] = r;
      if (!r.ok) tudoOk = false;
      await registrarFonte(db, cfg.company_id, !!r.ok, r.ok ? undefined : String((r as { error?: string }).error), r.ok ? { com_valor: (r as { com_valor?: number }).com_valor } : undefined);
    } catch (e) {
      const msg = String((e as Error)?.message || e);
      console.error(`[rdstation-abertas] ${nome}:`, msg);
      empresas[nome] = { ok: false, error: msg };
      tudoOk = false;
      await registrarFonte(db, cfg.company_id, false, msg);
    }
  }
  return json({ ok: tudoOk, empresas });
});
