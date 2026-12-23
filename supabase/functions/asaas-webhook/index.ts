import { createClient } from "@supabase/supabase-js";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

function mapAsaasStatus(paymentStatus: string): string {
  switch (paymentStatus) {
    case "CONFIRMED":
    case "RECEIVED":
    case "RECEIVED_IN_CASH":
    // 23/12/2026: cobrança negativada no Serasa e paga por lá chega como DUNNING_RECEIVED. Sem isto a parcela
    // nunca recebia baixa (a situação desconhecida batia na regra de status da tabela e era descartada).
    case "DUNNING_RECEIVED":
      return "paid";
    case "PENDING":
    case "AWAITING_RISK_ANALYSIS":
      return "pending";
    case "OVERDUE":
    // negativação pedida: a cobrança continua em aberto e vencida
    case "DUNNING_REQUESTED":
      return "overdue";
    case "REFUNDED":
    case "REFUND_REQUESTED":
    case "CHARGEBACK_REQUESTED":
    case "CHARGEBACK_DISPUTE":
      return "refunded";
    case "CANCELLED":
    case "DELETED":
      return "cancelled";
    default:
      return paymentStatus?.toLowerCase() || "unknown";
  }
}

// UNV IA Academy: a lógica da assinatura (liberar, renovar, bloquear) mora na ia-academy-checkout.
async function forwardIaAcademy(body: unknown) {
  try {
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/ia-academy-checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` },
      body: JSON.stringify({ ...(body as Record<string, unknown>), action: "asaas_event" }),
    });
    console.log(`[Asaas Webhook] IA Academy encaminhado: ${r.status} ${(await r.text()).slice(0, 200)}`);
  } catch (e) {
    console.error("[Asaas Webhook] IA Academy erro ao encaminhar:", e);
  }
}

// UNV Start: a lógica da assinatura (liberar, renovar, bloquear) mora na unv-start-checkout.
async function forwardUnvStart(body: unknown) {
  try {
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/unv-start-checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` },
      body: JSON.stringify({ ...(body as Record<string, unknown>), action: "asaas_event" }),
    });
    console.log(`[Asaas Webhook] UNV Start encaminhado: ${r.status} ${(await r.text()).slice(0, 200)}`);
  } catch (e) {
    console.error("[Asaas Webhook] UNV Start erro ao encaminhar:", e);
  }
}

