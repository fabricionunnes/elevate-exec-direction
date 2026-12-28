// alude-contas-pagar (28/12/2026): cobranças de aluguel da Alude -> contas a pagar do Nexus.
//
// Pedido do Fabrício: "consegue buscar estes valores e lançar no sistema automaticamente?" e
// "esse valor tem que atualizar diariamente de acordo com o juro cobrado".
//
// Como funciona:
// 1. Lê no servidor de WhatsApp só as mensagens da conversa configurada em alude_regras.
// 2. Cada mensagem traz um botão "Pagar agora". O link leva à cobrança na Alude (contrato + cobrança).
// 3. Consulta o resumo público da cobrança: valor do dia (com multa e juros), vencimento e situação.
// 4. Mantém UM lançamento do contas a pagar por contrato e mês de referência:
//    total = o que já foi pago + o que está em aberto hoje. Cobrança cancelada não conta.
//    Lançamento já baixado (paid) no Nexus não é alterado. A baixa continua sendo da conciliação.
//
// Chamada pela rotina agendada com o cabeçalho x-rotina-token (segredo ALUDE_ROTINA_TOKEN no Vault).
// Corpo opcional: { "dry_run": true } devolve o que faria, sem gravar nada.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-rotina-token",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

const ALUDE_API = "https://back.alude.com.br/v2/agent/rental/contracts_rental";
const RE_LINK = /^https:\/\/app\.alude\.com\.br\/external\/rental\/([0-9a-f-]{36})\/billing\/([0-9a-f-]{36})/i;
const DIAS_MENSAGENS = 45;

type Regra = {
  id: string; nome: string; instance_name: string; remote_jid: string; contract_id: string;
  supplier_name: string; descricao_busca: string; descricao_nova: string;
  category_id: string | null; cost_center_id: string | null; cost_type: string | null; vigente_desde: string;
};
type Cobranca = {
  billing_id: string; contract_id: string; regra_id: string; mensagem_em: string | null;
  reference_month: string | null; due_date: string | null; status: string | null;
  valor_original: number | null; valor_atual: number | null; valor_pago: number | null; pago_em: string | null;
  final: boolean; payable_id: string | null; consultado_em?: string | null;
};

const reais = (centavos: unknown) => Math.round(Number(centavos) || 0) / 100;
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBr = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

async function resolverLink(url: string): Promise<string> {
  if (RE_LINK.test(url)) return url;
  let host = "";
  try { host = new URL(url).host; } catch { return ""; }
  if (host !== "w.meta.me") return "";
  const r = await fetch(url, { redirect: "manual", headers: { "User-Agent": "Mozilla/5.0" } });
  await r.body?.cancel();
  return r.headers.get("location") ?? "";
}

async function mensagensDaConversa(sb: any, instanceName: string, jid: string) {
  const { data: inst } = await sb.from("whatsapp_instances").select("api_url, api_key")
    .eq("instance_name", instanceName).maybeSingle();
  if (!inst?.api_url || !inst?.api_key) throw new Error(`instância ${instanceName} sem servidor configurado`);
  const desde = new Date(Date.now() - DIAS_MENSAGENS * 86400000).toISOString();
  const r = await fetch(`${String(inst.api_url).replace(/\/+$/, "")}/chat/findMessages/${instanceName}`, {
    method: "POST",
    headers: { apikey: inst.api_key, "Content-Type": "application/json" },
    body: JSON.stringify({ where: { key: { remoteJid: jid }, messageTimestamp: { gte: desde } }, page: 1, offset: 200 }),
  });
  if (!r.ok) throw new Error(`servidor de WhatsApp respondeu ${r.status}`);
  const d = await r.json();
  const recs: any[] = d?.messages?.records ?? [];
  const links: { url: string; em: string }[] = [];
  for (const m of recs) {
    if (m?.key?.fromMe) continue;
    const t = m?.message?.templateMessage?.hydratedFourRowTemplate ?? m?.message?.templateMessage?.hydratedTemplate;
    for (const b of t?.hydratedButtons ?? []) {
      const url = b?.urlButton?.url;
      if (typeof url === "string" && url) {
        links.push({ url, em: new Date(Number(m.messageTimestamp) * 1000).toISOString() });
      }
    }
  }
  return links;
}

