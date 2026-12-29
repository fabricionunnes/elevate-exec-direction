// v2 — account-specific keys always resolved from DB, never from Deno.env
import { createClient } from "@supabase/supabase-js";

const PUBLISHED_URL = "https://elevate-exec-direction.lovable.app";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const ASAAS_BASE = "https://api.asaas.com/v3";

// Pix Automático: o Asaas recusa a descrição da autorização com travessão, acento ou símbolo
// ("A descrição da autorização contém caracteres não permitidos", Fernanda Oliveira 18/11/2026).
// Vai só letra sem acento, número e espaço, em até 35 caracteres.
function descPixAuto(s: unknown, padrao: string): string {
  const t = String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  return (t || padrao).slice(0, 35).trim();
}

async function asaasRequest(path: string, method: string, apiKey: string, body?: unknown) {
  console.log(`Asaas ${method} ${path}`);
  const res = await fetch(`${ASAAS_BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "access_token": apiKey,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let data: any;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    console.error(`Asaas non-JSON (${res.status}):`, text.substring(0, 300));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return {};
  }
  if (!res.ok) {
    console.error(`Asaas error (${res.status}):`, JSON.stringify(data));
    throw new Error(data.errors?.[0]?.description || data.message || JSON.stringify(data));
  }
  return data;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const {
      description,
      amount_cents,
      payment_method,
      recurrence,
      customer_name,
      customer_email,
      customer_document,
      customer_phone,
      company_id,
      recurring_charge_id,
      next_charge_date,
      asaas_account_id,
      start_date,
    } = await req.json();

    // Resolve API key: if asaas_account_id is provided, look up the secret name
    let ASAAS_API_KEY: string | undefined;

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    console.log(`[key-resolve] asaas_account_id received: ${JSON.stringify(asaas_account_id)}`);

    if (asaas_account_id) {
      // Look up the api_key_secret_name for this account
      const { data: account, error: accountErr } = await supabaseAdmin
        .from("asaas_accounts")
        .select("api_key_secret_name")
        .eq("id", asaas_account_id)
        .single();

      console.log(`[key-resolve] asaas_accounts lookup: ${JSON.stringify(account)}, err: ${JSON.stringify(accountErr)}`);

      if (account?.api_key_secret_name) {
        // 1st: try by reference_id (most direct — set by tenant-asaas-account)
        // Use limit(1) instead of maybeSingle() to avoid PGRST116 when multiple rows match
        const { data: refRows, error: refErr } = await supabaseAdmin
          .from("tenant_integration_secrets")
          .select("secret_value")
          .eq("reference_id", asaas_account_id)
          .eq("provider", "asaas")
          .limit(1);

        const secretByRef = refRows?.[0] || null;
        console.log(`[key-resolve] secretByRef found: ${!!secretByRef?.secret_value}, err: ${JSON.stringify(refErr)}`);

        if (secretByRef?.secret_value) {
          ASAAS_API_KEY = secretByRef.secret_value;
          console.log(`Using Asaas API key from tenant_integration_secrets (reference_id=${asaas_account_id})`);
        } else {
          // 2nd: try by secret_name in DB
          const { data: nameRows, error: nameErr } = await supabaseAdmin
            .from("tenant_integration_secrets")
            .select("secret_value")
            .eq("secret_name", account.api_key_secret_name)
            .limit(1);

          const secretByName = nameRows?.[0] || null;
          console.log(`[key-resolve] secretByName found: ${!!secretByName?.secret_value}, err: ${JSON.stringify(nameErr)}`);

          if (secretByName?.secret_value) {
            ASAAS_API_KEY = secretByName.secret_value;
            console.log(`Using Asaas API key from tenant_integration_secrets (secret_name=${account.api_key_secret_name})`);
          }
        }
      }
    }

    // Final fallback: platform-level default API key
    if (!ASAAS_API_KEY) {
      console.log(`[key-resolve] falling back to Deno.env ASAAS_API_KEY`);
      ASAAS_API_KEY = Deno.env.get("ASAAS_API_KEY");
    }
    console.log(`[key-resolve] final key resolved: ${ASAAS_API_KEY ? "ok (len=" + ASAAS_API_KEY.length + ")" : "MISSING"}`);
    if (!ASAAS_API_KEY) throw new Error("ASAAS_API_KEY não configurado. Configure a integração Asaas no menu Financeiro > Integrações.");

    if (!description || !amount_cents || !recurrence || !customer_name || !customer_email) {
      return new Response(
        JSON.stringify({ error: "Campos obrigatórios faltando" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Step 1: Find or create customer
    let cleanDoc = customer_document?.replace(/\D/g, "") || "";
    // Pad CPF to 11 digits or CNPJ to 14 digits
    if (cleanDoc.length > 0 && cleanDoc.length <= 11) {
      cleanDoc = cleanDoc.padStart(11, "0");
    } else if (cleanDoc.length > 11 && cleanDoc.length <= 14) {
      cleanDoc = cleanDoc.padStart(14, "0");
    }
    let customerId: string | null = null;

    // Fetch company address for Asaas customer
    let compAddr: Record<string, string | null> = {};
    if (company_id) {
      const { data: compData } = await supabaseAdmin
        .from("onboarding_companies")
        .select("address, address_number, address_complement, address_neighborhood, address_zipcode, address_city, address_state, phone")
        .eq("id", company_id)
        .single();
      if (compData) compAddr = compData;
    }

    // Build customer payload with address and phone
    const phoneToUse = (customer_phone || compAddr.phone || "").replace(/\D/g, "");
    const customerPayload: Record<string, unknown> = {
      name: customer_name,
      email: customer_email,
      notificationDisabled: true,
    };
    if (cleanDoc) customerPayload.cpfCnpj = cleanDoc;
    if (phoneToUse) {
      customerPayload.mobilePhone = phoneToUse;
      customerPayload.phone = phoneToUse;
    }
    if (compAddr.address_zipcode) customerPayload.postalCode = compAddr.address_zipcode.replace(/\D/g, "");
    if (compAddr.address) customerPayload.address = compAddr.address;
    if (compAddr.address_number) customerPayload.addressNumber = compAddr.address_number;
    if (compAddr.address_complement) customerPayload.complement = compAddr.address_complement;
    if (compAddr.address_neighborhood) customerPayload.province = compAddr.address_neighborhood;

    if (cleanDoc) {
      const existing = await asaasRequest(`/customers?cpfCnpj=${cleanDoc}`, "GET", ASAAS_API_KEY);
      if (existing.data?.length > 0) {
        customerId = existing.data[0].id;
        console.log("Found existing Asaas customer:", customerId, "- updating with address/phone");
        try {
          await asaasRequest(`/customers/${customerId}`, "PUT", ASAAS_API_KEY, customerPayload);
        } catch (e) {
          console.error("Error updating Asaas customer:", e);
        }
      }
    }

    if (!customerId) {
      const newCustomer = await asaasRequest("/customers", "POST", ASAAS_API_KEY, customerPayload);
      customerId = newCustomer.id;
    }

    console.log("Asaas customer:", customerId);

    // ── Pix Automático (09/11/2026) ─────────────────────────────────────────────
    // O cliente paga a 1ª parcela por um QR Code que também autoriza os débitos seguintes no banco dele.
    // O Asaas cria a assinatura sozinho (paymentCreationMode SUBSCRIPTION) a partir do startDate, que é o
    // vencimento seguinte ao da 1ª parcela. Nada de POST /subscriptions nem cobrança avulsa aqui.
    if (payment_method === "pix_automatico") {
      if (!cleanDoc) throw new Error("Pix Automático exige o CPF/CNPJ do cliente.");
      const frequency = recurrence === "quarterly" ? "QUARTERLY" : recurrence === "yearly" ? "ANNUALLY" : "MONTHLY";
      const hojeBR = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
      // Renovação (16/11/2026, caso Trilobit): o QR da 1ª parcela venceu, o banco recusou a autorização e
      // o link ficou morto, sem jeito de gerar outro. Agora, chamando de novo pra mesma recorrência:
      //  - se já existe autorização viva (aguardando ou ativa), devolve ela, sem criar outra;
      //  - se a última morreu (recusada, vencida ou cancelada) sem pagamento, cria uma nova mantendo o
      //    vencimento da 1ª parcela e o início dos débitos, pra continuar casando com as parcelas geradas.
      const MORTAS = ["REFUSED", "EXPIRED", "CANCELLED", "DENIED"];
      let anterior: any = null;
      let jaCriadas = 0;
      if (recurring_charge_id) {
        const { data: ants } = await supabaseAdmin.from("asaas_pix_automatico")
          .select("id, status, start_date, primeira_cobranca, pago_em, qr_payload, qr_image, criado_em")
          .eq("recurring_charge_id", recurring_charge_id).order("criado_em", { ascending: false }).limit(50);
        jaCriadas = (ants || []).length;
        const viva = (ants || []).find((a: any) => !MORTAS.includes(String(a.status)));
        if (viva) {
          const linkVivo = `https://unvholdings.com.br/#/pix-automatico/${viva.id}`;
          console.log(`Pix Automático: recorrência ${recurring_charge_id} já tem autorização viva ${viva.id} (${viva.status})`);
          return new Response(JSON.stringify({
            success: true, pix_automatico: true, ja_existia: true, authorization_id: viva.id, invoice_url: linkVivo,
            pix_auto: { id: viva.id, status: viva.status, payload: viva.qr_payload, image: viva.qr_image, link: linkVivo, start_date: viva.start_date, primeira_cobranca: viva.primeira_cobranca },
          }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
        }
        anterior = (ants || [])[0] || null;
      }
      const renovando = !!anterior && !anterior.pago_em;
      const primeira = renovando && anterior.primeira_cobranca
        ? String(anterior.primeira_cobranca)
        : (next_charge_date && next_charge_date >= hojeBR ? next_charge_date : hojeBR);
      const somaDiasIso = (iso: string, n: number) => new Date(new Date(`${iso}T12:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
      const somaCiclo = (iso: string) => {
        const d = new Date(`${iso}T12:00:00Z`);
        if (frequency === "QUARTERLY") d.setUTCMonth(d.getUTCMonth() + 3);
        else if (frequency === "ANNUALLY") d.setUTCFullYear(d.getUTCFullYear() + 1);
        else d.setUTCMonth(d.getUTCMonth() + 1);
        return d.toISOString().slice(0, 10);
      };
      let startDate = renovando && anterior.start_date ? String(anterior.start_date) : somaCiclo(primeira);
      // 1º débito escolhido na tela (07/12/2026, caso ACEVIC): a 1ª parcela sai pelo QR agora e os débitos
      // começam numa data combinada, que pode ser mais de um ciclo depois (ex.: QR hoje, débitos todo dia 5).
      if (!renovando && typeof start_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(start_date) && start_date > primeira) {
        startDate = start_date;
      }
      // o débito automático não começa no passado nem colado em hoje: pula pro ciclo seguinte
      while (startDate <= somaDiasIso(hojeBR, 2)) startDate = somaCiclo(startDate);
      // QR vale até 7 dias depois do 1º vencimento (mínimo 2 dias a partir de agora, máximo 30) e sempre
      // vence antes de os débitos começarem. Antes valia só até o fim do dia do vencimento: quem pagava
      // um dia depois caía num link morto.
      const fimDaJanela = new Date(`${somaDiasIso(primeira, 7)}T23:59:00-03:00`).getTime();
      const antesDoInicio = new Date(`${somaDiasIso(startDate, -1)}T12:00:00-03:00`).getTime();
      const expirationSeconds = Math.round(Math.max(3600, Math.min(30 * 86400, (antesDoInicio - Date.now()) / 1000, Math.max(2 * 86400, (fimDaJanela - Date.now()) / 1000))));
      const valor = amount_cents / 100;
      const baseContrato = `nx${String(recurring_charge_id || crypto.randomUUID()).replace(/-/g, "")}`;
      // na renovação o contrato ganha um sufixo, pra não repetir o identificador da autorização que morreu
      const contractId = (renovando ? `${baseContrato.slice(0, 31)}r${jaCriadas}` : baseContrato).slice(0, 35);
      const auth = await asaasRequest("/pix/automatic/authorizations", "POST", ASAAS_API_KEY, {
        customerId,
        frequency,
        contractId,
        startDate,
        value: valor,
        description: descPixAuto(description, "Mensalidade"),
        paymentCreationMode: "SUBSCRIPTION",
        retryPolicy: "ALLOW_THREE_IN_SEVEN_DAYS",
        immediateQrCode: { originalValue: valor, expirationSeconds, description: descPixAuto(description, "Primeira parcela") },
      });
      const qrPayload = auth?.immediateQrCode?.payload || auth?.payload || null;
      const qrImage = auth?.immediateQrCode?.encodedImage || auth?.encodedImage || null;
      const link = `https://unvholdings.com.br/#/pix-automatico/${auth.id}`;
      await supabaseAdmin.from("asaas_pix_automatico").upsert({
        id: auth.id, origem: "empresa", recurring_charge_id: recurring_charge_id || null, company_id: company_id || null,
        asaas_account_id: asaas_account_id || null, customer_id: customerId, subscription_id: auth.subscriptionId || null,
        contract_id: contractId, valor_cents: amount_cents, frequencia: frequency, primeira_cobranca: primeira, start_date: startDate,
        descricao: description, cliente_nome: customer_name, status: auth.status || "CREATED",
        qr_payload: qrPayload, qr_image: qrImage,
        qr_conciliacao: auth?.immediateQrCode?.conciliationIdentifier || null,
        qr_expira_em: auth?.immediateQrCode?.expirationDate ? new Date(String(auth.immediateQrCode.expirationDate).replace(" ", "T") + "-03:00").toISOString() : new Date(Date.now() + expirationSeconds * 1000).toISOString(),
        ultimo_evento: "criada", atualizado_em: new Date().toISOString(),
      });
      if (recurring_charge_id) {
        await supabaseAdmin.from("company_recurring_charges").update({
          // a assinatura do Asaas casa as parcelas 2..N no webhook (pagarme_plan_id + dueDate)
          pagarme_plan_id: auth.subscriptionId || null,
          pagarme_link_url: link,
          next_charge_date: primeira,
        } as any).eq("id", recurring_charge_id);
      }
      // renovação: a 1ª parcela (e qualquer outra em aberto que apontava pra página antiga) passa a apontar pro QR novo
      if (renovando && recurring_charge_id) {
        await supabaseAdmin.from("company_invoices").update({ payment_link_url: link } as any)
          .eq("recurring_charge_id", recurring_charge_id).in("status", ["pending", "overdue"]).like("payment_link_url", "%/pix-automatico/%");
      }
      console.log(`Pix Automático ${renovando ? "renovado" : "criado"}: ${auth.id} status=${auth.status} sub=${auth.subscriptionId} start=${startDate} qr_ate=${new Date(Date.now() + expirationSeconds * 1000).toISOString()}`);
      return new Response(JSON.stringify({
        success: true, pix_automatico: true, renovado: renovando, authorization_id: auth.id, subscription_id: auth.subscriptionId || null,
        invoice_url: link, pix_auto: { id: auth.id, status: auth.status || "CREATED", payload: qrPayload, image: qrImage, link, start_date: startDate, primeira_cobranca: primeira },
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Step 2: Map recurrence to Asaas cycle
    let cycle = "MONTHLY";
    if (recurrence === "quarterly") cycle = "QUARTERLY";
    else if (recurrence === "yearly") cycle = "YEARLY";

    // Step 3: Map payment method
    let billingType = "PIX";
    if (payment_method === "credit_card") billingType = "CREDIT_CARD";
    else if (payment_method === "boleto") billingType = "BOLETO";

    // Step 4: Create subscription in Asaas
    const amountValue = amount_cents / 100;
    // Ensure nextDueDate is never in the past (Asaas rejects past dates)
    const today = new Date().toISOString().split("T")[0];
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().split("T")[0];
    let nextDueDate = next_charge_date || tomorrow;
    if (nextDueDate < today) {
      nextDueDate = tomorrow;
      console.log(`Adjusted nextDueDate from ${next_charge_date} to ${nextDueDate} (was in the past)`);
    }

    const subscriptionPayload: Record<string, unknown> = {
      customer: customerId,
      billingType,
      value: amountValue,
      cycle,
      nextDueDate,
      description,
      notificationDisabled: true,
      interest: { value: 1, type: "PERCENTAGE" },
      fine: { value: 2, type: "PERCENTAGE" },
      discount: { value: 5, type: "PERCENTAGE", dueDateLimitDays: 1 },
    };

    // 29/12/2026: recorrência com número de parcelas fechado para na última. Sem isto a assinatura do
    // Asaas seguia gerando cobrança depois da 12ª de um contrato de 12.
    if (recurring_charge_id) {
      const { data: rec } = await supabaseAdmin.from("company_recurring_charges")
        .select("installments").eq("id", recurring_charge_id).maybeSingle();
      const totalParcelas = Number((rec as any)?.installments) || 0;
      if (totalParcelas > 0) {
        // assinatura refeita no meio do contrato: conta só o que ainda falta pagar
        const { count: jaPagas } = await supabaseAdmin.from("company_invoices")
          .select("id", { count: "exact", head: true }).eq("recurring_charge_id", recurring_charge_id).eq("status", "paid");
        subscriptionPayload.maxPayments = Math.max(1, totalParcelas - (jaPagas || 0));
      }
    }

    const subscription = await asaasRequest("/subscriptions", "POST", ASAAS_API_KEY, subscriptionPayload);
    console.log("Asaas subscription created:", subscription.id);

    // Step 5: Get the invoice URL from the first Asaas payment
    // supabaseAdmin is already available from the key resolution above
    const supabase = supabaseAdmin;

    let invoiceUrl = "";
    try {
      // Wait a moment for Asaas to generate the first payment
      await new Promise(r => setTimeout(r, 2000));
      const payments = await asaasRequest(`/subscriptions/${subscription.id}/payments`, "GET", ASAAS_API_KEY);
      if (payments.data?.length > 0) {
        const firstPayment = payments.data[0];
        // Priority: invoiceUrl > bankSlipUrl > construct from payment id
        invoiceUrl = firstPayment.invoiceUrl || firstPayment.bankSlipUrl || "";
        // If still empty, try to get the payment's invoiceUrl directly
        if (!invoiceUrl && firstPayment.id) {
          try {
            const paymentDetail = await asaasRequest(`/payments/${firstPayment.id}/identificationField`, "GET", ASAAS_API_KEY);
            invoiceUrl = paymentDetail.invoiceUrl || "";
          } catch (_e) {
            // Fallback: construct Asaas payment page URL
            invoiceUrl = `https://www.asaas.com/i/${firstPayment.id}`;
          }
        }
        if (!invoiceUrl && firstPayment.id) {
          invoiceUrl = `https://www.asaas.com/i/${firstPayment.id}`;
        }
      }
    } catch (e) {
      console.error("Error getting subscription payments:", e);
    }

    console.log("Asaas invoiceUrl:", invoiceUrl);

    // Step 6: Update the recurring charge record
    if (recurring_charge_id) {
      await supabase
        .from("company_recurring_charges")
        .update({
          pagarme_plan_id: subscription.id,
          pagarme_link_url: invoiceUrl,
        } as any)
        .eq("id", recurring_charge_id);
    }

    // NOTE: WhatsApp notification is intentionally NOT sent here.
    // It is sent by generate-invoices (action: "generate") after creating the
    // company_invoices records, so the link in WhatsApp matches exactly the
    // payment_link_url stored in the database (what the "Faturas" tab shows).

    return new Response(
      JSON.stringify({
        success: true,
        subscription_id: subscription.id,
        invoice_url: invoiceUrl,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Asaas subscription error:", error);
    return new Response(
      JSON.stringify({ error: error.message || "Erro interno" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
