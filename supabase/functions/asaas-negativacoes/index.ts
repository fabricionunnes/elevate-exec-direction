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
// 31/12/2026, Fabrício: "quero que tenha dois tipos de mensagens, uma avisando que vai ser negativado e outra
// avisando que foi negativado, esse de que foi negativado, no dia que efetivar de fato a mensagem tem que ir
// automática", "e avisar qual CPF ou CNPJ que foi negativado".
//   O aviso de que VAI ser negativado é a regra "Véspera da negativação" da régua (billing-notifications).
//   O aviso de que FOI negativado sai daqui, no dia em que a negativação entra em "Em negativação" no Asaas.
//   Decisão do Fabrício no mesmo dia: "quero que avise já no dia que entra em negativação" (a primeira versão
//   esperava o 16º dia, que é quando a restrição passa a valer no Serasa pela central de ajuda do Asaas).
//   A rotina de hora em hora vê a negativação entrar em "Em negativação" e manda o aviso na mesma passada, se a
//   cobrança continuar em aberto. Uma linha por negativação em asaas_negativacao_avisos.
//   Depois, no mesmo dia: "quero que avise por email tbm", "através do email" dele (caixa do Gmail conectada no
//   Nexus, definida em asaas_negativacao_config.aviso_email_remetente), e o botão Avisar também para quem está
//   "No prazo de negativação" (pedido feito, ainda não enviado ao Serasa): aí vai o aviso de que VAI ser
//   negativado. Todo envio, de qualquer tipo e canal, fica em asaas_negativacao_envios.
//   { action: "mensagens" }                      os dois textos e se estão ligados
//   { action: "salvar_mensagens", vespera, efetivada }   grava texto e liga/desliga
//   { action: "avisar_negativado", id, mensagem?, dry_run }   manda à mão o aviso de uma negativação: "foi" se
//                                                ela está "Em negativação", "vai" se ainda está pendente
//   { action: "avisos_rotina", dry_run }         o que a rotina faz a cada hora, separado, pra conferir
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

// ───────────── Aviso ao cliente de que a negativação passou a valer (31/12/2026) ─────────────
const hojeBrasil = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
const horaBrasil = () => new Date(Date.now() - 3 * 3600000).getUTCHours();
const diaBr = (d: string | null | undefined) => { const [a, m, dd] = String(d || "").slice(0, 10).split("-"); return dd ? `${dd}/${m}/${a}` : ""; };
const reais = (v: unknown) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const PAGAS = ["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH", "DUNNING_RECEIVED", "REFUNDED", "REFUND_REQUESTED", "REFUND_IN_PROGRESS"];
const TEXTO_EFETIVADA = `Olá, {{nome_cliente}}.

Informamos que o {{tipo_documento}} {{documento}} foi negativado no Serasa por causa da parcela abaixo, que continua em aberto.

*{{descricao}}*
Valor: {{valor}}
Vencimento: {{vencimento}}

Com o pagamento, a baixa da negativação é pedida ao Serasa e sai em até 5 dias úteis.

Para regularizar: {{link_pagamento}}`;

const TEXTO_PREVIO = `Olá, {{nome_cliente}}.

Aviso importante: a parcela abaixo está em atraso e o {{tipo_documento}} {{documento}} está em processo de negativação no Serasa.

*{{descricao}}*
Valor: {{valor}}
Vencimento: {{vencimento}}

Pagando agora, a negativação não é concluída.

Para regularizar: {{link_pagamento}}`;
const ASSUNTO: Record<string, string> = {
  vai: "Aviso importante: parcela em processo de negativação no Serasa",
  foi: "Aviso de negativação no Serasa",
};

function emailDe(x: { emp: any; c: any }): string | null {
  for (const bruto of [x.emp?.email, x.c?.email]) {
    const e = String(bruto || "").split(/[;,\s]+/).map((p) => p.trim()).find((p) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p));
    if (e) return e.toLowerCase();
  }
  return null;
}
const b64 = (t: string) => { let bin = ""; for (const b of new TextEncoder().encode(t)) bin += String.fromCharCode(b); return btoa(bin); };
const emLinhas = (t: string) => t.replace(/(.{76})/g, "$1\r\n");
function htmlDoTexto(t: string) {
  const corpo = t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/\*([^*\n]+)\*/g, "<strong>$1</strong>").replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>').replace(/\n/g, "<br>");
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#111111">${corpo}</div>`;
}

