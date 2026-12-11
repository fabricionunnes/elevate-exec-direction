// Funil de mini-eventos (25/11/2026): ingresso de R$ 97 pago direto no site pelo Asaas.
// Páginas: unvholdings.com.br/evento (venda), /evento/checkout e /evento/obrigado.
//
// Caminho do cliente (Fabrício, 25/11/2026: "melhor criar uma página nova, melhor que o nativo"):
// anúncio → /evento/inscricao (formulário nosso, lead criado na hora) → /evento (venda) → /evento/checkout → /evento/obrigado
// Pagamento: Pix pelo Asaas da UNV; cartão pelo Mercado Pago da Yasmim ("o pagamento no cartão é pra usar a conta da Yasmim").
//
// action=turma     dados públicos da turma (data, local, preço; vagas restantes só com menos de 10 sobrando)
// action=lead      formulário da página de captura: cria/atualiza o lead em "Novo lead" (1º passo: contato; 2º: respostas)
// action=quiz      { slug, sessao, etapa, resposta?, lead_id? } página /evento/diagnostico (Raio-X, 08/12/2026): uma linha por etapa
//                  e sessão em miniev_eventos (tipo quiz_etapa), pra medir em qual pergunta a pessoa para; Instagram e faturamento
//                  já vão pro lead na hora
// action=visita    registra a visita à captura ou à página de venda (uma por sessão e por tipo), ligada ao lead quando há
// action=checkout  cria/atualiza o lead, gera o Pix no Asaas e o link de cartão no Mercado Pago da Yasmim,
//                  e leva o lead pra "Checkout iniciado"
// action=status    confere as duas cobranças; pago → inscrição paga, lead em "Ingresso pago", etiqueta e aviso no WhatsApp
// action=conferir  cron (mini-evento-conferir, a cada 5 min): confere os checkouts abertos dos últimos 3 dias, manda
//                  a primeira mensagem de WhatsApp pra quem preencheu o formulário e ainda não pagou, e roda as trilhas
// action=preparo_abrir   { i } primeiro nome e respostas já dadas por quem abriu o link individual do formulário de preparo
// action=preparo_salvar  grava o formulário de preparo (véspera do evento, pro Fabrício montar o conteúdo)
// action=call_abrir      { slug, telefone, nome? } QR do pitch: acha o lead (ou cria com o nome), move pra "Presente no evento"
//                        no dia do evento e devolve os horários livres da agenda do Fabrício (ou a call já marcada)
// action=call_agendar    { slug, telefone, data, hora } marca a call de 40 min na agenda Google e move pra "Call agendada"
// action=simular_trilhas  { hoje: "AAAA-MM-DD", hora } mostra o que as trilhas mandariam, sem enviar (chave de serviço)
//
// WhatsApp (Fabrício, 25/11/2026: "usa a instância Fabrício Nunnes"): número comum, texto livre, sem modelo do Meta.
// Como é o número de uso dele, quem já tem conversa recente ali NÃO recebe mensagem automática: fica na fila do
// painel pra abordagem manual. O agente "Mini-eventos - Time do Fabrício" é fixado na conversa nova.
import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const PIPELINE = "e1e00000-0000-4000-8000-000000000001";
const etapa = (n: number) => `e1e00000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;
// etapas na ordem do caminho da pessoa (30/11/2026): contato (1º passo do formulário), formulário completo (2º passo),
// checkout iniciado (preencheu a página de pagamento) e ingresso pago. A abordagem no WhatsApp não muda mais a etapa.
const ETAPA = { novo: etapa(0), completo: etapa(1), checkout: etapa(2), pago: etapa(3), naoComprou: etapa(9), perdido: etapa(11), foraPerfil: etapa(12) };
/** Etapas de onde o lead pode ser puxado pra "Checkout iniciado" / "Ingresso pago" (nunca volta quem já passou). */
const ANTES_DO_CHECKOUT = new Set([ETAPA.novo, ETAPA.completo, ETAPA.naoComprou, ETAPA.perdido, ETAPA.foraPerfil]);
const ANTES_DO_PAGO = new Set([...ANTES_DO_CHECKOUT, ETAPA.checkout]);
const ORIGEM = "e1e00000-0000-4000-8000-000000000002";
const TAG_TURMA = "e1e00000-0000-4000-8000-000000000031";
/** Etiqueta de cada turma (10/12/2026): quem entra pela turma de 19/12 nasce com a etiqueta dela; turma sem etiqueta própria usa a de 10/12. */
const TAG_POR_TURMA: Record<string, string> = { "mansao-19dez": "e1e00000-0000-4000-8000-000000000034", "mansao-12jan": "e1e00000-0000-4000-8000-000000000035" };
const tagDaTurma = (t: any) => TAG_POR_TURMA[String(t?.slug || "")] || TAG_TURMA;
const TAG_PAGO = "e1e00000-0000-4000-8000-000000000032";
const TAG_SOCIO = "e1e00000-0000-4000-8000-000000000033";
const DONO_FABRICIO = "b1a918b1-8776-4962-898e-5d97c7cc80c1";
const INSTANCIA_AVISO = "fabricionunnes";
const INSTANCIA_LEADS = "fabricionunnes";        // de onde sai a mensagem pro lead
const AGENTE = "e1e00000-0000-4000-8000-000000000009";
// Fabrício, 25/11: "nem deu tempo de ler a página, não seria melhor mandar uns 3 minutos depois?" e "já com o link
// pra pessoa retornar à página pra comprar". Espera 3 min; com o cron de 2 em 2 minutos sai entre 3 e 5.
const ESPERA_MIN = 3;
const CONVERSA_RECENTE_DIAS = 45;                // conversa com mensagem nesse prazo = contato dele, não automatiza
const MAX_POR_RODADA = 8;
const AVISO_PARA = "5531989840003";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { ...cors, "Content-Type": "application/json" } });

// deno-lint-ignore no-explicit-any
type SB = any;
const so = (v: unknown, max = 160) => String(v ?? "").trim().slice(0, max);
const digitos = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const quando = () => new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
const ymdBR = (ms: number) => new Date(ms - 3 * 3600000).toISOString().slice(0, 10);
const brl = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function chaveTel(v: unknown): string | null {
  let d = digitos(v);
  if (d.length > 11 && d.startsWith("55")) d = d.slice(2);
  if (d.length < 10) return null;
  return d.slice(0, 2) + d.slice(-8);
}
function cpfOk(c: string) {
  if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  for (const n of [9, 10]) {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i);
    if (((s * 10) % 11) % 10 !== Number(c[n])) return false;
  }
  return true;
}
function cnpjOk(c: string) {
  if (c.length !== 14 || /^(\d)\1+$/.test(c)) return false;
  const dv = (n: number) => {
    const p = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const s = p.reduce((a, w, i) => a + Number(c[i]) * w, 0) % 11;
    return s < 2 ? 0 : 11 - s;
  };
  return dv(12) === Number(c[12]) && dv(13) === Number(c[13]);
}

const ASAAS = "https://api.asaas.com/v3";
async function asaas(path: string, method = "GET", body?: unknown) {
  const r = await fetch(`${ASAAS}${path}`, {
    method, headers: { "Content-Type": "application/json", access_token: Deno.env.get("ASAAS_API_KEY") || "" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d?.errors?.[0]?.description || `Asaas HTTP ${r.status}`);
  return d;
}

// Mercado Pago da Yasmim (o segredo foi salvo como MERCADOPAGOYAS no painel; aceita os dois nomes)
const MP_YAS = () => Deno.env.get("MERCADOPAGO_YAS_ACCESS_TOKEN") || Deno.env.get("MERCADOPAGOYAS") || "";
async function mp(path: string, method = "GET", body?: unknown) {
  const r = await fetch(`https://api.mercadopago.com${path}`, {
    method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${MP_YAS()}` },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d?.message || `Mercado Pago HTTP ${r.status}`);
  return d;
}
const SITE = "https://unvholdings.com.br";
/** "em Belo Horizonte", "na Grande BH", "no Alphaville, em Nova Lima, na Grande BH". */
const emCidade = (c: unknown) => {
  const s = String(c || "");
  const m = s.match(/^alphaville,\s*(.+)$/i);
  if (m) return `no Alphaville, em ${m[1]}, na Grande BH`;
  return `${/^grande\s/i.test(s) ? "na" : "em"} ${s}`;
};
const uuidOk = (v: unknown) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(String(v || ""));

const FAIXAS: Record<string, { rotulo: string; min: number }> = {
  ate_50: { rotulo: "Até R$ 50 mil", min: 0 },
  "50_150": { rotulo: "R$ 50 mil a R$ 150 mil", min: 50000 },
  "150_500": { rotulo: "R$ 150 mil a R$ 500 mil", min: 150000 },
  "500_mais": { rotulo: "Acima de R$ 500 mil", min: 500000 },
};
const VENDEDORES: Record<string, string> = { so_eu: "Só eu", "1_3": "1 a 3", "4_10": "4 a 10", "10_mais": "Mais de 10" };

/** O que veio na URL do anúncio (o lead guarda pra saber qual promessa e qual criativo trouxe a pessoa). */
/** O Meta manda o nome do anúncio codificado ("P01+PLANEJAMENTO+2027+%7C+VIDEO"); o painel casa pelo nome limpo. */
function limpo(v: unknown, max = 160) {
  let t = so(v, max * 3);
  if (/%[0-9A-Fa-f]{2}|\+/.test(t)) { try { t = decodeURIComponent(t.replace(/\+/g, " ")); } catch { t = t.replace(/\+/g, " "); } }
  return t.trim().slice(0, max);
}
/** Robô de revisão de anúncio e de prévia de link não conta como visita. */
const ROBO = /facebookexternalhit|facebot|meta-externalagent|bot\b|crawler|spider|headless|lighthouse|preview|whatsapp\//i;

function rastreio(body: Record<string, unknown>) {
  return {
    utm_source: so(body.utm_source, 80) || null, utm_medium: so(body.utm_medium, 80) || null, utm_campaign: limpo(body.utm_campaign) || null,
    utm_content: limpo(body.utm_content) || null, utm_term: limpo(body.utm_term) || null, fbclid: so(body.fbclid, 300) || null,
    meta_ad_id: /^\d{6,}$/.test(so(body.ad_id, 40)) ? so(body.ad_id, 40) : null,
    meta_adset_id: /^\d{6,}$/.test(so(body.adset_id, 40)) ? so(body.adset_id, 40) : null,
    meta_campaign_id: /^\d{6,}$/.test(so(body.campaign_id, 40)) ? so(body.campaign_id, 40) : null,
  };
}

async function turmaPorSlug(sb: SB, slug: unknown) {
  const s = so(slug, 60);
  const q = sb.from("miniev_turmas").select("*").eq("ativa", true);
  const { data } = s ? await q.eq("slug", s).maybeSingle() : await q.order("data_evento", { ascending: true }).limit(1).maybeSingle();
  return data;
}
/** Turma pra quem está entrando agora (cadastro): se a pedida já fechou, cai na próxima com venda aberta, pra o lead nascer na turma que ainda vende (09/12/2026). */
async function turmaDeEntrada(sb: SB, slug: unknown) {
  const t = await turmaPorSlug(sb, slug);
  if (!t || publica(t, await pagos(sb, t.id)).aberta) return t;
  const { data: seguintes } = await sb.from("miniev_turmas").select("*").eq("ativa", true).gt("data_evento", t.data_evento).order("data_evento", { ascending: true }).limit(5);
  for (const x of seguintes || []) if (publica(x, await pagos(sb, x.id)).aberta) return x;
  return t;
}
/** Vagas ocupadas: soma as pessoas de cada ingresso pago (pacotes de 2 e 3). Erro de leitura estoura, pra nunca vender com contagem zerada. */
async function pagos(sb: SB, turmaId: string): Promise<number> {
  const { data, error } = await sb.from("miniev_inscricoes").select("pessoas").eq("turma_id", turmaId).eq("status", "pago").limit(1000);
  if (error) throw new Error(`contagem de vagas: ${error.message}`);
  return (data || []).reduce((n: number, x: any) => n + (x.pessoas || 1), 0);
}
/** Vagas restantes só aparecem quando sobram menos de 10 (Fabrício, 25/11/2026). Antes disso o número nem sai daqui. */
const MOSTRA_RESTANTES_ABAIXO_DE = 10;
function publica(t: any, nPagos: number) {
  const sobra = Math.max(0, t.vagas - nPagos);
  const aberta = !t.venda_ate || new Date(t.venda_ate).getTime() > Date.now();
  return {
    slug: t.slug, nome: t.nome, promessa: t.promessa, data_evento: t.data_evento, horario: t.horario, cidade: t.cidade,
    local_nome: t.local_nome, preco_cents: t.preco_cents, preco_socio_cents: t.preco_socio_cents, precos_pacote: t.precos_pacote || {}, vagas: t.vagas,
    restantes: sobra < MOSTRA_RESTANTES_ABAIXO_DE ? sobra : null, esgotado: sobra <= 0, venda_ate: t.venda_ate, aberta: aberta && nPagos < t.vagas,
  };
}

async function turma(sb: SB, body: Record<string, unknown>) {
  const t = await turmaPorSlug(sb, body.slug);
  if (!t) return json({ error: "turma_nao_encontrada" }, 404);
  const pub = publica(t, await pagos(sb, t.id));
  // Turma fechada (vagas esgotadas ou venda encerrada): manda junto a próxima turma com venda aberta, pra página avisar e levar pro checkout dela (09/12/2026).
  let proxima: Record<string, unknown> | null = null;
  if (!pub.aberta) {
    const { data: seguintes } = await sb.from("miniev_turmas").select("*").eq("ativa", true).gt("data_evento", t.data_evento).order("data_evento", { ascending: true }).limit(5);
    for (const x of seguintes || []) {
      const px = publica(x, await pagos(sb, x.id));
      if (px.aberta) { proxima = { slug: px.slug, data_evento: px.data_evento, horario: px.horario, cidade: px.cidade, preco_cents: px.preco_cents }; break; }
    }
  }
  return json({ turma: pub, proxima });
}

/** Instagram digitado pela pessoa: aceita @perfil, perfil ou link do perfil; devolve "@perfil" ou "". */
function arroba(v: unknown) {
  const m = so(v, 200).trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/^@+/, "").split(/[/?#\s]/)[0];
  return /^[A-Za-z0-9._]{1,30}$/.test(m || "") ? "@" + m.toLowerCase() : "";
}

/** Quiz Raio-X (/evento/diagnostico, 08/12/2026, Fabrício: "tem que ter um lugar pra eu medir onde no formulário, em qual
 *  pergunta ele para de responder"). Uma linha por etapa e sessão; responder de novo a mesma etapa só troca a resposta. */
const ETAPAS_QUIZ = new Set(["vista", "inicio", "contato", "p1", "p2", "p3", "p4", "p5", "instagram", "resultado", "clique_vaga"]);
async function quizEtapa(sb: SB, body: Record<string, unknown>, agente: string) {
  if (!agente || ROBO.test(agente)) return json({ ok: true });
  if (/^(meta|facebook|instagram|fb|ig)$/i.test(so(body.utm_source, 80)) && !body.clique) return json({ ok: true });
  const etapa = so(body.etapa, 20);
  if (!ETAPAS_QUIZ.has(etapa)) return json({ ok: false }, 400);
  const t = await turmaPorSlug(sb, body.slug);
  if (!t) return json({ ok: false });
  const sessao = so(body.sessao, 60);
  if (!sessao) return json({ ok: false });
  const leadId = uuidOk(body.lead_id) ? String(body.lead_id) : null;
  const resposta = so(body.resposta, 200) || null;
  const dados = { etapa, resposta, p: so(body.p, 4) || null, utm_content: limpo(body.utm_content) || null };
  const { data: ja } = await sb.from("miniev_eventos").select("id").eq("turma_id", t.id).eq("tipo", "quiz_etapa").eq("sessao", sessao).eq("dados->>etapa", etapa).limit(1);
  if (ja?.length) await sb.from("miniev_eventos").update({ dados, ...(leadId ? { lead_id: leadId } : {}) }).eq("id", ja[0].id);
  else await sb.from("miniev_eventos").insert({ turma_id: t.id, tipo: "quiz_etapa", sessao, lead_id: leadId, dados });
  // o que a pessoa já respondeu fica no lead mesmo se ela parar no meio
  if (leadId && (etapa === "p1" || etapa === "instagram")) {
    const upd: Record<string, unknown> = {};
    if (etapa === "p1" && FAIXAS[so(body.resposta, 20)]) upd.estimated_revenue = FAIXAS[so(body.resposta, 20)].min || null;
    if (etapa === "instagram" && arroba(body.resposta)) upd.instagram = arroba(body.resposta);
    if (Object.keys(upd).length) await sb.from("crm_leads").update(upd).eq("id", leadId).eq("pipeline_id", PIPELINE);
  }
  return json({ ok: true });
}

async function visita(sb: SB, body: Record<string, unknown>, agente: string) {
  if (!agente || ROBO.test(agente)) return json({ ok: true });
  // revisão de anúncio do Meta abre o link com as marcações do anúncio mas sem o identificador de clique: não é visita de gente
  if (/^(meta|facebook|instagram|fb|ig)$/i.test(so(body.utm_source, 80)) && !body.clique) return json({ ok: true });
  const t = await turmaPorSlug(sb, body.slug);
  if (!t) return json({ ok: false });
  const sessao = so(body.sessao, 60);
  if (!sessao) return json({ ok: false });
  const tipo = body.tipo === "captura_vista" ? "captura_vista" : "pagina_vista";
  const leadId = uuidOk(body.lead_id) ? String(body.lead_id) : null;
  const { data: ja } = await sb.from("miniev_eventos").select("id, lead_id").eq("turma_id", t.id).eq("tipo", tipo).eq("sessao", sessao).limit(1);
  if (!ja?.length) {
    await sb.from("miniev_eventos").insert({
      turma_id: t.id, tipo, sessao, lead_id: leadId,
      dados: { utm_source: so(body.utm_source, 80) || null, utm_content: limpo(body.utm_content) || null, p: so(body.p, 4) || null, origem: so(body.origem, 40) || null },
    });
  } else if (leadId && !ja[0].lead_id) {
    await sb.from("miniev_eventos").update({ lead_id: leadId }).eq("id", ja[0].id);
  }
  return json({ ok: true });
}

/** Lead do funil Mini-eventos com o mesmo telefone (o lead do formulário do Meta já está lá) ou o mesmo e-mail. */
async function acharLead(sb: SB, k: string, email?: string) {
  const ors = [`phone.ilike.*${k.slice(-8)}`];
  if (email) ors.push(`email.eq.${email}`);
  const { data } = await sb.from("crm_leads").select("id, phone, email, stage_id, notes, owner_staff_id")
    .eq("pipeline_id", PIPELINE).or(ors.join(",")).order("created_at", { ascending: false }).limit(10);
  const c = data || [];
  const achado = c.find((l: any) => chaveTel(l.phone) === k) || (email ? c.find((l: any) => String(l.email || "").toLowerCase() === email) : null) || null;
  if (achado) return achado;
  // Telefone diferente do cadastro (10/12/2026: Kelly e Guilherme leram o QR com outro número e viraram lead duplicado):
  // procura também no telefone da inscrição e nos telefones extras do lead.
  const { data: insc } = await sb.from("miniev_inscricoes").select("lead_id, telefone").ilike("telefone", `%${k.slice(-8)}`).not("lead_id", "is", null).order("criado_em", { ascending: false }).limit(10);
  let id: string | null = (insc || []).find((i: any) => chaveTel(i.telefone) === k)?.lead_id || null;
  if (!id) {
    const { data: extras } = await sb.from("crm_leads").select("id, extra_phones").eq("pipeline_id", PIPELINE).not("extra_phones", "is", null).order("created_at", { ascending: false }).limit(500);
    id = (extras || []).find((l: any) => (l.extra_phones || []).some((p: string) => chaveTel(p) === k))?.id || null;
  }
  if (!id) return null;
  const { data: l } = await sb.from("crm_leads").select("id, phone, email, stage_id, notes, owner_staff_id").eq("id", id).eq("pipeline_id", PIPELINE).maybeSingle();
  return l || null;
}

/** Aviso no WhatsApp pessoal do Fabrício (30/11/2026: "os leads que chegarem tem que me avisar no meu whatsapp pessoal"). Nunca trava o formulário. */
async function avisarFabricio(sb: SB, texto: string) {
  try {
    const { data: inst } = await sb.from("whatsapp_instances").select("instance_name, api_url, api_key").eq("instance_name", INSTANCIA_AVISO).maybeSingle();
    if (!inst?.api_url || !inst?.api_key) return;
    await fetch(`${String(inst.api_url).replace(/\/+$/, "")}/message/sendText/${inst.instance_name}`, {
      method: "POST", headers: { apikey: inst.api_key, "Content-Type": "application/json" },
      body: JSON.stringify({ number: AVISO_PARA, text: texto }), signal: AbortSignal.timeout(7000),
    });
  } catch (e) { console.error("[mini-evento] aviso lead", e); }
}
const zap = (tel: string) => { const d = digitos(tel); return `wa.me/${d.length <= 11 ? "55" + d : d}`; };

/** Formulário da página de captura. 1º passo: nome, WhatsApp e e-mail (o lead já nasce aqui). 2º passo: as três respostas. */
/** Lead no Meta como evento do SITE (30/11/2026): o 1º lead real chegou e a campanha não contou, porque o gatilho do CRM
 *  manda "system_generated" sem navegador. Aqui vai com página, IP, navegador e cookies do pixel, e com o mesmo código
 *  do Lead que a página dispara no pixel, pro Meta juntar os dois e contar um só. O gatilho do CRM pula este funil. */
/** Rastro do navegador de quem está na página: vai no Lead e fica na inscrição pra ir também no Purchase. */
function rastroDe(body: Record<string, unknown>, req: Request) {
  const ip = (req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  return { url: so(body.url, 500), ip, ua: so(req.headers.get("user-agent"), 400), fbp: so(body.fbp, 120), fbc: so(body.fbc, 300) };
}
/** Perfil do evento (página: "empresa com pelo menos um vendedor, faturando acima de R$ 50 mil por mês"). */
function qualificado(faixa: { min: number } | undefined, vendedores: string) {
  return !!faixa && faixa.min >= 50000 && !!vendedores && vendedores !== "so_eu";
}
/** LeadQualificado (04/12/2026, pedido do Fabrício): sinal de qualidade pro Meta, uma vez por lead. Perder o lead depois não desfaz. */
async function qualificadoNoMeta(sb: SB, leadId: string, body: Record<string, unknown>, req: Request) {
  const segredo = Deno.env.get("CAPI_HOOK_SECRET");
  if (!segredo) return;
  const { data: ja } = await sb.from("meta_capi_log").select("id").eq("lead_id", leadId).eq("event_name", "LeadQualificado").eq("status_code", 200).limit(1);
  if (ja?.length) return;
  const r = rastroDe(body, req), web = { ...r, url: r.url || `${SITE}/evento/inscricao/` };
  try {
    await fetch(`${SUPABASE_URL}/functions/v1/meta-capi`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-capi-secret": segredo },
      body: JSON.stringify({ lead_id: leadId, event_name: "LeadQualificado", web, event_id: `${leadId}:LeadQualificado` }), signal: AbortSignal.timeout(8000),
    });
  } catch (e) { console.error("[mini-evento] qualificado no meta", e); }
}
async function leadNoMeta(leadId: string, body: Record<string, unknown>, req: Request) {
  const segredo = Deno.env.get("CAPI_HOOK_SECRET");
  if (!segredo) return;
  const r = rastroDe(body, req), web = { ...r, url: r.url || `${SITE}/evento/inscricao/` };
  try {
    await fetch(`${SUPABASE_URL}/functions/v1/meta-capi`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-capi-secret": segredo },
      body: JSON.stringify({ lead_id: leadId, event_name: "Lead", web }), signal: AbortSignal.timeout(8000),
    });
  } catch (e) { console.error("[mini-evento] lead no meta", e); }
}

async function lead(sb: SB, body: Record<string, unknown>, req: Request) {
  const t = await turmaDeEntrada(sb, body.slug);
  if (!t) return json({ error: "turma_nao_encontrada" }, 404);
  const a = { nome: so(body.nome, 120), telefone: digitos(body.telefone), email: so(body.email, 160).toLowerCase(), desafio: so(body.desafio, 800) };
  const instagram = arroba(body.instagram), quiz = so(body.quiz, 800);
  if (a.nome.length < 2) return json({ error: "nome" }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(a.email)) return json({ error: "email_invalido" }, 400);
  const k = chaveTel(a.telefone);
  if (!k) return json({ error: "telefone_invalido" }, 400);
  const faixa = FAIXAS[so(body.faturamento, 20)], vend = VENDEDORES[so(body.vendedores, 20)];
  const phone = a.telefone.replace(/^55(?=\d{10,11}$)/, "");
  const r = rastreio(body);
  const p = so(body.p, 4);
  const respostas = faixa || vend || a.desafio || quiz
    ? [`RESPOSTAS DO FORMULÁRIO (${quando()})`, faixa ? `Faturamento mensal: ${faixa.rotulo}` : "", vend ? `Vendedores: ${vend}` : "", a.desafio ? `Maior desafio comercial: ${a.desafio}` : "", quiz ? quiz : "", instagram ? `Instagram: ${instagram}` : ""].filter(Boolean).join("\n")
    : "";
  let l = await acharLead(sb, k, a.email);
  let novo = false;
  if (!l) {
    const nota = [`INSCRIÇÃO NO MINI-EVENTO pelo site (${quando()}) · ${t.nome}${p ? ` · promessa ${p}` : ""}`, respostas].filter(Boolean).join("\n\n");
    const { data: criado, error } = await sb.from("crm_leads").insert({
      name: a.nome, phone, email: a.email, pipeline_id: PIPELINE, stage_id: respostas ? ETAPA.completo : ETAPA.novo, origin_id: ORIGEM, origin: so(body.origem, 20) === "quiz" ? "Site /evento/diagnostico (quiz)" : "Site /evento/inscricao",
      opportunity_value: t.preco_cents / 100, entered_pipeline_at: new Date().toISOString(), notes: nota,
      main_pain: a.desafio || null, estimated_revenue: faixa?.min || null, instagram: instagram || null,
      utm_source: r.utm_source || "site", utm_medium: r.utm_medium, utm_campaign: r.utm_campaign || "mini-evento", utm_content: r.utm_content, utm_term: r.utm_term,
      fbclid: r.fbclid, ad_name: r.utm_content, adset_name: r.utm_term, campaign_name: r.utm_campaign,
      meta_ad_id: r.meta_ad_id, meta_adset_id: r.meta_adset_id, meta_campaign_id: r.meta_campaign_id,
    }).select("id").single();
    if (error || !criado) { console.error("[mini-evento] lead", error); return json({ error: "falha_lead" }, 500); }
    l = criado; novo = true;
    await sb.from("crm_lead_tags").insert({ lead_id: l.id, tag_id: tagDaTurma(t) }).then((x: any) => { if (x.error) console.error("[mini-evento] tag", x.error); });
    await sb.from("miniev_eventos").insert({ turma_id: t.id, tipo: "lead_criado", lead_id: l.id, sessao: so(body.sessao, 60) || null, dados: { p: p || null, anuncio: r.utm_content, origem: so(body.origem, 20) || null } });
    await leadNoMeta(l.id, body, req);
    if (qualificado(faixa, so(body.vendedores, 20))) await qualificadoNoMeta(sb, l.id, body, req);
    await avisarFabricio(sb, [so(body.origem, 20) === "quiz" ? `Lead novo no mini-evento (quiz Raio-X)` : `Lead novo no mini-evento`, `${a.nome}`, zap(a.telefone), a.email, p ? `Promessa ${p}` : "", r.utm_content ? `Anúncio: ${r.utm_content}` : "Origem: " + (r.utm_source || "site"),
      respostas ? "\n" + respostas.split("\n").slice(1).join("\n") : "", `\n${SITE}/#/crm/leads/${l.id}`].filter(Boolean).join("\n"));
  } else if (respostas || a.nome) {
    const upd: Record<string, unknown> = { name: a.nome, email: a.email };
    if (respostas) upd.notes = l.notes ? `${respostas}\n\n${l.notes}` : respostas;
    if (a.desafio) upd.main_pain = a.desafio;
    if (faixa) upd.estimated_revenue = faixa.min || null;
    if (instagram) upd.instagram = instagram;
    // 2º passo preenchido: sai de "Novo lead" e vai pra "Formulário completo" (quem já avançou não volta)
    const completou = !!respostas && l.stage_id === ETAPA.novo;
    if (completou) upd.stage_id = ETAPA.completo;
    const { error } = await sb.from("crm_leads").update(upd).eq("id", l.id);
    if (error) console.error("[mini-evento] lead upd", error);
    if (qualificado(faixa, so(body.vendedores, 20))) await qualificadoNoMeta(sb, l.id, body, req);
    if (completou) {
      await sb.from("miniev_eventos").insert({ turma_id: t.id, tipo: "form_completo", lead_id: l.id, sessao: so(body.sessao, 60) || null, dados: { p: p || null } });
      await avisarFabricio(sb, [`Formulário completo: ${a.nome}`, zap(a.telefone), respostas.split("\n").slice(1).join("\n"), `\n${SITE}/#/crm/leads/${l.id}`].filter(Boolean).join("\n"));
    }
  }
  const res = so(body.origem, 20) === "quiz" ? quizRes(body.resultado) : null;
  if (res) { try { await quizFim(sb, t, l.id, res); } catch (e) { console.error("[mini-evento] quiz fim", e); } }
  return json({ lead_id: l.id, novo });
}