async function resumo(contrato: string, cobranca: string) {
  const r = await fetch(`${ALUDE_API}/${contrato}/billings/${cobranca}/summary`, {
    headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0" },
  });
  if (r.status === 404) { await r.body?.cancel(); return { sumiu: true }; }
  if (!r.ok) throw new Error(`Alude respondeu ${r.status} na cobrança ${cobranca.slice(0, 8)}`);
  const x = (await r.json())?.result ?? {};
  const itens: any[] = x.discriminations ?? [];
  const status = String(x.invoice?.status ?? x.derived_status ?? "");
  return {
    sumiu: false,
    status,
    reference_month: x.reference_month ? String(x.reference_month).slice(0, 10) : null,
    due_date: x.due_date ? String(x.due_date).slice(0, 10) : null,
    valor_original: reais(itens.reduce((s, i) => s + (Number(i.value) || 0), 0)),
    valor_atual: x.current_payment_value != null ? reais(x.current_payment_value) : null,
    valor_pago: status === "paid" ? reais(itens.reduce((s, i) => s + (Number(i.paid_value) || 0), 0)) : null,
    pago_em: x.invoice?.paid_at ?? null,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const esperado = String((await sb.rpc("alude_segredo", { p_nome: "ALUDE_ROTINA_TOKEN" })).data ?? "");
  if (!esperado || req.headers.get("x-rotina-token") !== esperado) return json({ error: "Não autorizado" }, 401);

  let corpo: any = {};
  try { corpo = await req.json(); } catch { /* sem corpo */ }
  const dryRun = corpo?.dry_run === true;
  const hoje = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10); // dia em Brasília
  const acoes: any[] = [];
  const erros: string[] = [];

  const { data: regras, error: eRegras } = await sb.from("alude_regras").select("*").eq("ativo", true);
  if (eRegras) return json({ error: "Não consegui ler as regras" }, 500);
  if (!regras?.length) return json({ ok: true, regras: 0 });
  const porContrato = new Map<string, Regra>((regras as Regra[]).map((r) => [r.contract_id, r]));

  const { data: salvas } = await sb.from("alude_cobrancas").select("*");
  const cobrancas = new Map<string, Cobranca>(((salvas ?? []) as Cobranca[]).map((c) => [c.billing_id, c]));

  // 1 e 2. Mensagens -> cobranças novas.
  const conversas = new Map<string, { instance_name: string; remote_jid: string }>();
  for (const r of regras as Regra[]) conversas.set(`${r.instance_name}|${r.remote_jid}`, r);
  for (const c of conversas.values()) {
    try {
      const links = await mensagensDaConversa(sb, c.instance_name, c.remote_jid);
      const vistos = new Set<string>();
      for (const l of links) {
        if (vistos.has(l.url)) continue;
        vistos.add(l.url);
        const m = RE_LINK.exec(await resolverLink(l.url));
        if (!m) continue;
        const [, contrato, cobranca] = m;
        const regra = porContrato.get(contrato);
        if (!regra) continue;
        const atual = cobrancas.get(cobranca);
        if (!atual) {
          cobrancas.set(cobranca, {
            billing_id: cobranca, contract_id: contrato, regra_id: regra.id, mensagem_em: l.em,
            reference_month: null, due_date: null, status: null, valor_original: null, valor_atual: null,
            valor_pago: null, pago_em: null, final: false, payable_id: null,
          });
        }
      }
    } catch (e) {
      erros.push(`mensagens: ${(e as Error).message}`);
    }
  }

  // 3. Situação de cada cobrança ainda aberta.
  for (const c of cobrancas.values()) {
    if (c.final) continue;
    try {
      const s = await resumo(c.contract_id, c.billing_id);
      if (s.sumiu) { c.status = c.status ?? "inexistente"; c.final = true; }
      else {
        c.status = s.status ?? null; c.reference_month = s.reference_month ?? null; c.due_date = s.due_date ?? null;
        c.valor_original = s.valor_original ?? null; c.valor_atual = s.valor_atual ?? null;
        c.valor_pago = s.valor_pago ?? null; c.pago_em = s.pago_em ?? null;
        c.final = c.status === "paid" || c.status === "canceled";
      }
      c.consultado_em = new Date().toISOString();
    } catch (e) {
      erros.push((e as Error).message);
    }
  }

  // 4. Um lançamento por contrato e mês de referência.
  const grupos = new Map<string, Cobranca[]>();
  for (const c of cobrancas.values()) {
    if (!c.reference_month || !c.due_date) continue;
    const k = `${c.regra_id}|${c.reference_month}`;
    grupos.set(k, [...(grupos.get(k) ?? []), c]);
  }
  for (const lista of grupos.values()) {
    const regra = (regras as Regra[]).find((r) => r.id === lista[0].regra_id);
    if (!regra) continue;
    const primeiroVenc = lista.map((c) => c.due_date!).sort()[0];
    if (primeiroVenc < regra.vigente_desde) continue;
    const validas = lista.filter((c) => c.status !== "canceled" && c.status !== "inexistente");
    if (!validas.length) continue;
    const abertas = validas.filter((c) => c.status !== "paid");
    const pagas = validas.filter((c) => c.status === "paid");
    const pago = pagas.reduce((s, c) => s + (c.valor_pago ?? c.valor_original ?? 0), 0);
    const emAberto = abertas.reduce((s, c) => s + (c.valor_atual ?? c.valor_original ?? 0), 0);
    const total = Math.round((pago + emAberto) * 100) / 100;
    const original = Math.round(validas.reduce((s, c) => s + (c.valor_original ?? 0), 0) * 100) / 100;
    const venc = (abertas.length ? abertas : pagas).map((c) => c.due_date!).sort().slice(-1)[0];
    if (!(total > 0)) continue;

    const situacao = !abertas.length ? "paga na Alude" : (venc < hoje ? "em atraso" : "em dia");
    const encargos = Math.round((total - original) * 100) / 100;
    const nota = `Alude: ${situacao}, conferido em ${dataBr(hoje)}. Valor da cobrança ${brl(original)}` +
      (encargos > 0 ? `, multa e juros ${brl(encargos)}.` : ".");

    let payableId = lista.find((c) => c.payable_id)?.payable_id ?? null;
    let payable: any = null;
    if (payableId) {
      payable = (await sb.from("financial_payables").select("id, amount, due_date, status, notes").eq("id", payableId).maybeSingle()).data;
      if (!payable) payableId = null;
    }
    if (!payable) {
      const ini = `${primeiroVenc.slice(0, 7)}-01`;
      const d = new Date(`${ini}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1);
      const fim = d.toISOString().slice(0, 10);
      payable = (await sb.from("financial_payables").select("id, amount, due_date, status, notes")
        .eq("supplier_name", regra.supplier_name).ilike("description", regra.descricao_busca)
        .gte("due_date", ini).lt("due_date", fim).order("created_at").limit(1).maybeSingle()).data;
      payableId = payable?.id ?? null;
    }

    const acao: any = { regra: regra.nome, referencia: lista[0].reference_month, total, vencimento: venc, situacao };
    if (!payable) {
      acao.acao = "criar";
      if (!dryRun) {
        const { data: novo, error } = await sb.from("financial_payables").insert({
          supplier_name: regra.supplier_name,
          description: `${regra.descricao_nova} (${primeiroVenc.slice(5, 7)}/${primeiroVenc.slice(0, 4)})`,
          amount: total, due_date: venc, status: "pending",
          category_id: regra.category_id, cost_center_id: regra.cost_center_id, cost_type: regra.cost_type,
          reference_month: primeiroVenc.slice(0, 7), is_recurring: false, notes: nota,
        }).select("id").single();
        if (error) { erros.push(`criar lançamento: ${error.message}`); continue; }
        payableId = novo.id;
      }
    } else if (payable.status === "paid") {
      acao.acao = "já baixado no Nexus, não alterei";
    } else {
      const mudou = Number(payable.amount) !== total || payable.due_date !== venc;
      acao.acao = mudou ? "atualizar" : "sem mudança";
      acao.antes = { valor: Number(payable.amount), vencimento: payable.due_date };
      if (!dryRun && mudou) {
        const outras = String(payable.notes ?? "").split("\n").filter((l) => l.trim() && !l.startsWith("Alude:"));
        const { error } = await sb.from("financial_payables")
          .update({ amount: total, due_date: venc, notes: [...outras, nota].join("\n") }).eq("id", payable.id);
        if (error) { erros.push(`atualizar lançamento: ${error.message}`); continue; }
      }
    }
    for (const c of lista) c.payable_id = payableId;
    acoes.push(acao);
  }

  if (!dryRun && cobrancas.size) {
    const linhas = [...cobrancas.values()].map((c) => ({
      billing_id: c.billing_id, contract_id: c.contract_id, regra_id: c.regra_id, mensagem_em: c.mensagem_em,
      reference_month: c.reference_month, due_date: c.due_date, status: c.status, valor_original: c.valor_original,
      valor_atual: c.valor_atual, valor_pago: c.valor_pago, pago_em: c.pago_em, final: c.final,
      payable_id: c.payable_id, consultado_em: c.consultado_em ?? null,
    }));
    const { error } = await sb.from("alude_cobrancas").upsert(linhas, { onConflict: "billing_id" });
    if (error) erros.push(`gravar cobranças: ${error.message}`);
  }

  if (erros.length) console.error("alude-contas-pagar", erros.join(" | "));
  return json({ ok: erros.length === 0, dry_run: dryRun, cobrancas: cobrancas.size, acoes, erros });
});
