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
async function ativarNovas(supabase: any, apiKey: string, dry: boolean, limite: number) {
  const { data: cfg } = await supabase.from("asaas_negativacao_config").select("ativo, desde").eq("id", true).maybeSingle();
  if (!cfg?.ativo) return { ok: true, ligado: false };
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

  // 2. Parcelas novas em aberto que ainda não têm negativação
  const { data: novas } = await supabase.from("company_invoices")
    .select("id, company_id, description, due_date, pagarme_charge_id, payment_link_url")
    .gte("created_at", cfg.desde).in("status", ["pending", "overdue"]).order("created_at", { ascending: true }).limit(600);
  const candidatas = ((novas || []) as any[]).filter((i) => pagamentoDaParcela(i));
  const estado = new Map<string, any>();
  for (const e of await emPedacos<any>(candidatas.map((i) => i.id), async (p) => (await supabase.from("asaas_negativacao_auto")
    .select("invoice_id, status, tentativas, atualizado_em").in("invoice_id", p)).data || [])) estado.set(e.invoice_id, e);
  const fila = candidatas.filter((i) => {
    const e = estado.get(i.id);
    if (!e) return true;
    if (["ativada", "cancelada"].includes(e.status)) return false;
    // o que falhou é tentado de novo uma vez por dia, até 10 vezes (o cadastro pode ter sido completado)
    return (e.tentativas || 0) < 10 && Date.now() - new Date(e.atualizado_em).getTime() > 20 * 3600000;
  }).slice(0, limite);

  const empresas = new Map<string, any>();
  const idsEmp = [...new Set(fila.map((i) => i.company_id).filter(Boolean))] as string[];
  for (const e of await emPedacos<any>(idsEmp, async (p) => (await supabase.from("onboarding_companies")
    .select("id, name, cnpj, phone, owner_phone, address, address_number, address_neighborhood, address_zipcode").in("id", p)).data || [])) empresas.set(e.id, e);

  for (const inv of fila) {
    const pid = pagamentoDaParcela(inv)!;
    const tentativas = (estado.get(inv.id)?.tentativas || 0) + 1;
    const base = { invoice_id: inv.id, payment_id: pid, tentativas, origem: "rotina" };
    try {
      const jaLa = porPagamento.get(pid);
      if (jaLa && !["CANCELLED", "DENIED"].includes(jaLa.status)) {
        await gravar({ ...base, status: "ativada", dunning_id: jaLa.id, origem: "painel", motivo: null });
        continue;
      }
      const sim = await asaasPost(`/paymentDunnings/simulate?payment=${pid}`, apiKey);
      if (!sim.ok) {
        const fora = sim.status === 404;
        if (fora) resumo.nao_permitidas++; else resumo.erros++;
        const motivo = fora ? "Cobrança não encontrada nesta conta do Asaas" : `Simulação recusada (${sim.status}): ${erroAsaas(sim.d)}`;
        detalhes.push({ parcela: inv.id, resultado: fora ? "nao_permitida" : "erro", motivo });
        await gravar({ ...base, status: fora ? "nao_permitida" : "erro", motivo, ...(fora ? { tentativas: 10 } : {}) });
        continue;
      }
      const serasa = (sim.d?.typeSimulations || []).find((t: any) => t.type === "CREDIT_BUREAU");
      if (!serasa?.isAllowed) {
        resumo.nao_permitidas++;
        const motivo = String(serasa?.notAllowedReason || "O Asaas não permite negativar esta cobrança").slice(0, 240);
        detalhes.push({ parcela: inv.id, resultado: "nao_permitida", motivo });
        await gravar({ ...base, status: "nao_permitida", motivo });
        continue;
      }
      const p = await asaas(`/payments/${pid}`, apiKey);
      const c = p?.customer ? await asaas(`/customers/${p.customer}`, apiKey) : null;
      const emp = empresas.get(inv.company_id) || {};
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
      if (faltam.length) {
        resumo.sem_dados++;
        const motivo = `Falta no cadastro: ${faltam.join(", ")}`;
        detalhes.push({ parcela: inv.id, empresa: emp.name || null, resultado: "sem_dados", motivo });
        await gravar({ ...base, status: "sem_dados", motivo });
        continue;
      }
      if (dry) { resumo.ativadas++; detalhes.push({ parcela: inv.id, empresa: emp.name || null, resultado: "ativaria", vencimento: inv.due_date, taxa: serasa.feeValue ?? null }); continue; }
      const form = new FormData();
      form.append("payment", pid);
      form.append("type", "CREDIT_BUREAU");
      form.append("description", String(inv.description || "Parcela em aberto").slice(0, 200));
      for (const [k, v] of Object.entries(dados)) form.append(k, v);
      const cri = await asaasPost("/paymentDunnings", apiKey, form);
      if (!cri.ok) {
        resumo.erros++;
        const motivo = `Asaas recusou (${cri.status}): ${erroAsaas(cri.d)}`;
        detalhes.push({ parcela: inv.id, empresa: emp.name || null, resultado: "erro", motivo });
        await gravar({ ...base, status: "erro", motivo });
        continue;
      }
      resumo.ativadas++;
      detalhes.push({ parcela: inv.id, empresa: emp.name || null, resultado: "ativada", vencimento: inv.due_date });
      await gravar({ ...base, status: "ativada", dunning_id: cri.d?.id || null, motivo: null });
    } catch (e) {
      resumo.erros++;
      const motivo = String((e as any)?.message || e).slice(0, 240);
      detalhes.push({ parcela: inv.id, resultado: "erro", motivo });
      await gravar({ ...base, status: "erro", motivo });
    }
  }
  return { ok: true, ligado: true, simulacao: dry, desde: cfg.desde, na_fila: fila.length, ...resumo, detalhes: detalhes.slice(0, 60) };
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
      };
    });
    console.log(`[asaas-negativacoes] por=${quem} itens=${itens.length}`);
    return json({ ok: true, atualizado_em: new Date().toISOString(), total: itens.length, itens, bruto: quem === "service" && body.bruto === true ? lista.slice(0, 2) : undefined });
  } catch (err: any) {
    return json({ ok: false, error: String(err?.message || err).slice(0, 300) }, 500);
  }
});