// ── Jogo "Um dia na sua empresa" no WhatsApp (Fabrício, 08/12/2026) ──────────────────────────────
// Terminou o jogo: a primeira mensagem sai na hora e o agente fica em pausa nessa conversa.
// O lead respondeu: o gatilho miniev_quiz_on_wa_inbound chama quiz_resposta, que manda o resultado
// e devolve a conversa pro agente do mini-evento. Quem parou no meio recebe a abordagem comum depois de QUIZ_ESPERA_MIN.
const QUIZ_ESPERA_MIN = 20;
type QuizRes = { perda: number; itens: [string, number][]; nota: number; nivel: string };
function quizRes(v: unknown): QuizRes | null {
  if (!v || typeof v !== "object") return null;
  const o = v as any, teto = (x: unknown) => Math.max(0, Math.min(5e6, Math.round(Number(x) || 0)));
  const itens = (Array.isArray(o.itens) ? o.itens : []).slice(0, 8)
    .map((i: any) => [so(i?.[0], 60), teto(i?.[1])] as [string, number]).filter((i: [string, number]) => i[0] && i[1] > 0);
  return { perda: teto(o.perda), itens, nota: Math.max(0, Math.min(100, Math.round(Number(o.nota) || 0))), nivel: so(o.nivel, 40) };
}
const reais = (v: number) => "R$ " + Math.round(v).toLocaleString("pt-BR");
const dormir = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
function textosQuizAbre(nome: string): string[] {
  return [
    `Oi${nome ? `, ${nome}` : ""}! Aqui é do time do Fabrício Nunnes`,
    `Seu resultado do Um dia na sua empresa ficou pronto`,
    `Me responde qualquer coisa aqui que eu já te mando`,
  ];
}
function textosQuizResultado(nome: string, r: QuizRes, dia: string): string[] {
  const m = [`Pronto${nome ? `, ${nome}` : ""}. Aqui está o seu resultado`];
  if (r.perda > 0) m.push(`No seu dia ficaram ${reais(r.perda)} na mesa por mês\nEm 12 meses isso dá ${reais(r.perda * 12)}`);
  else m.push(`Seu dia foi limpo, nenhuma porta aberta. Seu comercial está acima da média`);
  if (r.itens.length) {
    m.push(`Por onde o dinheiro saiu\n\n${r.itens.map((i) => `- ${i[0]}, ${reais(i[1])} por mês`).join("\n")}`);
    m.push(`O maior vazamento foi ${r.itens[0][0].charAt(0).toLowerCase() + r.itens[0][0].slice(1)}. É exatamente o tipo de coisa que a gente resolve ${dia}, no evento, com os números da sua empresa na mesa`);
    m.push(`Desses, qual você sente que mais pesa aí hoje?`);
  } else m.push(`O próximo salto aí vem de escala com método. É disso que a gente fala ${dia}, no evento. O que mais te incomoda hoje no comercial?`);
  return m;
}
async function mandarVarias(sb: SB, a: { leadId: string; nome: string; telefone: string; textos: string[]; soConversaNova: boolean }) {
  const r = await mandarWhatsApp(sb, { leadId: a.leadId, nome: a.nome, telefone: a.telefone, texto: a.textos[0], soConversaNova: a.soConversaNova });
  if (!r.ok) return r;
  for (const tx of a.textos.slice(1)) {
    await dormir(1300);
    const x = await mandarWhatsApp(sb, { leadId: a.leadId, nome: a.nome, telefone: a.telefone, texto: tx, soConversaNova: false });
    if (!x.ok) console.error("[mini-evento] mensagem seguinte", x.motivo);
  }
  return r;
}
async function agenteNaConversa(sb: SB, conversa: string, ligado: boolean) {
  const { error } = await sb.from("crm_ai_agent_conversation_overrides")
    .upsert({ agent_id: AGENTE, conversation_id: conversa, channel: "whatsapp", enabled: ligado, reply_mode: "auto", locked: true }, { onConflict: "conversation_id,channel" });
  if (error) console.error("[mini-evento] agente na conversa", error);
}
function diaDoEvento(t: any) {
  const [, mes, dia] = String(t.data_evento || "").split("-");
  if (!dia) return "no evento";
  return `${["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][new Date(`${t.data_evento}T12:00:00-03:00`).getDay()]} ${dia}/${mes}`;
}
async function quizFim(sb: SB, t: any, leadId: string, res: QuizRes) {
  await sb.from("miniev_eventos").insert({ turma_id: t.id, tipo: "quiz_resultado", lead_id: leadId, dados: res });
  const { data: antes } = await sb.from("miniev_eventos").select("tipo, dados").eq("turma_id", t.id).eq("lead_id", leadId).in("tipo", ["whatsapp_abordado", "whatsapp_pulado"]);
  if ((antes || []).some((e: any) => e.tipo === "whatsapp_pulado" || e.dados?.quiz)) return;   // contato do Fabrício ou já avisado
  const { data: paga } = await sb.from("miniev_inscricoes").select("id").eq("turma_id", t.id).eq("lead_id", leadId).eq("status", "pago").limit(1);
  if (paga?.length) return;
  const { data: l } = await sb.from("crm_leads").select("name, phone").eq("id", leadId).maybeSingle();
  if (!l?.phone) return;
  const r = await mandarVarias(sb, { leadId, nome: l.name, telefone: l.phone, textos: textosQuizAbre(primeiroNome(l.name)), soConversaNova: !(antes || []).length });
  if (r.ok && r.conversa) await agenteNaConversa(sb, r.conversa, false);
  await sb.from("miniev_eventos").insert({ turma_id: t.id, tipo: r.ok ? "whatsapp_abordado" : "whatsapp_pulado", lead_id: leadId, dados: r.ok ? { conversa: r.conversa, quiz: true } : { motivo: r.motivo, quiz: true } });
}
async function quizResposta(sb: SB, body: Record<string, unknown>) {
  const conversa = uuidOk(body.conversation_id) ? String(body.conversation_id) : null;
  if (!conversa) return json({ ok: false }, 400);
  const { data: ab } = await sb.from("miniev_eventos").select("turma_id, lead_id, em").eq("tipo", "whatsapp_abordado")
    .eq("dados->>conversa", conversa).eq("dados->>quiz", "true").order("em", { ascending: false }).limit(1);
  const a = ab?.[0];
  if (!a?.lead_id) return json({ ok: true, nada: true });
  const { data: entrou } = await sb.from("crm_whatsapp_messages").select("id").eq("conversation_id", conversa).eq("direction", "inbound").gt("created_at", a.em).limit(1);
  if (!entrou?.length) return json({ ok: true, nada: true });
  // trava: grava antes de mandar; se duas mensagens chegarem juntas, só a primeira manda
  const { data: eu } = await sb.from("miniev_eventos").insert({ turma_id: a.turma_id, tipo: "quiz_resultado_enviado", lead_id: a.lead_id, dados: { conversa } }).select("id").single();
  const { data: fila } = await sb.from("miniev_eventos").select("id").eq("tipo", "quiz_resultado_enviado").eq("lead_id", a.lead_id).order("em").order("id").limit(1);
  if (!eu || fila?.[0]?.id !== eu.id) { if (eu) await sb.from("miniev_eventos").delete().eq("id", eu.id); return json({ ok: true, ja: true }); }
  const { data: rr } = await sb.from("miniev_eventos").select("dados").eq("tipo", "quiz_resultado").eq("lead_id", a.lead_id).order("em", { ascending: false }).limit(1);
  const res = quizRes(rr?.[0]?.dados);
  const { data: l } = await sb.from("crm_leads").select("name, phone").eq("id", a.lead_id).maybeSingle();
  const { data: t } = await sb.from("miniev_turmas").select("data_evento").eq("id", a.turma_id).maybeSingle();
  if (res && l?.phone) {
    await dormir(2500);   // parece gente: não responde no mesmo segundo
    const r = await mandarVarias(sb, { leadId: a.lead_id, nome: l.name, telefone: l.phone, textos: textosQuizResultado(primeiroNome(l.name), res, diaDoEvento(t)), soConversaNova: false });
    if (!r.ok) console.error("[mini-evento] resultado do quiz", r.motivo);
  }
  await agenteNaConversa(sb, conversa, true);   // daqui pra frente é o agente do mini-evento
  return json({ ok: true });
}

