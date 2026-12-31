// asaas-negativacoes (23/12/2026): lista as negativações (Serasa) da conta Asaas da UNV, pra aparecerem no
// Financeiro do Nexus. Pedido do Fabrício: "consegue através da integração listar no sistema dentro do menu
// financeiro todos que estão em negativação". Só leitura: não cria, não cancela e não altera nada no Asaas.
//
// Para cada negativação busca a cobrança (vencimento, valor, link) e o cliente (nome, documento) no Asaas e
// cruza com a parcela e a empresa do Nexus (company_invoices.pagarme_charge_id = id da cobrança).
//
// Quem pode chamar: service role ou usuário do time com cargo admin/master ou com o menu "financial".
//
// 29/12/2026, Fabrício: "pode ativar a negativação padrão". Duas ações novas pelo corpo da chamada:
//   { action: "simular", payment }   pergunta ao Asaas se a cobrança pode ser negativada. Não cria nada.
//   { action: "ativar_novas" }       liga a negativação em toda parcela criada a partir de
//                                    asaas_negativacao_config.desde. O Asaas só envia ao Serasa (e só então
//                                    cobra a taxa) no 5º dia de atraso; pagando antes, nada acontece.
//                                    { dry_run: true } mostra o que faria. A rotina agendada entra com o
//                                    cabeçalho x-rotina-token (segredo NEGATIVACAO_ROTINA_TOKEN no Vault).
// 30/12/2026, Fabrício: opção na tela de faturas da empresa para marcar a parcela que negativa se atrasar.
//   { action: "estado_parcelas", invoice_ids }   situação de cada parcela
//   { action: "ativar_parcela", invoice_id }     liga na hora, vale para parcela antiga também
//   { action: "desativar_parcela", invoice_id }  cancela no Asaas e a rotina não religa
//   { action: "ignorar", chave, ignorar }        esconde a linha do painel (some da visão padrão; a rotina não liga)
// 31/12/2026:
//   { action: "historico", id }                  a negativação como está no Asaas e o histórico de eventos dela
import { createClient } from "@supabase/supabase-js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const ASAAS_BASE = "https://api.asaas.com/v3";
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

async function autorizado(supabase: any, req: Request): Promise<string | null> {
  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!bearer) return null;
  if (bearer === SERVICE_ROLE) return "service";
  const { data: u } = await supabase.auth.getUser(bearer);
  if (!u?.user?.id) return null;
  const { data: cadastros } = await supabase.from("onboarding_staff").select("id, role")
    .eq("user_id", u.user.id).eq("is_active", true).limit(10);
  if (!cadastros?.length) return null;
  const chefe = cadastros.find((s: any) => ["admin", "master"].includes(s.role));
  if (chefe) return `staff:${chefe.id}`;
  const { data: perm } = await supabase.from("staff_menu_permissions").select("staff_id")
    .in("staff_id", cadastros.map((s: any) => s.id)).eq("menu_key", "financial").limit(1);
  return perm?.length ? `staff:${perm[0].staff_id}` : null;
}

async function asaas(path: string, apiKey: string): Promise<any> {
  const r = await fetch(`${ASAAS_BASE}${path}`, { headers: { access_token: apiKey, "Content-Type": "application/json" } });
  const t = await r.text();
  let d: any = null;
  try { d = t ? JSON.parse(t) : null; } catch { d = t; }
  if (!r.ok) throw new Error(`Asaas ${r.status} em ${path.split("?")[0]}: ${JSON.stringify(d?.errors || d).slice(0, 200)}`);
  return d;
}
// roda em lotes pequenos pra não estourar o limite de chamadas do Asaas
async function emLotes<T, R>(itens: T[], tamanho: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < itens.length; i += tamanho) out.push(...await Promise.all(itens.slice(i, i + tamanho).map(fn)));
  return out;
}

