// bling-sync-empresas: lê propostas e pedidos de venda do Bling das empresas com
// app próprio e lança nos KPIs do Nexus. A Simas continua na bling-sync.
//
// O endpoint não recebe parâmetro e não devolve número: o resultado fica em
// bling_oauth.ultimo_resultado. Quem manda é bling_oauth.config:
//   gravar      false = só simula
//   dias        janela conferida a cada rodada
//   campo_data  "data" (padrão) ou "dataSaida": qual data do pedido vale no KPI
//   situacoes   ids de situação do pedido que contam como venda
//   vendedores  { "<id no Bling>": "<salesperson_id no Nexus>" }
//   equipe      salesperson_id que recebe o que não tem vendedor (ou null)
//   kpis        { faturamento, vendas, propostas, propostas_valor } = kpi_id
//   orcamentos_dias                janela dos orçamentos do Cockpit (padrão 90)
//   orcamentos_situacoes_fechadas  situações de proposta que não contam como aberta
//                                  (padrão Concluído, Não aprovado, Aprovado, Cancelado)
//
// Cockpit do Diretor (24/12/2026): no fim de cada rodada grava o status da ligação em
// cockpit_fontes (todas as empresas). Só para empresas com projeto do Cockpit em andamento e
// gravar = true, grava também as propostas em cockpit_orcamentos (sem nome, telefone, e-mail
// ou CPF do comprador). Os KPIs importados não mudam.
import { createClient } from "@supabase/supabase-js";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const OAUTH = "https://www.bling.com.br/Api/v3";
const BASE = "https://api.bling.com.br/Api/v3";
const TAG = "[BLING]";
const INTERVALO_MIN_MS = 60_000;

const r2 = (n: number) => Math.round(n * 100) / 100;
const diaSP = (d: Date) => new Date(d.getTime() - 3 * 3600e3).toISOString().slice(0, 10);
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const normaliza = (s: string) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** o que a rodada de KPIs já leu e o Cockpit reaproveita (sem nova chamada ao Bling) */
type Rodada = { token?: string; ini?: string; propostas?: any[]; vids: Map<string, string> };

async function salvar(company: string, campos: Record<string, unknown>) {
  const { error } = await supabase.from("bling_oauth")
    .update({ ...campos, updated_at: new Date().toISOString() }).eq("company_id", company);
  if (error) throw new Error(`gravar bling_oauth: ${error.message}`);
}

async function getToken(row: any): Promise<string> {
  if (row.access_token && row.expires_at && new Date(row.expires_at).getTime() - Date.now() > 300_000) return row.access_token;
  const { data: secret } = await supabase.rpc("bling_credencial", { p_company: row.company_id });
  if (!secret) throw new Error("client secret ausente no Vault");
  let d: any = {}, status = 0;
  for (let t = 1; t <= 3; t++) {
    try {
      const r = await fetch(`${OAUTH}/oauth/token`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${btoa(`${row.client_id}:${secret}`)}`,
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
          "enable-jwt": "1",
        },
        body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: row.refresh_token }),
        signal: AbortSignal.timeout(15_000),
      });
      status = r.status;
      d = await r.json();
    } catch {
      d = {};
    }
    if (d.access_token || (status >= 400 && status < 500 && d.error)) break;
    await espera(1500 * t);
  }
  if (!d.access_token) {
    throw new Error(`renovar token: HTTP ${status} ${String(d?.error?.description || d?.error?.type || d?.error || "resposta vazia").slice(0, 160)}`);
  }
  const novo = {
    access_token: d.access_token,
    refresh_token: d.refresh_token || row.refresh_token,
    expires_at: new Date(Date.now() + (Number(d.expires_in || 21600) - 120) * 1000).toISOString(),
    last_refreshed_at: new Date().toISOString(),
  };
  await salvar(row.company_id, novo);
  // a linha em memória também passa a ter o token novo (o refresh_token do Bling só vale uma vez)
  Object.assign(row, novo);
  return d.access_token;
}

/** GET no Bling respeitando 3 requisições por segundo; falha de verdade interrompe a rodada. */
async function ler(token: string, caminho: string): Promise<any> {
  let ultimo = "";
  for (let t = 1; t <= 4; t++) {
    await espera(380);
    try {
      const r = await fetch(`${BASE}${caminho}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "enable-jwt": "1" },
        signal: AbortSignal.timeout(20_000),
      });
      if (r.ok) return await r.json();
      ultimo = `HTTP ${r.status} ${(await r.text()).slice(0, 160)}`;
      if (r.status !== 429 && r.status < 500) break;
    } catch (e) {
      ultimo = String((e as Error).message).slice(0, 160);
    }
    await espera(1200 * t);
  }
  throw new Error(`${caminho.split("?")[0]}: ${ultimo}`);
}