async function checkout(sb: SB, body: Record<string, unknown>, req: Request) {
  const t = await turmaPorSlug(sb, body.slug);
  if (!t) return json({ error: "turma_nao_encontrada" }, 404);
  const a = {
    nome: so(body.nome, 120), telefone: digitos(body.telefone), email: so(body.email, 160).toLowerCase(),
    documento: digitos(body.documento), com_socio: body.com_socio === true, socio_nome: so(body.socio_nome, 120),
  };
  // pacote de 2 ou 3 pessoas (link ?pessoas=N): preço fechado da turma, sem somar o sócio
  const pacote = [2, 3].includes(Number(body.pessoas)) ? Number(body.pessoas) : 0;
  const precoPacote = pacote ? Number(t.precos_pacote?.[String(pacote)]) || 0 : 0;
  if (pacote && !precoPacote) return json({ error: "pacote_indisponivel" }, 400);
  if (pacote) { a.com_socio = false; a.socio_nome = ""; }
  const acompanhantes = pacote ? (Array.isArray(body.acompanhantes) ? body.acompanhantes : []).map((x: unknown) => so(x, 120)).filter((x: string) => x.length >= 2).slice(0, pacote - 1) : [];
  if (pacote && acompanhantes.length < pacote - 1) return json({ error: "acompanhantes" }, 400);
  const pessoas = pacote || (a.com_socio ? 2 : 1);
  const detalhe = a.com_socio ? ` · com sócio: ${a.socio_nome}` : pacote ? ` · ${pacote} pessoas, com: ${acompanhantes.join(" e ")}` : "";
  if (a.nome.split(/\s+/).length < 2) return json({ error: "nome_completo" }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(a.email)) return json({ error: "email_invalido" }, 400);
  const k = chaveTel(a.telefone);
  if (!k) return json({ error: "telefone_invalido" }, 400);
  if (!(cpfOk(a.documento) || cnpjOk(a.documento))) return json({ error: "documento_invalido" }, 400);
  if (a.com_socio && a.socio_nome.length < 2) return json({ error: "socio_nome" }, 400);

  const nPagos = await pagos(sb, t.id);
  const pub = publica(t, nPagos);
  if (!pub.aberta) return json({ error: nPagos >= t.vagas ? "esgotado" : "encerrado" }, 409);
  if (nPagos + pessoas > t.vagas) return json({ error: "vagas_insuficientes" }, 409);

  const phone = a.telefone.replace(/^55(?=\d{10,11}$)/, "");
  const valor = precoPacote || t.preco_cents + (a.com_socio ? t.preco_socio_cents : 0);

  // Já pagou com este telefone? Devolve a inscrição paga (não cobra duas vezes).
  const { data: minhas } = await sb.from("miniev_inscricoes").select("*").eq("turma_id", t.id).ilike("telefone", `%${k.slice(-8)}`)
    .order("criado_em", { ascending: false }).limit(5);
  const paga = (minhas || []).find((i: any) => i.status === "pago" && chaveTel(i.telefone) === k);
  if (paga) return json({ id: paga.id, status: "pago" });
  // Checkout aberto do mesmo valor nas últimas 20 horas: reaproveita a mesma cobrança
  const aberta = (minhas || []).find((i: any) => i.status === "checkout" && chaveTel(i.telefone) === k && i.valor_cents === valor && (i.pessoas || 1) === pessoas && i.asaas_payment_id
    && Date.now() - new Date(i.criado_em).getTime() < 20 * 3600000);
  if (aberta && pacote) await sb.from("miniev_inscricoes").update({ acompanhantes }).eq("id", aberta.id);
  if (aberta) return json({ id: aberta.id, status: "checkout", valor_cents: valor, pix_payload: aberta.pix_payload, pix_image: aberta.pix_image, cartao_url: aberta.cartao_url });

  const utm = rastreio(body);
  const nota = `CHECKOUT DO INGRESSO (${quando()}) · ${t.nome} · ${brl(valor)}${detalhe}`;
  let lead = await acharLead(sb, k, a.email);
  if (!lead && uuidOk(body.lead_id)) {
    const { data: conhecido } = await sb.from("crm_leads").select("id, phone, email, stage_id, notes, owner_staff_id").eq("id", body.lead_id).eq("pipeline_id", PIPELINE).maybeSingle();
    if (conhecido) lead = conhecido;
  }
  if (!lead) {
    const { data: novo, error } = await sb.from("crm_leads").insert({
      name: a.nome, phone, email: a.email, document: a.documento, pipeline_id: PIPELINE, stage_id: ETAPA.checkout,
      origin_id: ORIGEM, origin: "Site /evento", owner_staff_id: DONO_FABRICIO, opportunity_value: valor / 100,
      entered_pipeline_at: new Date().toISOString(), notes: nota, has_partner: a.com_socio || null,
      utm_source: utm.utm_source || "site", utm_medium: utm.utm_medium, utm_campaign: utm.utm_campaign || "mini-evento",
      utm_content: utm.utm_content, utm_term: utm.utm_term, fbclid: utm.fbclid, ad_name: utm.utm_content, adset_name: utm.utm_term,
      campaign_name: utm.utm_campaign, meta_ad_id: utm.meta_ad_id, meta_adset_id: utm.meta_adset_id, meta_campaign_id: utm.meta_campaign_id,
    }).select("id").single();
    if (error || !novo) { console.error("[mini-evento] lead", error); return json({ error: "falha_lead" }, 500); }
    lead = novo;
  } else {
    const upd: Record<string, unknown> = { email: a.email, document: a.documento, notes: lead.notes ? `${nota}\n\n${lead.notes}` : nota };
    if (ANTES_DO_CHECKOUT.has(lead.stage_id)) Object.assign(upd, { stage_id: ETAPA.checkout, closed_at: null, loss_reason_id: null });
    const { error } = await sb.from("crm_leads").update(upd).eq("id", lead.id);
    if (error) console.error("[mini-evento] lead upd", error);
  }

  const { data: insc, error: ie } = await sb.from("miniev_inscricoes").insert({
    turma_id: t.id, lead_id: lead.id, nome: a.nome, telefone: phone, email: a.email, documento: a.documento,
    com_socio: a.com_socio, socio_nome: a.com_socio ? a.socio_nome : null, pessoas, acompanhantes, valor_cents: valor, utm, rastro: rastroDe(body, req),
  }).select("id").single();
  if (ie || !insc) { console.error("[mini-evento] inscricao", ie); return json({ error: "falha_inscricao" }, 500); }

  try {
    const achou = await asaas(`/customers?cpfCnpj=${a.documento}&limit=1`);
    const cliente = achou?.data?.[0] || await asaas("/customers", "POST", {
      name: a.nome, cpfCnpj: a.documento, email: a.email, mobilePhone: phone, notificationDisabled: true, externalReference: `lead:${lead.id}`,
    });
    const [ano, mes, dia] = String(t.data_evento).split("-");
    // Vence amanhã; nunca depois do dia do evento
    const venc = [ymdBR(Date.now() + 86400000), String(t.data_evento)].sort()[0];
    const pay = await asaas("/payments", "POST", {
      customer: cliente.id, billingType: "PIX", value: valor / 100, dueDate: venc,
      description: `Ingresso · Evento presencial com Fabrício Nunnes · ${t.cidade} · ${dia}/${mes}/${ano}${pessoas > 1 ? ` · ${pessoas} pessoas` : ""}`,
      externalReference: `miniev:${insc.id}`,
    });
    let qr: any = null;
    try { qr = await asaas(`/payments/${pay.id}/pixQrCode`); } catch (e) { console.error("[mini-evento] qr", e); }
    // Cartão: Mercado Pago da Yasmim (só cartão; a conferência é pela referência miniev:<id>)
    let cartao: any = null;
    if (MP_YAS()) {
      try {
        const volta = `${SITE}/evento/obrigado/?i=${insc.id}&t=${encodeURIComponent(t.slug)}`;
        cartao = await mp("/checkout/preferences", "POST", {
          items: [{ title: `Ingresso · Evento presencial com Fabrício Nunnes · ${dia}/${mes}${pessoas > 1 ? ` · ${pessoas} pessoas` : ""}`, quantity: 1, unit_price: valor / 100, currency_id: "BRL" }],
          payer: { name: a.nome, email: a.email },
          external_reference: `miniev:${insc.id}`,
          back_urls: { success: volta, pending: volta, failure: `${SITE}/evento/checkout/?t=${encodeURIComponent(t.slug)}${pacote ? `&pessoas=${pacote}` : ""}` },
          auto_return: "approved",
          payment_methods: { installments: 3, excluded_payment_types: [{ id: "ticket" }, { id: "bank_transfer" }, { id: "atm" }] },
          statement_descriptor: "EVENTO UNV",
        });
      } catch (e) { console.error("[mini-evento] cartão (Mercado Pago Yas)", e); }
    } else console.error("[mini-evento] sem token do Mercado Pago Yas: checkout só com Pix");
    const cartaoUrl = cartao?.init_point || null;
    await sb.from("miniev_inscricoes").update({
      asaas_customer_id: cliente.id, asaas_payment_id: pay.id, invoice_url: pay.invoiceUrl,
      pix_payload: qr?.payload || null, pix_image: qr?.encodedImage || null,
      mp_preference_id: cartao?.id || null, cartao_url: cartaoUrl,
    }).eq("id", insc.id);
    await sb.from("miniev_eventos").insert({ turma_id: t.id, tipo: "checkout_iniciado", lead_id: lead.id, inscricao_id: insc.id, dados: { valor: valor / 100, com_socio: a.com_socio, pessoas } });
    return json({ id: insc.id, status: "checkout", valor_cents: valor, pix_payload: qr?.payload || null, pix_image: qr?.encodedImage || null, cartao_url: cartaoUrl });
  } catch (e) {
    console.error("[mini-evento] asaas", e);
    await sb.from("miniev_inscricoes").update({ status: "cancelado" }).eq("id", insc.id);
    return json({ error: "falha_cobranca", detalhe: String((e as Error).message || e).slice(0, 200) }, 502);
  }
}