const SITUACAO: Record<string, string> = {
  PENDING: "Pendente",
  AWAITING_APPROVAL: "Aguardando aprovação",
  AWAITING_CANCELLATION: "Aguardando cancelamento",
  PROCESSED: "Em negativação",
  PAID: "Recuperada",
  PARTIALLY_PAID: "Recuperada em parte",
  DENIED: "Negada",
  CANCELLED: "Cancelada",
};
const soNumeros = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const comPontuacao = (d: string) =>
  d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`
    : d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : d;
const simples = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const TIPO: Record<string, string> = { CREDIT_BUREAU: "Negativação via Serasa" };

async function asaasPost(path: string, apiKey: string, form?: FormData): Promise<{ ok: boolean; status: number; d: any }> {
  const r = await fetch(`${ASAAS_BASE}${path}`, { method: "POST", headers: { access_token: apiKey }, ...(form ? { body: form } : {}) });
  const t = await r.text();
  let d: any = null;
  try { d = t ? JSON.parse(t) : null; } catch { d = t; }
  return { ok: r.ok, status: r.status, d };
}
const erroAsaas = (d: any) => String(d?.errors?.[0]?.description || (typeof d === "string" ? d : JSON.stringify(d)) || "").slice(0, 240);
const pagamentoDaParcela = (inv: any): string | null => {
  if (String(inv.pagarme_charge_id || "").startsWith("pay_")) return inv.pagarme_charge_id;
  const m = String(inv.payment_link_url || "").match(/asaas\.com\/i\/([A-Za-z0-9_]+)/);
  return m ? `pay_${m[1]}` : null;
};
async function todasNegativacoes(apiKey: string): Promise<any[]> {
  const lista: any[] = [];
  for (let offset = 0; offset < 2000; offset += 100) {
    const d = await asaas(`/paymentDunnings?limit=100&offset=${offset}`, apiKey);
    lista.push(...(d?.data || []));
    if (!d?.hasMore) break;
  }
  return lista;
}
async function emPedacos<T>(ids: string[], fn: (parte: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 100) out.push(...await fn(ids.slice(i, i + 100)));
  return out;
}

// Liga a negativação nas parcelas novas. Uma linha por parcela em asaas_negativacao_auto.
const CAMPOS_PARCELA = "id, company_id, description, due_date, status, pagarme_charge_id, payment_link_url";
const CAMPOS_EMPRESA = "id, name, cnpj, phone, owner_phone, address, address_number, address_neighborhood, address_zipcode";
type Resultado = { status: string; motivo: string | null; dunning_id?: string | null; origem?: string; taxa?: number | null; semNovaTentativa?: boolean };

// Liga a negativação de UMA parcela no Asaas. Devolve o que gravar em asaas_negativacao_auto.
// jaLa: negativação que o Asaas já tem para a cobrança, se houver.
async function negativarUma(apiKey: string, inv: any, emp: any, jaLa: any | null, dry: boolean): Promise<Resultado> {
  const pid = pagamentoDaParcela(inv);
  if (!pid) return { status: "sem_cobranca", motivo: "Parcela ainda sem cobrança no Asaas. Gere o link de pagamento e tente de novo." };
  if (jaLa && !["CANCELLED", "DENIED"].includes(jaLa.status)) return { status: "ativada", motivo: null, dunning_id: jaLa.id, origem: "painel" };
  const sim = await asaasPost(`/paymentDunnings/simulate?payment=${pid}`, apiKey);
  if (!sim.ok) {
    const fora = sim.status === 404;
    return { status: fora ? "nao_permitida" : "erro", semNovaTentativa: fora,
      motivo: fora ? "Cobrança não encontrada nesta conta do Asaas" : `Simulação recusada (${sim.status}): ${erroAsaas(sim.d)}` };
  }
  const serasa = (sim.d?.typeSimulations || []).find((t: any) => t.type === "CREDIT_BUREAU");
  if (!serasa?.isAllowed) {
    const razao = String(serasa?.notAllowedReason || "O Asaas não permite negativar esta cobrança");
    // "Não é possível recuperar cobranças canceladas" = a cobrança desta parcela foi removida no Asaas
    const removida = /cobran[çc]as? (cancelad|removid|exclu)/i.test(razao);
    return { status: "nao_permitida", motivo: (removida ? "A cobrança desta parcela foi removida no Asaas, então não dá para negativar. Restaure a cobrança no Asaas ou ignore esta parcela." : razao).slice(0, 240) };
  }
  const p = await asaas(`/payments/${pid}`, apiKey);
  const c = p?.customer ? await asaas(`/customers/${p.customer}`, apiKey) : null;
  let fone = soNumeros(c?.mobilePhone || c?.phone || emp.phone || emp.owner_phone);
  if (fone.length > 11 && fone.startsWith("55")) fone = fone.slice(2);
  const endereco = String(c?.address || emp.address || "").trim();
  const dados: Record<string, string> = {
    customerName: String(c?.name || emp.name || "").trim(),
    customerCpfCnpj: soNumeros(c?.cpfCnpj || emp.cnpj),
    customerPrimaryPhone: fone,
    customerPostalCode: soNumeros(c?.postalCode || emp.address_zipcode),
    customerAddress: endereco,
    customerAddressNumber: String(c?.addressNumber || emp.address_number || (endereco ? "S/N" : "")).trim(),
    customerProvince: String(c?.province || emp.address_neighborhood || "").trim(),
  };
  const ROTULO: Record<string, string> = { customerName: "nome", customerCpfCnpj: "CPF/CNPJ", customerPrimaryPhone: "telefone", customerPostalCode: "CEP", customerAddress: "endereço", customerAddressNumber: "número", customerProvince: "bairro" };
  const faltam = Object.keys(dados).filter((k) => !dados[k]).map((k) => ROTULO[k]);
  if (faltam.length) return { status: "sem_dados", motivo: `Falta no cadastro: ${faltam.join(", ")}` };
  if (dry) return { status: "ativaria", motivo: null, taxa: serasa.feeValue ?? null };
  const form = new FormData();
  form.append("payment", pid);
  form.append("type", "CREDIT_BUREAU");
  form.append("description", String(inv.description || "Parcela em aberto").slice(0, 200));
  for (const [k, v] of Object.entries(dados)) form.append(k, v);
  const cri = await asaasPost("/paymentDunnings", apiKey, form);
  if (!cri.ok) return { status: "erro", motivo: `Asaas recusou (${cri.status}): ${erroAsaas(cri.d)}` };
  return { status: "ativada", motivo: null, dunning_id: cri.d?.id || null };
}

// Negativação que o Asaas já tem para uma cobrança (a mais recente que não foi cancelada, senão a última).
async function negativacaoDaCobranca(apiKey: string, pid: string): Promise<any | null> {
  const d = await asaas(`/paymentDunnings?payment=${pid}&limit=100`, apiKey);
  const dela = ((d?.data || []) as any[]).filter((x) => x.payment === pid);
  return dela.find((x) => !["CANCELLED", "DENIED"].includes(x.status)) || dela[0] || null;
}

// Botão "Negativar se atrasar" da tela de faturas: liga a negativação de uma parcela, nova ou antiga.
async function ativarParcela(supabase: any, apiKey: string, invoiceId: string) {
  const { data: inv } = await supabase.from("company_invoices").select(CAMPOS_PARCELA).eq("id", invoiceId).maybeSingle();
  if (!inv) return { ok: false, status: "erro", motivo: "Parcela não encontrada" };
  if (!["pending", "overdue"].includes(inv.status)) return { ok: false, status: "nao_permitida", motivo: "Só dá para negativar parcela em aberto" };
  const { data: emp } = await supabase.from("onboarding_companies").select(CAMPOS_EMPRESA).eq("id", inv.company_id).maybeSingle();
  const { data: ant } = await supabase.from("asaas_negativacao_auto").select("tentativas").eq("invoice_id", invoiceId).maybeSingle();
  const pid = pagamentoDaParcela(inv);
  let r: Resultado;
  try {
    r = await negativarUma(apiKey, inv, emp || {}, pid ? await negativacaoDaCobranca(apiKey, pid) : null, false);
  } catch (e) {
    r = { status: "erro", motivo: String((e as any)?.message || e).slice(0, 240) };
  }
  const { error } = await supabase.from("asaas_negativacao_auto").upsert({
    invoice_id: invoiceId, payment_id: pid, status: r.status, motivo: r.motivo, origem: "manual",
    tentativas: (ant?.tentativas || 0) + 1, atualizado_em: new Date().toISOString(),
    ...(r.dunning_id !== undefined ? { dunning_id: r.dunning_id } : {}),
  }, { onConflict: "invoice_id" });
  if (error) console.error("[negativacao-auto] gravar", error.message);
  return { ok: r.status === "ativada", status: r.status, motivo: r.motivo };
}

// Desliga a negativação de uma parcela: cancela no Asaas, se existir, e marca para a rotina não religar.
async function desativarParcela(supabase: any, apiKey: string, invoiceId: string, quem: string) {
  const { data: inv } = await supabase.from("company_invoices").select(CAMPOS_PARCELA).eq("id", invoiceId).maybeSingle();
  if (!inv) return { ok: false, status: "erro", motivo: "Parcela não encontrada" };
  const pid = pagamentoDaParcela(inv);
  const viva = pid ? await negativacaoDaCobranca(apiKey, pid) : null;
  if (viva && !["CANCELLED", "DENIED"].includes(viva.status)) {
    const can = await asaasPost(`/paymentDunnings/${viva.id}/cancel`, apiKey);
    if (!can.ok) return { ok: false, status: "erro", motivo: `O Asaas não cancelou a negativação (${can.status}): ${erroAsaas(can.d)}` };
  }
  const { error } = await supabase.from("asaas_negativacao_auto").upsert({
    invoice_id: invoiceId, payment_id: pid, status: "cancelada", motivo: `Desligada na tela de faturas (${quem})`,
    origem: "manual", atualizado_em: new Date().toISOString(), ...(viva ? { dunning_id: viva.id } : {}),
  }, { onConflict: "invoice_id" });
  if (error) return { ok: false, status: "erro", motivo: error.message };
  return { ok: true, status: "cancelada", motivo: null };
}

// Linhas que o Fabrício mandou ignorar no painel (30/12/2026): "p:<parcela>" ou "n:<negativação do Asaas>".
async function chavesIgnoradas(supabase: any): Promise<Set<string>> {
  const { data } = await supabase.from("asaas_negativacao_ignorados").select("chave").limit(2000);
  return new Set(((data || []) as any[]).map((x) => x.chave));
}

// Liga a negativação nas parcelas novas e tenta de novo as marcadas à mão que ficaram com pendência.
async function ativarNovas(supabase: any, apiKey: string, dry: boolean, limite: number) {
  const { data: cfg } = await supabase.from("asaas_negativacao_config").select("ativo, desde").eq("id", true).maybeSingle();
  const ligado = !!cfg?.ativo;
  const { data: pedidas } = await supabase.from("asaas_negativacao_auto").select("invoice_id")
    .eq("origem", "manual").in("status", ["sem_cobranca", "sem_dados", "erro"]).limit(200);
  const idsPedidas = ((pedidas || []) as any[]).map((x) => x.invoice_id);
  if (!ligado && !idsPedidas.length) return { ok: true, ligado: false };
  const agora = new Date().toISOString();
  const resumo = { ativadas: 0, sem_dados: 0, nao_permitidas: 0, erros: 0, do_painel: 0, canceladas: 0 };
  const detalhes: any[] = [];
  const gravar = async (linha: Record<string, unknown>) => {
    if (dry) return;
    const { error } = await supabase.from("asaas_negativacao_auto").upsert({ ...linha, atualizado_em: agora }, { onConflict: "invoice_id" });
    if (error) console.error("[negativacao-auto] gravar", error.message);
  };

  // 1. O que já existe no Asaas: negativação ligada à mão no painel entra na lista; a que foi cancelada
  //    ou negada lá deixa de valer aqui (e não é religada: quem cancelou foi alguém do time).
  const noAsaas = await todasNegativacoes(apiKey);
  const porPagamento = new Map<string, any>();
  for (const d of noAsaas) if (d.payment && !porPagamento.has(d.payment)) porPagamento.set(d.payment, d);
  const { data: ligadas } = await supabase.from("asaas_negativacao_auto").select("invoice_id, payment_id, dunning_id").eq("status", "ativada").limit(1000);
  for (const l of (ligadas || []) as any[]) {
    const d = noAsaas.find((x) => x.id === l.dunning_id) || (l.payment_id ? porPagamento.get(l.payment_id) : null);
    if (d && ["CANCELLED", "DENIED"].includes(d.status)) {
      resumo.canceladas++;
      await gravar({ invoice_id: l.invoice_id, status: "cancelada", motivo: `No Asaas: ${SITUACAO[d.status] || d.status}${d.denialReason ? " - " + d.denialReason : ""}` });
    }
  }
  const vivas = noAsaas.filter((d) => d.payment && ["PENDING", "AWAITING_APPROVAL", "PROCESSED"].includes(d.status));
  if (vivas.length) {
    const ids = vivas.map((d) => d.payment as string);
    const porCodigo = await emPedacos<any>(ids, async (p) => (await supabase.from("company_invoices").select("id, pagarme_charge_id").in("pagarme_charge_id", p)).data || []);
    const porLink = await emPedacos<any>(ids, async (p) => (await supabase.from("company_invoices").select("id, payment_link_url")
      .in("payment_link_url", p.map((x) => `https://www.asaas.com/i/${x.replace(/^pay_/, "")}`))).data || []);
    const parcelaDe = new Map<string, string>();
    for (const i of porLink) { const pid = pagamentoDaParcela(i); if (pid) parcelaDe.set(pid, i.id); }
    for (const i of porCodigo) parcelaDe.set(i.pagarme_charge_id, i.id);
    const idsParcela = [...new Set(parcelaDe.values())];
    const jaTem = new Set((await emPedacos<any>(idsParcela, async (p) => (await supabase.from("asaas_negativacao_auto").select("invoice_id").in("invoice_id", p)).data || [])).map((x) => x.invoice_id));
    for (const d of vivas) {
      const inv = parcelaDe.get(d.payment);
      if (!inv || jaTem.has(inv)) continue;
      jaTem.add(inv);
      resumo.do_painel++;
      await gravar({ invoice_id: inv, payment_id: d.payment, status: "ativada", dunning_id: d.id, origem: "painel", motivo: null });
    }
  }

  // 2. Parcelas novas em aberto que ainda não têm negativação, mais as marcadas à mão com pendência
  const { data: novas } = ligado ? await supabase.from("company_invoices").select(CAMPOS_PARCELA)
    .gte("created_at", cfg.desde).in("status", ["pending", "overdue"]).order("created_at", { ascending: true }).limit(600) : { data: [] };
  const marcadas = await emPedacos<any>(idsPedidas, async (p) => (await supabase.from("company_invoices").select(CAMPOS_PARCELA)
    .in("id", p).in("status", ["pending", "overdue"])).data || []);
  const vistas = new Set<string>();
  const ignoradas = await chavesIgnoradas(supabase);
  const candidatas = [...marcadas, ...((novas || []) as any[])].filter((i) => !vistas.has(i.id) && !!vistas.add(i.id) && pagamentoDaParcela(i) && !ignoradas.has(`p:${i.id}`));
  const estado = new Map<string, any>();
  for (const e of await emPedacos<any>(candidatas.map((i) => i.id), async (p) => (await supabase.from("asaas_negativacao_auto")
    .select("invoice_id, status, tentativas, atualizado_em, origem").in("invoice_id", p)).data || [])) estado.set(e.invoice_id, e);
  const fila = candidatas.filter((i) => {
    const e = estado.get(i.id);
    if (!e) return true;
    if (["ativada", "cancelada"].includes(e.status)) return false;
    // o que falhou é tentado de novo uma vez por dia, até 10 vezes (o cadastro pode ter sido completado)
    return (e.tentativas || 0) < 10 && Date.now() - new Date(e.atualizado_em).getTime() > 20 * 3600000;
  }).slice(0, limite);

  const empresas = new Map<string, any>();
  const idsEmp = [...new Set(fila.map((i) => i.company_id).filter(Boolean))] as string[];
  for (const e of await emPedacos<any>(idsEmp, async (p) => (await supabase.from("onboarding_companies").select(CAMPOS_EMPRESA).in("id", p)).data || [])) empresas.set(e.id, e);

  for (const inv of fila) {
    const pid = pagamentoDaParcela(inv)!;
    const ant = estado.get(inv.id);
    const emp = empresas.get(inv.company_id) || {};
    let r: Resultado;
    try {
      r = await negativarUma(apiKey, inv, emp, porPagamento.get(pid) || null, dry);
    } catch (e) {
      r = { status: "erro", motivo: String((e as any)?.message || e).slice(0, 240) };
    }
    const doPainel = r.status === "ativada" && r.origem === "painel";
    if (!doPainel) {
      if (r.status === "ativada" || r.status === "ativaria") resumo.ativadas++;
      else if (r.status === "sem_dados") resumo.sem_dados++;
      else if (r.status === "nao_permitida") resumo.nao_permitidas++;
      else resumo.erros++;
      detalhes.push({ parcela: inv.id, empresa: emp.name || null, resultado: r.status, ...(r.motivo ? { motivo: r.motivo } : { vencimento: inv.due_date }), ...(r.taxa != null ? { taxa: r.taxa } : {}) });
    }
    if (r.status === "ativaria") continue;
    await gravar({
      invoice_id: inv.id, payment_id: pid, status: r.status, motivo: r.motivo,
      tentativas: r.semNovaTentativa ? 10 : (ant?.tentativas || 0) + 1,
      origem: ant?.origem === "manual" ? "manual" : (r.origem || "rotina"),
      ...(r.dunning_id !== undefined ? { dunning_id: r.dunning_id } : {}),
    });
  }
  return { ok: true, ligado, simulacao: dry, desde: cfg?.desde || null, na_fila: fila.length, ...resumo, detalhes: detalhes.slice(0, 60) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const ASAAS_API_KEY = Deno.env.get("ASAAS_API_KEY");
    if (!ASAAS_API_KEY) return json({ ok: false, error: "ASAAS_API_KEY não configurada" }, 500);
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, SERVICE_ROLE);
    const body = await req.json().catch(() => ({}));
    let quem = await autorizado(supabase, req);
    const rotina = req.headers.get("x-rotina-token");
    if (!quem && rotina && body?.action === "ativar_novas") {
      const esperado = String((await supabase.rpc("negativacao_segredo", { p_nome: "NEGATIVACAO_ROTINA_TOKEN" })).data ?? "");
      if (esperado && rotina === esperado) quem = "rotina";
    }
    if (!quem) return json({ ok: false, error: "nao_autorizado" }, 401);

    if (body?.action === "simular") {
      const pid = String(body.payment || "");
      if (!/^pay_[A-Za-z0-9_]+$/.test(pid)) return json({ ok: false, error: "payment inválido" }, 400);
      const sim = await asaasPost(`/paymentDunnings/simulate?payment=${pid}`, ASAAS_API_KEY);
      return json({ ok: sim.ok, status: sim.status, simulacao: sim.d });
    }
    // Tela de faturas da empresa: situação, ligar e desligar por parcela. Só gente do time, nunca a rotina.
    if (body?.action === "ignorar") {
      const chave = String(body.chave || "");
      if (!/^(p|n):[A-Za-z0-9_-]{1,64}$/.test(chave)) return json({ ok: false, error: "chave inválida" }, 400);
      const { error } = body.ignorar === false
        ? await supabase.from("asaas_negativacao_ignorados").delete().eq("chave", chave)
        : await supabase.from("asaas_negativacao_ignorados").upsert({ chave, ignorado_por: quem }, { onConflict: "chave" });
      if (error) return json({ ok: false, error: error.message }, 500);
      console.log(`[asaas-negativacoes] ignorar=${body.ignorar !== false} por=${quem} ${chave}`);
      return json({ ok: true, chave, ignorado: body.ignorar !== false });
    }
    // Histórico de uma negativação no Asaas (31/12/2026): cada passo com a data, pra saber em que ponto ela está.
    if (body?.action === "historico") {
      const id = String(body.id || "");
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return json({ ok: false, error: "id inválido" }, 400);
      const negativacao = await asaas(`/paymentDunnings/${id}`, ASAAS_API_KEY);
      let historico: any[] = [];
      let erroHistorico: string | null = null;
      try { historico = (await asaas(`/paymentDunnings/${id}/history?limit=100`, ASAAS_API_KEY))?.data || []; }
      catch (e) { erroHistorico = String((e as any)?.message || e).slice(0, 200); }
      return json({ ok: true, negativacao, historico, erro_historico: erroHistorico });
    }
    if (body?.action === "estado_parcelas") {
      const ids = (Array.isArray(body.invoice_ids) ? body.invoice_ids : []).filter((x: any) => typeof x === "string").slice(0, 400);
      const itens = await emPedacos<any>(ids, async (p) => (await supabase.from("asaas_negativacao_auto")
        .select("invoice_id, status, motivo, origem").in("invoice_id", p)).data || []);
      return json({ ok: true, itens });
    }
    if (body?.action === "ativar_parcela" || body?.action === "desativar_parcela") {
      const id = String(body.invoice_id || "");
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ ok: false, error: "invoice_id inválido" }, 400);
      const r = body.action === "ativar_parcela" ? await ativarParcela(supabase, ASAAS_API_KEY, id) : await desativarParcela(supabase, ASAAS_API_KEY, id, quem);
      console.log(`[asaas-negativacoes] ${body.action} por=${quem} parcela=${id} ${r.status}`);
      return json(r);
    }
    if (body?.action === "ativar_novas") {
      const r = await ativarNovas(supabase, ASAAS_API_KEY, body.dry_run === true, Math.min(Math.max(Number(body.limite) || 25, 1), 60));
      console.log(`[asaas-negativacoes] ativar_novas por=${quem} ${JSON.stringify({ ...r, detalhes: undefined })}`);
      return json(r);
    }

    // 1. todas as negativações da conta
    const lista = await todasNegativacoes(ASAAS_API_KEY);

    // 2. cobrança e cliente de cada uma
    const idsPag = [...new Set(lista.map((d) => d.payment).filter(Boolean))] as string[];
    const pagamentos = new Map<string, any>();
    await emLotes(idsPag, 5, async (id) => { try { pagamentos.set(id, await asaas(`/payments/${id}`, ASAAS_API_KEY)); } catch (e) { console.error("pagamento", id, String(e)); } });
    const idsCli = [...new Set([...pagamentos.values()].map((p) => p?.customer).filter(Boolean))] as string[];
    const clientes = new Map<string, any>();
    await emLotes(idsCli, 5, async (id) => { try { clientes.set(id, await asaas(`/customers/${id}`, ASAAS_API_KEY)); } catch (e) { console.error("cliente", id, String(e)); } });

    // 3. parcela e empresa no Nexus
    const parcelaDe = new Map<string, any>();
    if (idsPag.length) {
      const { data: inv } = await supabase.from("company_invoices")
        .select("id, company_id, pagarme_charge_id, description, due_date, status").in("pagarme_charge_id", idsPag);
      for (const i of (inv || []) as any[]) parcelaDe.set(i.pagarme_charge_id, i);
      // parcela antiga pode estar com o código de uma cobrança refeita: aí o que bate é o link
      const linkDe = new Map<string, string>();
      for (const [id, p] of pagamentos) if (p?.invoiceUrl && !parcelaDe.has(id)) linkDe.set(p.invoiceUrl, id);
      if (linkDe.size) {
        const { data: porLink } = await supabase.from("company_invoices")
          .select("id, company_id, pagarme_charge_id, description, due_date, status, payment_link_url").in("payment_link_url", [...linkDe.keys()]);
        for (const i of (porLink || []) as any[]) parcelaDe.set(linkDe.get(i.payment_link_url)!, i);
      }
    }
    const idsEmp = [...new Set([...parcelaDe.values()].map((i) => i.company_id).filter(Boolean))];
    const empresaDe = new Map<string, any>();
    if (idsEmp.length) {
      const { data: emp } = await supabase.from("onboarding_companies").select("id, name, status").in("id", idsEmp);
      for (const e of (emp || []) as any[]) empresaDe.set(e.id, e);
    }
    // Cobrança lançada direto no Asaas não tem parcela no Nexus: aí a empresa é achada pelo documento do cliente.
    // O cadastro guarda o CNPJ ora só com números, ora com pontuação, então procura as duas formas.
    const docs = [...new Set([...clientes.values()].map((c) => soNumeros(c?.cpfCnpj)).filter((x) => x.length === 11 || x.length === 14))];
    const empresasPorDoc = new Map<string, any[]>();
    if (docs.length) {
      const formas = [...new Set(docs.flatMap((x) => [x, comPontuacao(x)]))];
      const { data: emp } = await supabase.from("onboarding_companies").select("id, name, status, cnpj").in("cnpj", formas).limit(200);
      for (const e of (emp || []) as any[]) {
        const k = soNumeros(e.cnpj);
        empresasPorDoc.set(k, [...(empresasPorDoc.get(k) || []), e]);
      }
    }
    const empresaPeloDocumento = (c: any) => {
      const lista = empresasPorDoc.get(soNumeros(c?.cpfCnpj)) || [];
      if (lista.length <= 1) return lista[0] || null;
      // mais de um cadastro com o mesmo documento: fica o ativo, depois o de nome igual ao do Asaas
      const nome = simples(c?.name);
      return lista.find((e) => e.status === "active") || lista.find((e) => simples(e.name) === nome) || lista[0];
    };

    // 4. Parcelas em atraso no Nexus sem negativação viva: entram no painel com o botão de negativar (30/12/2026).
    const VIVAS = ["PENDING", "AWAITING_APPROVAL", "PROCESSED", "AWAITING_CANCELLATION"];
    const hojeBr = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
    const pagComNeg = new Set<string>();
    const parcelaComNeg = new Set<string>();
    for (const d of lista) {
      if (!VIVAS.includes(d.status)) continue;
      if (d.payment) pagComNeg.add(d.payment);
      const inv = parcelaDe.get(d.payment);
      if (inv?.id) parcelaComNeg.add(inv.id);
    }
    const { data: vencidas } = await supabase.from("company_invoices")
      .select("id, company_id, description, due_date, status, amount_cents, pagarme_charge_id, payment_link_url")
      .in("status", ["pending", "overdue"]).lt("due_date", hojeBr).order("due_date", { ascending: false }).limit(300);
    const semNeg = ((vencidas || []) as any[]).filter((i) => {
      const pid = pagamentoDaParcela(i);
      return !parcelaComNeg.has(i.id) && !(pid && pagComNeg.has(pid));
    });
    const faltaEmp = [...new Set(semNeg.map((i) => i.company_id).filter((x) => x && !empresaDe.has(x)))] as string[];
    for (const e of await emPedacos<any>(faltaEmp, async (p) => (await supabase.from("onboarding_companies").select("id, name, status").in("id", p)).data || [])) empresaDe.set(e.id, e);
    const pedidoDe = new Map<string, any>();
    for (const e of await emPedacos<any>(semNeg.map((i) => i.id), async (p) => (await supabase.from("asaas_negativacao_auto")
      .select("invoice_id, status, motivo").in("invoice_id", p)).data || [])) pedidoDe.set(e.invoice_id, e);
    const ignoradas = await chavesIgnoradas(supabase);
    const atrasadas = semNeg.map((i) => {
      const emp = empresaDe.get(i.company_id) || null;
      const ped = pedidoDe.get(i.id) || null;
      return {
        parcela_id: i.id,
        empresa: emp ? { id: emp.id, nome: emp.name, status: emp.status } : null,
        descricao: i.description || null,
        vencimento: i.due_date,
        valor: (Number(i.amount_cents) || 0) / 100,
        dias_atraso: Math.max(0, Math.round((Date.parse(hojeBr) - Date.parse(i.due_date)) / 86400000)),
        tem_cobranca: !!pagamentoDaParcela(i),
        link: i.payment_link_url || null,
        // só interessa o pedido que ficou com pendência; "cancelada" e "ativada" antigas não dizem nada aqui
        chave_ignorar: `p:${i.id}`,
        ignorado: ignoradas.has(`p:${i.id}`),
        pendencia: ped && ["sem_dados", "sem_cobranca", "erro", "nao_permitida"].includes(ped.status) ? { status: ped.status, motivo: ped.motivo || null } : null,
      };
    });

    const itens = lista.map((d) => {
      const p = pagamentos.get(d.payment) || null;
      const c = p ? clientes.get(p.customer) || null : null;
      const inv = parcelaDe.get(d.payment) || null;
      const emp = (inv ? empresaDe.get(inv.company_id) || null : null) || (c ? empresaPeloDocumento(c) : null);
      return {
        id: d.id,
        numero: d.dunningNumber ?? null,
        situacao: d.status,
        situacao_nome: SITUACAO[d.status] || d.status,
        tipo: TIPO[d.type] || d.type,
        pedido_em: d.requestDate || null,
        valor: Number(d.value ?? p?.value ?? 0),
        valor_liquido: d.netValue ?? null,
        taxa: d.feeValue ?? null,
        motivo_negada: d.denialReason || null,
        pode_cancelar: d.canBeCancelled ?? null,
        cobranca: p ? { id: p.id, vencimento: p.dueDate || p.originalDueDate || null, valor: p.value ?? null, situacao: p.status || null, link: p.invoiceUrl || null, descricao: p.description || null } : { id: d.payment || null },
        cliente: c ? { id: c.id, nome: c.name || null, documento: c.cpfCnpj || null } : null,
        empresa: emp ? { id: emp.id, nome: emp.name, status: emp.status } : null,
        parcela_id: inv?.id || null,
        parcela_situacao: inv?.status || null,
        chave_ignorar: inv?.id ? `p:${inv.id}` : `n:${d.id}`,
        ignorado: ignoradas.has(inv?.id ? `p:${inv.id}` : `n:${d.id}`),
      };
    });
    console.log(`[asaas-negativacoes] por=${quem} itens=${itens.length}`);
    return json({ ok: true, atualizado_em: new Date().toISOString(), total: itens.length, itens, atrasadas, bruto: quem === "service" && body.bruto === true ? lista.slice(0, 2) : undefined });
  } catch (err: any) {
    return json({ ok: false, error: String(err?.message || err).slice(0, 300) }, 500);
  }
});
