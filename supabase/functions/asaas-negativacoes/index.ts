// asaas-negativacoes (23/12/2026): lista as negativações (Serasa) da conta Asaas da UNV, pra aparecerem no
// Financeiro do Nexus. Pedido do Fabrício: "consegue através da integração listar no sistema dentro do menu
// financeiro todos que estão em negativação". Só leitura: não cria, não cancela e não altera nada no Asaas.
//
// Para cada negativação busca a cobrança (vencimento, valor, link) e o cliente (nome, documento) no Asaas e
// cruza com a parcela e a empresa do Nexus (company_invoices.pagarme_charge_id = id da cobrança).
//
// Quem pode chamar: service role ou usuário do time com cargo admin/master ou com o menu "financial".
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const ASAAS_API_KEY = Deno.env.get("ASAAS_API_KEY");
    if (!ASAAS_API_KEY) return json({ ok: false, error: "ASAAS_API_KEY não configurada" }, 500);
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, SERVICE_ROLE);
    const quem = await autorizado(supabase, req);
    if (!quem) return json({ ok: false, error: "nao_autorizado" }, 401);
    const body = await req.json().catch(() => ({}));

    // 1. todas as negativações da conta
    const lista: any[] = [];
    for (let offset = 0; offset < 2000; offset += 100) {
      const d = await asaas(`/paymentDunnings?limit=100&offset=${offset}`, ASAAS_API_KEY);
      lista.push(...(d?.data || []));
      if (!d?.hasMore) break;
    }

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