/** Confere a cobrança no Asaas. Pago: marca a inscrição (uma vez só), anda o lead, etiqueta e avisa. */
/** Contas a Receber já baixado. A função do banco é idempotente; se falhar aqui, a próxima rodada do cron tenta de novo. */
async function lancarFinanceiro(sb: SB, id: string): Promise<boolean> {
  const { data, error } = await sb.rpc("miniev_lancar_financeiro", { p_inscricao: id });
  if (error || !data?.ok) console.error("[mini-evento] financeiro", id, error || data);
  return !error && !!data?.ok;
}
async function financeiroPendente(sb: SB) {
  const { data } = await sb.from("miniev_inscricoes").select("id").eq("status", "pago").is("receivable_id", null).not("pago_ref", "is", null).limit(20);
  let lancados = 0;
  for (const x of data || []) if (await lancarFinanceiro(sb, x.id)) lancados++;
  return { pendentes: (data || []).length, lancados };
}

async function conferir(sb: SB, i: any): Promise<string> {
  if (i.status === "pago") return "pago";
  if (!i.asaas_payment_id && !i.mp_preference_id) return i.status;
  // p = como foi pago: Pix (Asaas da UNV) ou cartão (Mercado Pago da Yasmim)
  let p: { billingType: string; ref: string; provider: string; taxa?: number } | null = null;
  if (i.asaas_payment_id) {
    const a = await asaas(`/payments/${i.asaas_payment_id}`);
    if (["RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH"].includes(a.status)) p = { billingType: "PIX", ref: i.asaas_payment_id, provider: "asaas" };
  }
  if (!p && i.mp_preference_id && MP_YAS()) {
    try {
      const b = await mp(`/v1/payments/search?external_reference=${encodeURIComponent(`miniev:${i.id}`)}&sort=date_created&criteria=desc&limit=10`);
      const ok = (b?.results || []).find((x: any) => x.status === "approved");
      if (ok) {
        const liquido = Number(ok.transaction_details?.net_received_amount) || 0;
        p = { billingType: "CREDIT_CARD", ref: String(ok.id), provider: "mercadopago_yas", taxa: liquido > 0 ? Math.max(0, i.valor_cents - Math.round(liquido * 100)) : 0 };
      }
    } catch (e) { console.error("[mini-evento] conferir cartão", e); }
  }
  if (!p) return "checkout";
  const { data: trava } = await sb.from("miniev_inscricoes").update({ status: "pago", pago_em: new Date().toISOString(), pago_via: p.provider, pago_ref: p.ref, taxa_cents: p.taxa || 0 })
    .eq("id", i.id).eq("status", "checkout").select("id");
  if (!trava?.length) return "pago";
  await sb.from("miniev_eventos").insert({ turma_id: i.turma_id, tipo: "ingresso_pago", lead_id: i.lead_id, inscricao_id: i.id, dados: { valor: i.valor_cents / 100, forma: p.billingType } });
  if (i.lead_id) {
    const { data: l } = await sb.from("crm_leads").select("stage_id, notes").eq("id", i.lead_id).maybeSingle();
    const nota = `INGRESSO PAGO (${quando()}) · ${brl(i.valor_cents)} · ${p.billingType === "CREDIT_CARD" ? "cartão" : "Pix"}${i.com_socio ? ` · com sócio: ${i.socio_nome}` : i.pessoas > 1 ? ` · ${i.pessoas} pessoas, com: ${(i.acompanhantes || []).join(" e ")}` : ""}`;
    const upd: Record<string, unknown> = { notes: l?.notes ? `${nota}\n\n${l.notes}` : nota };
    if (l && ANTES_DO_PAGO.has(l.stage_id)) Object.assign(upd, { stage_id: ETAPA.pago, closed_at: null, loss_reason_id: null });
    await sb.from("crm_leads").update(upd).eq("id", i.lead_id);
    for (const tag of [TAG_PAGO, ...(i.com_socio ? [TAG_SOCIO] : [])]) {
      const { data: tem } = await sb.from("crm_lead_tags").select("id").eq("lead_id", i.lead_id).eq("tag_id", tag).maybeSingle();
      if (!tem) await sb.from("crm_lead_tags").insert({ lead_id: i.lead_id, tag_id: tag });
    }
    await sb.from("crm_lead_payments").insert({
      lead_id: i.lead_id, amount_cents: i.valor_cents, description: "Ingresso do mini-evento", provider: p.provider, provider_ref: p.ref,
      url: p.provider === "asaas" ? i.invoice_url : i.cartao_url, status: "paid", payer_email: i.email, paid_at: new Date().toISOString(), billing_type: p.billingType === "CREDIT_CARD" ? "CREDIT_CARD" : "PIX",
    }).then((r: any) => { if (r.error) console.error("[mini-evento] lead_payment", r.error); });
  }
  await lancarFinanceiro(sb, i.id);
  // confirmação pro próprio lead, pelo mesmo número
  try {
    const { data: tt } = await sb.from("miniev_turmas").select("data_evento, horario, cidade, local_nome, endereco, mapa_url, grupo_whatsapp").eq("id", i.turma_id).maybeSingle();
    if (tt) {
      const [, mes, dia] = String(tt.data_evento).split("-");
      const semana = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"][new Date(`${tt.data_evento}T12:00:00-03:00`).getDay()];
      const nome = primeiroNome(i.nome);
      // com grupo e endereço cadastrados na turma, vão já na confirmação; o que faltar segue prometido pra depois
      const local = [tt.local_nome, tt.endereco].filter(Boolean).join(", ");
      const faltam = [!local && "o endereço", !tt.grupo_whatsapp && "o link do grupo da turma"].filter(Boolean).join(" e ");
      const detalhes = [
        tt.grupo_whatsapp ? `Entra no grupo da turma, é por lá que saem os avisos: ${tt.grupo_whatsapp}` : "",
        local ? `Local: ${local}.${tt.mapa_url ? ` Mapa: ${tt.mapa_url}` : ""}` : "",
        i.pessoas > 1 && tt.grupo_whatsapp ? "Encaminha o link do grupo pra quem vem com você também entrar." : "",
        faltam ? `Antes do evento eu te mando por aqui ${faltam}.` : "",
      ].filter(Boolean).join("\n\n");
      const texto = `${i.pessoas > 1 ? `${i.pessoas} vagas confirmadas` : "Vaga confirmada"}${nome ? `, ${nome}` : ""}. ${semana}, ${dia}/${mes}, das ${tt.horario}, ${emCidade(tt.cidade)}.\n\n${detalhes}\n\nPra eu preparar seu material: se você pudesse resolver uma coisa só no seu comercial nesse dia, qual seria?`;
      const r = await mandarWhatsApp(sb, { leadId: i.lead_id, nome: i.nome, telefone: i.telefone, texto, soConversaNova: false });
      if (!r.ok) console.error("[mini-evento] confirmação não enviada:", r.motivo);
    }
  } catch (e) { console.error("[mini-evento] confirmação", e); }
  try {
    const { data: t } = await sb.from("miniev_turmas").select("nome, vagas").eq("id", i.turma_id).maybeSingle();
    const n = await pagos(sb, i.turma_id);
    const { data: inst } = await sb.from("whatsapp_instances").select("instance_name, api_url, api_key").eq("instance_name", INSTANCIA_AVISO).maybeSingle();
    if (inst?.api_url) {
      const texto = `*INGRESSO PAGO*\n\n${i.nome}${i.com_socio ? ` + sócio (${i.socio_nome})` : i.pessoas > 1 ? ` + ${(i.acompanhantes || []).join(" e ")} (${i.pessoas} pessoas)` : ""}\n${i.telefone}\n${brl(i.valor_cents)} · ${p.provider === "asaas" ? "Pix (Asaas)" : "cartão (Mercado Pago Yas)"}\n\n${t?.nome || "Mini-evento"}: ${n} de ${t?.vagas || 25} vagas`;
      await fetch(`${String(inst.api_url).replace(/\/+$/, "")}/message/sendText/${inst.instance_name}`, {
        method: "POST", headers: { apikey: inst.api_key, "Content-Type": "application/json" },
        body: JSON.stringify({ number: AVISO_PARA, text: texto }),
      });
      await sb.from("miniev_inscricoes").update({ avisado_em: new Date().toISOString() }).eq("id", i.id);
    }
  } catch (e) { console.error("[mini-evento] aviso", e); }
  return "pago";
}

// ── WhatsApp pelo número comum ──────────────────────────────────────────────
const horaBR = () => Number(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hour12: false })) % 24;
const primeiroNome = (n: unknown) => { const p = String(n || "").trim().split(/\s+/)[0] || ""; return p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : ""; };
function variantesBR(d: string): string[] {
  const out = new Set<string>([d]);
  if (d.startsWith("55") && d.length === 13 && d[4] === "9") out.add(d.slice(0, 4) + d.slice(5));
  if (d.startsWith("55") && d.length === 12) out.add(d.slice(0, 4) + "9" + d.slice(4));
  return [...out];
}