// === Origem do evento (13/11/2026) ===
// O Asaas manda o token do webhook no cabeçalho asaas-access-token. As chamadas internas (asaas-sync
// reenviando pagamento) vêm com a chave de serviço. Qualquer outra origem é desconhecida.
// Configuração: ASAAS_WEBHOOK_TOKEN (um ou mais tokens separados por vírgula, pra trocar sem derrubar)
// e ASAAS_WEBHOOK_AUTH_MODE ("exigir" bloqueia com 401; qualquer outro valor só registra e segue).
// Os dois moram em tenant_integration_secrets (provider "asaas_webhook"), porque o projeto bateu no
// limite de 100 segredos do Supabase em 16/11/2026; se existirem como segredo de ambiente, valem também.
// Sem token configurado nunca bloqueia. O que não confere fica em asaas_webhook_origem_log.
let cfgOrigem: { tokens: string[]; modo: string; lidoEm: number } | null = null;
async function configDaOrigem(): Promise<{ tokens: string[]; modo: string }> {
  if (cfgOrigem && Date.now() - cfgOrigem.lidoEm < 60000) return cfgOrigem;
  let tokensTxt = Deno.env.get("ASAAS_WEBHOOK_TOKEN") || "";
  let modo = Deno.env.get("ASAAS_WEBHOOK_AUTH_MODE") || "";
  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data } = await sb.from("tenant_integration_secrets").select("secret_name, secret_value").eq("provider", "asaas_webhook");
    for (const r of data || []) {
      if (r.secret_name === "ASAAS_WEBHOOK_TOKEN") tokensTxt = [tokensTxt, r.secret_value].filter(Boolean).join(",");
      if (r.secret_name === "ASAAS_WEBHOOK_AUTH_MODE" && !modo) modo = String(r.secret_value || "");
    }
  } catch (e) { console.error("[Asaas Webhook][origem] falha ao ler a configuração", e); }
  cfgOrigem = {
    tokens: tokensTxt.split(",").map((t) => t.trim()).filter((t) => t.length >= 32),
    modo: modo.trim().toLowerCase(), lidoEm: Date.now(),
  };
  return cfgOrigem;
}
function iguaisSeguro(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a), eb = new TextEncoder().encode(b);
  let dif = ea.length ^ eb.length;
  const n = Math.max(ea.length, eb.length);
  for (let i = 0; i < n; i++) dif |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return dif === 0;
}
// Impressão curta do token recebido (8 hex do SHA-256): dá pra saber se o Asaas já manda token e
// se as contas mandam tokens diferentes, sem nunca gravar o token.
async function impressaoDe(v: string): Promise<string | null> {
  if (!v) return null;
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v));
  return Array.from(new Uint8Array(h)).slice(0, 4).map((b) => b.toString(16).padStart(2, "0")).join("");
}
type OrigemEvento = {
  ok: boolean; origem: "interna" | "asaas" | "desconhecida"; motivo: string; modo: "observar" | "exigir";
  temCabecalho: boolean; impressao: string | null; ip: string | null; ua: string | null;
};
async function conferirOrigem(req: Request): Promise<OrigemEvento> {
  const serviceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const cfg = await configDaOrigem();
  const esperados = cfg.tokens;
  const modo = esperados.length && cfg.modo === "exigir" ? "exigir" : "observar";
  const recebido = (req.headers.get("asaas-access-token") || "").trim();
  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  const apikey = (req.headers.get("apikey") || "").trim();
  const base = {
    modo, temCabecalho: !!recebido, impressao: await impressaoDe(recebido),
    ip: (req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || (req.headers.get("x-forwarded-for") || "").split(",")[0] || "").trim().slice(0, 60) || null,
    ua: (req.headers.get("user-agent") || "").slice(0, 200) || null,
  } as const;
  if (serviceRole && ((bearer && iguaisSeguro(bearer, serviceRole)) || (apikey && iguaisSeguro(apikey, serviceRole)))) {
    return { ...base, ok: true, origem: "interna", motivo: "chave de serviço" };
  }
  if (recebido && esperados.some((t) => iguaisSeguro(recebido, t))) {
    return { ...base, ok: true, origem: "asaas", motivo: "token confere" };
  }
  const motivo = !esperados.length
    ? (recebido ? "veio token, mas o Nexus não tem token configurado" : "sem token, e o Nexus não tem token configurado")
    : (recebido ? "token diferente do configurado" : "sem token");
  return { ...base, ok: false, origem: "desconhecida", motivo };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Tolerate empty / non-JSON bodies (Asaas validation pings, GET checks, etc.)
    const rawBody = await req.text();
    if (!rawBody || !rawBody.trim()) {
      console.log("[Asaas Webhook] Empty body received (likely a validation ping). Responding 200 OK.");
      return new Response(JSON.stringify({ received: true, ping: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let body: any;
    try {
      body = JSON.parse(rawBody);
    } catch (parseErr) {
      console.error("[Asaas Webhook] Invalid JSON body:", rawBody.substring(0, 300));
      return new Response(JSON.stringify({ received: true, error: "invalid_json" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Confere de onde veio antes de processar qualquer coisa (ver conferirOrigem lá em cima)
    const origemEv = await conferirOrigem(req);
    if (origemEv.ok) {
      console.log(`[Asaas Webhook][origem] ok origem=${origemEv.origem} modo=${origemEv.modo}`);
    } else {
      const bloquear = origemEv.modo === "exigir";
      console.warn(`[Asaas Webhook][origem] NAO CONFERIDA modo=${origemEv.modo} bloqueado=${bloquear} motivo="${origemEv.motivo}" evento=${String(body?.event || "").slice(0, 80)} pagamento=${String(body?.payment?.id || "").slice(0, 60)} ip=${origemEv.ip} ua="${origemEv.ua}" cabecalho=${origemEv.temCabecalho} impressao=${origemEv.impressao}`);
      try {
        const sbOrigem = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
        await sbOrigem.from("asaas_webhook_origem_log").insert({
          evento: String(body?.event || "").slice(0, 80) || null,
          payment_id: String(body?.payment?.id || "").slice(0, 60) || null,
          motivo: origemEv.motivo, modo: origemEv.modo, bloqueado: bloquear,
          tem_cabecalho: origemEv.temCabecalho, impressao: origemEv.impressao, ip: origemEv.ip, user_agent: origemEv.ua,
        });
      } catch (e) { console.error("[Asaas Webhook][origem] falha ao registrar", e); }
      if (bloquear) {
        return new Response(JSON.stringify({ received: false, error: "unauthorized" }), {
          status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    console.log("[Asaas Webhook] Received:", JSON.stringify(body).substring(0, 800));

    const event = body.event;
    const payment = body.payment;

    // === Transferência / pague contas concluída: guarda o link do comprovante
    // oficial pro lote das 17h anexar no grupo do BPO ===
    const transferLike = body.transfer || body.bill || null;
    if (event && transferLike && /^(TRANSFER|BILL_PAYMENT)_/.test(String(event))) {
      try {
        if (/_DONE$|_PAID$|_SUCCESS/.test(String(event)) || transferLike.status === "DONE") {
          const supabaseSvc = createClient(
            Deno.env.get("SUPABASE_URL")!,
            Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
          );
          const vc = Math.round(Math.abs(Number(transferLike.value || 0)) * 100);
          const dt = String(transferLike.effectiveDate || transferLike.transferDate || transferLike.scheduleDate || transferLike.paymentDate || "").slice(0, 10) || null;
          await supabaseSvc.from("asaas_transfer_receipts").upsert({
            transfer_id: String(transferLike.id),
            value_cents: vc,
            transfer_date: dt,
            receipt_url: transferLike.transactionReceiptUrl || null,
            raw: transferLike,
          }, { onConflict: "transfer_id" });
          console.log(`[Asaas Webhook] Comprovante de transferência guardado: ${transferLike.id} R$${vc / 100} ${dt} url=${!!transferLike.transactionReceiptUrl}`);
        }
      } catch (e) { console.error("[Asaas Webhook] transfer receipt error", e); }
      return new Response(JSON.stringify({ received: true, transfer_event: event }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // === Pix Automático: tentativa de débito de uma parcela recusada (13/11/2026) ===
    // Fabrício: "se o pix for feito pela manhã, a tarde já tem que ser avisado que não descontou".
    // Aqui só grava; quem avisa o cliente é a régua (billing-notifications), que roda toda hora,
    // respeita o horário comercial e manda um aviso por parcela por dia.
    if (event && String(event).startsWith("PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_")) {
      const pi = body.paymentInstruction || body.instruction || {};
      const authId = pi?.authorization?.id || pi?.authorizationId || (typeof pi?.authorization === "string" ? pi.authorization : null) || body.authorization?.id || null;
      const payId = pi?.paymentId || pi?.payment?.id || (typeof pi?.payment === "string" ? pi.payment : null) || null;
      let registrada = false;
      try {
        const sbPi = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
        const { data: pa } = authId
          ? await sbPi.from("asaas_pix_automatico").select("id, recurring_charge_id, company_id").eq("id", String(authId)).maybeSingle()
          : { data: null };
        if (pa) {
          await sbPi.from("asaas_pix_automatico").update({ ultimo_evento: String(event), atualizado_em: new Date().toISOString() }).eq("id", pa.id);
          if (String(event).endsWith("_REFUSED")) {
            const venc = /^\d{4}-\d{2}-\d{2}/.test(String(pi?.dueDate || "")) ? String(pi.dueDate).slice(0, 10) : null;
            const { error: insErr } = await sbPi.from("pix_automatico_recusas").upsert({
              id: String(pi?.id || body.id || crypto.randomUUID()),
              authorization_id: String(pa.id), payment_id: payId ? String(payId) : null, due_date: venc,
              recurring_charge_id: pa.recurring_charge_id, company_id: pa.company_id,
              evento: String(event), payload: body,
            }, { onConflict: "id", ignoreDuplicates: true });
            if (insErr) console.error("[Asaas Webhook] pix automatico recusa", insErr.message);
            registrada = !insErr;
          }
          console.log(`[Asaas Webhook] Pix Automático ${pa.id}: ${event} instrução=${pi?.id} venc=${pi?.dueDate} status=${pi?.status}`);
          return new Response(JSON.stringify({ received: true, nexus_pix_auto: true, recusa_registrada: registrada }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      } catch (e) { console.error("[Asaas Webhook] pix automatico instrução", e); }
    }

    // === UNV Start — autorização do Pix Automático (vem sem objeto payment) ===
    if (event && String(event).startsWith("PIX_AUTOMATIC_") && body.authorization?.id) {
      const sbAuth = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      const { data: mAuth } = await sbAuth.from("unv_start_members").select("id").eq("pix_auto_authorization_id", body.authorization.id).maybeSingle();
      if (mAuth) await forwardUnvStart(body);
      // Pix Automático das recorrências do Nexus (empresa e lead do CRM, 09/11/2026)
      let nexusPixAuto = false;
      try {
        const a = body.authorization;
        const { data: pa } = await sbAuth.from("asaas_pix_automatico").select("id, recurring_charge_id, subscription_id").eq("id", String(a.id)).maybeSingle();
        if (pa) {
          nexusPixAuto = true;
          const sub = a.subscriptionId || a.subscription || null;
          await sbAuth.from("asaas_pix_automatico").update({
            status: a.status || pa.status, ultimo_evento: String(event), atualizado_em: new Date().toISOString(),
            ...(sub && !pa.subscription_id ? { subscription_id: String(sub) } : {}),
            // identificador do QR da 1ª parcela: é por ele que o pagamento feito como Pix comum é reconhecido
            ...(a.immediateQrCode?.conciliationIdentifier ? { qr_conciliacao: String(a.immediateQrCode.conciliationIdentifier) } : {}),
          }).eq("id", pa.id);
          if (sub && pa.recurring_charge_id) {
            await sbAuth.from("company_recurring_charges").update({ pagarme_plan_id: String(sub) }).eq("id", pa.recurring_charge_id).is("pagarme_plan_id", null);
          }
          console.log(`[Asaas Webhook] Pix Automático ${pa.id}: ${event} status=${a.status}`);
        }
      } catch (e) { console.error("[Asaas Webhook] pix automatico autorização", e); }
      return new Response(JSON.stringify({ received: true, unv_start_pix_auto: !!mAuth, nexus_pix_auto: nexusPixAuto }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!event || !payment) {
      console.log("[Asaas Webhook] Missing event or payment, ignoring");
      return new Response(JSON.stringify({ received: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const paymentId = payment.id;
    const paymentStatus = payment.status;
    const newStatus = mapAsaasStatus(paymentStatus);
    let subscriptionId = payment.subscription;
    const dueDate = payment.dueDate;
    const paymentValue = payment.value;
    const paymentNetValue = payment.netValue;
    const paymentDiscount = payment.discount?.value || 0; // discount amount from Asaas
    const paymentValueCents = Math.round((paymentValue || 0) * 100);

    console.log(`[Asaas Webhook] Event: ${event}, Payment: ${paymentId}, Status: ${paymentStatus} -> ${newStatus}, Subscription: ${subscriptionId}, DueDate: ${dueDate}, Value: ${paymentValue}, Discount: ${paymentDiscount}`);

    // === Pix Automático pago como Pix comum (16/11/2026, caso Trilobit) ===
    // O banco do cliente pagou o QR da 1ª parcela sem autorizar a recorrência: o Asaas mandou o pagamento
    // como "Pix recebido", sem pixAutomaticAuthorizationId, só com pixQrCodeId (o identificador do QR).
    // Sem isso o pagamento não casava com parcela nenhuma e ficava sem baixa. Aqui o pagamento é ligado
    // à autorização pelo identificador, e daí pra frente segue o mesmo caminho do Pix Automático.
    if (!payment.pixAutomaticAuthorizationId && payment.pixQrCodeId) {
      try {
        const { data: porQr } = await supabase.from("asaas_pix_automatico").select("id").eq("qr_conciliacao", String(payment.pixQrCodeId)).limit(1);
        if (porQr?.[0]?.id) {
          payment.pixAutomaticAuthorizationId = porQr[0].id;
          console.log(`[Asaas Webhook] Pagamento ${paymentId} reconhecido pelo QR do Pix Automático ${porQr[0].id} (pago como Pix comum)`);
        }
      } catch (e) { console.error("[Asaas Webhook] pix automatico por QR", e); }
    }

    // === Pagamento gerado no CRM (lead) — marca pago + credita banco Asaas (já com taxa) ===
    try {
      const ASAAS_BANK = "6e9a3135-5826-4633-adf1-a63ef5b70e96"; // financial_banks: Asaas ATIVO (o 9f9de213… era um "Asaas" antigo e inativo — o dinheiro sumia do saldo, corrigido em 21/09/2026)
      const ASAAS_BANK_SOCIAL = "b5050c0f-b990-4d32-b0d1-4ac5f878ea11"; // financial_banks: Asaas UNV Social (links gerados com provider "asaas_social", 04/11/2026)
      let { data: lp } = await supabase.from("crm_lead_payments")
        .select("id, receivable_id, status, description, url, recurring, provider, lead_id, due_day, lead:crm_leads(name)").in("provider", ["asaas", "asaas_social"]).eq("provider_ref", String(paymentId)).limit(1).maybeSingle();
      // Pix Automático do lead (09/11/2026): o pagamento vem com a autorização, guardada no provider_ref
      let lpPelaAutorizacao = false;
      if (!lp && payment.pixAutomaticAuthorizationId) {
        const r2 = await supabase.from("crm_lead_payments")
          .select("id, receivable_id, status, description, url, recurring, provider, lead_id, due_day, lead:crm_leads(name)").in("provider", ["asaas", "asaas_social"]).eq("provider_ref", String(payment.pixAutomaticAuthorizationId)).limit(1).maybeSingle();
        lp = r2.data;
        lpPelaAutorizacao = !!lp;
      }
      if (lp && newStatus === "paid" && lp.status !== "paid") {
        const social = (lp as any).provider === "asaas_social";
        const bancoDoLink = social ? ASAAS_BANK_SOCIAL : ASAAS_BANK;
        const today = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
        const netCents = Math.round((paymentNetValue || paymentValue || 0) * 100);
        const feeCents = Math.max(0, Math.round((paymentValue || 0) * 100) - netCents);
        await supabase.from("crm_lead_payments").update({ status: "paid", paid_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", lp.id);
        if (lp.receivable_id) {
          await supabase.from("financial_receivables").update({
            status: "paid", paid_date: today, paid_amount: netCents / 100, fee_amount: feeCents / 100, asaas_payment_id: String(paymentId), updated_at: new Date().toISOString(),
          }).eq("id", lp.receivable_id);
        } else {
          // Link/assinatura não gera recebível ao ser criado — o lançamento
          // nasce aqui, já pago, quando o dinheiro de fato entra.
          const { data: rec } = await supabase.from("financial_receivables").insert({
            description: lp.description || `Pagamento — ${(lp as any).lead?.name || "lead CRM"}`,
            amount: (paymentValue || 0), due_date: dueDate || today,
            status: "paid", paid_date: today, paid_amount: netCents / 100, fee_amount: feeCents / 100,
            payment_method: "PIX", payment_link: lp.url || null, is_recurring: !!lp.recurring,
            asaas_payment_id: String(paymentId),
            notes: `CRM · lead ${(lp as any).lead?.name || ""}`.trim(),
          }).select("id").single();
          if (rec?.id) await supabase.from("crm_lead_payments").update({ receivable_id: rec.id }).eq("id", lp.id);
        }
        await supabase.from("financial_bank_transactions").insert({
          bank_id: bancoDoLink, type: "credit", amount_cents: netCents, fee_cents: feeCents,
          description: `Pagamento PIX (${social ? "Asaas UNV Social" : "Asaas"}) — pagamento ${lp.id}`, reference_type: "crm_lead_payment", reference_id: lp.id,
        });
      }
      // Débito mensal do Pix Automático de quem continua lead (18/11/2026). Do 2º mês em diante o pagamento
      // chega com a mesma autorização e outro id, e o lançamento do lead já está pago: antes não ficava
      // registrado em lugar nenhum. Cada débito vira um pagamento do lead + conta a receber paga + crédito no
      // banco. Se a autorização já está numa recorrência de empresa, quem dá a baixa é a parcela, não aqui.
      else if (lp && lpPelaAutorizacao && newStatus === "paid" && lp.status === "paid") {
        const { data: pa } = await supabase.from("asaas_pix_automatico")
          .select("id, recurring_charge_id, primeiro_pagamento_id").eq("id", String(payment.pixAutomaticAuthorizationId)).maybeSingle();
        const { data: jaConta } = await supabase.from("financial_receivables").select("id").eq("asaas_payment_id", String(paymentId)).limit(1);
        const { data: jaFatura } = await supabase.from("company_invoices").select("id").eq("pagarme_charge_id", String(paymentId)).limit(1);
        const primeiro = !pa?.primeiro_pagamento_id || String(pa.primeiro_pagamento_id) === String(paymentId);
        if (pa && !pa.recurring_charge_id && !primeiro && !jaConta?.length && !jaFatura?.length) {
          const social = (lp as any).provider === "asaas_social";
          const today = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
          const netCents = Math.round((paymentNetValue || paymentValue || 0) * 100);
          const feeCents = Math.max(0, Math.round((paymentValue || 0) * 100) - netCents);
          const mes = String(dueDate || today).slice(0, 7).split("-").reverse().join("/");
          const descricao = `${lp.description || "Mensalidade"} (${mes})`;
          const { data: rec } = await supabase.from("financial_receivables").insert({
            description: descricao, amount: (paymentValue || 0), due_date: dueDate || today,
            status: "paid", paid_date: today, paid_amount: netCents / 100, fee_amount: feeCents / 100,
            payment_method: "PIX", payment_link: lp.url || null, is_recurring: true,
            asaas_payment_id: String(paymentId),
            notes: `CRM · lead ${(lp as any).lead?.name || ""} · débito mensal do Pix Automático`.trim(),
          }).select("id").single();
          const { data: novo } = await supabase.from("crm_lead_payments").insert({
            lead_id: (lp as any).lead_id, amount_cents: Math.round((paymentValue || 0) * 100), description: descricao,
            provider: (lp as any).provider, billing_type: "PIX_AUTOMATICO", recurring: true, due_day: (lp as any).due_day || null,
            provider_ref: String(paymentId), url: lp.url || "", status: "paid", paid_at: new Date().toISOString(),
            receivable_id: rec?.id || null,
          }).select("id").single();
          await supabase.from("financial_bank_transactions").insert({
            bank_id: social ? ASAAS_BANK_SOCIAL : ASAAS_BANK, type: "credit", amount_cents: netCents, fee_cents: feeCents,
            description: `Pagamento PIX (${social ? "Asaas UNV Social" : "Asaas"}) — pagamento ${novo?.id || lp.id}`, reference_type: "crm_lead_payment", reference_id: novo?.id || lp.id,
          });
        }
      }
    } catch (e) { console.error("[Asaas Webhook] lead payment handling error", e); }

    // === Pix Automático das recorrências de empresa (09/11/2026) ===
    // O 1º pagamento (QR Code da autorização) vem sem assinatura: liga ele à 1ª parcela em aberto da
    // recorrência (pagarme_charge_id) e segue pelo casamento direto da Strategy 2a. Os débitos seguintes
    // vêm com a assinatura que o Asaas criou e casam por pagarme_plan_id + dueDate, como as demais.
    if (payment.pixAutomaticAuthorizationId) {
      try {
        const { data: pa } = await supabase.from("asaas_pix_automatico")
          .select("id, origem, recurring_charge_id, subscription_id, pago_em").eq("id", String(payment.pixAutomaticAuthorizationId)).maybeSingle();
        if (pa) {
          const patch: Record<string, unknown> = { atualizado_em: new Date().toISOString(), ultimo_evento: String(event) };
          if (subscriptionId && !pa.subscription_id) {
            patch.subscription_id = String(subscriptionId);
            if (pa.recurring_charge_id) await supabase.from("company_recurring_charges").update({ pagarme_plan_id: String(subscriptionId) }).eq("id", pa.recurring_charge_id).is("pagarme_plan_id", null);
          }
          if (newStatus === "paid" && !pa.pago_em) { patch.pago_em = new Date().toISOString(); patch.primeiro_pagamento_id = String(paymentId); }
          await supabase.from("asaas_pix_automatico").update(patch).eq("id", pa.id);
          if (pa.origem === "empresa" && pa.recurring_charge_id && !subscriptionId) {
            const { data: jaLigada } = await supabase.from("company_invoices").select("id").eq("pagarme_charge_id", String(paymentId)).limit(1);
            if (!jaLigada?.length) {
              const { data: primeira } = await supabase.from("company_invoices").select("id")
                .eq("recurring_charge_id", pa.recurring_charge_id).is("pagarme_charge_id", null)
                .not("status", "in", '("paid","partial","cancelled")').order("installment_number", { ascending: true }).limit(1);
              if (primeira?.length) await supabase.from("company_invoices").update({ pagarme_charge_id: String(paymentId) }).eq("id", primeira[0].id);
            }
            subscriptionId = pa.subscription_id || `pixauto:${pa.id}`; // libera a Strategy 2a (casa por pagarme_charge_id)
          }
        }
      } catch (e) { console.error("[Asaas Webhook] pix automatico pagamento", e); }
    }

    // === UNV Start — assinatura (1ª cobrança, renovação, atraso, estorno) ===
    // Casa por externalReference, pela assinatura ou pela autorização do Pix Automático.
    {
      const ref = String(payment.externalReference || "");
      let isUnvStart = ref.startsWith("unv-start:");
      if (!isUnvStart && (subscriptionId || payment.pixAutomaticAuthorizationId)) {
        const ors = [
          subscriptionId ? `asaas_subscription_id.eq.${subscriptionId}` : null,
          payment.pixAutomaticAuthorizationId ? `pix_auto_authorization_id.eq.${payment.pixAutomaticAuthorizationId}` : null,
        ].filter(Boolean).join(",");
        const { data: mSub } = await supabase.from("unv_start_members").select("id").or(ors).limit(1).maybeSingle();
        isUnvStart = !!mSub;
      }
      if (isUnvStart) {
        await forwardUnvStart(body);
        return new Response(JSON.stringify({ received: true, unv_start: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // === UNV IA Academy — assinatura (1ª cobrança, renovação, atraso, estorno) ===
    // Casa por externalReference "ia-academy:<id>" ou pela assinatura Asaas.
    {
      const ref = String(payment.externalReference || "");
      let isIaAcademy = ref.startsWith("ia-academy:");
      if (!isIaAcademy && subscriptionId) {
        const { data: iaSub } = await supabase.from("ia_academy_subscriptions").select("id").eq("asaas_subscription_id", subscriptionId).limit(1).maybeSingle();
        isIaAcademy = !!iaSub;
      }
      if (isIaAcademy) {
        await forwardIaAcademy(body);
        return new Response(JSON.stringify({ received: true, ia_academy: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // === Recarga da carteira do discador — tratamento isolado (early return) ===
    const extRef: string | undefined = payment.externalReference;
    if (extRef && extRef.startsWith("dialer_recharge:")) {
      const rechargeId = extRef.split(":")[1];
      if (newStatus === "paid" && rechargeId) {
        const { data: rc } = await supabase.from("dialer_recharges").select("id, tenant_id, amount, status").eq("id", rechargeId).maybeSingle();
        if (rc && rc.status !== "paid") {
          await supabase.rpc("dialer_credit_wallet", {
            p_tenant: rc.tenant_id, p_amount: Number(rc.amount), p_operation: "recharge",
            p_desc: `Recarga via Asaas (${paymentId})`, p_ref: null,
          });
          await supabase.from("dialer_recharges").update({ status: "paid", paid_at: new Date().toISOString(), asaas_payment_id: paymentId }).eq("id", rechargeId);
          console.log(`[Asaas Webhook] Recarga discador creditada: ${rechargeId} tenant ${rc.tenant_id} R$${rc.amount}`);
        }
      }
      return new Response(JSON.stringify({ received: true, dialer_recharge: rechargeId }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // === Ativação de cliente do discador (assinatura) ===
    if (extRef && extRef.startsWith("dialer_activation:")) {
      const tId = extRef.split(":")[1];
      if (newStatus === "paid" && tId) {
        // libera o cliente
        await supabase.from("whitelabel_tenants").update({ status: "active" }).eq("id", tId);
        // baixa a conta a receber
        await supabase.from("financial_receivables").update({
          status: "paid", paid_date: new Date().toISOString().slice(0, 10), paid_amount: paymentValue, asaas_payment_id: paymentId,
        }).eq("asaas_payment_id", paymentId).neq("status", "paid");
        console.log(`[Asaas Webhook] Discador ativado + baixa: tenant ${tId}`);
      } else if (newStatus === "overdue" && tId) {
        // corte automático no dia seguinte ao vencimento (Asaas envia OVERDUE)
        await supabase.from("whitelabel_tenants").update({ status: "suspended" }).eq("id", tId);
        await supabase.from("financial_receivables").update({ status: "overdue" }).eq("asaas_payment_id", paymentId).neq("status", "paid");
        console.log(`[Asaas Webhook] Discador suspenso por atraso: tenant ${tId}`);
      }
      return new Response(JSON.stringify({ received: true, dialer_activation: tId }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // === Cobrança por usuário ativo do discador ===
    if (extRef && extRef.startsWith("dialer_billing:")) {
      const billingId = extRef.split(":")[1];
      if (newStatus === "paid" && billingId) {
        await supabase.from("dialer_billing").update({ status: "paid", paid_at: new Date().toISOString(), asaas_payment_id: paymentId }).eq("id", billingId).neq("status", "paid");
      }
      return new Response(JSON.stringify({ received: true, dialer_billing: billingId }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Idempotency: if payment is already confirmed and bank was credited, skip
    if (newStatus === "paid") {
      // Check 1: invoice matched by stored Asaas payment id.
      // The payment id is unique and must win even if Asaas dueDate was shifted after the invoice was generated.
      const idempotencyQuery = supabase
        .from("company_invoices")
        .select("id")
        .eq("pagarme_charge_id", paymentId)
        .eq("status", "paid");
      const { data: alreadyPaid } = await idempotencyQuery.limit(1);

      if (alreadyPaid?.length) {
        const invoiceId = alreadyPaid[0].id;
        const { data: existingBankTx } = await supabase
          .from("financial_bank_transactions")
          .select("id")
          .eq("reference_id", invoiceId)
          .eq("reference_type", "invoice")
          .eq("type", "credit")
          .limit(1);

        if (existingBankTx?.length) {
          console.log(`[Asaas Webhook] Payment ${paymentId} already processed for invoice ${invoiceId}, skipping duplicate`);
          return new Response(JSON.stringify({ received: true, matched: true, deduplicated: true }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }

      // Check 2: if subscription+dueDate matches an invoice that is already paid or partial (manual payment)
      if (subscriptionId && dueDate) {
        const { data: manuallyPaidCharges } = await supabase
          .from("company_recurring_charges")
          .select("id")
          .eq("pagarme_plan_id", subscriptionId);

        if (manuallyPaidCharges?.length) {
          const { data: manuallyPaidInv } = await supabase
            .from("company_invoices")
            .select("id, status, paid_at")
            .eq("recurring_charge_id", manuallyPaidCharges[0].id)
            .eq("due_date", dueDate)
            .in("status", ["paid", "partial"])
            .not("paid_at", "is", null)
            .limit(1);

          if (manuallyPaidInv?.length) {
            console.log(`[Asaas Webhook] Invoice ${manuallyPaidInv[0].id} already has manual payment (status: ${manuallyPaidInv[0].status}), skipping webhook processing`);
            return new Response(JSON.stringify({ received: true, matched: true, manual_payment: true }), {
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
          }
        }
      }
    }

    // Strategy 1: Try matching via pagarme_charge_id (checkout-originated payments)
    let matched = false;
    const { data: orderMatches, error: orderErr } = await supabase
      .from("pagarme_orders")
      .update({
        status: newStatus,
        webhook_received_at: new Date().toISOString(),
        webhook_event: event,
      })
      .eq("pagarme_charge_id", paymentId)
      .select("payment_link_id, amount_cents");

    if (!orderErr && orderMatches?.length) {
      matched = true;
      console.log(`[Asaas Webhook] Matched ${orderMatches.length} orders by charge_id`);
      if (newStatus === "paid") {
        await markInvoicesPaid(supabase, orderMatches, paymentValueCents);
      }
    }

    // Strategy 2: Match via subscription -> recurring_charge -> invoice by dueDate
    if (!matched && subscriptionId && dueDate) {
      console.log(`[Asaas Webhook] Trying subscription match: ${subscriptionId}, dueDate: ${dueDate}`);

      // Strategy 2a: First check if any invoice already has this payment ID stored.
      // Do NOT filter by dueDate here: Asaas can shift due dates after creation, while payment.id remains unique.
      const directMatchQuery = supabase
        .from("company_invoices")
        .select("id, payment_link_id, amount_cents, installment_number, total_installments, recurring_charge_id, status, description, company_id")
        .eq("pagarme_charge_id", paymentId);
      const { data: directMatch } = await directMatchQuery.limit(1);

      if (directMatch?.length) {
        const invoice = directMatch[0];
        console.log(`[Asaas Webhook] Direct match by pagarme_charge_id: invoice ${invoice.id} (status: ${invoice.status})`);

        if (newStatus === "paid" && (invoice.status === "paid" || invoice.status === "partial")) {
          console.log(`[Asaas Webhook] Invoice ${invoice.id} already has payment (status: ${invoice.status}), skipping`);
          matched = true;
        } else if (newStatus === "paid" && invoice.status !== "paid") {
          // Detect discount: if Asaas paid value < invoice amount, there's a discount
          const discountCents = paymentValueCents > 0 && paymentValueCents < invoice.amount_cents
            ? invoice.amount_cents - paymentValueCents
            : 0;
          const actualPaidCents = paymentValueCents > 0 ? paymentValueCents : invoice.amount_cents;

          await supabase
            .from("company_invoices")
            .update({
              status: "paid",
              paid_at: new Date().toISOString(),
              paid_amount_cents: actualPaidCents,
              discount_cents: discountCents,
              payment_fee_cents: 0,
            })
            .eq("id", invoice.id);
          matched = true;
          if (discountCents > 0) {
            console.log(`[Asaas Webhook] Invoice ${invoice.id} marked as paid with discount: ${discountCents} cents (direct match)`);
          } else {
            console.log(`[Asaas Webhook] Invoice ${invoice.id} marked as paid (direct match)`);
          }

          // Credit Asaas bank account with actual paid amount (minus fee)
          await creditAsaasBank(supabase, actualPaidCents, `Fatura ${invoice.id}${discountCents > 0 ? ` (desconto R$${(discountCents/100).toFixed(2)})` : ''}`, invoice.id, invoice.recurring_charge_id);
          // Auto-baixa: mark matching financial_receivable as paid
          reconcileReceivable(supabase, invoice.id, null, actualPaidCents, invoice.description || '', dueDate, paymentId).catch((e: any) => console.error("[Asaas Webhook] reconcileReceivable error:", e));

          // Notify payment confirmed (WhatsApp + internal notifications)
          supabase.functions.invoke("notify-payment-confirmed", {
            body: { invoice_id: invoice.id },
          }).catch((e: any) => console.error("[Asaas Webhook] WhatsApp notify error:", e));

          if (invoice.installment_number === invoice.total_installments && invoice.recurring_charge_id) {
            const skip = await hasEquivalentPendingElsewhere(supabase, invoice.company_id, invoice.amount_cents, invoice.recurring_charge_id);
            if (skip) {
              console.log(`[Asaas Webhook] Skipping auto-renew for ${invoice.recurring_charge_id}: equivalent pending invoice already exists for company ${invoice.company_id}`);
            } else {
              await supabase.functions.invoke("generate-invoices", {
                body: { action: "auto_renew", recurring_charge_id: invoice.recurring_charge_id },
              });
            }
          }
        } else if (invoice.status === "paid" || invoice.status === "partial") {
          // Never overwrite a manually-paid invoice with overdue/pending from Asaas
          console.log(`[Asaas Webhook] Invoice ${invoice.id} already paid/partial locally; ignoring webhook status ${newStatus}`);
          matched = true;
        } else if (newStatus === "pending") {
          // Revert scenario
          const due = new Date(dueDate + "T12:00:00");
          const revertStatus = due < new Date() ? "overdue" : "pending";
          await supabase
            .from("company_invoices")
            .update({
              status: revertStatus,
              paid_at: null,
              paid_amount_cents: null,
              pagarme_charge_id: null,
            })
            .eq("id", invoice.id);
          matched = true;
          console.log(`[Asaas Webhook] Invoice ${invoice.id} reverted to ${revertStatus} (direct match)`);
        } else {
          await supabase
            .from("company_invoices")
            .update({ status: newStatus })
            .eq("id", invoice.id);
          matched = true;
        }
      }

      // Strategy 2b: Match via subscription -> recurring_charge -> invoice by dueDate
      if (!matched) {
        const { data: charges } = await supabase
          .from("company_recurring_charges")
          .select("id")
          .eq("pagarme_plan_id", subscriptionId);

        if (charges?.length) {
          const recurringChargeId = charges[0].id;
          console.log(`[Asaas Webhook] Found recurring_charge: ${recurringChargeId}`);

          // Find matching invoice by recurring_charge_id + due_date
          // Skip invoices that are already paid, partial (manual payment), or cancelled
          const { data: invoices, error: invErr } = await supabase
            .from("company_invoices")
            .select("id, payment_link_id, amount_cents, installment_number, total_installments, recurring_charge_id, status, paid_at, description, company_id")
            .eq("recurring_charge_id", recurringChargeId)
            .eq("due_date", dueDate)
            .not("status", "in", '("paid","partial","cancelled")');

          if (!invErr && invoices?.length) {
            const invoice = invoices[0];
            console.log(`[Asaas Webhook] Matched invoice ${invoice.id} (installment ${invoice.installment_number}/${invoice.total_installments})`);

            if (newStatus === "paid") {
              // Detect discount: if Asaas paid value < invoice amount, there's a discount
              const discountCents = paymentValueCents > 0 && paymentValueCents < invoice.amount_cents
                ? invoice.amount_cents - paymentValueCents
                : 0;
              const actualPaidCents = paymentValueCents > 0 ? paymentValueCents : invoice.amount_cents;

              const { error: updateErr } = await supabase
                .from("company_invoices")
                .update({
                  status: "paid",
                  paid_at: new Date().toISOString(),
                  paid_amount_cents: actualPaidCents,
                  discount_cents: discountCents,
                  pagarme_charge_id: paymentId,
                  payment_fee_cents: 0,
                })
                .eq("id", invoice.id);

              if (updateErr) {
                console.error("[Asaas Webhook] Invoice update error:", updateErr);
              } else {
                if (discountCents > 0) {
                  console.log(`[Asaas Webhook] Invoice ${invoice.id} marked as paid with discount: ${discountCents} cents`);
                } else {
                  console.log(`[Asaas Webhook] Invoice ${invoice.id} marked as paid`);
                }
                matched = true;

                // Credit Asaas bank account with actual paid amount (minus fee)
                await creditAsaasBank(supabase, actualPaidCents, `Fatura ${invoice.id} (parcela ${invoice.installment_number}/${invoice.total_installments})${discountCents > 0 ? ` desconto R$${(discountCents/100).toFixed(2)}` : ''}`, invoice.id, invoice.recurring_charge_id);
                // Auto-baixa: mark matching financial_receivable as paid
                reconcileReceivable(supabase, invoice.id, null, actualPaidCents, invoice.description || '', dueDate, paymentId).catch((e: any) => console.error("[Asaas Webhook] reconcileReceivable error:", e));

                supabase.functions.invoke("notify-payment-confirmed", {
                  body: { invoice_id: invoice.id },
                }).catch((e: any) => console.error("[Asaas Webhook] WhatsApp notify error:", e));

                if (invoice.installment_number === invoice.total_installments) {
                  const skip = await hasEquivalentPendingElsewhere(supabase, invoice.company_id, invoice.amount_cents, recurringChargeId);
                  if (skip) {
                    console.log(`[Asaas Webhook] Skipping auto-renew for ${recurringChargeId}: equivalent pending invoice already exists for company ${invoice.company_id}`);
                  } else {
                    console.log(`[Asaas Webhook] Last installment paid, triggering auto-renew`);
                    await supabase.functions.invoke("generate-invoices", {
                      body: { action: "auto_renew", recurring_charge_id: recurringChargeId },
                    });
                  }
                }
              }
            } else {
              await supabase
                .from("company_invoices")
                .update({
                  status: newStatus,
                  pagarme_charge_id: paymentId,
                })
                .eq("id", invoice.id);
              matched = true;
            }
          }
        }
      }
    }

    // Strategy 3: Match by Asaas invoiceUrl against company_invoices.payment_link_url.
    // Catches standalone payments (no subscription field) that were created by asaas-sync
    // for recurring charges.
    if (!matched && payment.invoiceUrl) {
      const { data: urlMatches } = await supabase
        .from("company_invoices")
        .select("id, payment_link_id, amount_cents, installment_number, total_installments, recurring_charge_id, status, description, company_id")
        .eq("payment_link_url", payment.invoiceUrl)
        .limit(1);

      if (urlMatches?.length) {
        const invoice = urlMatches[0];
        console.log(`[Asaas Webhook] Matched invoice ${invoice.id} by invoiceUrl (status: ${invoice.status})`);

        if (newStatus === "paid" && (invoice.status === "paid" || invoice.status === "partial")) {
          console.log(`[Asaas Webhook] Invoice ${invoice.id} already has payment, skipping`);
          matched = true;
        } else if (newStatus === "paid") {
          const discountCents = paymentValueCents > 0 && paymentValueCents < invoice.amount_cents
            ? invoice.amount_cents - paymentValueCents
            : 0;
          const interestCents = paymentValueCents > invoice.amount_cents
            ? paymentValueCents - invoice.amount_cents
            : 0;
          const actualPaidCents = paymentValueCents > 0 ? paymentValueCents : invoice.amount_cents;

          const updatePayload: any = {
            status: "paid",
            paid_at: new Date().toISOString(),
            paid_amount_cents: actualPaidCents,
            discount_cents: discountCents,
            pagarme_charge_id: paymentId,
            payment_fee_cents: 0,
          };
          if (interestCents > 0) updatePayload.interest_cents = interestCents;

          await supabase
            .from("company_invoices")
            .update(updatePayload)
            .eq("id", invoice.id);
          matched = true;
          console.log(`[Asaas Webhook] Invoice ${invoice.id} marked paid via invoiceUrl${discountCents > 0 ? ` (discount ${discountCents} cents)` : ''}${interestCents > 0 ? ` (interest ${interestCents} cents)` : ''}`);

          await creditAsaasBank(supabase, actualPaidCents, `Fatura ${invoice.id}${invoice.installment_number ? ` (parcela ${invoice.installment_number}/${invoice.total_installments})` : ''}${discountCents > 0 ? ` desconto R$${(discountCents/100).toFixed(2)}` : ''}${interestCents > 0 ? ` juros R$${(interestCents/100).toFixed(2)}` : ''}`, invoice.id, invoice.recurring_charge_id);
          reconcileReceivable(supabase, invoice.id, null, actualPaidCents, invoice.description || '', dueDate, paymentId).catch((e: any) => console.error("[Asaas Webhook] reconcileReceivable error:", e));

          supabase.functions.invoke("notify-payment-confirmed", {
            body: { invoice_id: invoice.id },
          }).catch((e: any) => console.error("[Asaas Webhook] WhatsApp notify error:", e));

          if (invoice.installment_number === invoice.total_installments && invoice.recurring_charge_id) {
            const skip = await hasEquivalentPendingElsewhere(supabase, invoice.company_id, invoice.amount_cents, invoice.recurring_charge_id);
            if (!skip) {
              await supabase.functions.invoke("generate-invoices", {
                body: { action: "auto_renew", recurring_charge_id: invoice.recurring_charge_id },
              });
            }
          }
        } else if (newStatus === "pending") {
          // Evento "pendente" só reabre a fatura se ela foi paga por ESTE pagamento do
          // Asaas. Fatura baixada manualmente (ou por outro pagamento) não é reaberta:
          // evento antigo reenviado pela fila do Asaas desfazia baixa manual (30/09/2026).
          const { data: atual } = await supabase
            .from("company_invoices")
            .select("status, pagarme_charge_id")
            .eq("id", invoice.id)
            .maybeSingle();
          const jaPaga = atual?.status === "paid" || atual?.status === "partial";
          if (jaPaga && atual?.pagarme_charge_id !== paymentId) {
            console.log(`[Asaas Webhook] Invoice ${invoice.id} já paga por outro caminho; ignorando evento pendente de ${paymentId}`);
            matched = true;
          } else {
          const due = new Date(dueDate + "T12:00:00");
          const revertStatus = due < new Date() ? "overdue" : "pending";
          await supabase
            .from("company_invoices")
            .update({ status: revertStatus, paid_at: null, paid_amount_cents: null, pagarme_charge_id: null })
            .eq("id", invoice.id);
          matched = true;
          }
        } else if (invoice.status === "paid" || invoice.status === "partial") {
          // NUNCA sobrescrever uma fatura já paga com overdue/pending vindo do Asaas.
          // Senão o cliente aparece como inadimplente e a régua cobra algo já pago.
          console.log(`[Asaas Webhook] Invoice ${invoice.id} já paga localmente; ignorando status ${newStatus} (invoiceUrl match)`);
          matched = true;
        } else {
          await supabase.from("company_invoices").update({ status: newStatus }).eq("id", invoice.id);
          matched = true;
        }
      }
    }

    // Pagamento que já está numa parcela paga (ex.: Pix Automático do lead levado pra empresa pelo gatilho do
    // banco no meio deste mesmo evento): não cai na baixa por valor e data, que poderia pegar conta de outro cliente.
    if (!matched && newStatus === "paid") {
      const { data: jaNaParcela } = await supabase.from("company_invoices").select("id")
        .eq("pagarme_charge_id", String(paymentId)).in("status", ["paid", "partial"]).limit(1);
      if (jaNaParcela?.length) matched = true;
    }

    // Fallback: if no company_invoice was matched but payment is confirmed,
    // attempt baixa directly on financial_receivables (standalone receivables, manual entries, etc.)
    if (!matched && newStatus === "paid" && dueDate) {
      reconcileReceivable(supabase, "", null, paymentValueCents, "", dueDate, paymentId)
        .catch((e: any) => console.error("[Asaas Webhook] fallback reconcileReceivable error:", e));
    }

    if (!matched) {
      console.log(`[Asaas Webhook] No company_invoice match found for payment ${paymentId}`);
    }

    // Handle service purchase permission management
    await handleServicePurchasePermissions(supabase, subscriptionId, paymentId, newStatus, paymentValueCents, dueDate);

    // Move CRM lead to "won" stage when public service purchase is paid
    if (newStatus === "paid") {
      await movePublicPurchaseLeadToWon(supabase, subscriptionId, paymentId, paymentValue, paymentNetValue, paymentDiscount);
      await activatePendingProjects(supabase, paymentId);
    }

    return new Response(JSON.stringify({ received: true, matched }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("[Asaas Webhook] Error:", error);
    return new Response(JSON.stringify({ received: true, error: error.message }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

async function hasEquivalentPendingElsewhere(
  supabase: any,
  companyId: string | null | undefined,
  amountCents: number,
  excludeRecurringChargeId: string,
): Promise<boolean> {
  if (!companyId || !amountCents) return false;
  try {
    const today = new Date().toISOString().slice(0, 10);
    const { data } = await supabase
      .from("company_invoices")
      .select("id")
      .eq("company_id", companyId)
      .eq("amount_cents", amountCents)
      .in("status", ["pending", "overdue"])
      .gte("due_date", today)
      .neq("recurring_charge_id", excludeRecurringChargeId)
      .limit(1);
    return !!(data && data.length);
  } catch (e) {
    console.error("[Asaas Webhook] hasEquivalentPendingElsewhere error:", e);
    return false;
  }
}

async function creditAsaasBank(supabase: any, amountCents: number, description: string, invoiceId: string, recurringChargeId?: string | null) {
  try {
    // Determine which bank to credit based on the Asaas account linked to the recurring charge.
    // Priority: 1) asaas_accounts.bank_id (explicit linkage), 2) name-based fallback, 3) default "Asaas" bank.
    let bankId: string | null = null;

    if (recurringChargeId) {
      // Look up which Asaas account this recurring charge uses
      const { data: charge } = await supabase
        .from("company_recurring_charges")
        .select("asaas_account_id")
        .eq("id", recurringChargeId)
        .single();

      if (charge?.asaas_account_id) {
        // Try bank_id column first (set via integration config UI)
        const { data: account } = await supabase
          .from("asaas_accounts")
          .select("name, bank_id")
          .eq("id", charge.asaas_account_id)
          .single();

        if (account?.bank_id) {
          bankId = account.bank_id;
          console.log(`[Asaas Webhook] Resolved bank via asaas_accounts.bank_id: ${bankId}`);
        } else if (account?.name) {
          // Fallback: match by name convention
          const isSocialAccount = account.name.toLowerCase().includes("social");
          const bankSearchName = isSocialAccount ? "Asaas UNV Social" : "Asaas";
          const { data: banks } = await supabase
            .from("financial_banks")
            .select("id")
            .eq("name", bankSearchName)
            .eq("is_active", true)
            .limit(1);

          if (banks?.length) {
            bankId = banks[0].id;
            console.log(`[Asaas Webhook] Resolved bank by name "${bankSearchName}" (${bankId}) for Asaas account "${account.name}"`);
          }
        }
      }
    }

    // Final fallback: find default "Asaas" bank
    if (!bankId) {
      const { data: banks } = await supabase
        .from("financial_banks")
        .select("id")
        .eq("name", "Asaas")
        .eq("is_active", true)
        .limit(1);

      if (!banks?.length) {
        console.log("[Asaas Webhook] No 'Asaas' bank account found, skipping balance credit");
        return;
      }
      bankId = banks[0].id;
    }

    // Credit GROSS amount — fees are no longer deducted automatically.
    // If the operator wants to register a fee, they should do it manually in the baixa dialog.
    const feeCents = 0;
    const netAmount = amountCents;
    if (netAmount <= 0) return;

    // Deduplication: check if ANY credit already exists for this invoice (manual or Asaas)
    const { data: existingTx } = await supabase
      .from("financial_bank_transactions")
      .select("id")
      .eq("reference_id", invoiceId)
      .eq("reference_type", "invoice")
      .eq("type", "credit")
      .limit(1);

    if (existingTx?.length) {
      console.log(`[Asaas Webhook] Bank credit already exists for invoice ${invoiceId} (may be manual), skipping duplicate`);
      return;
    }

    // Update invoice with correct fee
    await supabase
      .from("company_invoices")
      .update({ payment_fee_cents: feeCents })
      .eq("id", invoiceId);

    // Increment bank balance
    await supabase.rpc("increment_bank_balance", { p_bank_id: bankId, p_amount: netAmount });

    // Record transaction
    await supabase.from("financial_bank_transactions").insert({
      bank_id: bankId,
      type: "credit",
      amount_cents: netAmount,
      description: `Recebimento Asaas: ${description}`,
      reference_type: "invoice",
      reference_id: invoiceId,
    });

    console.log(`[Asaas Webhook] Credited bank ${bankId}: ${netAmount} cents, fee: ${feeCents} cents (invoice ${invoiceId})`);
  } catch (err) {
    console.error("[Asaas Webhook] Error crediting bank:", err);
  }
}

// Auto-reconcile financial_receivables when a company_invoice is paid.
// Matching strategy (in order of priority):
//   1. asaas_payment_id exact match (fastest, dedup-safe)
//   2. company_id + due_date + amount tolerance (linked invoice path)
//   3. due_date + amount tolerance with no company_id filter (standalone receivables)
async function reconcileReceivable(
  supabase: any,
  invoiceId: string,
  companyId: string | null,
  paidAmountCents: number,
  description: string,
  dueDate?: string,
  asaasPaymentId?: string,
) {
  try {
    const paidReais = paidAmountCents / 100;
    const paidDate = new Date().toISOString().split("T")[0];

    // 1. Dedup: if already reconciled by this exact Asaas payment, skip
    if (asaasPaymentId) {
      const { data: existing } = await supabase
        .from("financial_receivables")
        .select("id, status")
        .eq("asaas_payment_id", asaasPaymentId)
        .limit(1);
      if (existing?.length) {
        console.log(`[Asaas Webhook] financial_receivable ${existing[0].id} already linked to Asaas payment ${asaasPaymentId}, skipping`);
        return;
      }
    }

    // Resolve company_id from invoice if not provided
    if (!companyId) {
      const { data: inv } = await supabase
        .from("company_invoices")
        .select("company_id")
        .eq("id", invoiceId)
        .single();
      companyId = inv?.company_id ?? null;
    }

    let match: any = null;
    const amountTolerance = Math.max(1, paidReais * 0.02); // 2% tolerance for rounding

    // 2. Try matching with company_id + due_date + amount
    if (companyId && dueDate) {
      const { data: rows } = await supabase
        .from("financial_receivables")
        .select("id, amount, status, description")
        .eq("company_id", companyId)
        .eq("due_date", dueDate)
        .not("status", "in", '("paid","cancelled")')
        .order("created_at", { ascending: true })
        .limit(10);

      if (rows?.length) {
        match = rows.find((r: any) => Math.abs(Number(r.amount) - paidReais) <= amountTolerance)
          ?? rows[0]; // fallback: same company+date
      }
    }

    // 3. Fallback: match by due_date + amount only (no company_id filter — standalone receivables)
    if (!match && dueDate) {
      const { data: rows } = await supabase
        .from("financial_receivables")
        .select("id, amount, status, description")
        .eq("due_date", dueDate)
        .not("status", "in", '("paid","cancelled")')
        .is("asaas_payment_id", null)
        .order("created_at", { ascending: true })
        .limit(10);

      if (rows?.length) {
        // Must be a close amount match when no company_id filter
        match = rows.find((r: any) => Math.abs(Number(r.amount) - paidReais) <= amountTolerance) ?? null;
      }
    }

    if (!match) {
      console.log(`[Asaas Webhook] No financial_receivable match for invoice ${invoiceId} (amount: ${paidReais}, dueDate: ${dueDate})`);
      return;
    }

    const isPartial = paidReais < Number(match.amount) - amountTolerance;
    const newStatus = isPartial ? "partial" : "paid";

    const updatePayload: any = {
      status: newStatus,
      paid_date: paidDate,
      paid_amount: paidReais,
    };
    if (asaasPaymentId) updatePayload.asaas_payment_id = asaasPaymentId;

    await supabase
      .from("financial_receivables")
      .update(updatePayload)
      .eq("id", match.id);

    console.log(`[Asaas Webhook] Auto-baixa: financial_receivable ${match.id} -> ${newStatus} (asaas: ${asaasPaymentId ?? "n/a"})`);
  } catch (err) {
    console.error("[Asaas Webhook] Error reconciling receivable:", err);
  }
}

async function markInvoicesPaid(supabase: any, orders: any[], paymentValueCents: number = 0) {
  for (const order of orders) {
    if (!order.payment_link_id) continue;

    // First get the invoice to calculate discount
    const { data: invoiceForDiscount } = await supabase
      .from("company_invoices")
      .select("id, amount_cents")
      .eq("payment_link_id", order.payment_link_id)
      .neq("status", "paid")
      .limit(1)
      .single();

    const invoiceAmountCents = invoiceForDiscount?.amount_cents || order.amount_cents;
    const discountCents = paymentValueCents > 0 && paymentValueCents < invoiceAmountCents
      ? invoiceAmountCents - paymentValueCents
      : 0;
    const actualPaidCents = paymentValueCents > 0 ? paymentValueCents : invoiceAmountCents;

    const { error } = await supabase
      .from("company_invoices")
      .update({
        status: "paid",
        paid_at: new Date().toISOString(),
        paid_amount_cents: actualPaidCents,
        discount_cents: discountCents,
        payment_fee_cents: 0,
      })
      .eq("payment_link_id", order.payment_link_id);

    if (error) {
      console.error("[Asaas Webhook] Invoice update error:", error);
    } else {
      if (discountCents > 0) {
        console.log(`[Asaas Webhook] Invoice paid with discount: ${discountCents} cents via payment_link_id ${order.payment_link_id}`);
      } else {
        console.log(`[Asaas Webhook] Invoice paid via payment_link_id ${order.payment_link_id}`);
      }

      // Credit Asaas bank account with actual paid amount
      const { data: paidInvForBank } = await supabase
        .from("company_invoices")
        .select("id, amount_cents, description, installment_number, total_installments, recurring_charge_id, discount_cents")
        .eq("payment_link_id", order.payment_link_id)
        .eq("status", "paid")
        .limit(1)
        .single();

      if (paidInvForBank) {
        await creditAsaasBank(
          supabase, 
          actualPaidCents, 
          `Fatura ${paidInvForBank.description || paidInvForBank.id} (${paidInvForBank.installment_number}/${paidInvForBank.total_installments})${discountCents > 0 ? ` desconto R$${(discountCents/100).toFixed(2)}` : ''}`,
          paidInvForBank.id,
          paidInvForBank.recurring_charge_id
        );
        // Auto-baixa: mark matching financial_receivable as paid
        reconcileReceivable(supabase, paidInvForBank.id, null, actualPaidCents, paidInvForBank.description || '', dueDate, paymentId).catch((e: any) => console.error("[Asaas Webhook] reconcileReceivable error:", e));
      }

      // Send WhatsApp payment confirmation (non-blocking)
      const { data: paidInvForNotif } = await supabase
        .from("company_invoices")
        .select("id")
        .eq("payment_link_id", order.payment_link_id)
        .eq("status", "paid")
        .limit(1)
        .single();

      if (paidInvForNotif?.id) {
        supabase.functions.invoke("notify-payment-confirmed", {
          body: { invoice_id: paidInvForNotif.id },
        }).catch((e: any) => console.error("[Asaas Webhook] WhatsApp notify error:", e));
      }

      const { data: paidInvoice } = await supabase
        .from("company_invoices")
        .select("recurring_charge_id, installment_number, total_installments")
        .eq("payment_link_id", order.payment_link_id)
        .single();

      if (paidInvoice?.recurring_charge_id && paidInvoice.installment_number === paidInvoice.total_installments) {
        await supabase.functions.invoke("generate-invoices", {
          body: { action: "auto_renew", recurring_charge_id: paidInvoice.recurring_charge_id },
        });
      }
    }
  }
}

async function handleServicePurchasePermissions(supabase: any, subscriptionId: string | null, paymentId: string, newStatus: string, paymentValueCents: number = 0, dueDate?: string) {
  try {
    // Check if this payment/subscription is linked to a service purchase
    const searchId = subscriptionId || paymentId;
    if (!searchId) return;

    const { data: purchases } = await supabase
      .from("service_purchases")
      .select("id, project_id, menu_key, billing_type, status, recurring_charge_id")
      .eq("asaas_subscription_id", searchId);

    if (!purchases?.length) return;

    for (const purchase of purchases) {
      const isRecurring = purchase.billing_type === "monthly";

      if (newStatus === "paid") {
        // Activate on first payment (pending_payment -> active) OR reactivate if blocked
        if (purchase.status === "pending_payment" || purchase.status === "blocked") {
          console.log(`[Asaas Webhook] Activating service purchase ${purchase.id} (${purchase.menu_key}) from status: ${purchase.status}`);
          await supabase
            .from("service_purchases")
            .update({ status: "active", blocked_at: null })
            .eq("id", purchase.id);

          // Enable permissions
          const keysToEnable = purchase.menu_key === "gestao_clientes"
            ? ["gestao_clientes", "gestao_vendas", "gestao_financeiro", "gestao_estoque", "gestao_agendamentos"]
            : [purchase.menu_key];

          for (const key of keysToEnable) {
            const { data: updated } = await supabase
              .from("project_menu_permissions")
              .update({ is_enabled: true })
              .eq("project_id", purchase.project_id)
              .eq("menu_key", key)
              .select("id");

            if (!updated?.length) {
              await supabase
                .from("project_menu_permissions")
                .upsert({
                  project_id: purchase.project_id,
                  menu_key: key,
                  is_enabled: true,
                }, { onConflict: "project_id,menu_key" });
            }
          }
          console.log(`[Asaas Webhook] Permissions enabled for ${keysToEnable.join(", ")} on project ${purchase.project_id}`);
        }

        // Also mark the related invoice as paid if not already matched
        if (purchase.recurring_charge_id) {
          const invoiceFilter: any = { recurring_charge_id: purchase.recurring_charge_id };
          
          // Build query to find unpaid invoice
          let query = supabase
            .from("company_invoices")
            .select("id, amount_cents, installment_number, total_installments, status, paid_at")
            .eq("recurring_charge_id", purchase.recurring_charge_id)
            .not("status", "in", '("paid","partial","cancelled")');
          
          if (dueDate) {
            query = query.eq("due_date", dueDate);
          }
          
          const { data: invoices } = await query.order("due_date", { ascending: true }).limit(1);
          
          if (invoices?.length) {
            const invoice = invoices[0];
            const discountCents = paymentValueCents > 0 && paymentValueCents < invoice.amount_cents
              ? invoice.amount_cents - paymentValueCents
              : 0;
            const actualPaidCents = paymentValueCents > 0 ? paymentValueCents : invoice.amount_cents;

            await supabase
              .from("company_invoices")
              .update({
                status: "paid",
                paid_at: new Date().toISOString(),
                paid_amount_cents: actualPaidCents,
                discount_cents: discountCents,
                pagarme_charge_id: paymentId,
                payment_fee_cents: 0,
              })
              .eq("id", invoice.id);

            console.log(`[Asaas Webhook] Service purchase invoice ${invoice.id} marked as paid`);

            // Credit bank
            await creditAsaasBank(supabase, actualPaidCents, `Serviço: ${purchase.menu_key} (fatura ${invoice.id})`, invoice.id, purchase.recurring_charge_id);
          }
        }
      } else if (newStatus === "overdue" && isRecurring) {
        // Block recurring service on overdue
        if (purchase.status === "active") {
          console.log(`[Asaas Webhook] Blocking service purchase ${purchase.id} (${purchase.menu_key}) due to overdue payment`);
          await supabase
            .from("service_purchases")
            .update({ status: "blocked", blocked_at: new Date().toISOString() })
            .eq("id", purchase.id);

          // Disable permission
          const keysToDisable = purchase.menu_key === "gestao_clientes"
            ? ["gestao_clientes", "gestao_vendas", "gestao_financeiro", "gestao_estoque", "gestao_agendamentos"]
            : [purchase.menu_key];

          for (const key of keysToDisable) {
            await supabase
              .from("project_menu_permissions")
              .update({ is_enabled: false })
              .eq("project_id", purchase.project_id)
              .eq("menu_key", key);
          }
        }
      }
    }
  } catch (err) {
    console.error("[Asaas Webhook] Error handling service purchase permissions:", err);
  }
}

async function activatePendingProjects(supabase: any, paymentId: string) {
  try {
    // Find invoices paid by this payment (via pagarme_charge_id or payment_link)
    const { data: paidInvoices } = await supabase
      .from("company_invoices")
      .select("company_id")
      .eq("pagarme_charge_id", paymentId)
      .eq("status", "paid")
      .not("company_id", "is", null);

    if (!paidInvoices?.length) return;

    for (const inv of paidInvoices) {
      // Find pending projects for this company
      const { data: pendingProjects } = await supabase
        .from("onboarding_projects")
        .select("id, product_name, product_id")
        .eq("onboarding_company_id", inv.company_id)
        .eq("status", "pending");

      if (!pendingProjects?.length) continue;

      for (const project of pendingProjects) {
        // Activate project
        await supabase
          .from("onboarding_projects")
          .update({ status: "active" })
          .eq("id", project.id);

        console.log(`[Asaas Webhook] Activated pending project ${project.id} (${project.product_name}) for company ${inv.company_id}`);

        // Create tasks from templates
        const { data: templates } = await supabase
          .from("onboarding_task_templates")
          .select("id, title, description, priority, sort_order, default_days_offset, duration_days, phase, recurrence, phase_order, is_internal")
          .eq("product_id", project.product_id)
          .order("phase_order", { ascending: true })
          .order("sort_order", { ascending: true });

        if (templates?.length) {
          const today = new Date();
          const tasksToInsert = templates.map((tpl: any, idx: number) => {
            let dueDate: string | null = null;
            const offset = (tpl.default_days_offset ?? 0) + (tpl.duration_days ?? 0);
            if (offset > 0) {
              const due = new Date(today);
              due.setDate(due.getDate() + offset);
              dueDate = due.toISOString().split("T")[0];
            }
            return {
              project_id: project.id,
              template_id: tpl.id,
              title: tpl.title,
              description: tpl.description,
              priority: tpl.priority || "medium",
              status: "pending",
              due_date: dueDate,
              sort_order: tpl.sort_order ?? idx,
              tags: tpl.phase ? [tpl.phase] : null,
              recurrence: tpl.recurrence ?? null,
              is_internal: tpl.is_internal ?? false,
            };
          });
          await supabase.from("onboarding_tasks").insert(tasksToInsert);
          console.log(`[Asaas Webhook] Created ${templates.length} tasks for project ${project.id}`);
        }
      }

      // Activate the company
      await supabase
        .from("onboarding_companies")
        .update({ status: "active", contract_start_date: new Date().toISOString().split("T")[0] })
        .eq("id", inv.company_id)
        .eq("status", "pending");
    }
  } catch (err) {
    console.error("[Asaas Webhook] Error activating pending projects:", err);
  }
}

async function movePublicPurchaseLeadToWon(supabase: any, subscriptionId: string | null, paymentId: string, paymentValue?: number, paymentNetValue?: number, paymentDiscount?: number) {
  try {
    const searchId = subscriptionId || paymentId;
    if (!searchId) return;

    // Find public_service_purchases linked to this payment
    let query = supabase
      .from("public_service_purchases")
      .select("id, crm_lead_id, user_provisioned, amount_cents, buyer_name, buyer_email, menu_key, company_id, service_catalog_id")

    if (subscriptionId) {
      query = query.eq("asaas_subscription_id", subscriptionId);
    } else {
      query = query.eq("asaas_payment_id", paymentId);
    }

    const { data: purchases } = await query;
    if (!purchases?.length) return;

    for (const purchase of purchases) {
      // Move CRM lead to won stage
      const leadId = purchase.crm_lead_id;
      if (leadId) {
        const { data: lead } = await supabase
          .from("crm_leads")
          .select("id, pipeline_id, stage_id")
          .eq("id", leadId)
          .single();

        if (lead) {
          const { data: wonStage } = await supabase
            .from("crm_stages")
            .select("id")
            .eq("pipeline_id", lead.pipeline_id)
            .eq("final_type", "won")
            .limit(1)
            .maybeSingle();

          if (wonStage && lead.stage_id !== wonStage.id) {
            await supabase
              .from("crm_leads")
              .update({
                stage_id: wonStage.id,
                closed_at: new Date().toISOString(),
              })
              .eq("id", leadId);
            console.log(`[Asaas Webhook] CRM lead ${leadId} moved to won stage (payment confirmed)`);
          }
        }
      }

      // Create financial_receivables record (paid) for the purchase
      await createReceivableForPublicPurchase(supabase, purchase, paymentValue, paymentNetValue, paymentDiscount);

      // Provision user account (create login + send email)
      if (!purchase.user_provisioned) {
        try {
          await supabase.functions.invoke("provision-service-buyer", {
            body: { purchase_id: purchase.id },
          });
          console.log(`[Asaas Webhook] User provisioned for purchase ${purchase.id}`);
        } catch (provErr) {
          console.error(`[Asaas Webhook] Provision error for purchase ${purchase.id}:`, provErr);
        }
      }

      // Update purchase status to paid
      await supabase
        .from("public_service_purchases")
        .update({ status: "paid", converted_at: new Date().toISOString() })
        .eq("id", purchase.id);
    }
  } catch (err) {
    console.error("[Asaas Webhook] Error moving public purchase lead to won:", err);
  }
}

async function createReceivableForPublicPurchase(supabase: any, purchase: any, paymentValue?: number, paymentNetValue?: number, paymentDiscount?: number) {
  try {
    // Check if receivable already exists for this purchase
    const { data: existing } = await supabase
      .from("financial_receivables")
      .select("id")
      .eq("notes", `public_service_purchase:${purchase.id}`)
      .limit(1);

    if (existing?.length) {
      console.log(`[Asaas Webhook] Receivable already exists for public purchase ${purchase.id}`);
      return;
    }

    // Get service name
    let serviceName = purchase.menu_key || "Módulo Extra";
    if (purchase.service_catalog_id) {
      const { data: catalog } = await supabase
        .from("service_catalog")
        .select("name")
        .eq("id", purchase.service_catalog_id)
        .single();
      if (catalog?.name) serviceName = catalog.name;
    }

    const grossAmount = (purchase.amount_cents || 0) / 100;
    const today = new Date().toISOString().split("T")[0];
    const currentMonth = new Date().toISOString().substring(0, 7);

    // Calculate fee (difference between gross and net) 
    const feeAmount = paymentValue && paymentNetValue ? paymentValue - paymentNetValue : 0;
    // Discount from Asaas (antecipation discount or payment discount)
    const discountAmount = paymentDiscount || 0;
    // Net paid amount
    const paidAmount = paymentNetValue || grossAmount;

    await supabase.from("financial_receivables").insert({
      company_id: purchase.company_id || null,
      description: `Venda Online: ${serviceName} - ${purchase.buyer_name}`,
      amount: grossAmount,
      due_date: today,
      paid_date: today,
      paid_amount: paidAmount,
      status: "paid",
      payment_method: "pix",
      fee_amount: feeAmount > 0 ? feeAmount : 0,
      discount_amount: discountAmount > 0 ? discountAmount : 0,
      reference_month: currentMonth,
      custom_receiver_name: !purchase.company_id ? purchase.buyer_name : null,
      notes: `public_service_purchase:${purchase.id}`,
    });

    console.log(`[Asaas Webhook] Created financial_receivable for public purchase ${purchase.id}: R$${grossAmount} (fee: R$${feeAmount.toFixed(2)}, discount: R$${discountAmount.toFixed(2)}, net: R$${paidAmount.toFixed(2)})`);

    // Also credit the Asaas bank account
    const netCents = Math.round(paidAmount * 100);
    if (netCents > 0) {
      // Find Asaas bank
      const { data: banks } = await supabase
        .from("financial_banks")
        .select("id")
        .eq("name", "Asaas")
        .eq("is_active", true)
        .limit(1);

      if (banks?.length) {
        // Check dedup
        const { data: existingTx } = await supabase
          .from("financial_bank_transactions")
          .select("id")
          .eq("reference_id", purchase.id)
          .eq("reference_type", "public_purchase")
          .eq("type", "credit")
          .limit(1);

        if (!existingTx?.length) {
          await supabase.rpc("increment_bank_balance", { p_bank_id: banks[0].id, p_amount: netCents });
          await supabase.from("financial_bank_transactions").insert({
            bank_id: banks[0].id,
            type: "credit",
            amount_cents: netCents,
            description: `Venda Online: ${serviceName} - ${purchase.buyer_name} (taxa R$${feeAmount.toFixed(2)} deduzida)`,
            reference_type: "public_purchase",
            reference_id: purchase.id,
          });
          console.log(`[Asaas Webhook] Credited Asaas bank: ${netCents} cents for public purchase ${purchase.id}`);
        }
      }
    }
  } catch (err) {
    console.error("[Asaas Webhook] Error creating receivable for public purchase:", err);
  }
}
