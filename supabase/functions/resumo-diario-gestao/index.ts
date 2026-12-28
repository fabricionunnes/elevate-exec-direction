// resumo-diario-gestao: resumo comercial DIÁRIO do cliente, no tom do Marcelo,
// enviado SEMPRE no GRUPO DE GESTÃO do cliente (nunca no privado do dono).
// Lê os KPIs lançados no dia (kpi_entries) por empresa, compara com a média dos
// últimos 7 dias e a IA monta 5-7 linhas: números do dia, 1 alerta, 1 ação.
// Objetivo: virar hábito de gestão diário = anti-churn.
//
// Modos (body):
//   {} ou {test:true}  -> PREVIEW: gera e manda TUDO pro WhatsApp do Fabrício
//                          (com o nome de cada empresa), pra aprovar o conteúdo.
//   {live:true}        -> manda cada resumo pro GRUPO DE GESTÃO da empresa.
//   {companyId, live?} -> só uma empresa (preview por padrão).
//   {aposPdf:true, companyId, dry:true, refDay?} -> prévia da análise e do ranking que saem depois do PDF de vendas.
//   {limit:N}          -> limita quantas empresas processa (default 8 no preview).
//
// Cockpit do Diretor (etapa 4, 24/12/2026): empresa com projeto do Cockpit em andamento NÃO passa pela IA.
// O resumo é o resumoSemIA + mês contra a meta, falta por dia útil e quem está abaixo de 85% do ritmo
// (cockpit_numeros_mes, mesmas regras do painel). Sem número no dia, não sai nada (nunca cobra lançamento).
// A leitura da semana (cockpit_leituras_semana, gerada segunda 8h no banco) sai aqui no grupo de gestão
// só com cockpit_avisos_config.leitura_semana_envio ligado. As demais empresas seguem exatamente como antes.
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { empresasDoCockpit } from "../_cockpit/cockpit.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const ALERT_PHONE = "5531989840003"; // Fabrício (preview)
const MODEL = "claude-haiku-4-5";

function brToday(): string {
  const br = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  return `${br.getFullYear()}-${String(br.getMonth() + 1).padStart(2, "0")}-${String(br.getDate()).padStart(2, "0")}`;
}
function easterDate(year: number): Date {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}
/** Feriado nacional brasileiro? Recebe "YYYY-MM-DD" (data BRT). */
function isBrazilHoliday(dateStr: string): boolean {
  const [y, mo, da] = dateStr.split("-").map(Number);
  const fixed = ["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"];
  const mmdd = `${String(mo).padStart(2, "0")}-${String(da).padStart(2, "0")}`;
  if (fixed.includes(mmdd)) return true;
  const easter = easterDate(y);
  const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const offset = (n: number) => { const d = new Date(easter); d.setDate(d.getDate() + n); return key(d); };
  // Carnaval (seg/ter), Sexta-feira Santa, Corpus Christi
  return [offset(-48), offset(-47), offset(-2), offset(60)].includes(dateStr);
}

function daysAgo(iso: string, n: number): string {
  const d = new Date(iso + "T12:00:00");
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const brl = (n: number) => `R$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

/** Envia texto pela instância fabricionunnes (mesma do client-brain). number pode
 * ser telefone (preview) ou group_jid @g.us (grupo de gestão). */
async function sendWhatsApp(supabase: SupabaseClient, number: string, text: string, preferInstance?: string | null): Promise<boolean> {
  try {
    let { data: inst } = await supabase
      .from("whatsapp_instances")
      .select("instance_name, api_url, api_key, status, provider_type")
      .eq("instance_name", preferInstance || "fabricionunnes")
      .eq("status", "connected")
      .maybeSingle();
    if (!inst && preferInstance) {
      // instância escolhida no painel caiu/desconectou: volta pro padrão
      const { data: def } = await supabase
        .from("whatsapp_instances")
        .select("instance_name, api_url, api_key, status, provider_type")
        .eq("instance_name", "fabricionunnes").eq("status", "connected").maybeSingle();
      inst = def;
    }
    if (!inst) {
      const { data: fb } = await supabase
        .from("whatsapp_instances")
        .select("instance_name, api_url, api_key, status, provider_type")
        .eq("status", "connected").eq("is_personal", false).limit(1).maybeSingle();
      inst = fb;
    }
    if (!inst?.api_url || !inst?.api_key) return false;
    let host = "";
    try { host = new URL(inst.api_url).hostname.toLowerCase(); } catch { /* noop */ }
    const isV2 = inst.provider_type === "manager_v2" || host.endsWith(".stevo.chat");
    const url = isV2
      ? `${inst.api_url.replace(/\/manager\/?$/i, "").replace(/\/+$/g, "")}/send/text`
      : `${inst.api_url.replace(/\/+$/g, "")}/message/sendText/${inst.instance_name}`;
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: inst.api_key },
      body: JSON.stringify({ number, text }),
    });
    return resp.ok;
  } catch { return false; }
}

/** Grupo de gestão por company_id (projeto Marcelo, cross-account, só leitura). */
async function fetchGestaoGroups(): Promise<Map<string, { jid: string; name: string }>> {
  const MARCELO_URL = Deno.env.get("MARCELO_SUPABASE_URL") || "";
  const MARCELO_KEY = Deno.env.get("MARCELO_SERVICE_KEY") || "";
  const out = new Map<string, { jid: string; name: string }>();
  if (!MARCELO_URL || !MARCELO_KEY) return out;
  const mh = { apikey: MARCELO_KEY, Authorization: `Bearer ${MARCELO_KEY}` };
  const r = await fetch(`${MARCELO_URL}/rest/v1/marcelo_groups?select=company_id,group_jid,group_name,group_type`, { headers: mh });
  if (!r.ok) return out;
  const groups = await r.json();
  for (const g of groups || []) {
    if (!g.company_id || !g.group_jid) continue;
    const name = String(g.group_name || "");
    const type = String(g.group_type || "").toLowerCase();
    const isBoard = /unv\s*board/i.test(name);
    const isVend = /vend/i.test(type) || /vend/i.test(name);
    const isGestao = /gest/i.test(type) || (!isBoard && !isVend);
    if (!isGestao) continue;
    // Prefere um grupo com "gest" no tipo/nome; senão o primeiro não-board/não-vend.
    const prev = out.get(g.company_id);
    const strong = /gest/i.test(type) || /gest/i.test(name);
    if (!prev || strong) out.set(g.company_id, { jid: g.group_jid, name });
  }
  return out;
}

function classifyKpi(name: string): "faturamento" | "vendas" | "leads" | "atendimentos" | "reunioes" | "outro" {
  const n = name.toLowerCase();
  if (/(faturamento|faturado|receita)/.test(n)) return "faturamento";
  if (/(venda|fechamento)/.test(n)) return "vendas";
  if (/(lead|oportunidade|contato)/.test(n)) return "leads";
  if (/atendimento/.test(n)) return "atendimentos";
  if (/(reuni|call|agendamento)/.test(n)) return "reunioes";
  return "outro";
}

async function buildMetrics(supabase: SupabaseClient, companyId: string, today: string) {
  const { data: kpis } = await supabase
    .from("company_kpis").select("id, name, kpi_type")
    .eq("company_id", companyId).eq("is_active", true);
  if (!kpis?.length) return null;
  const kpiById = new Map(kpis.map((k: any) => [k.id, k]));
  const since = daysAgo(today, 7);

  const { data: entries } = await supabase
    .from("kpi_entries").select("kpi_id, entry_date, value, salesperson_id")
    .eq("company_id", companyId).gte("entry_date", since).lte("entry_date", today);

  // Quem lançou hoje x quem faltou (vendedores ativos da empresa)
  const { data: people } = await supabase
    .from("company_salespeople").select("id, name")
    .eq("company_id", companyId).eq("is_active", true)
    .eq("exclude_from_ranking", false) // canais de integração ficam fora de "lançaram/faltaram"
    .eq("exclude_from_launch_check", false); // quem vende mas não lança no dia a dia (vendas entram pelo CRM)
  const launchedToday = new Set(
    (entries || []).filter((e: any) => e.entry_date === today && e.salesperson_id).map((e: any) => e.salesperson_id),
  );
  const lancaram = (people || []).filter((p: any) => launchedToday.has(p.id)).map((p: any) => String(p.name).trim());
  const faltaram = (people || []).filter((p: any) => !launchedToday.has(p.id)).map((p: any) => String(p.name).trim());

  // Soma por KPI: hoje vs média diária dos 7 dias anteriores (exclui hoje).
  const todaySum = new Map<string, number>();
  const prevSum = new Map<string, number>();
  const prevDays = new Map<string, Set<string>>();
  for (const e of entries || []) {
    const v = Number(e.value || 0);
    if (e.entry_date === today) {
      todaySum.set(e.kpi_id, (todaySum.get(e.kpi_id) || 0) + v);
    } else {
      prevSum.set(e.kpi_id, (prevSum.get(e.kpi_id) || 0) + v);
      if (!prevDays.has(e.kpi_id)) prevDays.set(e.kpi_id, new Set());
      prevDays.get(e.kpi_id)!.add(e.entry_date);
    }
  }
  const hasToday = todaySum.size > 0;
  const rows: any[] = [];
  for (const k of kpis as any[]) {
    const tv = todaySum.get(k.id) || 0;
    const pDaysN = (prevDays.get(k.id)?.size) || 0;
    const avg = pDaysN > 0 ? (prevSum.get(k.id) || 0) / pDaysN : 0;
    if (tv === 0 && avg === 0) continue;
    rows.push({
      nome: k.name,
      cat: classifyKpi(k.name),
      monetario: k.kpi_type === "monetary",
      hoje: tv,
      media7d: Math.round(avg * 10) / 10,
      delta_pct: avg > 0 ? Math.round(((tv - avg) / avg) * 100) : null,
    });
  }
  return { hasToday, rows, lancaram, faltaram };
}

// Texto por IA com reserva (19/11/2026): Anthropic primeiro; se ela falhar (sem crédito, fora do ar,
// limite), tenta o OpenAI. Devolve "" quando nenhuma responde, e quem chama decide o que fazer.
async function textoIA(prompt: string, maxTokens: number, temperature?: number): Promise<string> {
  const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY");
  if (ANTHROPIC_API_KEY) {
    try {
      const resp = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
        body: JSON.stringify({ model: MODEL, max_tokens: maxTokens, ...(temperature != null ? { temperature } : {}), messages: [{ role: "user", content: prompt }] }),
      });
      if (resp.ok) {
        const data = await resp.json();
        logUsoIA("resumo-diario-gestao", "claude-haiku-4-5", (data as any)?.usage);
        const t = (data?.content?.[0]?.text || "").trim();
        if (t) return t;
      } else {
        console.error("resumo-diario-gestao Anthropic", resp.status, (await resp.text()).slice(0, 200), "→ tentando o OpenAI");
      }
    } catch (e) { console.error("resumo-diario-gestao Anthropic", String(e), "→ tentando o OpenAI"); }
  }
  const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
  if (!OPENAI_API_KEY) return "";
  try {
    const resp = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${OPENAI_API_KEY}` },
      body: JSON.stringify({ model: "gpt-4o", max_tokens: maxTokens, ...(temperature != null ? { temperature } : {}), messages: [{ role: "user", content: prompt }] }),
    });
    if (!resp.ok) { console.error("resumo-diario-gestao OpenAI", resp.status, (await resp.text()).slice(0, 200)); return ""; }
    const data = await resp.json();
    const u = (data as any)?.usage;
    logUsoIA("resumo-diario-gestao", "gpt-4o", { input_tokens: u?.prompt_tokens ?? 0, output_tokens: u?.completion_tokens ?? 0 }, { reserva: true });
    return String(data?.choices?.[0]?.message?.content || "").trim();
  } catch (e) { console.error("resumo-diario-gestao OpenAI", String(e)); return ""; }
}