/** Manda um texto pro lead pela instância Fabrício Nunnes e grava no Atendimento. Devolve o motivo quando não manda. */
async function mandarWhatsApp(sb: SB, a: { leadId: string | null; nome: string; telefone: string; texto: string; soConversaNova: boolean }): Promise<{ ok: boolean; motivo?: string; conversa?: string }> {
  const bruto = digitos(a.telefone);
  if (bruto.length < 10) return { ok: false, motivo: "telefone inválido" };
  const numero = bruto.startsWith("55") && bruto.length > 11 ? bruto : `55${bruto}`;
  const { data: inst } = await sb.from("whatsapp_instances").select("id, instance_name, api_url, api_key, status").eq("instance_name", INSTANCIA_LEADS).maybeSingle();
  if (!inst?.api_url || inst.status !== "connected") return { ok: false, motivo: "número Fabrício Nunnes desconectado" };
  const base = String(inst.api_url).replace(/\/+$/, "");
  // telefone como o WhatsApp conhece (muitos voltam sem o nono dígito)
  let jid = numero;
  try {
    const r = await fetch(`${base}/chat/whatsappNumbers/${inst.instance_name}`, { method: "POST", headers: { apikey: inst.api_key, "Content-Type": "application/json" }, body: JSON.stringify({ numbers: [numero] }) });
    const d = await r.json();
    const hit = Array.isArray(d) ? d[0] : null;
    if (hit && hit.exists === false) return { ok: false, motivo: "telefone sem WhatsApp" };
    const doJid = String(hit?.jid || "").split("@")[0].replace(/\D/g, "");
    if (doJid.length >= 10) jid = doJid;
  } catch (e) { console.error("[mini-evento] whatsappNumbers", e); }

  const variantes = [...new Set([jid, ...variantesBR(jid), ...variantesBR(numero)])];
  const { data: contatos } = await sb.from("crm_whatsapp_contacts").select("id, phone, lead_id").in("phone", variantes);
  let contato = (contatos || []).find((c: any) => c.phone === jid) || (contatos || [])[0] || null;
  const idsContato = (contatos || []).map((c: any) => c.id);
  let conversa: any = null;
  if (idsContato.length) {
    const { data: ex } = await sb.from("crm_whatsapp_conversations").select("id, lead_id, last_message_at, merged_into")
      .eq("instance_id", inst.id).in("contact_id", idsContato).is("merged_into", null)
      .order("last_message_at", { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
    conversa = ex || null;
  }
  // Já conversa com o Fabrício por aqui? Não entra mensagem automática nem agente: fica pra abordagem manual.
  const recente = conversa?.last_message_at && Date.now() - new Date(conversa.last_message_at).getTime() < CONVERSA_RECENTE_DIAS * 86400000;
  if (a.soConversaNova && recente && conversa.lead_id !== a.leadId) return { ok: false, motivo: "já tem conversa recente com o Fabrício neste número" };

  if (!contato) {
    const { data: novo, error } = await sb.from("crm_whatsapp_contacts").insert({ phone: jid, name: a.nome || jid, lead_id: a.leadId }).select("id, phone, lead_id").single();
    if (error) return { ok: false, motivo: `contato: ${error.message}` };
    contato = novo;
  }
  let nova = false;
  if (!conversa) {
    const { data: criada, error } = await sb.from("crm_whatsapp_conversations")
      .insert({ instance_id: inst.id, contact_id: contato.id, lead_id: a.leadId, status: "open", unread_count: 0 }).select("id, lead_id, merged_into").single();
    if (error) return { ok: false, motivo: `conversa: ${error.message}` };
    conversa = criada; nova = true;
  } else if (a.leadId && !conversa.lead_id) {
    await sb.from("crm_whatsapp_conversations").update({ lead_id: a.leadId }).eq("id", conversa.id);
  }

  const r = await fetch(`${base}/message/sendText/${inst.instance_name}`, { method: "POST", headers: { apikey: inst.api_key, "Content-Type": "application/json" }, body: JSON.stringify({ number: jid, text: a.texto }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, motivo: `envio recusado (${r.status})` };
  const remoteId = d?.key?.id || null;
  await sb.from("crm_whatsapp_messages").insert({
    conversation_id: conversa.id, content: a.texto, type: "text", direction: "outbound", status: "sent",
    remote_id: remoteId, whatsapp_message_id: remoteId, is_ai: false, sent_by: null,
  }).then((x: any) => { if (x.error) console.error("[mini-evento] msg", x.error); });
  // conversa aberta por aqui: o agente dos mini-eventos fica fixado nela
  if (nova || conversa.lead_id === a.leadId) {
    const { data: tem } = await sb.from("crm_ai_agent_conversation_overrides").select("id").eq("conversation_id", conversa.id).limit(1);
    if (!tem?.length) {
      await sb.from("crm_ai_agent_conversation_overrides").insert({ agent_id: AGENTE, conversation_id: conversa.id, channel: "whatsapp", enabled: true, reply_mode: "auto", locked: true })
        .then((x: any) => { if (x.error) console.error("[mini-evento] agente na conversa", x.error); });
    }
  }
  return { ok: true, conversa: conversa.id };
}

/** Primeira mensagem: quem preencheu o formulário há alguns minutos, está em "Novo lead" ou "Checkout iniciado" e não pagou. */
async function abordarNovos(sb: SB) {
  // 24 horas (Fabrício, 03/12/2026): a pessoa acabou de se inscrever e ainda está no celular. Só as trilhas têm horário (8h às 21h).
  const { data: turmas } = await sb.from("miniev_turmas").select("id, nome, data_evento, cidade, venda_ate").eq("ativa", true);
  let enviados = 0, pulados = 0;
  for (const t of turmas || []) {
    if (t.venda_ate && new Date(t.venda_ate).getTime() < Date.now()) continue;
    // só quem entrou por esta turma: evento lead_criado dos últimos 3 dias, ainda sem abordagem registrada
    const { data: criados } = await sb.from("miniev_eventos").select("lead_id, em, dados").eq("turma_id", t.id).eq("tipo", "lead_criado")
      .gte("em", new Date(Date.now() - 3 * 86400000).toISOString()).lte("em", new Date(Date.now() - ESPERA_MIN * 60000).toISOString()).order("em").limit(200);
    // jogo: quem ainda pode estar jogando espera; quem terminou já recebeu a mensagem do jogo (quizFim)
    const jogando = new Set((criados || []).filter((e: any) => e.dados?.origem === "quiz" && Date.now() - new Date(e.em).getTime() < QUIZ_ESPERA_MIN * 60000).map((e: any) => e.lead_id));
    const doJogo = new Set((criados || []).filter((e: any) => e.dados?.origem === "quiz").map((e: any) => e.lead_id));
    const ids = [...new Set((criados || []).map((e: any) => e.lead_id).filter((i: any) => i && !jogando.has(i)))];
    if (!ids.length) continue;
    // a promessa do anúncio em que a pessoa clicou: o link da mensagem abre a página com a mesma headline
    const promessaDe = new Map<string, string>((criados || []).filter((e: any) => /^\d{1,2}$/.test(String(e.dados?.p || ""))).map((e: any) => [e.lead_id, String(e.dados.p)]));
    const { data: feitos } = await sb.from("miniev_eventos").select("lead_id").eq("turma_id", t.id).in("tipo", ["whatsapp_abordado", "whatsapp_pulado"]).in("lead_id", ids);
    const jaFoi = new Set((feitos || []).map((e: any) => e.lead_id));
    const { data: leads } = await sb.from("crm_leads").select("id, name, phone, stage_id, main_pain").in("id", ids.filter((i) => !jaFoi.has(i))).in("stage_id", [ETAPA.novo, ETAPA.completo, ETAPA.checkout]);
    const [, mes, dia] = String(t.data_evento).split("-");
    const semana = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][new Date(`${t.data_evento}T12:00:00-03:00`).getDay()];
    for (const l of (leads || []).slice(0, MAX_POR_RODADA - enviados)) {
      const { data: paga } = await sb.from("miniev_inscricoes").select("id").eq("turma_id", t.id).eq("lead_id", l.id).eq("status", "pago").limit(1);
      if (paga?.length) continue;
      const nome = primeiroNome(l.name);
      // 01/12/2026 (Fabrício: "a primeira mensagem não está boa, já mandando o link de cara"): abre conversa com UMA
      // pergunta, sem link. Quem responde cai no agente do mini-evento, que conduz até o ingresso e faz o follow-up.
      const dor = String((l as any).main_pain || "").replace(/\s+/g, " ").trim().replace(/[.!?]+$/, "").slice(0, 140);
      const oi = `Oi${nome ? `, ${nome}` : ""}, tudo bem? Aqui é do time do Fabrício Nunnes.`;
      const texto = doJogo.has(l.id)
        ? `${oi}\n\nVi que você começou o Um dia na sua empresa e parou no meio. Faltou pouco pra ver quanto dinheiro fica na mesa no seu mês\n\nSe quiser terminar, é só abrir de novo ${SITE}/evento/diagnostico/`
        : dor
        ? `${oi}\n\nVi sua inscrição no evento de ${semana}, dia ${dia}/${mes}, ${emCidade(t.cidade)}. Você colocou que o maior desafio hoje é "${dor}". Isso vem travando a empresa há quanto tempo?`
        : `${oi}\n\nVi sua inscrição no evento de ${semana}, dia ${dia}/${mes}, ${emCidade(t.cidade)}. Antes de te passar os detalhes, fiquei curioso: o que te fez se inscrever agora?`;
      let r: { ok: boolean; motivo?: string; conversa?: string };
      try { r = await mandarWhatsApp(sb, { leadId: l.id, nome: l.name, telefone: l.phone, texto, soConversaNova: true }); }
      catch (e) { r = { ok: false, motivo: String((e as Error).message || e).slice(0, 120) }; }
      await sb.from("miniev_eventos").insert({ turma_id: t.id, tipo: r.ok ? "whatsapp_abordado" : "whatsapp_pulado", lead_id: l.id, dados: r.ok ? { conversa: r.conversa } : { motivo: r.motivo } });
      if (r.ok) {
        enviados++;
        await new Promise((ok) => setTimeout(ok, 2500));
      } else pulados++;
      if (enviados >= MAX_POR_RODADA) break;
    }
  }
  return { enviados, pulados };
}

// ── Trilhas de mensagens (playbook, seção 07), ajustadas à data do evento (D) ─────────────────────
// Quem não comprou:  A2 4h depois do formulário · A3 no dia seguinte · A4 D-3 8h (últimas vagas) ·
//                    A5 D-2 10h (só checkout aberto) · A6 D-1 10h (última chamada)
// Quem comprou:      B3 D-1 17h (local e presença) · B4 D 9h (bom dia)
// Depois do evento:  C1 D+1 10h presentes · C2 D+1 10h quem não comprou · C3 D+1 10h pagou e faltou
// Regras: 8h às 21h; cada mensagem uma vez por pessoa; quem já respondeu sai das trilhas A (a conversa é do agente);
// quem não recebeu a primeira mensagem (contato do Fabrício) não recebe as seguintes; perdido e fora do perfil ficam de fora.
const LINK_VAGA = `${SITE}/evento/`;
const SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const ymdMais = (ymd: string, n: number) => { const d = new Date(`${ymd}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

async function trilhas(sb: SB, limite: number, simular?: { hoje: string; hora: number }) {
  const hoje = simular?.hoje || ymdBR(Date.now()), h = simular?.hora ?? horaBR();
  const resumo: Record<string, number> = {};
  const previa: { chave: string; nome: string; texto: string }[] = [];
  if (h < 8 || h >= 21) return { fora_do_horario: true };
  let enviados = 0;
  const { data: turmas } = await sb.from("miniev_turmas").select("*").eq("ativa", true);
  for (const t of turmas || []) {
    const D = String(t.data_evento);
    if (hoje > ymdMais(D, 2) || hoje < ymdMais(D, -20)) continue;
    const { data: evs } = await sb.from("miniev_eventos").select("tipo, lead_id, em, dados").eq("turma_id", t.id)
      .in("tipo", ["lead_criado", "whatsapp_abordado", "whatsapp_trilha"]).not("lead_id", "is", null).order("em").limit(4000);
    const criado = new Map<string, number>(), abordado = new Set<string>(), feito = new Set<string>(), feitoEm = new Map<string, number>(), promessaDe = new Map<string, string>();
    for (const e of evs || []) {
      if (e.tipo === "lead_criado" && !criado.has(e.lead_id)) criado.set(e.lead_id, new Date(e.em).getTime());
      if (e.tipo === "lead_criado" && /^\d{1,2}$/.test(String(e.dados?.p || ""))) promessaDe.set(e.lead_id, String(e.dados.p));
      if (e.tipo === "whatsapp_abordado") abordado.add(e.lead_id);
      if (e.tipo === "whatsapp_trilha") { feito.add(`${e.lead_id}:${e.dados?.chave}`); feitoEm.set(`${e.lead_id}:${e.dados?.chave}`, new Date(e.em).getTime()); }
    }
    const { data: insc } = await sb.from("miniev_inscricoes").select("id, lead_id, nome, telefone, status, presente_em").eq("turma_id", t.id).not("lead_id", "is", null);
    // quem já respondeu o formulário de preparo; se a leitura falhar, ninguém é cobrado nesta rodada
    const { data: prep, error: erroPrep } = hoje === ymdMais(D, -1) ? await sb.from("miniev_preparo").select("inscricao_id").eq("turma_id", t.id).limit(500) : { data: [], error: null };
    const preencheu = new Set<string>((prep || []).map((x: any) => x.inscricao_id).filter(Boolean));
    const pago = new Map<string, any>(), checkout = new Set<string>();
    for (const i of insc || []) { if (i.status === "pago") pago.set(i.lead_id, i); else if (i.status === "checkout") checkout.add(i.lead_id); }
    const ids = [...new Set([...criado.keys(), ...pago.keys()])];
    if (!ids.length) continue;
    const leads = new Map<string, any>();
    for (let k = 0; k < ids.length; k += 200) {
      const { data } = await sb.from("crm_leads").select("id, name, phone, stage_id, main_pain").in("id", ids.slice(k, k + 200));
      for (const l of data || []) leads.set(l.id, l);
    }
    // quem já respondeu no WhatsApp (qualquer mensagem recebida numa conversa ligada ao lead)
    const respondeu = new Set<string>();
    for (let k = 0; k < ids.length; k += 200) {
      const { data: convs } = await sb.from("crm_whatsapp_conversations").select("id, lead_id").in("lead_id", ids.slice(k, k + 200));
      const porConv = new Map<string, string>((convs || []).map((c: any) => [c.id, c.lead_id]));
      if (!porConv.size) continue;
      const { data: msgs } = await sb.from("crm_whatsapp_messages").select("conversation_id").in("conversation_id", [...porConv.keys()]).eq("direction", "inbound").limit(2000);
      for (const m of msgs || []) { const l = porConv.get(m.conversation_id); if (l) respondeu.add(l); }
    }

    const [, mes, dia] = D.split("-"), semana = SEMANA[new Date(`${D}T12:00:00-03:00`).getDay()], Semana = semana.charAt(0).toUpperCase() + semana.slice(1);
    const hIni = Number(String(t.horario || "").match(/(\d{1,2})h/)?.[1] || 14);
    const local = [t.local_nome, t.endereco].filter(Boolean).join(", ");
    const agora = simular ? new Date(`${hoje}T${String(h).padStart(2, "0")}:30:00-03:00`).getTime() : Date.now();
    const naoComprou = (id: string) => !pago.has(id);
    const fora = (l: any) => l.stage_id === ETAPA.perdido || l.stage_id === ETAPA.foraPerfil;
    const horasDesde = (id: string) => (agora - (criado.get(id) || agora)) / 3600000;
    const dor = (l: any) => String(l.main_pain || "").replace(/\s+/g, " ").trim().replace(/[.!?]+$/, "").slice(0, 140);

    // deno-lint-ignore no-explicit-any
    const link = (l: any) => `${LINK_VAGA}${promessaDe.has(l.id) ? `?p=${promessaDe.get(l.id)}` : ""}`;
    const etapas: { chave: string; desligada?: boolean; quem: (id: string, l: any) => boolean; texto: (n: string, l: any) => string; novaEtapa?: string }[] = [
      // A2 desligada em 01/12/2026: o follow-up de quem não respondeu passou pro agente do mini-evento
      { chave: "A2", desligada: true, quem: (id, l) => naoComprou(id) && abordado.has(id) && !respondeu.has(id) && horasDesde(id) >= 4 && horasDesde(id) < 20 && hoje < D,
        texto: (n, l) => dor(l)
          ? `${n}vi que você respondeu que seu maior desafio hoje é: "${dor(l)}". É exatamente o que a gente trabalha no evento de ${semana}. Quer que eu te mande o link da vaga?`
          : `${n}o evento de ${semana} é mesa de trabalho: você sai com meta, funil e rotina do time definidos pra 2027. Quer que eu te mande o link da vaga?` },
      // A3 desligada em 01/12/2026: o follow-up de quem não respondeu passou pro agente do mini-evento
      { chave: "A3", desligada: true, quem: (id) => naoComprou(id) && abordado.has(id) && !respondeu.has(id) && horasDesde(id) >= 22 && horasDesde(id) < 72 && hoje < ymdMais(D, -1),
        texto: (n, l) => `${n}só pra você ter clareza do que leva pronto na ${semana}: raio-x comercial da sua empresa, mapa de metas de 2027, funil desenhado e rotina do time. São ${t.vagas} vagas e a turma é única. Garante a sua aqui: ${link(l)}` },
      { chave: "A4", quem: (id) => hoje === ymdMais(D, -3) && naoComprou(id) && abordado.has(id) && !respondeu.has(id) && horasDesde(id) >= 4,
        texto: (n, l) => `${n}abrimos hoje as últimas vagas do evento de ${semana}, dia ${dia}/${mes}, ${emCidade(t.cidade)}. Quem entra hoje ainda pega lugar na mesa. Garante a sua: ${link(l)}` },
      { chave: "A5", quem: (id) => hoje === ymdMais(D, -2) && h >= 10 && naoComprou(id) && checkout.has(id) && abordado.has(id) && !respondeu.has(id),
        texto: (n) => `${n}vi que você chegou a abrir o pagamento do evento e não concluiu. Consigo segurar sua vaga até hoje às 18h. Quer fechar no Pix? ${LINK_VAGA}checkout/` },
      { chave: "A6", quem: (id) => hoje === ymdMais(D, -1) && h >= 10 && h < 18 && naoComprou(id) && abordado.has(id) && !respondeu.has(id) && horasDesde(id) >= 4,
        texto: (n, l) => `${n}fecho a lista do evento hoje às 18h pra imprimir o material. Depois disso não consigo incluir. Ainda quer ir? ${link(l)}` },
      // formulário de preparo: cobrança no privado de quem pagou e não respondeu (P2 só 3 horas depois da P1)
      { chave: "P1", quem: (id) => hoje === ymdMais(D, -1) && h >= 14 && pago.has(id) && !erroPrep && !preencheu.has(pago.get(id).id),
        texto: (n, l) => `${n}falta a sua resposta no formulário do evento. É com ele que o Fabrício monta o conteúdo de amanhã em cima do caso de cada um. Leva uns 5 minutos: ${LINK_PREPARO}?i=${pago.get(l.id).id}` },
      { chave: "P2", quem: (id) => hoje === ymdMais(D, -1) && h >= 19 && pago.has(id) && !erroPrep && !preencheu.has(pago.get(id).id) && agora - (feitoEm.get(`${id}:P1`) ?? agora) >= 3 * 3600000,
        texto: (n, l) => `${n}o Fabrício está fechando o conteúdo de amanhã agora à noite e ainda não tem o seu caso. Se responder até as 20h, entra. É esse aqui: ${LINK_PREPARO}?i=${pago.get(l.id).id}` },
      // sem endereço cadastrado na turma a mensagem da véspera não sai (aparece em "sem_endereco" no resumo)
      { chave: "B3", quem: (id) => hoje === ymdMais(D, -1) && h >= 17 && pago.has(id) && !!t.endereco,
        texto: (n) => `${n}é amanhã. ${Semana}, ${dia}/${mes}, das ${t.horario}. Local: ${local}.${t.mapa_url ? ` Mapa: ${t.mapa_url}` : ""} O credenciamento abre 30 minutos antes. Traz notebook ou caderno e os números do seu comercial. Confirma presença com um OK?` },
      { chave: "B4", quem: (id) => hoje === D && h >= 9 && h < hIni && pago.has(id),
        texto: (n) => `Bom dia${n ? `, ${n.replace(/, $/, "")}` : ""}. É hoje. O credenciamento abre às ${hIni - 1}h30 e a gente começa às ${hIni}h em ponto. Te espero lá.` },
      // C1 não vai pra quem já marcou a call no próprio evento (QR): pedir horário a quem já tem horário saiu em 11/12/2026 pra 7 pessoas
      { chave: "C1", quem: (id, l) => hoje === ymdMais(D, 1) && h >= 10 && pago.has(id) && !!pago.get(id).presente_em && ![etapa(6), etapa(7), etapa(8)].includes(l.stage_id),
        texto: (n) => `${n}foi muito bom ter você no evento. Quero olhar com você o plano que montou e definir os próximos passos. Qual o melhor horário pra uma conversa de 40 minutos com o Fabrício essa semana?` },
      // C2 e C3 desligadas a pedido do Fabrício (11/12/2026): saíram sozinhas no dia seguinte da turma 1 e atropelaram o convite manual da turma seguinte
      { chave: "C2", desligada: true, quem: (id) => hoje === ymdMais(D, 1) && h >= 10 && naoComprou(id) && abordado.has(id), novaEtapa: ETAPA.naoComprou,
        texto: (n) => `${n}vi que você se inscreveu no evento e não conseguiu ir. Qual tem sido sua maior dificuldade no comercial hoje? Se fizer sentido, a gente marca 30 minutos essa semana pra olhar isso.` },
      { chave: "C3", desligada: true, quem: (id) => hoje === ymdMais(D, 1) && h >= 10 && pago.has(id) && !pago.get(id).presente_em, novaEtapa: etapa(10),
        texto: (n) => `${n}senti sua falta no evento. Sua vaga vale pra próxima turma. Enquanto isso, quer que a gente olhe seu comercial em uma conversa rápida essa semana?` },
    ];
    if (hoje === ymdMais(D, -1) && h >= 17 && !t.endereco && pago.size) resumo.sem_endereco = pago.size;

    // véspera: formulário no grupo às 9h e resumo das respostas pro Fabrício às 20h
    if (hoje === ymdMais(D, -1) && pago.size) {
      const unicas: [string, string, string | null][] = [];
      if (h >= 9 && h < 14 && t.grupo_jid) unicas.push(["G1", t.grupo_jid, textoGrupoPreparo(semana, hIni)]);
      if (h >= 20) unicas.push(["R1", AVISO_PARA, await resumoPreparo(sb, t, [...pago.values()])]);
      for (const [chave, destino, texto] of unicas) {
        if (!texto) continue;
        if (simular) { previa.push({ chave, nome: destino, texto }); continue; }
        if (await mandarUnica(sb, t, chave, destino, texto) === "enviado") resumo[chave] = 1;
      }
    }

    for (const e of etapas) {
      if (e.desligada) continue;
      for (const id of ids) {
        const l = leads.get(id);
        if (!l || fora(l) || feito.has(`${id}:${e.chave}`) || !e.quem(id, l)) continue;
        const i = pago.get(id);
        const nome = primeiroNome(i?.nome || l.name);
        const texto = e.texto(nome ? `${nome}, ` : "", l).replace(/^([a-zà-ú])/, (c) => c.toUpperCase());
        if (simular) { previa.push({ chave: e.chave, nome: l.name, texto }); resumo[e.chave] = (resumo[e.chave] || 0) + 1; continue; }
        if (enviados >= limite) { resumo.na_fila = (resumo.na_fila || 0) + 1; continue; }
        let r: { ok: boolean; motivo?: string };
        try { r = await mandarWhatsApp(sb, { leadId: id, nome: l.name, telefone: i?.telefone || l.phone, texto, soConversaNova: false }); }
        catch (x) { r = { ok: false, motivo: String((x as Error).message || x).slice(0, 120) }; }
        // registra mesmo quando falha, pra não ficar tentando a cada 5 minutos
        await sb.from("miniev_eventos").insert({ turma_id: t.id, tipo: "whatsapp_trilha", lead_id: id, dados: { chave: e.chave, ok: r.ok, motivo: r.motivo || null } });
        feito.add(`${id}:${e.chave}`);
        if (r.ok) {
          enviados++; resumo[e.chave] = (resumo[e.chave] || 0) + 1;
          if (e.novaEtapa && ANTES_DO_PAGO.has(l.stage_id) || (e.chave === "C3" && l.stage_id === ETAPA.pago)) await sb.from("crm_leads").update({ stage_id: e.novaEtapa }).eq("id", id);
          await new Promise((ok) => setTimeout(ok, 2500));
        } else resumo.falhas = (resumo.falhas || 0) + 1;
      }
    }
  }
  return simular ? { simulacao: true, resumo, previa: previa.slice(0, 40) } : { enviados, resumo };
}

// ── Formulário de preparo (02/12/2026) ──────────────────────────────────────
// Fabrício: "enviar 1 dia antes no grupo do evento na parte da manhã, e quem não preencher, cobrar no privado".
// Véspera: 9h no grupo, 14h e 19h no privado de quem pagou e não respondeu (trilhas P1 e P2), 20h resumo pro Fabrício.
const LINK_PREPARO = `${SITE}/evento/preparo/`;
const TRAVAS = ["Gerar mais leads", "Responder o lead rápido", "Converter mais", "Fazer follow-up", "Aumentar o ticket", "Contratar e treinar vendedor", "Cobrar e gerir o time", "Depende tudo de mim", "Não meço os números"];
const CANAIS = ["Indicação", "Tráfego pago", "Instagram orgânico", "Prospecção ativa", "Loja ou ponto físico", "Parceiros", "Outro"];
const listaDe = (v: unknown, ok: string[], max: number) => (Array.isArray(v) ? v : []).map(String).filter((x) => ok.includes(x)).slice(0, max);
const semAcento = (v: unknown) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

async function preparoAbrir(sb: SB, body: Record<string, unknown>) {
  if (!uuidOk(body.i)) return json({ error: "link_invalido" }, 400);
  const { data: i } = await sb.from("miniev_inscricoes").select("id, nome, telefone, status, pessoas").eq("id", String(body.i)).maybeSingle();
  if (!i || i.status !== "pago") return json({ error: "link_invalido" }, 404);
  let busca = sb.from("miniev_preparo").select("respostas").eq("inscricao_id", i.id);
  if (i.pessoas > 1) busca = busca.eq("chave", chaveTel(i.telefone) || "-");
  const { data: r } = await busca.limit(1).maybeSingle();
  return json({ nome: i.nome, telefone: i.telefone, respostas: r?.respostas || null });
}

async function preparoSalvar(sb: SB, body: Record<string, unknown>) {
  if (so(body.site)) return json({ ok: true }); // campo escondido: só robô preenche
  let i: any = null, t: any = null;
  if (uuidOk(body.i)) {
    const { data } = await sb.from("miniev_inscricoes").select("id, turma_id, lead_id, nome, telefone, status, pessoas").eq("id", String(body.i)).eq("status", "pago").maybeSingle();
    i = data;
    if (i) t = (await sb.from("miniev_turmas").select("id, data_evento").eq("id", i.turma_id).maybeSingle()).data;
  }
  if (!t) t = await turmaPorSlug(sb, body.slug);
  if (!t) return json({ error: "turma_nao_encontrada" }, 404);
  if (ymdBR(Date.now()) > String(t.data_evento)) return json({ error: "encerrado" }, 400);
  const nome = so(body.nome, 120), telefone = digitos(body.telefone).slice(0, 13), k = chaveTel(telefone);
  if (nome.length < 2) return json({ error: "nome" }, 400);
  if (!k) return json({ error: "telefone_invalido" }, 400);
  const respostas = {
    empresa: so(body.empresa, 300), faturamento: so(body.faturamento, 60), meta: so(body.meta, 60), ticket: so(body.ticket, 60), leads: so(body.leads, 60), vendas: so(body.vendas, 60),
    time: so(body.time, 300), canais: listaDe(body.canais, CANAIS, 7), travas: listaDe(body.travas, TRAVAS, 3),
    controle: so(body.controle, 40), ia: so(body.ia, 40), resolver: so(body.resolver, 800), tentou: so(body.tentou, 800), pergunta: so(body.pergunta, 800),
  };
  if (!respostas.empresa || !respostas.faturamento || !respostas.travas.length || !respostas.resolver) return json({ error: "faltam_respostas" }, 400);
  if (!i) {
    // link do grupo: acha a compra pelo telefone; se a pessoa usou outro número, pelo nome completo igual (só quando é um único)
    const { data } = await sb.from("miniev_inscricoes").select("id, lead_id, nome, telefone, pessoas, acompanhantes, socio_nome").eq("turma_id", t.id).eq("status", "pago").limit(500);
    const iguais = (data || []).filter((x: any) => semAcento(nome).includes(" ") && [x.nome, x.socio_nome, ...(x.acompanhantes || [])].some((y) => semAcento(y) === semAcento(nome)));
    i = (data || []).find((x: any) => chaveTel(x.telefone) === k) || (iguais.length === 1 ? iguais[0] : null);
  }
  // uma resposta por pessoa: no ingresso individual vale a compra; no de 2 ou 3, o telefone de cada um
  const { data: mesma } = await sb.from("miniev_preparo").select("id, inscricao_id, chave").eq("turma_id", t.id).or(i && !(i.pessoas > 1) ? `inscricao_id.eq.${i.id},chave.eq.${k}` : `chave.eq.${k}`).limit(2);
  const ja = (mesma || []).find((x: any) => i && !(i.pessoas > 1) && x.inscricao_id === i.id) || (mesma || [])[0] || null;
  if (!ja && !i) {
    const { count } = await sb.from("miniev_preparo").select("id", { count: "exact", head: true }).eq("turma_id", t.id).is("inscricao_id", null);
    if ((count || 0) >= 40) return json({ error: "limite" }, 429);
  }
  const linha = { nome, telefone, respostas, inscricao_id: i?.id || ja?.inscricao_id || null, lead_id: i?.lead_id || null, atualizado_em: new Date().toISOString() };
  const { error } = ja
    ? await sb.from("miniev_preparo").update(linha).eq("id", ja.id)
    : await sb.from("miniev_preparo").insert({ ...linha, turma_id: t.id, chave: k });
  if (error) { console.error("[mini-evento] preparo", error); return json({ error: "nao_gravou" }, 500); }
  if (!ja) await sb.from("miniev_eventos").insert({ turma_id: t.id, tipo: "preparo_respondido", lead_id: i?.lead_id || null, inscricao_id: i?.id || null, dados: { nome } });
  return json({ ok: true });
}

const textoGrupoPreparo = (semana: string, hIni: number) =>
  `Bom dia, turma. Amanhã a gente se encontra às ${hIni}h.\n\nEu monto o conteúdo em cima da realidade de quem vai estar na sala, então preciso que cada um responda esse formulário hoje. Leva uns 5 minutos:\n\n${LINK_PREPARO}\n\nQuem responde tem o próprio caso considerado no que eu vou trabalhar na ${semana}. Assim que preencher, manda um OK aqui no grupo.`;

/** Mensagem única por turma (grupo e resumo). Reserva no banco ANTES de enviar, pra nunca repetir; recusa clara tenta de novo até 5 vezes. */
async function mandarUnica(sb: SB, t: any, chave: string, destino: string, texto: string): Promise<string> {
  const { data: antes, error: e0 } = await sb.from("miniev_eventos").select("id, dados").eq("turma_id", t.id).eq("tipo", "whatsapp_unica").limit(50);
  if (e0) return "erro_leitura";
  const desta = (antes || []).filter((x: any) => x.dados?.chave === chave);
  if (desta.some((x: any) => x.dados?.estado !== "recusado")) return "ja_foi";
  if (desta.length >= 5) return "desistiu";
  const { data: inst } = await sb.from("whatsapp_instances").select("instance_name, api_url, api_key, status").eq("instance_name", INSTANCIA_LEADS).maybeSingle();
  if (!inst?.api_url || inst.status !== "connected") return "numero_desconectado";
  const { data: reserva, error } = await sb.from("miniev_eventos").insert({ turma_id: t.id, tipo: "whatsapp_unica", dados: { chave, estado: "enviando" } }).select("id").single();
  if (error || !reserva) return "erro_reserva";
  let estado = "incerto";
  try {
    const r = await fetch(`${String(inst.api_url).replace(/\/+$/, "")}/message/sendText/${inst.instance_name}`, {
      method: "POST", headers: { apikey: inst.api_key, "Content-Type": "application/json" }, body: JSON.stringify({ number: destino, text: texto }), signal: AbortSignal.timeout(20000),
    });
    estado = r.ok ? "enviado" : "recusado";
  } catch (e) { console.error("[mini-evento] unica", chave, e); }
  await sb.from("miniev_eventos").update({ dados: { chave, estado } }).eq("id", reserva.id);
  if (chave === "G1" && (estado === "incerto" || (estado === "recusado" && desta.length === 4))) {
    await avisarFabricio(sb, `*ATENÇÃO: formulário do evento*\n\nNão consegui confirmar o envio no grupo. Confere lá e, se não saiu, cola você mesmo:\n\n${texto}`);
  }
  return estado;
}

async function resumoPreparo(sb: SB, t: any, pagosLista: any[]) {
  const { data, error } = await sb.from("miniev_preparo").select("inscricao_id, nome, respostas").eq("turma_id", t.id).order("criado_em").limit(200);
  if (error) return null;
  const tem = new Set((data || []).map((x: any) => x.inscricao_id).filter(Boolean));
  const faltam = pagosLista.filter((p) => !tem.has(p.id)).map((p) => p.nome);
  const conta = new Map<string, number>();
  for (const x of data || []) for (const v of x.respostas?.travas || []) conta.set(v, (conta.get(v) || 0) + 1);
  const travas = [...conta.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${v}x ${k}`).join("\n");
  const casos = (data || []).map((x: any) => `*${x.nome}* (${so(x.respostas?.empresa, 60)}): ${so(x.respostas?.resolver, 160)}`).join("\n\n");
  return `*RESPOSTAS DO FORMULÁRIO DO EVENTO*\n\n${(data || []).length} responderam, ${faltam.length} de ${pagosLista.length} pagantes faltam${faltam.length ? `: ${faltam.join(", ")}` : ""}.`
    + (travas ? `\n\n*Onde mais trava*\n${travas}` : "") + (casos ? `\n\n*O que cada um quer resolver*\n\n${casos}` : "") + `\n\nTudo completo no painel, aba Respostas: ${SITE}/#/crm/mini-eventos`;
}

async function status(sb: SB, body: Record<string, unknown>) {
  const id = so(body.id, 40);
  if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: "id_invalido" }, 400);
  const { data: i } = await sb.from("miniev_inscricoes").select("*").eq("id", id).maybeSingle();
  if (!i) return json({ error: "nao_encontrada" }, 404);
  const st = await conferir(sb, i);
  const { data: t } = await sb.from("miniev_turmas").select("*").eq("id", i.turma_id).maybeSingle();
  const resp: Record<string, unknown> = { status: st, valor_cents: i.valor_cents, primeiro_nome: String(i.nome || "").split(" ")[0] };
  // Endereço e grupo só pra quem pagou
  if (st === "pago" && t) Object.assign(resp, { local_nome: t.local_nome, endereco: t.endereco, mapa_url: t.mapa_url, grupo_whatsapp: t.grupo_whatsapp, data_evento: t.data_evento, horario: t.horario, cidade: t.cidade });
  return json(resp);
}

// Meta ao vivo (25/11/2026): cliques no link, gasto e impressões por anúncio, lidos direto do Meta a cada 2 minutos
// e gravados na turma. O painel usa essa leitura no lugar da sincronização de 2 em 2 horas do CRM.
const META_CONTA = "act_2103286213692801"; // UNV Holdings
const META_API = "https://graph.facebook.com/v21.0/";
async function metaVivo(sb: SB) {
  const corte = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10);
  const { data: turmas } = await sb.from("miniev_turmas").select("id, meta_campaign_ids, meta_vivo_em, meta_dia_em").gte("data_evento", corte);
  const pend = (turmas || []).filter((t: any) => (t.meta_campaign_ids || []).length && (!t.meta_vivo_em || Date.now() - new Date(t.meta_vivo_em).getTime() > 100000)); // lê a cada rodada do cron (2 em 2 minutos)
  if (!pend.length) return { lidas: 0 };
  const { data: conta } = await sb.from("crm_meta_ads_accounts").select("access_token").eq("ad_account_id", META_CONTA).eq("is_connected", true).maybeSingle();
  if (!conta?.access_token) return { erro: "sem_token" };
  const pega = async (path: string, params: Record<string, string>) => {
    const linhas: any[] = [];
    let url: string | null = `${META_API}${path}?${new URLSearchParams({ ...params, limit: "200", access_token: conta.access_token })}`;
    for (let i = 0; url && i < 5; i++) {
      const r = await fetch(url); const j = await r.json();
      if (!r.ok || j.error) throw new Error(`meta ${path}: ${JSON.stringify(j.error || j).slice(0, 200)}`);
      linhas.push(...(j.data || [])); url = j.paging?.next || null;
    }
    return linhas;
  };
  let lidas = 0;
  for (const t of pend) {
    // marca a tentativa antes de ler: se o Meta recusar (limite de chamadas), só tenta de novo em 4 minutos e mantém a última leitura
    await sb.from("miniev_turmas").update({ meta_vivo_em: new Date().toISOString() }).eq("id", t.id);
    const porAd = new Map<string, any>();
    for (const camp of t.meta_campaign_ids) {
      // todos os anúncios da campanha entram, mesmo sem entrega, pra tabela de promessas já nascer completa
      for (const a of await pega(`${camp}/ads`, { fields: "id,name,effective_status,adset{name}" })) porAd.set(a.id, { ad_id: a.id, ad_name: a.name, adset_name: a.adset?.name || "", status: a.effective_status || "", spend: 0, clicks: 0, impressions: 0, reach: 0 });
      for (const x of await pega(`${camp}/insights`, { level: "ad", date_preset: "maximum", fields: "ad_id,ad_name,adset_name,spend,inline_link_clicks,impressions,reach" })) {
        const o = porAd.get(x.ad_id) || { ad_id: x.ad_id, ad_name: x.ad_name, adset_name: x.adset_name };
        porAd.set(x.ad_id, { ...o, spend: Number(x.spend || 0), clicks: Number(x.inline_link_clicks || 0), impressions: Number(x.impressions || 0), reach: Number(x.reach || 0) });
      }
    }
    await sb.from("miniev_turmas").update({ meta_vivo: [...porAd.values()], meta_vivo_em: new Date().toISOString() }).eq("id", t.id);
    lidas++;
    // painel de tráfego (04/12/2026): resultado por dia e por anúncio, de 10 em 10 minutos (o dia de hoje e os anteriores se acertam sozinhos)
    if (!t.meta_dia_em || Date.now() - new Date(t.meta_dia_em).getTime() > 9 * 60000) {
      try {
        const linhas: Record<string, unknown>[] = [];
        const acao = (x: any, tipos: string[]) => Math.max(0, ...((x.actions || []) as any[]).filter((a) => tipos.includes(a.action_type)).map((a) => Number(a.value || 0)));
        for (const camp of t.meta_campaign_ids) {
          for (const x of await pega(`${camp}/insights`, { level: "ad", date_preset: "maximum", time_increment: "1",
            fields: "ad_id,ad_name,adset_name,campaign_id,campaign_name,spend,impressions,reach,inline_link_clicks,actions" })) {
            linhas.push({ turma_id: t.id, data: x.date_start, ad_id: x.ad_id, ad_name: x.ad_name, adset_name: x.adset_name, campaign_id: x.campaign_id, campaign_name: x.campaign_name,
              spend: Number(x.spend || 0), impressions: Number(x.impressions || 0), reach: Number(x.reach || 0), link_clicks: Number(x.inline_link_clicks || 0),
              lpv: acao(x, ["landing_page_view"]), leads_meta: acao(x, ["lead", "offsite_conversion.fb_pixel_lead"]),
              checkouts_meta: acao(x, ["initiate_checkout", "offsite_conversion.fb_pixel_initiate_checkout"]), compras_meta: acao(x, ["purchase", "offsite_conversion.fb_pixel_purchase"]),
              atualizado_em: new Date().toISOString() });
          }
        }
        for (let i = 0; i < linhas.length; i += 200) {
          const { error } = await sb.from("miniev_meta_dia").upsert(linhas.slice(i, i + 200), { onConflict: "turma_id,ad_id,data" });
          if (error) throw error;
        }
        await sb.from("miniev_turmas").update({ meta_dia_em: new Date().toISOString() }).eq("id", t.id);
      } catch (e) { console.error("[mini-evento] meta por dia", e); }
    }
  }
  return { lidas };
}