async function listar(token: string, recurso: string, ini: string, fim: string) {
  const todos: any[] = [];
  for (let pagina = 1; pagina <= 60; pagina++) {
    const lote = (await ler(token, `${recurso}?dataInicial=${ini}&dataFinal=${fim}&pagina=${pagina}&limite=100`))?.data || [];
    todos.push(...lote);
    if (lote.length < 100) return todos;
  }
  throw new Error(`${recurso}: mais de 60 páginas, rodada interrompida`);
}

async function sincronizar(row: any, rodada: Rodada = { vids: new Map() }) {
  const cfg = row.config || {};
  const dias = Math.min(Math.max(Number(cfg.dias) || 35, 1), 90);
  const situacoes = new Set((cfg.situacoes || [6, 9, 15]).map(Number));
  const mapa: Record<string, string> = cfg.vendedores || {};
  const kpis: Record<string, string> = cfg.kpis || {};
  const equipe: string | null = cfg.equipe || null;
  const fim = diaSP(new Date()), ini = diaSP(new Date(Date.now() - (dias - 1) * 86400e3));
  const campoData = cfg.campo_data === "dataSaida" ? "dataSaida" : "data";
  const noPeriodo = (x: any, campo = "data") => {
    const d = String(x?.[campo] || "").slice(0, 10);
    return d >= ini && d <= fim ? d : null;
  };

  const token = await getToken(row);
  // O filtro do Bling é pela "data". Quem redata o pedido pro dia 1º do mês
  // seguinte (Umbra) deixaria de ser lido pela data de saída, por isso a folga.
  const fimLista = campoData === "dataSaida" ? diaSP(new Date(Date.now() + 45 * 86400e3)) : fim;
  const pedidos = await listar(token, "/pedidos/vendas", ini, fimLista);
  const propostas = await listar(token, "/propostas-comerciais", ini, fim);
  rodada.token = token;
  rodada.ini = ini;
  rodada.propostas = propostas;

  const desejado = new Map<string, number>(); // kpi|vendedor|dia
  const resumo: any = {
    periodo: { ini, fim },
    pedidos: { lidos: pedidos.length, contam: 0, total: 0, situacoes: {} },
    propostas: { lidas: propostas.length, total: 0, situacoes: {} },
    por_vendedor_bling: {}, sem_vendedor_no_nexus: { pedidos: 0, propostas: 0, valor_pedidos: 0 },
  };
  const somar = (kpi: string | undefined, sp: string | null, dia: string, v: number) => {
    if (!kpi || !sp) return;
    const k = `${kpi}|${sp}|${dia}`;
    desejado.set(k, r2((desejado.get(k) || 0) + v));
  };
  const contarSituacao = (alvo: any, x: any, total: number) => {
    const s = String(x?.situacao?.id ?? x?.situacao ?? "sem situação");
    alvo[s] = alvo[s] || { qtd: 0, total: 0 };
    alvo[s].qtd++;
    alvo[s].total = r2(alvo[s].total + total);
  };
  const vendedorDe = async (recurso: string, id: unknown) => {
    const det = (await ler(token, `${recurso}/${id}`))?.data;
    const vid = String(det?.vendedor?.id || "0");
    if (recurso === "/propostas-comerciais") rodada.vids.set(String(id), vid);
    return vid;
  };
  const doVendedor = (vid: string) =>
    (resumo.por_vendedor_bling[vid] ||= { no_nexus: !!mapa[vid], pedidos: 0, valor_pedidos: 0, propostas: 0, valor_propostas: 0 });

  for (const p of pedidos) {
    const dia = noPeriodo(p, campoData), total = Number(p?.total) || 0;
    contarSituacao(resumo.pedidos.situacoes, p, total);
    if (!dia || !situacoes.has(Number(p?.situacao?.id))) continue;
    const vid = await vendedorDe("/pedidos/vendas", p.id);
    const v = doVendedor(vid), sp = mapa[vid] || equipe;
    resumo.pedidos.contam++;
    resumo.pedidos.total = r2(resumo.pedidos.total + total);
    v.pedidos++;
    v.valor_pedidos = r2(v.valor_pedidos + total);
    if (!sp) {
      resumo.sem_vendedor_no_nexus.pedidos++;
      resumo.sem_vendedor_no_nexus.valor_pedidos = r2(resumo.sem_vendedor_no_nexus.valor_pedidos + total);
    }
    somar(kpis.faturamento, sp, dia, total);
    somar(kpis.vendas, sp, dia, 1);
  }
  for (const p of propostas) {
    const dia = noPeriodo(p), total = Number(p?.total) || 0;
    contarSituacao(resumo.propostas.situacoes, p, total);
    if (!dia) continue;
    const vid = await vendedorDe("/propostas-comerciais", p.id);
    const v = doVendedor(vid), sp = mapa[vid] || equipe;
    resumo.propostas.total = r2(resumo.propostas.total + total);
    v.propostas++;
    v.valor_propostas = r2(v.valor_propostas + total);
    if (!sp) resumo.sem_vendedor_no_nexus.propostas++;
    somar(kpis.propostas, sp, dia, 1);
    somar(kpis.propostas_valor, sp, dia, total);
  }

  resumo.lancamentos = desejado.size;
  const idsKpi = [...new Set(Object.values(kpis).filter(Boolean))];
  if (cfg.gravar !== true || !idsKpi.length) return { ...resumo, gravou: false };

  // Reconciliação do período: só mexe no que tem a marca [BLING]. Lançamento
  // feito à mão na mesma data não é sobrescrito, entra em "conflitos".
  const existentes: any[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await supabase.from("kpi_entries")
      .select("id, kpi_id, salesperson_id, entry_date, value, observations")
      .eq("company_id", row.company_id).in("kpi_id", idsKpi).gte("entry_date", ini).lte("entry_date", fim)
      .order("id").range(de, de + 999);
    if (error) throw new Error(`ler kpi_entries: ${error.message}`);
    existentes.push(...(data || []));
    if ((data || []).length < 1000) break;
  }
  const atual = new Map(existentes.map((e) => [`${e.kpi_id}|${e.salesperson_id}|${e.entry_date}`, e]));
  let gravados = 0, apagados = 0;
  const conflitos: string[] = [];
  for (const [k, valor] of desejado) {
    const [kpi_id, salesperson_id, entry_date] = k.split("|");
    const e = atual.get(k);
    if (e && !String(e.observations || "").includes(TAG)) {
      conflitos.push(k);
      continue;
    }
    if (e && Math.abs(Number(e.value) - valor) <= 0.009) continue;
    const { error } = e
      ? await supabase.from("kpi_entries").update({ value: valor, updated_at: new Date().toISOString() }).eq("id", e.id)
      : await supabase.from("kpi_entries").insert({
        company_id: row.company_id, kpi_id, salesperson_id, entry_date, value: valor, observations: `Bling ${TAG}`,
      });
    if (error) throw new Error(`gravar kpi_entries: ${error.message}`);
    gravados++;
  }
  for (const [k, e] of atual) {
    if (desejado.has(k) || !String(e.observations || "").includes(TAG)) continue;
    const { error } = await supabase.from("kpi_entries").delete().eq("id", e.id);
    if (error) throw new Error(`apagar kpi_entries: ${error.message}`);
    apagados++;
  }
  return { ...resumo, gravou: true, gravados, apagados, conflitos };
}