// Resumo montado só com os números, sem IA. Entra quando há lançamento e nenhuma IA respondeu: antes o
// texto caía na cobrança de "painel em branco", acusando a empresa de não ter lançado (Mix Brasil, 19/11/2026).
// "ontem" -> "de ontem", "no sábado" -> "de sábado", "em 20/12" -> "de 20/12"
const refDe = (dayLabel: string) => dayLabel === "hoje" ? "de hoje" : dayLabel === "ontem" ? "de ontem" : dayLabel.replace(/^(no|na|em)\s+/, "de ");
// Rótulo de um dia qualquer em relação a hoje (resumo que sai depois do PDF de vendas).
function rotuloDia(refDay: string): string {
  const hoje = brToday();
  if (refDay === hoje) return "hoje";
  if (refDay === daysAgo(hoje, 1)) return "ontem";
  const dias = Math.round((Date.parse(hoje + "T12:00:00Z") - Date.parse(refDay + "T12:00:00Z")) / 86400000);
  if (dias > 1 && dias <= 6) return ["no domingo", "na segunda", "na terça", "na quarta", "na quinta", "na sexta", "no sábado"][new Date(refDay + "T12:00:00").getDay()];
  return `em ${refDay.slice(8, 10)}/${refDay.slice(5, 7)}`;
}

// Número em formato brasileiro (vírgula decimal, ponto de milhar). Usado só no caminho do Cockpit: o texto
// das outras empresas continua como sempre saiu.
export const numBR = (n: number) => Number(n || 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 });

export function resumoSemIA(companyName: string, metrics: any, dayLabel = "hoje", formatoBR = false): string {
  const sauda = { manhã: "Bom dia", tarde: "Boa tarde", noite: "Boa noite" }[brDayPeriod()];
  const ref = refDe(dayLabel);
  const num = (n: number) => (formatoBR ? numBR(n) : String(n));
  const linhas = [...metrics.rows]
    .sort((a: any, b: any) => Number(b.monetario) - Number(a.monetario))
    .slice(0, 8)
    .map((r: any) => {
      const val = r.monetario ? brl(r.hoje) : num(r.hoje);
      const med = r.monetario ? brl(r.media7d) : num(r.media7d);
      const comp = r.delta_pct == null ? "" : ` (média dos 7 dias anteriores: ${med}, ${r.delta_pct >= 0 ? "+" : ""}${r.delta_pct}%)`;
      return `${r.nome}: ${val}${comp}`;
    });
  return `${sauda}, time ${companyName}. Números ${ref}:\n\n${linhas.join("\n")}`;
}

async function generateSummary(companyName: string, metrics: any, dayLabel = "hoje"): Promise<string> {
  const linhas = metrics.rows.map((r: any) => {
    const val = r.monetario ? brl(r.hoje) : String(r.hoje);
    const med = r.monetario ? brl(r.media7d) : String(r.media7d);
    const d = r.delta_pct == null ? "s/ base" : `${r.delta_pct >= 0 ? "+" : ""}${r.delta_pct}% vs média`;
    return `- ${r.nome}: ${dayLabel} ${val} (média 7d ${med}, ${d})`;
  }).join("\n");

  const contexto = dayLabel !== "hoje"
    ? `Escreva o RESUMO do dia já fechado (${dayLabel}) pra mandar NO GRUPO agora de manhã — fale dos números como resultado de ${dayLabel}, nunca como "hoje".`
    : `Escreva o RESUMO DO DIA pra mandar NO GRUPO agora.`;
  const prompt = `Você é Marcelo Almeida, diretor comercial da UNV que acompanha o time do cliente ${companyName} no grupo de gestão do WhatsApp. ${contexto}

Números lançados ${dayLabel} (comparados com a média diária dos 7 dias anteriores):
${linhas}

Regras de escrita:
- Tom de diretor comercial: direto, humano, sem emoji, sem enrolação, português do Brasil.
- 5 a 7 linhas no máximo. Comece com uma saudação curta ao time.
- Traga os números que importam (faturamento, vendas, leads/atendimentos).
- Destaque 1 ponto de atenção (a maior queda) OU 1 vitória (a maior alta).
- Termine com 1 ação concreta pra ${dayLabel !== "hoje" ? "HOJE (o dia está começando)" : "amanhã"} — de EXECUÇÃO (ex: follow-up nos deals parados, revisar propostas em aberto, priorizar a lista de leads).
- NUNCA marque, prometa ou sugira reunião, call ou compromisso com dia/horário — você não tem acesso à agenda de ninguém. Se o dia pediu conversa, no máximo diga que o consultor vai alinhar com o time, sem hora marcada.
- Não invente número que não está na lista. Não use markdown, só texto corrido/linhas.
- Varie a construção do texto a cada dia — essa mensagem sai diariamente e não pode parecer repetida.`;

  return await textoIA(prompt, 500);
}