/** Compra no Meta pelo servidor (02/12/2026): a 1ª compra real (Pix) não chegou ao Meta, porque o Purchase só saía
 *  do pixel na página de obrigado e quem paga no app do banco nem sempre volta pra ela. A cada rodada, toda inscrição paga
 *  nos últimos 7 dias sem Purchase aceito no meta_capi_log vai pela meta-capi com o MESMO código do pixel
 *  ("miniev-<inscrição>"), então se o navegador também mandou o Meta junta os dois e conta uma compra só. */
async function comprasNoMeta(sb: SB) {
  const segredo = Deno.env.get("CAPI_HOOK_SECRET");
  if (!segredo) return { erro: "sem CAPI_HOOK_SECRET" };
  const { data } = await sb.from("miniev_inscricoes").select("id, lead_id, valor_cents, pago_em, rastro").eq("status", "pago")
    .not("lead_id", "is", null).gte("pago_em", new Date(Date.now() - 7 * 86400000).toISOString()).limit(50);
  let enviadas = 0;
  for (const i of data || []) {
    const event_id = `miniev-${i.id}`;
    const { data: ja } = await sb.from("meta_capi_log").select("id").eq("event_id", event_id).eq("status_code", 200).limit(1);
    if (ja?.length) continue;
    try {
      await fetch(`${SUPABASE_URL}/functions/v1/meta-capi`, {
        method: "POST", headers: { "Content-Type": "application/json", "x-capi-secret": segredo },
        body: JSON.stringify({ lead_id: i.lead_id, event_name: "Purchase", value: i.valor_cents / 100, currency: "BRL", event_id,
          event_time: Math.floor(new Date(i.pago_em).getTime() / 1000),
          // sem fbc no checkout, a meta-capi usa o fbclid guardado no lead
          ...(i.rastro?.ua ? { web: { ...i.rastro, url: i.rastro.url || `${SITE}/evento/checkout/` } } : {}) }),
        signal: AbortSignal.timeout(8000),
      });
      enviadas++;
    } catch (e) { console.error("[mini-evento] compra no meta", i.id, e); }
  }
  return { enviadas };
}