// E-mail pela caixa do Gmail conectada no Nexus (mesmo acesso do módulo de e-mail: mail_accounts + user_google_tokens).
async function enviarEmail(supabase: any, remetente: string, para: string, assunto: string, texto: string): Promise<{ ok: boolean; motivo: string | null }> {
  if (!remetente) return { ok: false, motivo: "Nenhum e-mail remetente definido para o aviso" };
  const { data: caixa } = await supabase.from("mail_accounts").select("user_id, email").ilike("email", remetente).limit(1).maybeSingle();
  if (!caixa?.user_id) return { ok: false, motivo: `A caixa ${remetente} não está conectada no e-mail do Nexus` };
  const { data: t } = await supabase.from("user_google_tokens").select("access_token, refresh_token, token_expires_at").eq("user_id", caixa.user_id).maybeSingle();
  if (!t) return { ok: false, motivo: `O Google da caixa ${remetente} não está conectado` };
  let token = String(t.access_token || "");
  if (!(t.token_expires_at && new Date(t.token_expires_at).getTime() > Date.now() + 60000)) {
    const id = Deno.env.get("GOOGLE_CLIENT_ID") || ""; const segredo = Deno.env.get("GOOGLE_CLIENT_SECRET") || "";
    if (!t.refresh_token || !id || !segredo) return { ok: false, motivo: `O acesso ao Gmail de ${remetente} venceu: reconecte o Google` };
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: id, client_secret: segredo, refresh_token: t.refresh_token, grant_type: "refresh_token" }),
    });
    if (!r.ok) return { ok: false, motivo: `Não consegui renovar o acesso ao Gmail de ${remetente}: reconecte o Google` };
    const novo = await r.json();
    token = String(novo.access_token || "");
    await supabase.from("user_google_tokens").update({ access_token: token, token_expires_at: new Date(Date.now() + (novo.expires_in || 3600) * 1000).toISOString() }).eq("user_id", caixa.user_id);
  }
  const lim = "nexus_" + crypto.randomUUID().replace(/-/g, "");
  const mime = [
    `From: =?UTF-8?B?${b64("UNV Holdings")}?= <${caixa.email}>`, `To: ${para}`, `Subject: =?UTF-8?B?${b64(assunto)}?=`, "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${lim}"`, "",
    `--${lim}`, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", emLinhas(b64(texto.replace(/\*([^*\n]+)\*/g, "$1"))),
    `--${lim}`, "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "", emLinhas(b64(htmlDoTexto(texto))),
    `--${lim}--`,
  ].join("\r\n");
  try {
    const r = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ raw: b64(mime).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") }),
    });
    if (r.ok) return { ok: true, motivo: null };
    const d = await r.json().catch(() => null);
    return { ok: false, motivo: `O Gmail recusou o envio (${r.status})${d?.error?.message ? ": " + String(d.error.message).slice(0, 120) : ""}` };
  } catch (e) {
    return { ok: false, motivo: `Sem resposta do Gmail: ${String((e as any)?.message || e).slice(0, 80)}` };
  }
}

function telefoneDe(emp: any): string | null {
  let f = soNumeros(emp?.phone);
  if (f.length === 10 || f.length === 11) f = `55${f}`;
  return /^55\d{10,11}$/.test(f) ? f : null;
}

// Envia pelo número do Financeiro. Nunca por instância pessoal.
async function enviarWhats(supabase: any, instancia: string, numero: string, texto: string): Promise<{ ok: boolean; motivo: string | null }> {
  const { data: inst } = await supabase.from("whatsapp_instances")
    .select("instance_name, api_url, api_key, provider_type, status, is_personal").eq("instance_name", instancia).maybeSingle();
  if (!inst) return { ok: false, motivo: `Número de WhatsApp "${instancia}" não existe` };
  if (inst.is_personal) return { ok: false, motivo: "Número pessoal não envia cobrança" };
  if (inst.status !== "connected") return { ok: false, motivo: `O WhatsApp ${instancia} está desconectado` };
  const bruto = String(inst.api_url || Deno.env.get("EVOLUTION_API_URL") || "");
  const chave = String(inst.api_key || Deno.env.get("EVOLUTION_API_KEY") || "");
  if (!bruto || !chave) return { ok: false, motivo: `O WhatsApp ${instancia} está sem endereço ou chave` };
  const base = bruto.replace(/\/manager\/?$/i, "").replace(/\/+$/g, "");
  let host = ""; try { host = new URL(base).hostname.toLowerCase(); } catch { /* segue */ }
  const v2 = inst.provider_type === "manager_v2" || host.endsWith(".stevo.chat");
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 12000);
  try {
    const r = await fetch(v2 ? `${base}/send/text` : `${base}/message/sendText/${inst.instance_name}`, {
      method: "POST",
      headers: v2 ? { "Content-Type": "application/json", apikey: chave }
        : { "Content-Type": "application/json", apikey: chave, Authorization: `Bearer ${chave}`, "x-api-key": chave },
      body: JSON.stringify({ number: numero, text: texto }),
      signal: ctrl.signal,
    });
    if (r.ok) return { ok: true, motivo: null };
    return { ok: false, motivo: `O WhatsApp recusou o envio (${r.status})` };
  } catch (e) {
    return { ok: false, motivo: `Sem resposta do WhatsApp: ${String((e as any)?.message || e).slice(0, 80)}` };
  } finally { clearTimeout(t); }
}

// "Sempre que falhar me avisa" (Fabrício): aviso curto no WhatsApp dele, sem dado do cliente além do nome.
async function alertarFalha(supabase: any, texto: string) {
  try {
    const { data: cfg } = await supabase.from("ai_usage_config").select("telefone").eq("id", true).maybeSingle();
    const r = await enviarWhats(supabase, "fabricionunnes", soNumeros(cfg?.telefone) || "5531989840003", texto);
    if (!r.ok) console.error("[negativacao-aviso] alerta não saiu:", r.motivo);
  } catch (e) { console.error("[negativacao-aviso] alerta", String(e)); }
}

async function configAvisos(supabase: any) {
  const { data: cfg } = await supabase.from("asaas_negativacao_config")
    .select("aviso_efetivada_ativo, aviso_efetivada_texto, aviso_efetivada_instancia, aviso_efetivada_desde, aviso_email_ativo, aviso_email_remetente").eq("id", true).maybeSingle();
  const { data: regra } = await supabase.from("billing_notification_rules")
    .select("id, name, is_active, days_offset, send_hour, send_minute, message_template, whatsapp_instance_name")
    .eq("somente_negativacao", true).order("created_at", { ascending: true }).limit(1).maybeSingle();
  return {
    ativo: cfg?.aviso_efetivada_ativo !== false,
    texto: String(cfg?.aviso_efetivada_texto || TEXTO_EFETIVADA),
    instancia: String(cfg?.aviso_efetivada_instancia || regra?.whatsapp_instance_name || ""),
    desde: cfg?.aviso_efetivada_desde || null,
    emailAtivo: cfg?.aviso_email_ativo !== false && !!cfg?.aviso_email_remetente,
    remetente: String(cfg?.aviso_email_remetente || ""),
    regra: regra || null,
  };
}

// Tudo o que o aviso precisa saber de uma negativação: cobrança e cliente no Asaas, parcela e empresa no Nexus.
async function dadosDoAviso(supabase: any, apiKey: string, d: any) {
  const p = d.payment ? await asaas(`/payments/${d.payment}`, apiKey) : null;
  const c = p?.customer ? await asaas(`/customers/${p.customer}`, apiKey) : null;
  let inv: any = null;
  if (d.payment) {
    inv = (await supabase.from("company_invoices").select("id, company_id, description, due_date, status, payment_link_url")
      .eq("pagarme_charge_id", d.payment).limit(1).maybeSingle()).data || null;
    if (!inv && p?.invoiceUrl) {
      inv = (await supabase.from("company_invoices").select("id, company_id, description, due_date, status, payment_link_url")
        .eq("payment_link_url", p.invoiceUrl).limit(1).maybeSingle()).data || null;
    }
  }
  let emp: any = null;
  if (inv?.company_id) emp = (await supabase.from("onboarding_companies").select("id, name, phone, email, status").eq("id", inv.company_id).maybeSingle()).data || null;
  const doc = soNumeros(c?.cpfCnpj);
  if (!emp && (doc.length === 11 || doc.length === 14)) {
    const { data: lista } = await supabase.from("onboarding_companies").select("id, name, phone, email, status").in("cnpj", [doc, comPontuacao(doc)]).limit(5);
    emp = ((lista || []) as any[]).find((e) => e.status === "active") || (lista || [])[0] || null;
  }
  return { p, c, inv, emp, doc, uf: String(c?.state || "").toUpperCase().slice(0, 2) || null };
}

function textoDoAviso(modelo: string, d: any, x: { p: any; c: any; inv: any; emp: any; doc: string }) {
  const troca: Record<string, string> = {
    nome_cliente: x.emp?.name || x.c?.name || "cliente",
    documento: comPontuacao(x.doc),
    tipo_documento: x.doc.length === 11 ? "CPF" : "CNPJ",
    valor: reais(d.value ?? x.p?.value),
    vencimento: diaBr(x.p?.originalDueDate || x.p?.dueDate || x.inv?.due_date),
    descricao: x.inv?.description || x.p?.description || "Parcela em aberto",
    link_pagamento: x.p?.invoiceUrl || x.inv?.payment_link_url || "",
  };
  return modelo.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (m, k) => (k in troca ? troca[k] : m)).replace(/\n{3,}/g, "\n\n").trim();
}

const cobrancaPaga = (x: { p: any; inv: any }) => PAGAS.includes(String(x.p?.status || "")) || x.inv?.status === "paid";

type Canal = { status: string; destino: string | null; motivo: string | null };

// Entrega um aviso pelos canais (WhatsApp e e-mail) e registra cada tentativa em asaas_negativacao_envios.
// Canal que já saiu para aquela negativação e aquele tipo não sai de novo.
async function entregar(supabase: any, cfg: any, d: any, x: any, tipo: "vai" | "foi", mensagem: string, origem: string, dry: boolean,
  opc: { canais?: string[]; deNovo?: boolean } = {}): Promise<{ whatsapp?: Canal; email?: Canal }> {
  const canais = opc.canais || ["whatsapp", "email"];
  const { data: ja } = await supabase.from("asaas_negativacao_envios").select("canal").eq("dunning_id", d.id).eq("tipo", tipo).eq("status", "enviado").limit(20);
  const feitos = new Set<string>(opc.deNovo ? [] : ((ja || []) as any[]).map((e) => e.canal));
  const registrar = async (canal: string, c: Canal) => {
    if (dry) return;
    const { error } = await supabase.from("asaas_negativacao_envios").insert({ dunning_id: d.id, tipo, canal, destino: c.destino, status: c.status, motivo: c.motivo, mensagem, origem });
    if (error) console.error("[negativacao-aviso] registrar", error.message);
  };
  const out: { whatsapp?: Canal; email?: Canal } = {};
  if (canais.includes("whatsapp")) {
    const fone = telefoneDe(x.emp);
    if (feitos.has("whatsapp")) out.whatsapp = { status: "ja_enviado", destino: fone, motivo: null };
    else if (!fone) {
      out.whatsapp = { status: "sem_destino", destino: null, motivo: x.emp ? "Empresa sem telefone válido no cadastro" : "Sem cadastro no Nexus para achar o telefone" };
      await registrar("whatsapp", out.whatsapp);
    } else if (!cfg.instancia) {
      out.whatsapp = { status: "falhou", destino: fone, motivo: "Nenhum número de WhatsApp definido para o aviso" };
      await registrar("whatsapp", out.whatsapp);
    } else if (dry) out.whatsapp = { status: "enviaria", destino: fone, motivo: null };
    else {
      const r = await enviarWhats(supabase, cfg.instancia, fone, mensagem);
      out.whatsapp = { status: r.ok ? "enviado" : "falhou", destino: fone, motivo: r.motivo };
      await registrar("whatsapp", out.whatsapp);
    }
  }
  if (canais.includes("email") && cfg.emailAtivo) {
    const para = emailDe(x);
    if (feitos.has("email")) out.email = { status: "ja_enviado", destino: para, motivo: null };
    else if (!para) {
      out.email = { status: "sem_destino", destino: null, motivo: "Sem e-mail no cadastro do Nexus nem no do Asaas" };
      await registrar("email", out.email);
    } else if (dry) out.email = { status: "enviaria", destino: para, motivo: null };
    else {
      const r = await enviarEmail(supabase, cfg.remetente, para, ASSUNTO[tipo], mensagem);
      out.email = { status: r.ok ? "enviado" : "falhou", destino: para, motivo: r.motivo };
      await registrar("email", out.email);
    }
  }
  return out;
}
const saiu = (c?: Canal) => !!c && ["enviado", "enviaria", "ja_enviado"].includes(c.status);

// Manda o aviso de que FOI negativado de UMA negativação e grava a situação dela. origem: "rotina" ou quem clicou.
async function mandarAviso(supabase: any, cfg: any, d: any, x: any, linha: any | null, origem: string, dry: boolean, pronta?: string) {
  const base = {
    dunning_id: d.id, payment_id: d.payment || null, invoice_id: x.inv?.id || null, company_id: x.emp?.id || null,
    documento: x.doc || null, uf: x.uf, origem, atualizado_em: new Date().toISOString(),
  };
  const gravar = async (extra: Record<string, unknown>) => {
    if (dry) return;
    const { error } = await supabase.from("asaas_negativacao_avisos").upsert({ ...base, ...extra }, { onConflict: "dunning_id" });
    if (error) console.error("[negativacao-aviso] gravar", error.message);
  };
  const nome = x.emp?.name || x.c?.name || "Cliente";
  const tentativas = (linha?.tentativas || 0) + 1;
  if (x.doc.length !== 11 && x.doc.length !== 14) {
    await gravar({ status: "falhou", motivo: "Cliente sem CPF ou CNPJ no Asaas", tentativas: 9 });
    return { ok: false, status: "falhou", motivo: "Cliente sem CPF ou CNPJ no Asaas", nome };
  }
  const mensagem = pronta || textoDoAviso(cfg.texto, d, x);
  const e = await entregar(supabase, cfg, d, x, "foi", mensagem, origem, dry);
  const w = e.whatsapp!;
  const status = w.status === "enviado" || w.status === "ja_enviado" ? "enviado" : w.status === "sem_destino" ? "sem_telefone" : w.status === "enviaria" ? "enviaria" : "falhou";
  await gravar({ status, motivo: w.motivo, mensagem, telefone: w.destino, tentativas, ...(w.status === "enviado" ? { enviado_em: new Date().toISOString() } : {}) });
  return { ok: saiu(w) || saiu(e.email), status, motivo: w.motivo, nome, mensagem, telefone: w.destino, instancia: cfg.instancia, email: e.email || null };
}

// Rotina de hora em hora. Na primeira vez só anota quem já estava negativado (essas não recebem aviso automático,
// porque não dá para saber o dia em que entraram). Daí em diante: anota cada negativação que entrou em
// "Em negativação" e manda o aviso na mesma passada (efetiva_em = o próprio dia). Fora do horário comercial,
// o envio fica para a primeira passada do dia seguinte.
async function avisosRotina(supabase: any, apiKey: string, dry: boolean) {
  const cfg = await configAvisos(supabase);
  const hoje = hojeBrasil();
  const noAsaas = await todasNegativacoes(apiKey);
  const { data: linhasBrutas, error } = await supabase.from("asaas_negativacao_avisos")
    .select("dunning_id, status, efetiva_em, tentativas, alertado_em, atualizado_em").limit(2000);
  if (error) throw new Error(`asaas_negativacao_avisos: ${error.message}`);
  const linhas = new Map<string, any>(((linhasBrutas || []) as any[]).map((l) => [l.dunning_id, l]));
  const resumo = { semeadas: 0, novas: 0, enviados: 0, falhas: 0, sem_telefone: 0, encerradas: 0, desligados: 0, aguardando: 0, emails: 0, emails_sem_destino: 0, emails_falhos: 0 };
  const detalhes: any[] = [];
  const emNeg = noAsaas.filter((d) => d.status === "PROCESSED");

  if (!cfg.desde) {
    const novas = emNeg.filter((d) => !linhas.has(d.id));
    resumo.semeadas = novas.length;
    if (!dry) {
      if (novas.length) {
        const { error: e1 } = await supabase.from("asaas_negativacao_avisos").upsert(
          novas.map((d) => ({ dunning_id: d.id, payment_id: d.payment || null, status: "anterior", origem: "rotina", motivo: "Já estava negativada quando o aviso automático começou" })),
          { onConflict: "dunning_id", ignoreDuplicates: true });
        if (e1) throw new Error(`semear: ${e1.message}`);
      }
      await supabase.from("asaas_negativacao_config").update({ aviso_efetivada_desde: new Date().toISOString() }).eq("id", true);
    }
    return { ok: true, simulacao: dry, primeira_vez: true, ...resumo };
  }

  // 1. negativação que acabou de entrar em "Em negativação"
  for (const d of emNeg) {
    if (linhas.has(d.id)) continue;
    let uf: string | null = null; let doc = ""; let inv: any = null; let emp: any = null;
    try { const x = await dadosDoAviso(supabase, apiKey, d); uf = x.uf; doc = x.doc; inv = x.inv; emp = x.emp; } catch (e) { console.error("[negativacao-aviso] dados", d.id, String(e)); }
    const efetiva = hoje;
    const nova = { dunning_id: d.id, payment_id: d.payment || null, invoice_id: inv?.id || null, company_id: emp?.id || null, documento: doc || null, uf,
      em_negativacao_em: hoje, efetiva_em: efetiva, status: "aguardando", origem: "rotina", tentativas: 0 };
    resumo.novas++;
    detalhes.push({ negativacao: d.id, empresa: emp?.name || null, passo: "entrou em negativação" });
    if (!dry) {
      const { error: e2 } = await supabase.from("asaas_negativacao_avisos").upsert(nova, { onConflict: "dunning_id", ignoreDuplicates: true });
      if (e2) console.error("[negativacao-aviso] nova", e2.message);
    }
    linhas.set(d.id, nova);
  }

  // 2. quem está esperando o dia, e o que falhou (tenta de novo até 3 vezes)
  const ignoradas = await chavesIgnoradas(supabase);
  const horaBoa = horaBrasil() >= 8 && horaBrasil() < 19;
  for (const l of linhas.values()) {
    const tentar = l.status === "aguardando" || (l.status === "falhou" && (l.tentativas || 0) < 3 && l.efetiva_em);
    if (!tentar) continue;
    const d = noAsaas.find((x) => x.id === l.dunning_id);
    const marcar = async (status: string, motivo: string) => {
      if (!dry) await supabase.from("asaas_negativacao_avisos").update({ status, motivo, atualizado_em: new Date().toISOString() }).eq("dunning_id", l.dunning_id);
    };
    if (!d || d.status !== "PROCESSED") {
      resumo.encerradas++;
      await marcar("encerrada", d ? `No Asaas: ${SITUACAO[d.status] || d.status}` : "A negativação não existe mais no Asaas");
      continue;
    }
    if (!l.efetiva_em || l.efetiva_em > hoje) { resumo.aguardando++; continue; }
    if (!horaBoa) { resumo.aguardando++; continue; }
    let x: any;
    try { x = await dadosDoAviso(supabase, apiKey, d); } catch (e) { console.error("[negativacao-aviso] dados", d.id, String(e)); resumo.aguardando++; continue; }
    if (cobrancaPaga(x)) { resumo.encerradas++; await marcar("encerrada", "A cobrança foi paga antes do aviso"); continue; }
    if (!cfg.ativo) { resumo.desligados++; await marcar("desligado", "O aviso automático estava desligado no dia"); continue; }
    if (ignoradas.has(x.inv?.id ? `p:${x.inv.id}` : `n:${d.id}`)) { resumo.desligados++; await marcar("desligado", "Linha ignorada no painel"); continue; }
    const r = await mandarAviso(supabase, cfg, d, x, l, "rotina", dry);
    detalhes.push({ negativacao: d.id, empresa: r.nome, passo: r.status, ...(r.motivo ? { motivo: r.motivo } : {}) });
    if (r.status === "enviado" || r.status === "enviaria") resumo.enviados++;
    else if (r.status === "sem_telefone") resumo.sem_telefone++;
    else resumo.falhas++;
    if (!dry && r.status !== "enviado" && !l.alertado_em) {
      await alertarFalha(supabase, `Nexus, negativação: o aviso de que foi negativado NÃO saiu no WhatsApp para ${r.nome}. Motivo: ${r.motivo}.${r.email?.status === "enviado" ? " O e-mail saiu." : ""} Dá para mandar pelo botão Avisar em Financeiro, Negativados.`);
      await supabase.from("asaas_negativacao_avisos").update({ alertado_em: new Date().toISOString() }).eq("dunning_id", l.dunning_id);
    }
  }

  // 3. e-mail de quem já recebeu (ou deveria ter recebido) o aviso de negativado só no WhatsApp. Uma tentativa por negativação.
  if (cfg.emailAtivo && horaBoa) {
    const { data: tentados } = await supabase.from("asaas_negativacao_envios").select("dunning_id").eq("tipo", "foi").eq("canal", "email").limit(5000);
    const comEmail = new Set<string>(((tentados || []) as any[]).map((e) => e.dunning_id));
    const { data: avisados } = await supabase.from("asaas_negativacao_avisos").select("dunning_id, mensagem").in("status", ["enviado", "falhou", "sem_telefone"]).limit(2000);
    for (const l of (avisados || []) as any[]) {
      if (comEmail.has(l.dunning_id) || !l.mensagem) continue;
      const d = noAsaas.find((n) => n.id === l.dunning_id);
      if (!d || d.status !== "PROCESSED") continue;
      let x: any;
      try { x = await dadosDoAviso(supabase, apiKey, d); } catch (e) { console.error("[negativacao-aviso] dados", d.id, String(e)); continue; }
      if (cobrancaPaga(x)) continue;
      const e = await entregar(supabase, cfg, d, x, "foi", l.mensagem, "rotina", dry, { canais: ["email"] });
      const c = e.email;
      if (saiu(c)) resumo.emails++; else if (c?.status === "sem_destino") resumo.emails_sem_destino++; else resumo.emails_falhos++;
      detalhes.push({ negativacao: d.id, empresa: x.emp?.name || x.c?.name || null, passo: `e-mail ${c?.status}`, ...(c?.motivo ? { motivo: c.motivo } : {}) });
    }
  }
  return { ok: true, simulacao: dry, ligado: cfg.ativo, numero: cfg.instancia || null, email: cfg.emailAtivo ? cfg.remetente : null, ...resumo, detalhes: detalhes.slice(0, 60) };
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
    // Os dois avisos ao cliente: véspera (régua) e negativação efetivada (daqui).
    if (body?.action === "mensagens") {
      const cfg = await configAvisos(supabase);
      return json({
        ok: true,
        vespera: cfg.regra ? { ativo: !!cfg.regra.is_active, texto: cfg.regra.message_template || "", dias: cfg.regra.days_offset, hora: cfg.regra.send_hour, numero: cfg.regra.whatsapp_instance_name || null } : null,
        efetivada: { ativo: cfg.ativo, texto: cfg.texto, numero: cfg.instancia || null, desde: cfg.desde },
        email: cfg.emailAtivo ? cfg.remetente : null,
      });
    }
    if (body?.action === "salvar_mensagens") {
      if (!String(quem).startsWith("staff:")) return json({ ok: false, error: "Só alguém do time altera os avisos" }, 403);
      const textoOk = (t: unknown) => typeof t === "string" && t.trim().length >= 20 && t.length <= 2000;
      const cfg = await configAvisos(supabase);
      const v = body.vespera || null;
      const e = body.efetivada || null;
      if (v) {
        if (!cfg.regra) return json({ ok: false, error: "A regra da véspera não existe na régua" }, 400);
        const mud: Record<string, unknown> = {};
        if (typeof v.ativo === "boolean") mud.is_active = v.ativo;
        if (v.texto !== undefined) {
          if (!textoOk(v.texto)) return json({ ok: false, error: "O texto precisa ter entre 20 e 2000 letras" }, 400);
          mud.message_template = v.texto.trim();
        }
        if (Object.keys(mud).length) {
          const { error } = await supabase.from("billing_notification_rules").update(mud).eq("id", cfg.regra.id);
          if (error) return json({ ok: false, error: error.message }, 500);
        }
      }
      if (e) {
        const mud: Record<string, unknown> = {};
        if (typeof e.ativo === "boolean") mud.aviso_efetivada_ativo = e.ativo;
        if (e.texto !== undefined) {
          if (!textoOk(e.texto)) return json({ ok: false, error: "O texto precisa ter entre 20 e 2000 letras" }, 400);
          if (!/\{\{\s*documento\s*\}\}/.test(e.texto)) return json({ ok: false, error: "O texto precisa ter {{documento}}, que é o CPF ou CNPJ negativado" }, 400);
          mud.aviso_efetivada_texto = e.texto.trim();
        }
        if (Object.keys(mud).length) {
          const { error } = await supabase.from("asaas_negativacao_config").update({ ...mud, atualizado_em: new Date().toISOString() }).eq("id", true);
          if (error) return json({ ok: false, error: error.message }, 500);
        }
      }
      console.log(`[asaas-negativacoes] salvar_mensagens por=${quem} vespera=${v ? Object.keys(v).join("+") : "-"} efetivada=${e ? Object.keys(e).join("+") : "-"}`);
      return json({ ok: true });
    }
    // Aviso mandado à mão para uma negativação: "foi negativado" se ela está "Em negativação", "vai ser
    // negativado" se o pedido ainda está pendente. dry_run devolve o texto e para onde vai.
    if (body?.action === "avisar_negativado") {
      if (!String(quem).startsWith("staff:")) return json({ ok: false, error: "Só alguém do time manda o aviso" }, 403);
      const id = String(body.id || "");
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return json({ ok: false, error: "id inválido" }, 400);
      const d = await asaas(`/paymentDunnings/${id}`, ASAAS_API_KEY);
      const tipo: "vai" | "foi" | null = d?.status === "PROCESSED" ? "foi" : ["PENDING", "AWAITING_APPROVAL"].includes(d?.status) ? "vai" : null;
      if (!tipo) return json({ ok: false, motivo: `Essa negativação está como "${SITUACAO[d?.status] || d?.status}" no Asaas: não há o que avisar` });
      const cfg = await configAvisos(supabase);
      const x = await dadosDoAviso(supabase, ASAAS_API_KEY, d);
      if (cobrancaPaga(x)) return json({ ok: false, motivo: "Essa cobrança já consta como paga" });
      if (x.doc.length !== 11 && x.doc.length !== 14) return json({ ok: false, motivo: "Cliente sem CPF ou CNPJ no Asaas" });
      const { data: ja } = await supabase.from("asaas_negativacao_envios").select("criado_em").eq("dunning_id", id).eq("tipo", tipo).eq("canal", "whatsapp").eq("status", "enviado")
        .order("criado_em", { ascending: false }).limit(1).maybeSingle();
      if (ja && body.de_novo !== true) return json({ ok: false, motivo: `Esse aviso já foi enviado em ${diaBr(new Date(Date.parse(ja.criado_em) - 3 * 3600000).toISOString())}` });
      const proprio = typeof body.mensagem === "string" ? body.mensagem.trim() : "";
      if (proprio && (proprio.length < 20 || proprio.length > 2000)) return json({ ok: false, motivo: "O texto precisa ter entre 20 e 2000 letras" });
      const mensagem = proprio || textoDoAviso(tipo === "foi" ? cfg.texto : TEXTO_PREVIO, d, x);
      const dry = body.dry_run === true;
      const nome = x.emp?.name || x.c?.name || "Cliente";
      let r: any;
      if (tipo === "foi") {
        const { data: linha } = await supabase.from("asaas_negativacao_avisos").select("dunning_id, status, tentativas").eq("dunning_id", id).maybeSingle();
        r = await mandarAviso(supabase, cfg, d, x, linha || null, quem!, dry, mensagem);
      } else {
        const e = await entregar(supabase, cfg, d, x, "vai", mensagem, quem!, dry);
        const w = e.whatsapp!;
        r = { ok: saiu(w) || saiu(e.email), status: w.status, motivo: w.motivo, nome, mensagem, telefone: w.destino, instancia: cfg.instancia, email: e.email || null };
      }
      if (!dry) console.log(`[asaas-negativacoes] avisar_negativado por=${quem} ${id} tipo=${tipo} whatsapp=${r.status} email=${r.email?.status || "-"}`);
      return json({ ...r, tipo, simulacao: dry, remetente: cfg.emailAtivo ? cfg.remetente : null });
    }
    if (body?.action === "avisos_rotina") {
      const r = await avisosRotina(supabase, ASAAS_API_KEY, body.dry_run === true);
      console.log(`[asaas-negativacoes] avisos_rotina por=${quem} ${JSON.stringify({ ...r, detalhes: undefined })}`);
      return json(r);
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
      // na mesma passada: aviso ao cliente de que a negativação passou a valer
      let avisos: any;
      try { avisos = await avisosRotina(supabase, ASAAS_API_KEY, body.dry_run === true); }
      catch (e) { avisos = { ok: false, error: String((e as any)?.message || e).slice(0, 240) }; console.error("[asaas-negativacoes] avisos", avisos.error); }
      console.log(`[asaas-negativacoes] avisos ${JSON.stringify({ ...avisos, detalhes: undefined })}`);
      return json({ ...r, avisos });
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

    // avisos ao cliente: o de negativado (por negativação) e o da véspera (por parcela, no registro da régua)
    const avisoDe = new Map<string, any>();
    for (const a of await emPedacos<any>(lista.map((d) => d.id), async (p) => (await supabase.from("asaas_negativacao_avisos")
      .select("dunning_id, status, motivo, em_negativacao_em, efetiva_em, enviado_em, origem").in("dunning_id", p)).data || [])) avisoDe.set(a.dunning_id, a);
    const enviosDe = new Map<string, any[]>();
    for (const e of await emPedacos<any>(lista.map((d) => d.id), async (p) => (await supabase.from("asaas_negativacao_envios")
      .select("dunning_id, tipo, canal, status, motivo, criado_em").in("dunning_id", p).order("criado_em", { ascending: true }).limit(1000)).data || [])) {
      // fica o último de cada tipo e canal; o que saiu não é trocado por uma falha posterior
      const lst = enviosDe.get(e.dunning_id) || [];
      const i = lst.findIndex((o) => o.tipo === e.tipo && o.canal === e.canal);
      const item = { tipo: e.tipo, canal: e.canal, status: e.status, motivo: e.motivo || null, em: e.criado_em };
      if (i < 0) lst.push(item); else if (lst[i].status !== "enviado" || e.status === "enviado") lst[i] = item;
      enviosDe.set(e.dunning_id, lst);
    }
    const vesperaDe = new Map<string, string>();
    const { data: regraVespera } = await supabase.from("billing_notification_rules").select("id").eq("somente_negativacao", true).limit(5);
    const idsRegra = ((regraVespera || []) as any[]).map((r) => r.id);
    const idsParcelaNeg = [...new Set([...parcelaDe.values()].map((i) => i.id))];
    if (idsRegra.length && idsParcelaNeg.length) {
      for (const l of await emPedacos<any>(idsParcelaNeg, async (p) => (await supabase.from("billing_notification_logs")
        .select("invoice_id, sent_at").in("rule_id", idsRegra).in("invoice_id", p).eq("status", "sent").order("sent_at", { ascending: true }).limit(1000)).data || [])) vesperaDe.set(l.invoice_id, l.sent_at);
    }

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
        aviso: avisoDe.has(d.id) ? { situacao: avisoDe.get(d.id).status, motivo: avisoDe.get(d.id).motivo || null, em_negativacao_em: avisoDe.get(d.id).em_negativacao_em || null,
          passa_a_valer_em: avisoDe.get(d.id).efetiva_em || null, enviado_em: avisoDe.get(d.id).enviado_em || null } : null,
        aviso_vespera_em: inv?.id ? vesperaDe.get(inv.id) || null : null,
        envios: enviosDe.get(d.id) || [],
      };
    });
    console.log(`[asaas-negativacoes] por=${quem} itens=${itens.length}`);
    return json({ ok: true, atualizado_em: new Date().toISOString(), total: itens.length, itens, atrasadas, bruto: quem === "service" && body.bruto === true ? lista.slice(0, 2) : undefined });
  } catch (err: any) {
    return json({ ok: false, error: String(err?.message || err).slice(0, 300) }, 500);
  }
});