// ── Planilha diária (23/11/2026): empresa em que a gestão manda no grupo o quadro "acompanhamento de
// vendas diário". A função kpi-planilha-diaria lê o print, alimenta o Nexus e chama este resumo com os
// números do quadro (body.aposPlanilha). Aqui não existe "faltou lançar": a fonte é o quadro.
type PlanilhaDia = {
  dia: string; meta_dia: number | null; vendido_dia: number; vendido_mes: number;
  linhas: { nome: string; meta_dia: number | null; vendido_dia: number; vendido_total: number }[];
};
function planilhaFatos(p: PlanilhaDia) {
  const venderam = p.linhas.filter((l) => l.vendido_dia > 0).sort((a, b) => b.vendido_dia - a.vendido_dia);
  const semVendaHoje = p.linhas.filter((l) => l.vendido_dia <= 0 && l.vendido_total > 0).map((l) => l.nome);
  const zeradosNoMes = p.linhas.filter((l) => l.vendido_dia <= 0 && l.vendido_total <= 0).map((l) => l.nome);
  const top = [...p.linhas].filter((l) => l.vendido_total > 0).sort((a, b) => b.vendido_total - a.vendido_total).slice(0, 3);
  const pctDia = p.meta_dia && p.meta_dia > 0 ? Math.round((p.vendido_dia / p.meta_dia) * 100) : null;
  return { venderam, semVendaHoje, zeradosNoMes, top, pctDia };
}
function resumoPlanilhaSemIA(companyName: string, p: PlanilhaDia): string {
  const sauda = { manhã: "Bom dia", tarde: "Boa tarde", noite: "Boa noite" }[brDayPeriod()];
  const f = planilhaFatos(p);
  const linhas = [
    `Vendido hoje: ${brl(p.vendido_dia)}${f.pctDia != null ? ` (${f.pctDia}% da meta do dia de ${brl(p.meta_dia!)})` : ""}`,
    f.venderam.length ? `Quem vendeu: ${f.venderam.map((l) => `${l.nome} ${brl(l.vendido_dia)}`).join(", ")}` : "Ninguém vendeu hoje.",
    `Acumulado do mês: ${brl(p.vendido_mes)}`,
  ];
  return `${sauda}, time ${companyName}. Fechamento de hoje pelo quadro do grupo:\n\n${linhas.join("\n")}`;
}
async function generatePlanilhaSummary(companyName: string, p: PlanilhaDia): Promise<string> {
  const f = planilhaFatos(p);
  const dados = [
    `- Vendido hoje: ${brl(p.vendido_dia)}${f.pctDia != null ? ` | Meta do dia: ${brl(p.meta_dia!)} (${f.pctDia}% da meta do dia)` : ""}`,
    `- Acumulado do mês: ${brl(p.vendido_mes)}`,
    f.venderam.length
      ? `- Quem vendeu hoje: ${f.venderam.map((l) => `${l.nome} ${brl(l.vendido_dia)}${l.meta_dia && l.vendido_dia >= l.meta_dia ? " (bateu a meta do dia dela/dele)" : ""}`).join(", ")}`
      : `- Ninguém vendeu hoje.`,
    f.semVendaHoje.length ? `- Sem venda hoje (mas com venda no mês): ${f.semVendaHoje.join(", ")}` : "",
    f.zeradosNoMes.length ? `- Ainda sem nenhuma venda no mês: ${f.zeradosNoMes.join(", ")}` : "",
    f.top.length ? `- Maiores acumulados do mês: ${f.top.map((l) => `${l.nome} ${brl(l.vendido_total)}`).join(", ")}` : "",
  ].filter(Boolean).join("\n");
  const prompt = `Você é Marcelo Almeida, diretor comercial da UNV que acompanha o time do cliente ${companyName} no grupo de gestão do WhatsApp. A gestão acabou de mandar no grupo o quadro de vendas do dia. Escreva o RESUMO DO DIA pra mandar NO GRUPO agora, com base só nesses números.

Números do quadro de hoje:
${dados}

Regras de escrita:
- Tom de diretor comercial: direto, humano, sem emoji, sem enrolação, português do Brasil.
- 5 a 7 linhas no máximo. Agora é ${brDayPeriod()}: comece com a saudação certa pro horário, curta, ao time.
- Traga o vendido do dia contra a meta do dia, o acumulado do mês e cite pelo nome TODOS que venderam hoje, com o valor de cada um.
- Destaque 1 vitória (quem puxou o dia) OU 1 ponto de atenção (dia abaixo da meta, gente sem venda).
- Termine com 1 ação concreta pra amanhã, de EXECUÇÃO (ex: follow-up nas análises em aberto, retomar quem ficou de responder, priorizar a lista de leads).
- Os números vieram do quadro que a própria gestão mandou: NÃO peça lançamento no sistema e não diga que faltou lançar.
- O quadro não traz quantidade de vendas: fale só de valores em reais e não invente número de vendas.
- NUNCA marque, prometa ou sugira reunião, call ou compromisso com dia/horário.
- Não invente número que não está na lista. Não use markdown, só texto corrido/linhas.
- Varie a construção do texto a cada dia: essa mensagem sai diariamente e não pode parecer repetida.`;
  return await textoIA(prompt, 500);
}
const NUDGE_PLANILHA: ((c: string, s: string) => string)[] = [
  (c, s) => `${s}, time ${c}. Ainda não recebi o quadro de vendas de hoje aqui no grupo. Manda o print do acompanhamento que eu fecho o dia e devolvo a leitura.`,
  (c, s) => `${s}, ${c}. Fiquei sem o acompanhamento de vendas de hoje. Assim que o quadro chegar aqui no grupo eu atualizo os números e mando o resumo do dia.`,
  (c, s) => `${s}, time ${c}. O quadro de vendas de hoje ainda não apareceu por aqui. Manda o print quando fechar o dia que eu devolvo o que subiu, o que caiu e onde focar amanhã.`,
  (c, s) => `${s}, ${c}. Hoje o acompanhamento de vendas não chegou no grupo. Me manda o quadro que eu fecho os números do dia com vocês.`,
];
function nudgePlanilha(companyName: string): string {
  const sauda = { manhã: "Bom dia", tarde: "Boa tarde", noite: "Boa noite" }[brDayPeriod()];
  const dayOfYear = Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 0).getTime()) / 86400000);
  return NUDGE_PLANILHA[dayOfYear % NUDGE_PLANILHA.length](companyName, sauda);
}

// Cobrança quando não há número lançado. NÃO pode ser idêntica todos os dias:
// a IA escreve um texto novo (com a saudação certa pro horário); se falhar,
// cai num pool rotacionado por dia+empresa.
function brDayPeriod(): "manhã" | "tarde" | "noite" {
  const h = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" })).getHours();
  return h < 12 ? "manhã" : h < 18 ? "tarde" : "noite";
}
const NUDGE_POOL: ((c: string, s: string, ref: string) => string)[] = [
  (c, s, ref) => `${s}, time ${c}. Os números ${ref} ainda não chegaram aqui. Lança os indicadores no sistema que eu devolvo a leitura comercial de vocês. Gestão sem número é aposta.`,
  (c, s, ref) => `${s}, ${c}. O sistema ainda está sem os indicadores ${ref}. Lança aí que eu te mostro o que subiu, o que caiu e onde focar.`,
  (c, s, ref) => `${s}, time ${c}. Faltou o lançamento dos números ${ref}. Sem eles eu não consigo devolver a leitura do dia, e a gente decide no escuro. Bora lançar.`,
  (c, s, ref) => `${s}, ${c}. Ainda não vi os indicadores ${ref} no sistema. Quem lança número todo dia enxerga o padrão antes do problema. Sobe aí que eu analiso.`,
  (c, s, ref) => `${s}, time ${c}. Cadê os números ${ref}? Lançou, eu leio e devolvo o direcionamento. Não lançou, a reunião vira opinião.`,
  (c, s, ref) => `${s}, ${c}. O sistema está sem os lançamentos ${ref}. Dois minutos pra lançar, e vocês ganham a leitura do dia de volta. Combinado?`,
  (c, s, ref) => `${s}, time ${c}. Passando pra cobrar os indicadores ${ref}, que ainda não caíram aqui. Número lançado é decisão embasada; sem ele é achismo.`,
  (c, s, ref) => `${s}, ${c}. O painel ${ref} ficou em branco até agora. Lança os números que eu te devolvo onde apertar. Consistência no lançamento é metade da gestão.`,
];
function nudgeFallback(companyName: string, dayLabel = "hoje"): string {
  const sauda = { manhã: "Bom dia", tarde: "Boa tarde", noite: "Boa noite" }[brDayPeriod()];
  const ref = dayLabel === "hoje" ? "de hoje" : dayLabel === "ontem" ? "de ontem" : "de sábado";
  const dayOfYear = Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 0).getTime()) / 86400000);
  let hash = 0;
  for (const ch of companyName) hash = (hash + ch.charCodeAt(0)) % 997;
  return NUDGE_POOL[(dayOfYear + hash) % NUDGE_POOL.length](companyName, sauda, ref);
}
async function nudgeText(companyName: string, dayLabel = "hoje"): Promise<string> {
  const periodo = brDayPeriod();
  const ref = dayLabel === "hoje" ? "de HOJE" : (dayLabel === "ontem" ? "de ONTEM" : "do SÁBADO");
  const prompt = `Você é Marcelo Almeida, diretor comercial da UNV, no grupo de gestão do cliente ${companyName} no WhatsApp. Os indicadores ${ref} não foram lançados no sistema. Escreva UMA cobrança curta (2 a 3 frases) pedindo pro time lançar os números ${ref}.

Regras:
- Deixe EXPLÍCITO logo no começo que NENHUM indicador foi lançado ${dayLabel} — zero lançamentos.
- Agora é ${periodo} — use a saudação certa (ou nenhuma).
- Tom de diretor comercial: direto, humano, sem emoji, sem markdown, português do Brasil.
- Diga que com os números você devolve a leitura comercial (o que subiu, o que caiu, onde focar).
- VARIE a construção: essa mensagem sai todo dia e NÃO pode parecer repetida. Não use a frase "Sem número, reunião vira achismo".
- Responda SÓ com o texto final da mensagem.`;
  const text = await textoIA(prompt, 300, 1);
  return text.length > 30 ? text : nudgeFallback(companyName, dayLabel);
}