async function conferirPendentes(sb: SB) {
  const { data } = await sb.from("miniev_inscricoes").select("*").eq("status", "checkout")
    .gte("criado_em", new Date(Date.now() - 3 * 86400000).toISOString()).order("criado_em", { ascending: false }).limit(60);
  let n = 0;
  for (const i of data || []) {
    try { if (await conferir(sb, i) === "pago") n++; } catch (e) { console.error("[mini-evento] conferir", i.id, e); }
  }
  let financeiro: unknown = null;
  try { financeiro = await financeiroPendente(sb); } catch (e) { console.error("[mini-evento] financeiro", e); }
  let whatsapp: any = null, trilha: unknown = null;
  try { whatsapp = await abordarNovos(sb); } catch (e) { console.error("[mini-evento] abordar", e); whatsapp = { erro: String((e as Error).message || e).slice(0, 160) }; }
  try { trilha = await trilhas(sb, Math.max(0, MAX_POR_RODADA - (whatsapp?.enviados || 0))); } catch (e) { console.error("[mini-evento] trilhas", e); trilha = { erro: String((e as Error).message || e).slice(0, 160) }; }
  let compras: unknown = null;
  try { compras = await comprasNoMeta(sb); } catch (e) { console.error("[mini-evento] compras", e); compras = { erro: String((e as Error).message || e).slice(0, 160) }; }
  let meta: unknown = null;
  try { meta = await metaVivo(sb); } catch (e) { console.error("[mini-evento] meta", e); meta = { erro: String((e as Error).message || e).slice(0, 200) }; }
  return json({ conferidos: (data || []).length, pagos: n, financeiro, whatsapp, trilha, compras, meta });
}