/** status da ligação pro Cockpit; falha aqui nunca derruba a sync */
async function registrarFonte(company: string, rotina: string, ok: boolean, erro?: string, detalhe?: unknown) {
  try {
    const { error } = await supabase.rpc("cockpit_fonte_registrar", {
      p_company: company, p_sistema: "bling", p_rotina: rotina, p_ok: ok, p_erro: erro ?? null, p_detalhe: detalhe ?? null,
    });
    if (error) console.error("[bling-sync-empresas] cockpit_fonte_registrar:", error.message);
  } catch (e) {
    console.error("[bling-sync-empresas] cockpit_fonte_registrar:", String(e));
  }
}

/** Cockpit: propostas comerciais como orçamentos. Só id, vendedor, valor, situação e data. */
async function orcamentosCockpit(row: any, rodada: Rodada) {
  const cfg = row.config || {};
  const token = rodada.token!;
  const dias = Math.min(Math.max(Number(cfg.orcamentos_dias) || 90, 1), 365);
  const fim = diaSP(new Date()), ini = diaSP(new Date(Date.now() - (dias - 1) * 86400e3));
  const fechadas = new Set<string>((cfg.orcamentos_situacoes_fechadas || ["Concluído", "Não aprovado", "Aprovado", "Cancelado"]).map(normaliza));
  const mapa: Record<string, string> = cfg.vendedores || {};
  const equipe: string | null = cfg.equipe || null;
  // a rodada de KPIs já leu a janela dela; só lê de novo se a dos orçamentos for maior
  const lista = rodada.propostas && rodada.ini && rodada.ini <= ini
    ? rodada.propostas
    : await listar(token, "/propostas-comerciais", ini, fim);
  const { data: conhecidos, error: cErr } = await supabase.from("cockpit_orcamentos")
    .select("id_externo, vendedor_externo").eq("company_id", row.company_id).eq("sistema", "bling");
  if (cErr) throw new Error(`ler cockpit_orcamentos: ${cErr.message}`);
  const vendedorConhecido = new Map((conhecidos || []).map((c: any) => [String(c.id_externo), c.vendedor_externo ? String(c.vendedor_externo) : null]));
  const itens: any[] = [];
  let detalhesLidos = 0;
  for (const p of lista) {
    const dia = String(p?.data || "").slice(0, 10);
    if (!dia || dia < ini || dia > fim) continue;
    const id = String(p.id);
    const situacao = String(p?.situacao?.nome ?? p?.situacao?.id ?? p?.situacao ?? "");
    const aberto = !fechadas.has(normaliza(situacao));
    let vid: string | null = rodada.vids.get(id) ?? vendedorConhecido.get(id) ?? null;
    if (!vid && aberto) {
      vid = String((await ler(token, `/propostas-comerciais/${id}`))?.data?.vendedor?.id || "0");
      detalhesLidos++;
    }
    itens.push({
      id,
      salesperson_id: vid ? (mapa[vid] || equipe) : null,
      vendedor_externo: vid && vid !== "0" ? vid : null,
      valor: Number(p?.total) || 0,
      situacao: situacao || null,
      aberto,
      criado_em: `${dia}T12:00:00-03:00`,
    });
  }
  const { data, error } = await supabase.rpc("cockpit_orcamentos_gravar", {
    p_company: row.company_id, p_sistema: "bling", p_itens: itens, p_desde: `${ini}T00:00:00-03:00`,
  });
  if (error) throw new Error(`orçamentos: ${error.message}`);
  return { periodo: { ini, fim }, propostas: itens.length, abertas: itens.filter((i) => i.aberto).length, detalhes_lidos: detalhesLidos, ...(data || {}) };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Método não aceito.", { status: 405 });
  const { data: linhas, error } = await supabase.from("bling_oauth").select("*")
    .not("client_id", "is", null).not("refresh_token", "is", null);
  if (error) return Response.json({ ok: false }, { status: 500 });
  let falhas = 0;
  for (const row of linhas || []) {
    // Trava: duas rodadas juntas gastariam o mesmo refresh_token.
    const { data: vez } = await supabase.from("bling_oauth").update({ ultima_execucao: new Date().toISOString() })
      .eq("company_id", row.company_id)
      .or(`ultima_execucao.is.null,ultima_execucao.lt.${new Date(Date.now() - INTERVALO_MIN_MS).toISOString()}`)
      .select("company_id");
    if (!vez?.length) continue;
    const rodada: Rodada = { vids: new Map() };
    try {
      const resultado = await sincronizar(row, rodada);
      await salvar(row.company_id, { ultimo_resultado: { em: new Date().toISOString(), ...resultado }, last_error: null });
      await registrarFonte(row.company_id, "vendas", true, undefined, { gravou: resultado.gravou, lancamentos: resultado.lancamentos });
    } catch (e) {
      falhas++;
      await salvar(row.company_id, { last_error: String((e as Error).message || e).slice(0, 300) }).catch(() => {});
      await registrarFonte(row.company_id, "vendas", false, String((e as Error).message || e));
      continue;
    }
    // Cockpit do Diretor: orçamentos, depois dos KPIs e só quando a empresa grava de verdade
    if (row.config?.gravar !== true || !rodada.token) continue;
    const { data: cockpit } = await supabase.rpc("cockpit_empresa_ativa", { p_company: row.company_id });
    if (cockpit !== true) continue;
    try {
      const orc = await orcamentosCockpit(row, rodada);
      await registrarFonte(row.company_id, "orcamentos", true, undefined, orc);
    } catch (e) {
      console.error("[bling-sync-empresas] orçamentos:", String((e as Error).message || e));
      await registrarFonte(row.company_id, "orcamentos", false, String((e as Error).message || e));
    }
  }
  return Response.json({ ok: falhas === 0 });
});