const MES_NOME = ["janeiro","fevereiro","março","abril","maio","junho","julho","agosto","setembro","outubro","novembro","dezembro"];

/** Dia 1º: fechamento do mês com as flags do time (base = meta do mês que fechou).
 * <70% = Red · 70–100% = Yellow · >100% = Green. Retorna "" se não há flags. */
async function monthlyFlagsBlock(supabase: SupabaseClient, companyId: string): Promise<string> {
  try {
    const { data, error } = await supabase.rpc("get_salesperson_flags", { p_company_id: companyId });
    if (error || !Array.isArray(data) || !data.length) return "";
    const months = Array.from(new Set(data.map((r: any) => r.ref_month))).sort().reverse();
    const latest = months[0];
    const rows = (data as any[]).filter((r) => r.ref_month === latest && r.flag && r.flag !== "none");
    if (!rows.length) return "";
    const [y, m] = String(latest).split("-");
    const mesNome = MES_NOME[Number(m) - 1] || latest;
    const red = rows.filter((r) => r.flag === "red");
    const yellow = rows.filter((r) => r.flag === "yellow");
    const green = rows.filter((r) => r.flag === "green");
    const fmt = (r: any) => `${r.salesperson_name} (${r.pct}%)`;
    const linhas: string[] = [
      ``,
      `*Fechamento de ${mesNome}/${y} — flags do time:* ${green.length} Green, ${yellow.length} Yellow, ${red.length} Red.`,
    ];
    if (green.length) linhas.push(`Green Flag (bateu a meta): ${green.map(fmt).join(", ")}`);
    if (yellow.length) linhas.push(`Yellow Flag (70–100%): ${yellow.map(fmt).join(", ")}`);
    if (red.length) linhas.push(`Red Flag (abaixo de 70%): ${red.map(fmt).join(", ")} — esses precisam de plano de recuperação já na primeira semana.`);
    return linhas.join("\n");
  } catch {
    return "";
  }
}