// ── Call pelo QR do evento (05/12/2026) ─────────────────────────────────────
// Fabrício: o QR do pitch leva pra /evento/call/. "Lendo o QR code tem que mudar o lead de etapa no funil também,
// dentro do CRM". Quem se identifica no dia do evento vai pra "Presente no evento"; quem marca o horário vai pra
// "Call agendada", com a reunião na agenda Google do Fabrício, a atividade no lead e a confirmação no WhatsApp.
const ETAPA_PRESENTE = etapa(5), ETAPA_CALL = etapa(6), ETAPA_CALL_FEITA = etapa(7), ETAPA_FECHADO = etapa(8);
const ETAPA_REAGENDAR = "098b2b04-4006-4664-823e-46554b23b57c";
/** Etapas de onde o QR puxa pra "Presente no evento" (nunca volta quem já marcou ou fez a call). */
const ANTES_DO_PRESENTE = new Set([etapa(0), etapa(1), etapa(2), etapa(3), etapa(4), etapa(9), etapa(10), etapa(11), etapa(12)]);
const DEPOIS_DA_CALL = new Set([ETAPA_CALL, ETAPA_CALL_FEITA, ETAPA_FECHADO]);
const CALL_MIN = 40;                          // a call de diagnóstico do Alpha tem 40 minutos
const CALL_HORA_INI = 9, CALL_HORA_FIM = 19;  // início das calls entre 9h e 18h
const CALL_DIAS = 3, CALL_DIAS_MAX = 6, CALL_MIN_HORARIOS = 8;
const RESERVA_MIN = 3;                        // segura o horário enquanto a agenda Google é gravada
const FERIADOS_CALL = new Set(["2026-12-08", "2026-12-25", "2027-01-01"]);
const DIAS_SEMANA = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const dowYmd = (ymd: string) => new Date(ymd + "T12:00:00Z").getUTCDay();
const somaDias = (ymd: string, n: number) => ymdBR(Date.parse(ymd + "T12:00:00-03:00") + n * 86400000);
const rotuloDia = (ymd: string) => `${DIAS_SEMANA[dowYmd(ymd)]}, ${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
const diaDeCall = (ymd: string) => { const w = dowYmd(ymd); return w >= 1 && w <= 5 && !FERIADOS_CALL.has(ymd); };
// 09/12/2026 (Fabrício): "pode liberar minha agenda na sexta feira até as 21 horas e no sábado das 13 até as 17 horas".
// Janela própria por turma e dia, em minutos do dia [abre, fecha]; a call tem que terminar até o fecha.
// Esses dias aparecem primeiro; os dias úteis padrão só entram se sobrar pouco horário.
type Janela = [number, number];
const JANELAS_CALL: Record<string, Record<string, Janela>> = {
  "bh-10dez": { "2026-12-11": [9 * 60, 21 * 60], "2026-12-12": [13 * 60, 17 * 60] },
};
const janelaCall = (t: any, ymd: string): Janela | undefined => JANELAS_CALL[String(t?.slug || "")]?.[ymd];

async function staffFabricio(sb: SB) {
  const { data } = await sb.from("onboarding_staff").select("id, name, user_id").eq("id", DONO_FABRICIO).maybeSingle();
  return data;
}
async function livresCall(userId: string, ymd: string, janela?: Janela): Promise<string[] | null> {
  const r = await fetch(`${SUPABASE_URL}/functions/v1/google-calendar?action=freebusy`, {
    method: "POST", headers: { Authorization: `Bearer ${SERVICE_ROLE}`, "Content-Type": "application/json" },
    body: JSON.stringify({ target_user_id: userId, date: ymd, duration_minutes: CALL_MIN }),
  });
  const fb = await r.json().catch(() => ({}));
  if (!r.ok || fb.error || !Array.isArray(fb.availableSlots)) return null;
  const limite = Date.now() + 60 * 60000;
  return (fb.availableSlots as string[]).filter((s) => {
    const h = parseInt(s.split(":")[0], 10), min = h * 60 + parseInt(s.split(":")[1] || "0", 10);
    const naHora = janela ? min >= janela[0] && min + CALL_MIN <= janela[1] : h >= CALL_HORA_INI && h < CALL_HORA_FIM;
    return naHora && Date.parse(`${ymd}T${s}:00-03:00`) >= limite;
  });
}
/** Inícios segurados por outra pessoa agora mesmo (20 pessoas escaneiam o QR ao mesmo tempo). */
async function reservados(sb: SB, turmaId: string, outroLead?: string): Promise<number[]> {
  const desde = Date.now() - RESERVA_MIN * 60000;
  const { data } = await sb.from("miniev_eventos").select("lead_id, dados, em").eq("turma_id", turmaId).eq("tipo", "call_reserva").limit(500);
  return (data || []).filter((x: any) => x.lead_id !== outroLead && (x.dados?.ok || Date.parse(x.em) >= desde)).map((x: any) => Date.parse(String(x.dados?.inicio))).filter((n: number) => n > 0);
}
/** Call de 40 min começando em `ms` bate com alguma reservada? */
const bate = (ms: number, lista: number[]) => lista.some((r) => Math.abs(r - ms) < CALL_MIN * 60000);
async function diasDeCall(sb: SB, t: any, leadId: string) {
  const f = await staffFabricio(sb);
  if (!f?.user_id) return null;
  const hoje = ymdBR(Date.now());
  const proprios = Object.keys(JANELAS_CALL[String(t.slug || "")] || {}).filter((x) => x >= hoje).sort();
  const dias: string[] = [...proprios];
  let d = somaDias(String(t.data_evento), 2);
  if (d < ymdBR(Date.now())) d = ymdBR(Date.now());
  for (let i = 0; i < 30 && dias.length < CALL_DIAS_MAX; i++, d = somaDias(d, 1)) if (diaDeCall(d) && !dias.includes(d)) dias.push(d);
  const pego = await reservados(sb, t.id, leadId);
  const consulta = (ymd: string) => livresCall(f.user_id, ymd, janelaCall(t, ymd)).then((h) => ({ data: ymd, rotulo: rotuloDia(ymd), horarios: h && h.filter((x) => !bate(Date.parse(`${ymd}T${x}:00-03:00`), pego)) }));
  const primeiros = proprios.length || CALL_DIAS;
  const res = await Promise.all(dias.slice(0, primeiros).map(consulta));
  const total = () => res.reduce((n, r) => n + (r.horarios?.length || 0), 0);
  for (let i = primeiros; i < dias.length && total() < CALL_MIN_HORARIOS; i++) res.push(await consulta(dias[i]));
  if (res.every((r) => r.horarios === null)) return null;
  return res.filter((r) => r.horarios && r.horarios.length);
}
async function callFutura(sb: SB, leadId: string) {
  const { data } = await sb.from("crm_activities").select("id, scheduled_at, meeting_link").eq("lead_id", leadId).eq("type", "meeting")
    .not("status", "in", "(cancelled,canceled,no_show)").gte("scheduled_at", new Date().toISOString()).order("scheduled_at").limit(1).maybeSingle();
  return data;
}
const quandoCall = (iso: string) => {
  const ms = Date.parse(iso), ymd = ymdBR(ms);
  return `${rotuloDia(ymd)}, às ${new Date(ms).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}`;
};

/** Acha (ou cria, com o nome) o lead de quem leu o QR. No dia do evento, leva pra "Presente no evento". */
async function leadDoQr(sb: SB, t: any, body: Record<string, unknown>) {
  const tel = digitos(body.telefone).slice(0, 13), k = chaveTel(tel);
  if (!k) return { erro: "telefone_invalido" };
  let l: any = await acharLead(sb, k);
  if (l) l = (await sb.from("crm_leads").select("id, name, phone, email, company, stage_id").eq("id", l.id).maybeSingle()).data;
  if (!l) {
    const nome = so(body.nome, 120);
    if (nome.length < 2) return { erro: "precisa_nome" };
    // acompanhante ou sócio que veio sem lead próprio: nasce aqui, sem entrar nas mensagens de venda do ingresso
    const { data: criado, error } = await sb.from("crm_leads").insert({
      name: nome, phone: tel.replace(/^55(?=\d{10,11}$)/, ""), company: so(body.empresa, 160) || null, pipeline_id: PIPELINE, stage_id: ETAPA_PRESENTE,
      origin_id: ORIGEM, origin: "QR do evento", owner_staff_id: DONO_FABRICIO, entered_pipeline_at: new Date().toISOString(),
      notes: `Entrou pelo QR code da call no evento (${quando()}) · ${t.nome}`, utm_source: "qr-evento", utm_campaign: "mini-evento",
    }).select("id, name, phone, email, company, stage_id").single();
    if (error || !criado) { console.error("[mini-evento] lead do qr", error); return { erro: "falha_lead" }; }
    await sb.from("crm_lead_tags").insert({ lead_id: criado.id, tag_id: tagDaTurma(t) }).then((x: any) => { if (x.error) console.error("[mini-evento] tag", x.error); });
    l = criado;
  }
  const hoje = ymdBR(Date.now());
  if (hoje === String(t.data_evento) && ANTES_DO_PRESENTE.has(l.stage_id)) {
    const { error } = await sb.from("crm_leads").update({ stage_id: ETAPA_PRESENTE, closed_at: null, loss_reason_id: null }).eq("id", l.id);
    if (!error) l.stage_id = ETAPA_PRESENTE;
  }
  const { data: ja } = await sb.from("miniev_eventos").select("id").eq("turma_id", t.id).eq("tipo", "qr_lido").eq("lead_id", l.id).limit(1);
  if (!ja?.length) await sb.from("miniev_eventos").insert({ turma_id: t.id, tipo: "qr_lido", lead_id: l.id, dados: { nome: l.name } });
  return { lead: l };
}

async function callAbrir(sb: SB, body: Record<string, unknown>) {
  const t = await turmaPorSlug(sb, body.slug);
  if (!t) return json({ error: "turma_nao_encontrada" }, 404);
  const r = await leadDoQr(sb, t, body);
  if (r.erro) return json({ error: r.erro }, r.erro === "falha_lead" ? 500 : 400);
  const l = r.lead;
  const ja = await callFutura(sb, l.id);
  if (ja) return json({ nome: primeiroNome(l.name), marcada: { quando: quandoCall(ja.scheduled_at), link: ja.meeting_link } });
  const dias = await diasDeCall(sb, t, l.id);
  if (!dias) return json({ nome: primeiroNome(l.name), error: "agenda_indisponivel" }, 503);
  return json({ nome: primeiroNome(l.name), duracao: CALL_MIN, dias });
}

async function callAgendar(sb: SB, body: Record<string, unknown>) {
  const t = await turmaPorSlug(sb, body.slug);
  if (!t) return json({ error: "turma_nao_encontrada" }, 404);
  const ymd = so(body.data, 10), hora = so(body.hora, 5);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd) || !/^\d{2}:\d{2}$/.test(hora) || !(diaDeCall(ymd) || janelaCall(t, ymd))) return json({ error: "horario_invalido" }, 400);
  const r = await leadDoQr(sb, t, body);
  if (r.erro) return json({ error: r.erro }, r.erro === "falha_lead" ? 500 : 400);
  const l = r.lead;
  const ja = await callFutura(sb, l.id);
  if (ja) return json({ ok: true, ja_tinha: true, quando: quandoCall(ja.scheduled_at), link: ja.meeting_link });

  const f = await staffFabricio(sb);
  if (!f?.user_id) return json({ error: "agenda_indisponivel" }, 503);
  const ini = new Date(`${ymd}T${hora}:00-03:00`), inicio = ini.toISOString();
  if (bate(ini.getTime(), await reservados(sb, t.id, l.id))) return json({ error: "horario_ocupado" }, 409);
  const livres = await livresCall(f.user_id, ymd, janelaCall(t, ymd));
  if (!livres || !livres.includes(hora)) return json({ error: "horario_ocupado" }, 409);

  // reserva no banco e confere quem chegou primeiro, antes de gravar na agenda Google
  const { data: minha } = await sb.from("miniev_eventos").insert({ turma_id: t.id, tipo: "call_reserva", lead_id: l.id, dados: { inicio } }).select("id").single();
  const desde = new Date(Date.now() - RESERVA_MIN * 60000).toISOString();
  const { data: fila } = await sb.from("miniev_eventos").select("id, lead_id, dados, em").eq("turma_id", t.id).eq("tipo", "call_reserva").limit(500);
  const disputa = (fila || []).filter((x: any) => bate(Date.parse(String(x.dados?.inicio)), [ini.getTime()]) && (x.dados?.ok || Date.parse(x.em) >= Date.parse(desde)))
    .sort((a: any, b: any) => (a.dados?.ok ? -1 : 0) - (b.dados?.ok ? -1 : 0) || String(a.em).localeCompare(String(b.em)) || String(a.id).localeCompare(String(b.id)));
  const solta = () => minha && sb.from("miniev_eventos").delete().eq("id", minha.id);
  if (!minha || disputa[0]?.id !== minha.id) { await solta(); return json({ error: "horario_ocupado" }, 409); }

  const fim = new Date(ini.getTime() + CALL_MIN * 60000);
  const titulo = `Mastermind Alpha | ${l.company || l.name} + Fabrício (UNV)`;
  const descr = `Call de diagnóstico marcada pelo QR code no mini-evento (${t.nome}).\n\nLead: ${l.name}\nWhatsApp: ${l.phone}\n\nCRM: ${SITE}/#/crm/leads/${l.id}`;
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(l.email || "")) ? String(l.email) : "";
  const g = await fetch(`${SUPABASE_URL}/functions/v1/google-calendar?action=create-event`, {
    method: "POST", headers: { Authorization: `Bearer ${SERVICE_ROLE}`, "Content-Type": "application/json" },
    body: JSON.stringify({ title: titulo, description: descr, startDateTime: inicio, endDateTime: fim.toISOString(), target_user_id: f.user_id, ...(email ? { attendees: [email] } : {}) }),
  });
  const ev = await g.json().catch(() => ({}));
  if (!g.ok || ev.error) { console.error("[mini-evento] agenda", ev); await solta(); return json({ error: "falha_agenda" }, 502); }
  await sb.from("miniev_eventos").update({ dados: { inicio, ok: true } }).eq("id", minha.id);

  const link = ev.event?.meetingLink || null;
  await sb.from("crm_activities").insert({
    lead_id: l.id, type: "meeting", title: titulo, scheduled_at: inicio, status: "pending", responsible_staff_id: f.id,
    description: "Call do Mastermind Alpha marcada pelo próprio participante no QR code do evento", ai_agent_id: AGENTE,
    meeting_link: link, google_calendar_event_id: ev.event?.id || null, google_calendar_user_id: f.user_id,
  }).then((x: any) => { if (x.error) console.error("[mini-evento] atividade", x.error); });
  const upd: Record<string, unknown> = { owner_staff_id: f.id, closer_staff_id: f.id, scheduled_at: inicio };
  if (!DEPOIS_DA_CALL.has(l.stage_id) || l.stage_id === ETAPA_REAGENDAR) Object.assign(upd, { stage_id: ETAPA_CALL, closed_at: null, loss_reason_id: null });
  await sb.from("crm_leads").update(upd).eq("id", l.id);
  await sb.from("miniev_eventos").insert({ turma_id: t.id, tipo: "call_agendada", lead_id: l.id, dados: { inicio, nome: l.name } });

  const nome = primeiroNome(l.name), q = quandoCall(inicio);
  const texto = `${nome ? `${nome}, ` : ""}aqui é do time do Fabrício Nunnes. Sua conversa com o Fabrício ficou marcada pra ${q}, com 40 minutos.\n\nNela ele olha os números da sua empresa e mostra como o Mastermind Alpha entraria no seu comercial.${link ? `\n\nLink da reunião: ${link}` : ""}\n\nVocê vai entrar pelo computador ou pelo celular?`;
  const w = await mandarWhatsApp(sb, { leadId: l.id, nome: l.name, telefone: String(l.phone || body.telefone), texto, soConversaNova: false }).catch((e) => ({ ok: false, motivo: String(e) }));
  if (!w.ok) console.error("[mini-evento] confirmação da call", w.motivo);
  return json({ ok: true, quando: q, link });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const body = await req.json().catch(() => ({}));
    const sb = createClient(SUPABASE_URL, SERVICE_ROLE);
    switch (body.action) {
      case "turma": return await turma(sb, body);
      case "lead": return await lead(sb, body, req);
      case "visita": return await visita(sb, body, req.headers.get("user-agent") || "");
      case "quiz": return await quizEtapa(sb, body, req.headers.get("user-agent") || "");
      case "quiz_resposta": return await quizResposta(sb, body);
      case "checkout": return await checkout(sb, body, req);
      case "status": return await status(sb, body);
      case "preparo_abrir": return await preparoAbrir(sb, body);
      case "preparo_salvar": return await preparoSalvar(sb, body);
      case "call_abrir": return await callAbrir(sb, body);
      case "call_agendar": return await callAgendar(sb, body);
      case "conferir": return await conferirPendentes(sb);
      case "simular_trilhas": {
        // só mostra o que sairia em tal dia e hora; não envia nada. Exige a chave de serviço do projeto.
        // a chave enviada precisa conseguir rodar uma função restrita ao serviço (o projeto tem chave nova e antiga)
        const chave = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
        const teste = chave ? await createClient(SUPABASE_URL, chave).rpc("miniev_painel_interno", { p_slug: "-" }) : { error: true };
        if (teste.error) return json({ error: "sem_acesso" }, 403);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(so(body.hoje, 10))) return json({ error: "hoje_invalido" }, 400);
        return json(await trilhas(sb, 0, { hoje: so(body.hoje, 10), hora: Number(body.hora) || 10 }));
      }
      default: return json({ error: "acao_invalida" }, 400);
    }
  } catch (e) {
    console.error("[mini-evento]", e);
    return json({ error: "erro_interno" }, 500);
  }
});