// ── horário de Brasília: slot atual (HH:MM arredondado p/ :00 ou :30) e dia da semana ──
function brNowSlot(): string {
  const br = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  let h = br.getHours();
  const min = br.getMinutes();
  let m = 0;
  if (min >= 15 && min < 45) m = 30;
  else if (min >= 45) { m = 0; h = (h + 1) % 24; }
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
function brDow(): number {
  return new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" })).getDay();
}
// Horário livre (qualquer HH:MM): está "na hora" se já passou do horário e ainda está
// dentro de 3h (tolera atraso do cron); o reenvio no dia é barrado por company_resumo_sent.
function dueAgora(hhmm: string): boolean {
  const br = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  const agora = br.getHours() * 60 + br.getMinutes();
  const [h, m] = (hhmm || "19:30").split(":").map(Number);
  const alvo = (h || 0) * 60 + (m || 0);
  return agora >= alvo && agora < alvo + 180;
}
// Planilha diária: quanto o agendado espera o quadro depois do horário do resumo.
const ESPERA_PLANILHA_MIN = 90;
function minutosDesde(hhmm: string): number {
  const br = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  const [h, m] = (hhmm || "19:30").split(":").map(Number);
  return br.getHours() * 60 + br.getMinutes() - ((h || 0) * 60 + (m || 0));
}
function hourNum(hhmm: string): number {
  const [h, m] = (hhmm || "19:30").split(":").map(Number);
  return h + (m || 0) / 60;
}

// Quadro da planilha diária que CHEGOU no grupo hoje e não virou número (IA sem crédito, soma que não fecha):
// a cobrança "o quadro não chegou" acusava a gestora à toa (Zenith, 04/12/2026: "Oxe como não?"). Nesse caso
// o grupo não recebe nada e o aviso vai só pro Fabrício (a kpi-planilha-diaria já avisa o motivo).
async function quadroChegouSemLeitura(supabase: SupabaseClient, companyId: string): Promise<string | null> {
  const { data } = await supabase.from("kpi_planilha_log").select("status, created_at")
    .eq("company_id", companyId).in("status", ["erro", "bloqueada", "divergente"])
    .gte("created_at", `${brToday()}T03:00:00Z`).order("created_at", { ascending: false }).limit(1);
  return (data && data[0]?.status) || null;
}

// ── Cockpit do Diretor ─────────────────────────────────────────────────────────────────────────────────
// Empresas do Cockpit nesta chamada (lidas no começo de cada requisição; erro na leitura = conjunto vazio,
// e aí tudo segue como sempre seguiu).
let COCKPIT = new Set<string>();
const pctTxt = (r: number | null | undefined) => (r == null ? "-" : `${Math.round(Number(r) * 100)}%`);
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

// Linhas do mês (sem IA): mês contra a meta, quanto falta por dia útil e quem está abaixo de 85% do ritmo.
export function blocoMesCockpit(n: any, dia: string): string {
  const m = n?.mes || {};
  const fat = Number(m.fat || 0);
  const meta = Number(m.meta || 0);
  if (!(meta > 0)) return `No mês: ${brl(fat)}. Sem meta cadastrada pra comparar.`;
  const linhas = [`No mês: ${brl(fat)} de ${brl(meta)} (${pctTxt(m.pct_meta)} da meta). Ritmo: ${pctTxt(m.ritmo)} do esperado até ${ddmm(dia)}.`];
  const resta = Number(m.dias_restantes || 0);
  if (fat >= meta) linhas.push("Meta do mês batida.");
  else if (resta > 1) linhas.push(`Pra bater a meta: ${brl(Number(m.por_dia || 0))} por dia útil nos ${resta} dias úteis que faltam.`);
  else if (resta === 1) linhas.push(`Pra bater a meta: ${brl(Number(m.por_dia || 0))} no último dia útil do mês.`);
  else linhas.push(`O mês fechou ${brl(Number(m.falta || 0))} abaixo da meta.`);
  if (n?.com_meta_individual) {
    const abaixo = (n.abaixo_85 || []) as any[];
    linhas.push(abaixo.length
      ? `Abaixo de 85% do ritmo: ${abaixo.map((p) => `${p.nome} (${pctTxt(p.ritmo)})`).join(", ")}.`
      : "Todo o time com meta está em 85% do ritmo ou mais.");
  }
  return linhas.join("\n");
}

async function resumoCockpit(supabase: SupabaseClient, c: { id: string; name: string }, today: string, dayLabel: string): Promise<{ text?: string; skipped?: string }> {
  const metrics = await buildMetrics(supabase, c.id, today);
  if (!metrics || !metrics.hasToday || metrics.rows.length === 0) return { skipped: "Cockpit: sem número novo no dia, nada enviado" };
  const { data: n, error } = await supabase.rpc("cockpit_numeros_mes", { p_company: c.id, p_dia: today });
  if (error || !n) return { skipped: `Cockpit: números do mês indisponíveis (${String(error?.message || "sem retorno").slice(0, 120)})` };
  if ((n as any).atrasado) return { skipped: "Cockpit: leitura do sistema de vendas atrasada, nada enviado" };
  return { text: `${resumoSemIA(c.name, metrics, dayLabel, true)}\n\n${blocoMesCockpit(n, today)}` };
}

// Leitura da semana do Cockpit: gerada no banco segunda às 8h (cron cockpit-leitura-semana). Sai aqui no
// grupo de gestão, uma vez, só com a chave geral ligada (começa desligada até o Fabrício aprovar o texto),
// só na segunda de manhã e só se a semana teve lançamento.
async function despacharLeiturasSemana(
  supabase: SupabaseClient,
  companies: { id: string; name: string }[],
  cfgDe: (id: string) => { enabled: boolean; instance: string | null },
  gestaoGroups: Map<string, { jid: string; name: string }>,
  dateBR: string,
): Promise<any[]> {
  if (!COCKPIT.size) return [];
  const br = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  if (br.getDay() !== 1 || br.getHours() < 8 || br.getHours() >= 12) return [];
  const { data: conf } = await supabase.from("cockpit_avisos_config").select("leitura_semana_envio").maybeSingle();
  if ((conf as any)?.leitura_semana_envio !== true) return [{ skipped: "envio da leitura da semana desligado (cockpit_avisos_config)" }];
  const semanaIni = daysAgo(dateBR, 7);
  const { data: pend, error } = await supabase.from("cockpit_leituras_semana")
    .select("id, company_id, texto, dados").eq("semana_ini", semanaIni).is("enviado_em", null);
  if (error) { console.error("cockpit_leituras_semana", error.message); return []; }
  const out: any[] = [];
  for (const l of (pend || []) as any[]) {
    const c = companies.find((x) => x.id === l.company_id);
    const group = gestaoGroups.get(l.company_id);
    const s = cfgDe(l.company_id);
    const pulo = !c || !COCKPIT.has(l.company_id) ? "empresa fora do Cockpit ou inativa"
      : !s.enabled ? "resumo desligado no painel" : !group ? "sem grupo de gestão"
      : !(Number(l.dados?.semana?.lancamentos || 0) > 0) ? "semana sem lançamento" : "";
    if (pulo) { out.push({ company: c?.name || l.company_id, skipped: pulo }); continue; }
    // trava: só uma rodada pega a leitura
    const agora = new Date().toISOString();
    const { data: claim } = await supabase.from("cockpit_leituras_semana").update({ enviado_em: agora })
      .eq("id", l.id).is("enviado_em", null).select("id");
    if (!claim?.length) continue;
    const ok = await sendWhatsApp(supabase, group!.jid, String(l.texto), s.instance);
    await supabase.from("cockpit_leituras_semana")
      .update(ok ? { envio_resultado: { ok: true, grupo: group!.name } } : { enviado_em: null, envio_resultado: { ok: false, em: agora } })
      .eq("id", l.id);
    out.push({ company: c!.name, leitura: ok });
  }
  return out;
}

// Monta e (opcionalmente) envia o resumo de UMA empresa. Usado tanto pelo modo
// agendado (por horário) quanto pelos modos manuais (live/preview/dry).
async function processCompany(
  supabase: SupabaseClient,
  c: { id: string; name: string },
  opts: { morning: boolean; live: boolean; dry: boolean; instance: string | null; group: { jid: string; name: string }; flags?: boolean; planilha?: PlanilhaDia | null; planilhaMode?: boolean; refDay?: string; fontePdf?: boolean },
): Promise<any> {
  const { morning, live, dry, instance, group, flags, planilha, planilhaMode, refDay, fontePdf } = opts;
  const isMonday = new Date(brToday() + "T12:00:00").getDay() === 1;
  const today = refDay || (morning ? daysAgo(brToday(), isMonday ? 2 : 1) : brToday());
  const dayLabel = refDay ? rotuloDia(refDay) : morning ? (isMonday ? "no sábado" : "ontem") : "hoje";

  // Cockpit do Diretor: sem IA, sem cobrança, sem "lançaram/faltou lançar". Sem número no dia, não envia.
  if (COCKPIT.has(c.id)) {
    const r = await resumoCockpit(supabase, c, today, dayLabel);
    if (!r.text) return { processed: true, has_data: false, ok: false, sent_to: "nenhum", skipped: r.skipped, cockpit: true };
    if (dry) return { processed: true, has_data: true, morning, today, preview: r.text, cockpit: true };
    let okC: boolean;
    if (live) okC = await sendWhatsApp(supabase, group.jid, r.text, instance);
    else {
      const payload = `*[PREVIEW · ${c.name} · grupo: ${group.name}]*\n\n${r.text}`;
      const { error: avErr } = await supabase.rpc("aviso_enviar", { p_tipo: "resumo_gestao_preview", p_texto: payload, p_titulo: "Resumo diário de gestão (prévia das empresas)", p_origem: "nexus", p_nivel_padrao: "resumo" });
      okC = avErr ? await sendWhatsApp(supabase, ALERT_PHONE, payload, null) : true;
    }
    return { processed: true, has_data: true, sent_to: live ? "grupo_gestao" : "fabricio_preview", ok: okC, cockpit: true };
  }

  const metrics = await buildMetrics(supabase, c.id, today);
  // empresa da planilha diária: o resumo fala só do que o quadro traz (indicador em R$) e nunca cobra lançamento
  if (planilhaMode && metrics) metrics.rows = metrics.rows.filter((r: any) => r.monetario);
  let text: string;
  if (planilha) {
    // números do quadro que acabou de chegar no grupo (vale mesmo com o dia zerado)
    text = await generatePlanilhaSummary(c.name, planilha) || resumoPlanilhaSemIA(c.name, planilha);
  } else if (fontePdf) {
    // números que vieram do PDF de vendas do sistema da empresa: ninguém "lança", então não existe cobrança
    if (!metrics || !metrics.hasToday || metrics.rows.length === 0) return { processed: true, has_data: false, ok: false, sent_to: "nenhum", skipped: "sem número no dia do PDF" };
    text = await generateSummary(c.name, metrics, dayLabel) || resumoSemIA(c.name, metrics, dayLabel);
  } else if (!metrics || !metrics.hasToday || metrics.rows.length === 0) {
    const falhaQuadro = planilhaMode && !morning ? await quadroChegouSemLeitura(supabase, c.id) : null;
    if (falhaQuadro) {
      const motivo = falhaQuadro === "erro" ? "a IA não conseguiu ler a imagem" : "a soma do quadro não fechou";
      if (!dry && live) {
        await supabase.rpc("aviso_enviar", { p_tipo: "resumo_gestao_preview", p_texto: `*${c.name}*: o quadro de vendas chegou no grupo hoje, mas ${motivo}. O resumo de hoje não foi enviado ao grupo, pra não cobrar quem mandou o quadro. Lance os números à mão.`, p_titulo: "Resumo diário de gestão (prévia das empresas)", p_origem: "nexus", p_nivel_padrao: "hora" }).then(() => {}, () => {});
      }
      return { processed: true, has_data: false, ok: true, sent_to: "nenhum", skipped: `quadro chegou e não foi lido (${falhaQuadro}): grupo não cobrado` };
    }
    text = planilhaMode && !morning ? nudgePlanilha(c.name) : await nudgeText(c.name, dayLabel);
  } else if (planilhaMode) {
    text = await generateSummary(c.name, metrics, dayLabel) || resumoSemIA(c.name, metrics, dayLabel);
  } else {
    // com número lançado o texto NUNCA vira cobrança de "não lançou": sem IA, vai o resumo só com os números
    text = await generateSummary(c.name, metrics, dayLabel) || resumoSemIA(c.name, metrics, dayLabel);
    const parts: string[] = [];
    if (metrics.lancaram.length) parts.push(`Lançaram ${dayLabel}: ${metrics.lancaram.join(", ")}.`);
    if (metrics.faltaram.length) parts.push(morning
      ? `Faltou lançar ${dayLabel}: ${metrics.faltaram.join(", ")}. Sobe esses números retroativos ainda hoje cedo.`
      : `Faltou lançar: ${metrics.faltaram.join(", ")}. Bora subir esses números ainda hoje.`);
    if (parts.length) text += `\n\n${parts.join("\n")}`;
  }
  if (today.endsWith("-01") || flags) {
    const fb = await monthlyFlagsBlock(supabase, c.id);
    if (fb) text = `${text}\n${fb}`;
  }
  if (dry) return { processed: true, has_data: !!planilha || !!metrics?.hasToday, morning, today, preview: text };
  const target = live ? group.jid : ALERT_PHONE;
  const payload = live ? text : `*[PREVIEW · ${c.name} · grupo: ${group.name}]*\n\n${text}`;
  // Central de Avisos (03/11/2026): a prévia pro Fabrício entra no resumo; o envio ao grupo do cliente segue direto
  let ok: boolean;
  if (live) ok = await sendWhatsApp(supabase, target, payload, instance);
  else {
    const { error: avErr } = await supabase.rpc("aviso_enviar", { p_tipo: "resumo_gestao_preview", p_texto: payload, p_titulo: "Resumo diário de gestão (prévia das empresas)", p_origem: "nexus", p_nivel_padrao: "resumo" });
    ok = avErr ? await sendWhatsApp(supabase, target, payload, null) : true;
  }
  return { processed: true, has_data: !!metrics?.hasToday, sent_to: live ? "grupo_gestao" : "fabricio_preview", ok };
}

// ── Depois do PDF de vendas (23/12/2026) ────────────────────────────────────────────────────────────────
// Empresa que manda no grupo o PDF de vendas do próprio sistema: o Marcelo lê o arquivo, alimenta os
// indicadores e grava uma linha em pdf_vendas_recebidos com a hora de envio (chegada + espera). Aqui, a
// cada rodada do agendador, sai a análise do último dia do PDF e, em seguida, o ranking do mês.
const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
function nomeCurto(nome: string): string {
  const limpo = String(nome || "").replace(/[´`']/g, "").split("-")[0].trim().split(/\s+/).filter(Boolean);
  if (!limpo.length) return "Sem nome";
  const pega = ["ana", "maria", "joao", "jose"].includes(semAcento(limpo[0])) && limpo[1] ? limpo.slice(0, 2) : limpo.slice(0, 1);
  return pega.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(" ");
}
async function rankingPdfTexto(supabase: SupabaseClient, companyId: string, refDay: string): Promise<string> {
  const { data: kpis } = await supabase.from("company_kpis").select("id, kpi_type, is_main_goal")
    .eq("company_id", companyId).eq("is_active", true).eq("kpi_type", "monetary");
  const kpi = (kpis || []).find((k: any) => k.is_main_goal) || (kpis || [])[0];
  if (!kpi) return "";
  const ini = refDay.slice(0, 8) + "01";
  const entries: any[] = [];
  for (let de = 0; de < 20000; de += 1000) {
    const { data, error } = await supabase.from("kpi_entries").select("id, salesperson_id, entry_date, value, unit_id")
      .eq("company_id", companyId).eq("kpi_id", kpi.id).gte("entry_date", ini).lte("entry_date", refDay)
      .order("id").range(de, de + 999);
    if (error) throw new Error(error.message);
    entries.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  if (!entries.length) return "";
  const [{ data: people }, { data: units }] = await Promise.all([
    supabase.from("company_salespeople").select("id, name, unit_id").eq("company_id", companyId),
    supabase.from("company_units").select("id, name").eq("company_id", companyId),
  ]);
  const lojaNome = (n: string) => String(n || "").replace(/^loja\s+/i, "").trim();
  const unitById = new Map<string, string>((units || []).map((u: any) => [u.id, lojaNome(u.name)]));
  const unitByNome = new Map<string, string>((units || []).map((u: any) => [semAcento(lojaNome(u.name)), u.id]));
  const pes = new Map<string, any>((people || []).map((p: any) => [p.id, p]));
  type Linha = { nome: string; loja: string; mes: number; dia: number };
  const porPessoa = new Map<string, Linha>();
  const porLoja = new Map<string, number>();
  let total = 0, totalDia = 0;
  for (const e of entries) {
    const v = Number(e.value || 0);
    const p = pes.get(e.salesperson_id);
    const bruto = String(p?.name || "").trim();
    const balcaoDe = unitByNome.get(semAcento(bruto)); // "vendedor" que na verdade é a loja
    const unitId = p?.unit_id || balcaoDe || e.unit_id || "";
    const loja = unitById.get(unitId) || "Outros";
    const balcao = !!balcaoDe || bruto.replace(/[^A-Za-zÀ-ÿ]/g, "").length <= 3;
    const chave = e.salesperson_id || "sem";
    if (!porPessoa.has(chave)) porPessoa.set(chave, { nome: balcao ? "Balcão" : nomeCurto(bruto), loja, mes: 0, dia: 0 });
    const l = porPessoa.get(chave)!;
    l.mes += v; total += v;
    if (e.entry_date === refDay) { l.dia += v; totalDia += v; }
    porLoja.set(loja, (porLoja.get(loja) || 0) + v);
  }
  const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  const linha = (l: Linha, i: number, v: number) => `${i + 1}º ${l.nome} (${l.loja}): ${brl(v)}`;
  const todos = [...porPessoa.values()];
  const doDia = todos.filter((l) => l.dia > 0).sort((a, b) => b.dia - a.dia).slice(0, 5);
  const doMes = todos.filter((l) => l.mes > 0).sort((a, b) => b.mes - a.mes);
  const lojas = [...porLoja.entries()].filter(([, v]) => v !== 0).sort((a, b) => b[1] - a[1]);
  const partes: string[] = [`*Ranking de vendas, ${dm(ini)} a ${dm(refDay)}*`];
  if (doDia.length) partes.push(`*Dia ${dm(refDay)}, as 5 maiores* (total do dia: ${brl(totalDia)})\n${doDia.map((l, i) => linha(l, i, l.dia)).join("\n")}`);
  partes.push(`*Acumulado do mês*\n${doMes.map((l, i) => linha(l, i, l.mes)).join("\n")}`);
  if (lojas.length > 1) partes.push(`*Por loja no mês*\n${lojas.map(([n, v]) => `${n}: ${brl(v)}`).join("\n")}\nTotal: ${brl(total)}`);
  else partes.push(`Total do mês: ${brl(total)}`);
  return partes.join("\n\n");
}

const PDF_MAX_TENTATIVAS = 3;
async function despacharPdfsPendentes(
  supabase: SupabaseClient,
  companies: { id: string; name: string }[],
  cfgDe: (id: string) => { enabled: boolean; instance: string | null },
  gestaoGroups: Map<string, { jid: string; name: string }>,
): Promise<any[]> {
  const out: any[] = [];
  const agora = new Date().toISOString();
  const { data: pend, error } = await supabase.from("pdf_vendas_recebidos")
    .select("id, company_id, ultimo_dia, tentativas").eq("status", "ok").is("enviado_em", null)
    .lte("enviar_em", agora).order("recebido_em", { ascending: true }).limit(20);
  if (error) { console.error("pdf_vendas_recebidos", error.message); return out; }
  for (const p of (pend || []) as any[]) {
    // trava: só uma rodada pega a linha
    const { data: claim } = await supabase.from("pdf_vendas_recebidos")
      .update({ enviado_em: agora, tentativas: (p.tentativas || 0) + 1 }).eq("id", p.id).is("enviado_em", null).select("id");
    if (!claim?.length) continue;
    const fechar = (r: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
      supabase.from("pdf_vendas_recebidos").update({ envio_resultado: r, ...extra }).eq("id", p.id);
    const c = companies.find((x) => x.id === p.company_id);
    const group = gestaoGroups.get(p.company_id);
    const s = cfgDe(p.company_id);
    let pulo = !c ? "empresa inativa" : !s.enabled ? "resumo desligado no painel" : !group ? "sem grupo de gestão" : "";
    if (!pulo) {
      const { data: ja } = await supabase.from("pdf_vendas_recebidos").select("id")
        .eq("company_id", p.company_id).eq("ultimo_dia", p.ultimo_dia).eq("analise_enviada", true).limit(1);
      if (ja?.length) pulo = "análise desse dia já enviada";
    }
    if (pulo) { await fechar({ pulado: pulo }); out.push({ company: c?.name || p.company_id, skipped: pulo }); continue; }
    try {
      const r = await processCompany(supabase, c!, { morning: true, live: true, dry: false, instance: s.instance, group: group!, refDay: p.ultimo_dia, fontePdf: true });
      if (!r.ok) {
        // WhatsApp não aceitou (ou o dia veio sem número): devolve pra fila até o limite de tentativas
        const acabou = (p.tentativas || 0) + 1 >= PDF_MAX_TENTATIVAS;
        await fechar({ analise: false, motivo: r.skipped || "envio recusado" }, acabou ? {} : { enviado_em: null });
        out.push({ company: c!.name, ok: false, tentativa: (p.tentativas || 0) + 1 });
        continue;
      }
      await fechar({ analise: true }, { analise_enviada: true });
      let rankOk = false;
      const rank = await rankingPdfTexto(supabase, c!.id, p.ultimo_dia).catch((e) => { console.error("ranking pdf", String(e)); return ""; });
      if (rank) {
        await new Promise((res) => setTimeout(res, 4000));
        rankOk = await sendWhatsApp(supabase, group!.jid, rank, s.instance);
      }
      await fechar({ analise: true, ranking: rankOk });
      out.push({ company: c!.name, ok: true, ranking: rankOk, dia: p.ultimo_dia });
    } catch (e) {
      await fechar({ erro: String((e as Error).message || e).slice(0, 300) });
      out.push({ company: c?.name, ok: false, erro: String(e).slice(0, 120) });
    }
  }
  return out;
}

// PDF que não chegou (23/12/2026): passou do horário combinado e a empresa ainda não mandou o PDF do dia,
// o Marcelo pede no grupo de gestão. Uma vez por dia, de segunda a sábado, fora de feriado. Sai só da
// instância configurada (não cai pro número do Fabrício se ela estiver desconectada: tenta na rodada seguinte).
function textoCobrancaPdf(): string {
  const sauda = { manhã: "Bom dia", tarde: "Boa tarde", noite: "Boa noite" }[brDayPeriod()];
  return `${sauda}, pessoal. O PDF de vendas ainda não chegou aqui no grupo hoje. Conseguem mandar? Assim que chegar, sai a análise e o ranking.`;
}
async function cobrarPdfsAtrasados(
  supabase: SupabaseClient,
  companies: { id: string; name: string }[],
  cfgDe: (id: string) => { enabled: boolean; instance: string | null },
  gestaoGroups: Map<string, { jid: string; name: string }>,
  dateBR: string,
): Promise<any[]> {
  const out: any[] = [];
  if (brDow() === 0) return out;
  const { data: cfgs, error } = await supabase.from("pdf_vendas_configs")
    .select("company_id, cobrar_as, cobrar_instancia, cobrado_em").eq("enabled", true).not("cobrar_as", "is", null);
  if (error) { console.error("pdf_vendas_configs", error.message); return out; }
  for (const k of (cfgs || []) as any[]) {
    if (k.cobrado_em === dateBR || !dueAgora(String(k.cobrar_as))) continue;
    const c = companies.find((x) => x.id === k.company_id);
    const group = gestaoGroups.get(k.company_id);
    if (!c || !group || !cfgDe(k.company_id).enabled) continue;
    if (COCKPIT.has(k.company_id)) continue; // Cockpit do Diretor: nunca cobra o envio de número
    const { data: chegou } = await supabase.from("pdf_vendas_recebidos").select("id")
      .eq("company_id", k.company_id).gte("recebido_em", `${dateBR}T00:00:00-03:00`).limit(1);
    if (chegou?.length) continue;
    const instancia = String(k.cobrar_instancia || "marceloalmeida");
    const { data: inst } = await supabase.from("whatsapp_instances").select("instance_name")
      .eq("instance_name", instancia).eq("status", "connected").maybeSingle();
    if (!inst) { out.push({ company: c.name, skipped: `instância ${instancia} desconectada` }); continue; }
    // trava: só uma rodada cobra no dia
    const { data: claim } = await supabase.from("pdf_vendas_configs").update({ cobrado_em: dateBR })
      .eq("company_id", k.company_id).or(`cobrado_em.is.null,cobrado_em.lt.${dateBR}`).select("company_id");
    if (!claim?.length) continue;
    const ok = await sendWhatsApp(supabase, group.jid, textoCobrancaPdf(), instancia);
    if (!ok) await supabase.from("pdf_vendas_configs").update({ cobrado_em: k.cobrado_em || null }).eq("company_id", k.company_id);
    out.push({ company: c.name, cobrado: ok });
  }
  return out;
}

// Cliente com menos de 15 dias de UNV não recebe o resumo nem a cobrança de indicadores (Fabrício, 08/12/2026:
// "só pode ser iniciada quando a empresa fizer 15 dias com a gente, antes disso não faz sentido"; a Brasil Importex
// foi cobrada no primeiro dia). Conta do início do contrato; sem ele, do cadastro da empresa.
const CARENCIA_DIAS = 15;
function diasDeCasa(c: { contract_start_date?: string | null; created_at?: string | null }): number {
  const ini = String(c.contract_start_date || c.created_at || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ini)) return CARENCIA_DIAS;
  return Math.floor((Date.parse(brToday() + "T12:00:00Z") - Date.parse(ini + "T12:00:00Z")) / 86400000);
}
const carenciaMsg = (c: any) => `cliente com ${diasDeCasa(c)} dias de UNV: o resumo começa com ${CARENCIA_DIAS}`;

const json = (b: any, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });


/** medidor de tokens: grava o usage de cada chamada (fire-and-forget) */
function logUsoIA(fn: string, model: string, usage: any, meta?: Record<string, unknown>) {
  try {
    fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/ai_usage_log`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
        Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!}`,
      },
      body: JSON.stringify({
        fn, model,
        input_tokens: usage?.input_tokens ?? 0,
        output_tokens: usage?.output_tokens ?? 0,
        cache_read_tokens: usage?.cache_read_input_tokens ?? 0,
        cache_write_tokens: usage?.cache_creation_input_tokens ?? 0,
        meta: meta ?? null,
      }),
    }).catch(() => {});
  } catch { /* medidor nunca derruba a função */ }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const body = await req.json().catch(() => ({}));
    COCKPIT = await empresasDoCockpit(supabase);

    // Config por empresa (painel Automações). send_time manda; matinal (<14h) fala
    // do dia anterior e roda seg-sáb, noturno (>=14h) fala do dia atual e roda seg-sex.
    const { data: casRows } = await supabase
      .from("company_automation_settings")
      .select("company_id, enabled, variant, instance_name, send_time")
      .eq("automation_key", "resumo_diario");
    type Cfg = { enabled: boolean; sendTime: string; instance: string | null; morning: boolean; aposPdf?: boolean };
    const cfg = new Map<string, Cfg>();
    for (const r of (casRows || [])) {
      const sendTime = (r as any).send_time || ((r as any).variant === "matinal" ? "11:00" : "19:30");
      cfg.set((r as any).company_id, {
        enabled: (r as any).enabled !== false,
        sendTime,
        instance: (r as any).instance_name || null,
        morning: hourNum(sendTime) < 14,
        aposPdf: (r as any).variant === "apos_pdf",
      });
    }
    const defCfg = (): Cfg => ({ enabled: true, sendTime: "19:30", instance: null, morning: false });

    // Empresas com a planilha diária ligada: o resumo espera o quadro chegar no grupo.
    const { data: plRows } = await supabase
      .from("company_automation_settings").select("company_id")
      .eq("automation_key", "planilha_diaria").eq("enabled", true);
    const planilhaCos = new Set((plRows || []).map((r: any) => r.company_id));

    const gestaoGroups = await fetchGestaoGroups();
    const dateBR = brToday();
    const holiday = isBrazilHoliday(dateBR);

    let companyQuery = supabase.from("onboarding_companies").select("id, name, contract_start_date, created_at").eq("status", "active");
    if (body.companyId) companyQuery = companyQuery.eq("id", body.companyId);
    const { data: companies } = await companyQuery;

    const results: any[] = [];
    let sent = 0;

    // Empresas com o PDF de vendas ligado: o resumo não tem horário, sai depois que o PDF chega.
    const { data: pdfRows } = await supabase.from("pdf_vendas_configs").select("company_id").eq("enabled", true);
    const pdfCos = new Set((pdfRows || []).map((r: any) => r.company_id));
    const saiDepoisDoPdf = (id: string) => pdfCos.has(id) || !!cfg.get(id)?.aposPdf;

    // ── DEPOIS DO PDF: prévia (dry) da análise e do ranking de uma empresa, sem enviar ──
    if (body.aposPdf === true) {
      const c = (companies || [])[0];
      if (!body.companyId || !c) return json({ ok: true, mode: "apos_pdf", skipped: "empresa não encontrada ou inativa" });
      if (body.dry !== true) return json({ ok: false, error: "o envio sai sozinho depois do PDF; aqui só a prévia (dry)" }, 400);
      let refDay = String(body.refDay || "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(refDay)) {
        const { data: ult } = await supabase.from("pdf_vendas_recebidos").select("ultimo_dia").eq("company_id", c.id).eq("status", "ok").order("recebido_em", { ascending: false }).limit(1);
        refDay = (ult as any)?.[0]?.ultimo_dia || daysAgo(dateBR, 1);
      }
      const s = cfg.get(c.id) || defCfg();
      const r = await processCompany(supabase, c, { morning: true, live: false, dry: true, instance: s.instance, group: gestaoGroups.get(c.id) || { jid: "", name: "" }, refDay, fontePdf: true });
      const ranking = await rankingPdfTexto(supabase, c.id, refDay);
      const { data: kc } = await supabase.from("pdf_vendas_configs").select("cobrar_as, cobrar_instancia, cobrado_em").eq("company_id", c.id).maybeSingle();
      const cobranca = (kc as any)?.cobrar_as ? { horario: (kc as any).cobrar_as, instancia: (kc as any).cobrar_instancia, ultima: (kc as any).cobrado_em, texto: textoCobrancaPdf() } : null;
      return json({ ok: true, mode: "apos_pdf", company: c.name, grupo: gestaoGroups.get(c.id)?.name || null, dia: refDay, analise: r.preview || null, ranking, cobranca });
    }

    // ── APÓS A PLANILHA: chamado pela kpi-planilha-diaria quando o quadro do dia chega no grupo ──
    // Envia na hora (uma vez por dia, mesmo controle do agendado). Só a chave de serviço envia;
    // com dry:true devolve o texto sem enviar.
    if (body.aposPlanilha === true) {
      const c = (companies || [])[0];
      if (!body.companyId || !c) return json({ ok: true, mode: "apos_planilha", skipped: "empresa não encontrada ou inativa" });
      const p = body.planilha as PlanilhaDia | undefined;
      if (!p || !Array.isArray(p.linhas)) return json({ ok: false, error: "planilha ausente" }, 400);
      const s = cfg.get(c.id) || defCfg();
      const group = gestaoGroups.get(c.id);
      if (body.dry === true) {
        const r = await processCompany(supabase, c, { morning: false, live: false, dry: true, instance: s.instance, group: group || { jid: "", name: "" }, planilha: p, planilhaMode: true });
        return json({ ok: true, mode: "apos_planilha", company: c.name, grupo: group?.name || null, ...r });
      }
      const bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
      if (!bearer || bearer !== Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) return json({ ok: false, error: "não autorizado" }, 401);
      if (!planilhaCos.has(c.id)) return json({ ok: true, mode: "apos_planilha", skipped: "planilha diária desligada" });
      if (diasDeCasa(c) < CARENCIA_DIAS) return json({ ok: true, mode: "apos_planilha", skipped: carenciaMsg(c) });
      if (!s.enabled) return json({ ok: true, mode: "apos_planilha", skipped: "resumo desligado no painel" });
      if (s.morning) return json({ ok: true, mode: "apos_planilha", skipped: "resumo matinal: sai amanhã cedo" });
      if (!group) return json({ ok: true, mode: "apos_planilha", skipped: "sem grupo de gestão" });
      const { error: claimErr } = await supabase.from("company_resumo_sent").insert({ company_id: c.id, sent_date: dateBR });
      if (claimErr) return json({ ok: true, mode: "apos_planilha", skipped: "já enviado hoje" });
      const r = await processCompany(supabase, c, { morning: false, live: true, dry: false, instance: s.instance, group, planilha: p, planilhaMode: true });
      if (!r.ok) await supabase.from("company_resumo_sent").delete().eq("company_id", c.id).eq("sent_date", dateBR);
      return json({ ok: true, mode: "apos_planilha", company: c.name, ...r });
    }

    // ── MODO AGENDADO (cron de 30/30 min): envia quem está no horário agora ──
    if (body.scheduled === true) {
      // PDF de vendas que chegou no grupo: análise e ranking saem aqui, inclusive em feriado (se mandaram, trabalharam)
      const pdfs = await despacharPdfsPendentes(supabase, (companies || []) as any[], (id) => cfg.get(id) || defCfg(), gestaoGroups)
        .catch((e) => { console.error("despacharPdfsPendentes", String(e)); return []; });
      // Cockpit do Diretor: leitura da semana (segunda de manhã, só com o envio ligado)
      const leituras = await despacharLeiturasSemana(supabase, (companies || []) as any[], (id) => cfg.get(id) || defCfg(), gestaoGroups, dateBR)
        .catch((e) => { console.error("despacharLeiturasSemana", String(e)); return []; });
      if (holiday) return json({ ok: true, mode: "scheduled", skipped: "feriado nacional", dateBR, pdfs, leituras });
      // PDF que não chegou até o horário combinado: o Marcelo pede no grupo
      const cobrancas = await cobrarPdfsAtrasados(supabase, (companies || []) as any[], (id) => cfg.get(id) || defCfg(), gestaoGroups, dateBR)
        .catch((e) => { console.error("cobrarPdfsAtrasados", String(e)); return []; });
      const slot = brNowSlot();
      const dow = brDow();
      const { data: sentRows } = await supabase.from("company_resumo_sent").select("company_id").eq("sent_date", dateBR);
      const already = new Set((sentRows || []).map((r: any) => r.company_id));

      for (const c of (companies || [])) {
        const s = cfg.get(c.id) || defCfg();
        if (!s.enabled) continue;
        if (saiDepoisDoPdf(c.id)) continue; // sem horário fixo: sai depois do PDF de vendas
        if (!dueAgora(s.sendTime)) continue;
        if (diasDeCasa(c) < CARENCIA_DIAS) { results.push({ company: c.name, skipped: carenciaMsg(c) }); continue; }
        const okDay = s.morning ? (dow >= 1 && dow <= 6) : (dow >= 1 && dow <= 5);
        if (!okDay) { results.push({ company: c.name, skipped: "fora do dia da semana", morning: s.morning, dow }); continue; }
        if (already.has(c.id)) { results.push({ company: c.name, skipped: "já enviado hoje" }); continue; }
        // planilha diária: o resumo da noite sai quando o quadro chega (aposPlanilha). O relógio só entra
        // como reserva, 1h30 depois do horário: resumo com o que houver ou pedido do quadro.
        const viaPlanilha = planilhaCos.has(c.id);
        if (viaPlanilha && !s.morning && minutosDesde(s.sendTime) < ESPERA_PLANILHA_MIN) { results.push({ company: c.name, skipped: "aguardando o quadro do dia" }); continue; }
        const group = gestaoGroups.get(c.id);
        if (!group) { results.push({ company: c.name, skipped: "sem grupo de gestão" }); continue; }
        // claim (dedup atômico): marca antes de enviar; se o envio falhar, libera.
        const { error: claimErr } = await supabase.from("company_resumo_sent").insert({ company_id: c.id, sent_date: dateBR });
        if (claimErr) { results.push({ company: c.name, skipped: "claim duplicado" }); continue; }
        const r = await processCompany(supabase, c, { morning: s.morning, live: true, dry: false, instance: s.instance, group, planilhaMode: viaPlanilha });
        if (r.ok) sent++;
        else await supabase.from("company_resumo_sent").delete().eq("company_id", c.id).eq("sent_date", dateBR);
        results.push({ company: c.name, sendTime: s.sendTime, ...r });
      }
      return json({ ok: true, mode: "scheduled", slot, dow, sent, results, pdfs, cobrancas, leituras });
    }

    // ── MODOS MANUAIS (live / morning / companyId / dry) ──
    if (!body.dry && holiday) return json({ ok: true, skipped: "feriado nacional", dateBR });
    const live = body.live === true;
    const forceMorning = body.morning === true;
    const limit = Number(body.limit) || (live ? 100 : 8);
    for (const c of (companies || [])) {
      const s = cfg.get(c.id) || defCfg();
      if (!s.enabled) { results.push({ company: c.name, skipped: "desligada no painel" }); continue; }
      if (live && diasDeCasa(c) < CARENCIA_DIAS) { results.push({ company: c.name, skipped: carenciaMsg(c) }); continue; }
      if (live && saiDepoisDoPdf(c.id)) { results.push({ company: c.name, skipped: "sai depois do PDF de vendas" }); continue; }
      if (forceMorning !== s.morning) { results.push({ company: c.name, skipped: forceMorning ? "não é matinal" : "matinal próprio" }); continue; }
      const group = gestaoGroups.get(c.id);
      if (!group) { results.push({ company: c.name, skipped: "sem grupo de gestão" }); continue; }
      if (results.filter((r) => r.processed).length >= limit) break;
      const r = await processCompany(supabase, c, { morning: s.morning, live, dry: body.dry === true, instance: s.instance, group, flags: body.flags === true, planilhaMode: planilhaCos.has(c.id) });
      if (r.ok) sent++;
      results.push({ company: c.name, ...r });
    }
    return json({ ok: true, mode: live ? "live" : "preview", sent, results });
  } catch (error: any) {
    return json({ ok: false, error: error?.message || String(error) }, 500);
  }
});
