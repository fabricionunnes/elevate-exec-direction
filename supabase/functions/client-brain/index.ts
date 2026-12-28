// client-brain: o CÉREBRO DO CLIENTE — consolida tudo que se sabe de um
// projeto (reuniões/transcrições, WhatsApp dos grupos via Marcelo, dossiê
// vivo, KPIs vs meta, entregas, saúde, NPS) num estado vivo com promessas,
// riscos e próximas ações. Objetivo: churn zero.
// Modos: {projectId, force?} = gera/retorna 1 (cache 12h);
//        {batch: true}       = renova os mais antigos (cron da madrugada).
// Alerta: termômetro virou "risco_alto" → WhatsApp pro Fabrício.
// Cockpit do Diretor (etapa 4, 24/12/2026): projeto do Cockpit não tem cérebro por IA. O batch pula esses
// projetos e o modo single responde com o motivo, sem chamar a IA. Os outros projetos da mesma empresa seguem.
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { MOTIVO_SEM_IA, projetoEhCockpit, projetosDoCockpit } from "../_cockpit/cockpit.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const MODEL = "claude-sonnet-4-6";          // cliente em atenção/risco e "regerar agora"
const MODEL_LEVE = "claude-haiku-4-5";      // cliente saudável na rodada da madrugada (3x mais barato)
const CACHE_HOURS = 12;
const BATCH_STALE_HOURS = 20; // batch renova 1x/dia
const BATCH_LIMIT = 2; // 2×~60s cabe no idle-timeout de 150s do gateway
const ALERT_PHONE = "5531989840003"; // Fabrício

const ACTIVE_STATUSES = [
  "active", "ativo", "cancellation_requested", "cancellation_signaled",
  "notice_period", "sinalizou_cancelamento", "cumprindo_aviso",
];

function truncate(s: unknown, n: number): string {
  const str = String(s ?? "");
  return str.length > n ? str.slice(0, n) + "…" : str;
}

function json(obj: unknown, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

/** WhatsApp pelo mesmo caminho das instâncias do sistema (Stevo/Evolution).
 * Envia SEMPRE pela instância "fabricionunnes" (alerta oficial do Fabrício);
 * fallback pra qualquer conectada só se ela estiver fora. */
async function sendWhatsApp(supabase: SupabaseClient, phone: string, text: string): Promise<boolean> {
  try {
    let { data: inst } = await supabase
      .from("whatsapp_instances")
      .select("instance_name, api_url, api_key, status, provider_type")
      .eq("instance_name", "fabricionunnes")
      .eq("status", "connected")
      .maybeSingle();
    if (!inst) {
      const { data: fallback } = await supabase
        .from("whatsapp_instances")
        .select("instance_name, api_url, api_key, status, provider_type")
        .eq("status", "connected")
        .eq("is_personal", false)
        .limit(1)
        .maybeSingle();
      inst = fallback;
    }
    if (!inst?.api_url || !inst?.api_key) return false;
    let host = "";
    try { host = new URL(inst.api_url).hostname.toLowerCase(); } catch { /* noop */ }
    const isManagerV2 = inst.provider_type === "manager_v2" || host.endsWith(".stevo.chat");
    const url = isManagerV2
      ? `${inst.api_url.replace(/\/manager\/?$/i, "").replace(/\/+$/g, "")}/send/text`
      : `${inst.api_url.replace(/\/+$/g, "")}/message/sendText/${inst.instance_name}`;
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: inst.api_key },
      body: JSON.stringify({ number: phone, text }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}


/** Parse tolerante: se a IA truncar o JSON, apara até o último ponto
 * estruturalmente válido e fecha as chaves/colchetes abertos. */
function parseBrainJson(raw: string): Record<string, any> {
  try {
    return JSON.parse(raw);
  } catch {
    // corta a partir do último separador completo e fecha a estrutura
    for (let cut = raw.length; cut > 100; ) {
      const idx = Math.max(raw.lastIndexOf("},", cut - 1), raw.lastIndexOf("],", cut - 1), raw.lastIndexOf('",', cut - 1));
      if (idx <= 0) break;
      let candidate = raw.slice(0, idx + 1);
      let closers = "";
      let inStr = false;
      for (let i = 0; i < candidate.length; i++) {
        const ch = candidate[i];
        if (inStr) {
          if (ch === "\\") i++;
          else if (ch === '"') inStr = false;
        } else if (ch === '"') inStr = true;
        else if (ch === "{") closers = "}" + closers;
        else if (ch === "[") closers = "]" + closers;
        else if (ch === "}" || ch === "]") closers = closers.slice(1);
      }
      candidate = candidate.replace(/,\s*$/, "") + closers;
      try {
        return JSON.parse(candidate);
      } catch {
        cut = idx;
      }
    }
    throw new Error("JSON da IA irrecuperável");
  }
}

interface GenResult {
  brain: Record<string, any>;
  generatedAt: string;
  companyName: string;
  becameHighRisk: boolean;
}

/** Gera o cérebro de UM projeto e persiste. */
async function generateBrain(supabase: SupabaseClient, projectId: string, opts: { forcaCompleto?: boolean } = {}): Promise<GenResult> {
  const { data: prev } = await supabase
    .from("client_brain")
    .select("brain")
    .eq("project_id", projectId)
    .maybeSingle();
  const prevTermo = (prev?.brain as any)?.termometro || null;

  const { data: project } = await supabase
    .from("onboarding_projects")
    .select("*, company:onboarding_companies(id, name, segment, owner_name)")
    .eq("id", projectId)
    .maybeSingle();
  if (!project) throw new Error("Projeto não encontrado");
  const companyId = project.onboarding_company_id;

  const now = new Date();
  // 60 dias (era 90): o que vale pro churn é recente; reunião de 3 meses atrás
  // já virou tarefa ou virou passado. Menos entrada = menos token sem perder sinal.
  const d90 = new Date(now.getTime() - 60 * 86400000).toISOString();
  const d30 = new Date(now.getTime() - 30 * 86400000).toISOString();
  const d14 = new Date(now.getTime() - 14 * 86400000).toISOString();

  // Sinais da EMPRESA (reuniões, NPS, CSAT) valem pra todos os projetos dela.
  // Sem isso, o cérebro de um projeto irmão (ex: UNV Ads) acusava "zero reuniões /
  // zero NPS" enquanto tudo estava registrado no projeto principal.
  let companyProjectIds: string[] = [projectId];
  if (companyId) {
    const { data: sibs } = await supabase
      .from("onboarding_projects")
      .select("id")
      .eq("onboarding_company_id", companyId);
    if (sibs?.length) companyProjectIds = sibs.map((s: any) => s.id);
  }

  const { data: meetings } = await supabase
    .from("onboarding_meeting_notes")
    .select("meeting_title, meeting_date, notes, transcript, is_no_show, is_internal")
    .in("project_id", companyProjectIds)
    .gte("meeting_date", d90)
    .order("meeting_date", { ascending: false })
    .limit(5);

  // Ligações do consultor pro cliente (aba Ligações do projeto) — transcritas
  const { data: projectCalls } = await supabase
    .from("crm_calls")
    .select("created_at, duration_seconds, transcription, ai_summary, agent:onboarding_staff!crm_calls_agent_staff_id_fkey(name)")
    .in("project_id", companyProjectIds)
    .not("transcription", "is", null)
    .gte("created_at", d90)
    .order("created_at", { ascending: false })
    .limit(4);

  const { data: tasks } = await supabase
    .from("onboarding_tasks")
    .select("title, status, due_date, completed_at, is_internal")
    .eq("project_id", projectId)
    .order("due_date", { ascending: false })
    .limit(120);
  const overdueTasks = (tasks || []).filter(
    (t: any) => t.status !== "completed" && t.due_date && new Date(t.due_date) < now,
  );
  const doneRecent = (tasks || []).filter(
    (t: any) => t.status === "completed" && t.completed_at && t.completed_at >= d30,
  );
  const upcoming = (tasks || []).filter(
    (t: any) => t.status !== "completed" && t.due_date && new Date(t.due_date) >= now,
  ).slice(0, 10);

  const { data: health } = await supabase
    .from("client_health_scores")
    .select("total_score, risk_level, trend_direction, goals_score, engagement_score, last_calculated_at")
    .eq("project_id", projectId)
    .maybeSingle();

  const { data: nps } = await supabase
    .from("onboarding_nps_responses")
    .select("score, feedback, created_at")
    .in("project_id", companyProjectIds)
    .order("created_at", { ascending: false })
    .limit(3);
  const { data: csat } = await supabase
    .from("csat_responses")
    .select("score, comment, created_at")
    .in("project_id", companyProjectIds)
    .order("created_at", { ascending: false })
    .limit(3);

  let kpiResumo: any = null;
  if (companyId) {
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    const daysInMonth = new Date(y, m, 0).getDate();
    const monthStart = `${y}-${String(m).padStart(2, "0")}-01`;
    const { data: kpis } = await supabase
      .from("company_kpis")
      .select("id, name, target_value, periodicity, kpi_type")
      .eq("company_id", companyId)
      .eq("is_active", true)
      .eq("kpi_type", "monetary");
    if (kpis?.length) {
      const ids = kpis.map((k: any) => k.id);
      const { data: entries } = await supabase
        .from("kpi_entries")
        .select("kpi_id, value")
        .eq("company_id", companyId)
        .in("kpi_id", ids)
        .gte("entry_date", monthStart);
      const realized = (entries || []).reduce((s: number, e: any) => s + (e.value || 0), 0);
      // Meta = kpi_monthly_targets do mês (mesma régua do painel de KPIs): rollup por
      // vendedor > empresa > unidade > time, nível "Meta". O target_value do cadastro
      // é legado e vive zerado — era isso que fazia o cérebro acusar "meta zerada".
      const monthYear = `${y}-${String(m).padStart(2, "0")}`;
      const { data: mts } = await supabase
        .from("kpi_monthly_targets")
        .select("kpi_id, target_value, level_name, salesperson_id, unit_id, team_id")
        .eq("company_id", companyId)
        .eq("month_year", monthYear)
        .in("kpi_id", ids);
      const metaOf = (k: any): number => {
        const all = (mts || []).filter((t: any) => t.kpi_id === k.id && (t.level_name === "Meta" || !t.level_name));
        const sum = (rows: any[]) => rows.reduce((s: number, r: any) => s + (Number(r.target_value) || 0), 0);
        const sp = all.filter((t: any) => t.salesperson_id);
        const comp = all.filter((t: any) => !t.salesperson_id && !t.unit_id && !t.team_id);
        const un = all.filter((t: any) => t.unit_id && !t.salesperson_id);
        const tm = all.filter((t: any) => t.team_id && !t.salesperson_id);
        const base = sp.length ? sum(sp) : comp.length ? sum(comp) : un.length ? sum(un) : tm.length ? sum(tm) : (Number(k.target_value) || 0);
        if (k.periodicity === "daily") return base * daysInMonth;
        if (k.periodicity === "weekly") return base * Math.ceil(daysInMonth / 7);
        return base;
      };
      const target = kpis.reduce((s: number, k: any) => s + metaOf(k), 0);
      const elapsed = now.getDate() / daysInMonth;
      kpiResumo = {
        meta_mes: target,
        realizado: realized,
        projecao_pct: target > 0 && elapsed > 0 ? Math.round(((realized / target) / elapsed) * 100) : null,
        lancamentos: entries?.length || 0,
      };
    }
  }

  // Marcelo (cross-conta): dossiê vivo + conversas recentes
  let dossierMd: string | null = null;
  let waMessages: any[] = [];
  const MARCELO_URL = Deno.env.get("MARCELO_SUPABASE_URL") || "";
  const MARCELO_KEY = Deno.env.get("MARCELO_SERVICE_KEY") || "";
  if (MARCELO_URL && MARCELO_KEY && companyId) {
    const mh = { apikey: MARCELO_KEY, Authorization: `Bearer ${MARCELO_KEY}` };
    try {
      const dRes = await fetch(
        `${MARCELO_URL}/rest/v1/marcelo_company_dossier?select=dossier_md,updated_at&company_id=eq.${companyId}&limit=1`,
        { headers: mh },
      );
      const dossiers = dRes.ok ? await dRes.json() : [];
      dossierMd = dossiers?.[0]?.dossier_md ? truncate(dossiers[0].dossier_md, 3500) : null;

      const gRes = await fetch(
        `${MARCELO_URL}/rest/v1/marcelo_groups?select=group_jid,group_type,group_name&company_id=eq.${companyId}`,
        { headers: mh },
      );
      const groups = gRes.ok ? await gRes.json() : [];
      if (groups.length) {
        const jids = groups.map((g: any) => `"${g.group_jid}"`).join(",");
        const typeByJid = new Map(groups.map((g: any) => [g.group_jid, g.group_type || g.group_name]));
        const mRes = await fetch(
          `${MARCELO_URL}/rest/v1/marcelo_group_messages?select=group_jid,sender_name,message_text,msg_timestamp&group_jid=in.(${jids})&msg_timestamp=gte.${d14}&order=msg_timestamp.desc&limit=80`,
          { headers: mh },
        );
        const msgs = mRes.ok ? await mRes.json() : [];
        waMessages = msgs
          .filter((mm: any) => (mm.message_text || "").trim())
          .map((mm: any) => ({
            grupo: typeByJid.get(mm.group_jid) || "grupo",
            quem: mm.sender_name,
            msg: truncate(mm.message_text, 200),
            quando: mm.msg_timestamp,
          }))
          .reverse();
      }
    } catch (_e) {
      // Marcelo indisponível: segue sem WhatsApp
    }
  }

  // Quem é quem: sem isso a IA confunde gente da UNV com gente do cliente. Caso real (Cubo, nov/2026):
  // o Fabrício atende o cliente e o cérebro saiu dizendo "o fundador Fabrício", quando o dono é outro.
  const { data: timeUnv } = await supabase.from("onboarding_staff").select("id, name, is_active");
  const nomeStaff = (id: string | null | undefined) => (timeUnv || []).find((s: any) => s.id === id)?.name || null;
  const quemEQuem = {
    dono_do_cliente: project.company?.owner_name || null,
    consultor_unv_do_projeto: nomeStaff((project as any).consultant_id),
    cs_unv_do_projeto: nomeStaff((project as any).cs_id),
    time_da_unv: [...new Set((timeUnv || []).map((s: any) => String(s.name || "").trim()).filter(Boolean))],
  };

  const ctx = {
    quem_e_quem: quemEQuem,
    empresa: project.company?.name,
    segmento: project.company?.segment,
    produto_contratado: project.product_name,
    status_projeto: project.status,
    inicio_contrato: project.contract_start ?? project.created_at,
    saude: health,
    resultado_mes: kpiResumo,
    nps_recentes: (nps || []).map((n: any) => ({ nota: n.score, feedback: truncate(n.feedback, 300), quando: n.created_at })),
    csat_recentes: (csat || []).map((c: any) => ({ nota: c.score, comentario: truncate(c.comment, 300), quando: c.created_at })),
    tarefas: {
      atrasadas: overdueTasks.slice(0, 10).map((t: any) => ({ titulo: t.title, vencia_em: t.due_date })),
      concluidas_30d: doneRecent.length,
      proximas: upcoming.map((t: any) => ({ titulo: t.title, vence_em: t.due_date })),
    },
    reunioes_90d: (meetings || []).map((mm: any) => ({
      titulo: mm.meeting_title,
      data: mm.meeting_date,
      no_show: mm.is_no_show,
      interna: mm.is_internal,
      // Reunião gravada pelo UNV Copilot traz resumo e combinados nas notas e a transcrição com as duas
      // vozes depois do marcador: é a fonte mais fiel, então ela tem prioridade sobre o texto anterior.
      notas: String(mm.notes || "").includes("RESUMO (UNV Copilot)")
        ? truncate(String(mm.notes).slice(String(mm.notes).indexOf("RESUMO (UNV Copilot)")), 1800)
        : truncate(mm.notes, 500),
      transcricao: String(mm.transcript || "").includes("[Transcrição do UNV Copilot]")
        ? truncate(String(mm.transcript).split("[Transcrição do UNV Copilot]").pop(), 1400)
        : truncate(mm.transcript, 1400),
    })),
    ligacoes_90d: (projectCalls || []).map((pc: any) => ({
      quando: pc.created_at,
      consultor: pc.agent?.name || null,
      duracao_seg: pc.duration_seconds,
      resumo_ia: truncate(pc.ai_summary, 400),
      transcricao: truncate(pc.transcription, 1000),
    })),
    dossie_vivo: dossierMd,
    whatsapp_14d: waMessages,
  };

  const prompt = `Você é o CÉREBRO DO CLIENTE da UNV (diretoria comercial terceirizada). Consolide TUDO abaixo num estado vivo e ACIONÁVEL deste cliente, pensando como um diretor de Customer Success obcecado por churn zero. Seja específico, cite evidências reais (frases, números, datas). Nada genérico.

Dados (JSON):
${JSON.stringify(ctx)}

Responda APENAS com JSON válido (sem markdown) neste formato:
{
  "momento": "1 parágrafo direto: onde este cliente está AGORA (resultado, humor, relação com a UNV)",
  "termometro": "seguro" | "atencao" | "risco_alto",
  "termometro_motivo": "1 frase com a evidência principal",
  "promessas": [{ "o_que": "compromisso/promessa feita (pela UNV ou pelo cliente)", "quem": "UNV | cliente", "status": "cumprida" | "pendente" | "vencida", "evidencia": "de onde veio (reunião/whatsapp/tarefa, com data)" }],
  "dores_atuais": ["dores/insatisfações vivas, com evidência curta"],
  "vitorias_recentes": ["vitórias/resultados que devem ser LEMBRADOS ao cliente (anti-churn)"],
  "riscos": [{ "sinal": "sinal de risco de churn", "evidencia": "fato/frase/data", "gravidade": "alta" | "media" | "baixa" }],
  "proximas_acoes": [{ "acao": "ação concreta pro consultor/CS fazer", "motivo": "por quê (ligado a evidência)", "urgencia": "hoje" | "esta_semana" | "este_mes" }],
  "relacionamento": { "ultima_reuniao": "data ou null", "dias_sem_reuniao": número ou null, "whatsapp": "ativo | morno | silencioso", "resumo": "1 frase sobre a qualidade da relação" },
  "citacoes_chave": [{ "quem": "nome", "frase": "citação real e relevante", "quando": "data", "leitura": "o que essa frase significa pro churn" }]
}

QUEM É QUEM (não confunda): "quem_e_quem.time_da_unv" lista as pessoas da UNV (consultores, CS, sócios, o Fabrício). Elas atendem o cliente, NÃO fazem parte da empresa dele. Nunca chame alguém da UNV de dono, fundador, sócio, gestor ou funcionário do cliente, mesmo que apareça falando muito nas reuniões e no WhatsApp. O dono do cliente é "quem_e_quem.dono_do_cliente"; se estiver vazio, descubra pelo contexto e, na dúvida, escreva "o dono" sem nome. Em "citacoes_chave" entram só frases de gente do CLIENTE. Em "promessas", "quem" é "UNV" quando quem prometeu está em time_da_unv.

Regras: promessas VENCIDAS e riscos vêm primeiro nas listas. Máximo 3 itens por lista (só o que muda a decisão do consultor), frases curtas e diretas, sem repetir a mesma evidência em campos diferentes. Se não houver dado pra um campo, use lista vazia ou null — NÃO invente. Português do Brasil.`;

  // Modelo por risco: inteligência cara onde o churn mora. Cliente que já estava
  // em atenção/risco, saúde ruim, NPS baixo ou tarefas atrasadas demais vai direto
  // pro Sonnet; cliente saudável vai pro Haiku. Se o Haiku enxergar risco, refaz
  // no Sonnet — o alerta de "virou risco alto" nunca sai do modelo leve.
  const npsBaixo = (nps || []).some((n: any) => Number(n.score) <= 6);
  const precisaCompleto = !!opts.forcaCompleto
    || (prevTermo && prevTermo !== "seguro")
    || ["critical", "at_risk", "attention"].includes(health?.risk_level || "")
    || npsBaixo
    || overdueTasks.length > 5;
  const chamarIA = async (model: string) => {
    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": Deno.env.get("ANTHROPIC_API_KEY")!,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ model, max_tokens: 2200, messages: [{ role: "user", content: prompt }] }),
    });
    if (!resp.ok) throw new Error(`Anthropic ${resp.status}: ${truncate(await resp.text(), 300)}`);
    const data = await resp.json();
    logUsoIA("client-brain", model, data?.usage, { modo: model === MODEL ? "completo" : "leve" });
    const txt = (data.content?.[0]?.text || "{}").replace(/^```json?\s*/i, "").replace(/```\s*$/, "");
    return parseBrainJson(txt);
  };
  let brain = await chamarIA(precisaCompleto ? MODEL : MODEL_LEVE);
  if (!precisaCompleto && brain?.termometro && brain.termometro !== "seguro") {
    brain = await chamarIA(MODEL); // escalona: leve viu risco → dossiê completo
  }

  const generatedAt = new Date().toISOString();
  await supabase.from("client_brain").upsert(
    { project_id: projectId, brain, generated_at: generatedAt },
    { onConflict: "project_id" },
  );

  return {
    brain,
    generatedAt,
    companyName: project.company?.name || "Cliente",
    becameHighRisk: brain?.termometro === "risco_alto" && prevTermo !== "risco_alto",
  };
}

function riskAlertText(items: { companyName: string; brain: any }[]): string {
  const lines = items.map(({ companyName, brain }) => {
    const acao = brain?.proximas_acoes?.[0]?.acao ? `\n   → ${truncate(brain.proximas_acoes[0].acao, 160)}` : "";
    return `• *${companyName}*: ${truncate(brain?.termometro_motivo || "risco alto detectado", 180)}${acao}`;
  });
  return `🚨 *Cérebro do Cliente — RISCO ALTO*\n\n${lines.join("\n\n")}\n\nAbra o projeto no Nexus (aba Cérebro) pra ver promessas, riscos e o plano completo.`;
}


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
    const body = await req.json().catch(() => ({}));
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // ── Modo BATCH (cron da madrugada): renova os cérebros mais antigos ──
    if (body.batch) {
      const staleBefore = new Date(Date.now() - BATCH_STALE_HOURS * 3600_000).toISOString();
      const cockpit = await projetosDoCockpit(supabase);
      const { data: projects } = await supabase
        .from("onboarding_projects")
        .select("id, onboarding_company_id, client_brain(generated_at)")
        .in("status", ACTIVE_STATUSES);
      const candidatos = (projects || [])
        .map((p: any) => ({
          id: p.id,
          companyId: p.onboarding_company_id,
          g: p.client_brain?.generated_at ?? p.client_brain?.[0]?.generated_at ?? null,
        }))
        .filter((p) => !p.g || p.g < staleBefore)
        .filter((p) => !cockpit.has(p.id));

      // Regerar dossiê custa caro (Sonnet, saída longa). Só vale a pena quando o
      // cliente TEVE MOVIMENTO desde o último dossiê: KPI lançado, conversa no
      // grupo ou reunião nova. Sem novidade, o dossiê de ontem continua válido —
      // com teto de 7 dias pra ninguém ficar eternamente desatualizado.
      // (Corte medido: era ~40 gerações/noite pra 46 clientes, todo dia.)
      const SEM_NOVIDADE_MAX_DIAS = 7;
      const limite7d = new Date(Date.now() - SEM_NOVIDADE_MAX_DIAS * 86400_000).toISOString();
      const companyIds = [...new Set(candidatos.map((c) => c.companyId).filter(Boolean))];
      const desde = candidatos.reduce((min, c) => (c.g && c.g < min ? c.g : min), new Date().toISOString());
      const [kpiRes, waRes, meetRes] = await Promise.all([
        supabase.from("kpi_entries").select("company_id, updated_at")
          .in("company_id", companyIds).gte("updated_at", desde)
          .order("updated_at", { ascending: false }).limit(2000),
        supabase.from("client_whatsapp_signals").select("company_id, updated_at")
          .in("company_id", companyIds).gte("updated_at", desde),
        supabase.from("onboarding_meeting_notes").select("project_id, created_at")
          .in("project_id", candidatos.map((c) => c.id)).gte("created_at", desde).limit(2000),
      ]);
      const ultimaNovidade = new Map<string, string>();
      const marca = (chave: string, t: string) => {
        const cur = ultimaNovidade.get(chave);
        if (!cur || t > cur) ultimaNovidade.set(chave, t);
      };
      for (const r of (kpiRes.data || []) as any[]) marca(r.company_id, r.updated_at);
      for (const r of (waRes.data || []) as any[]) marca(r.company_id, r.updated_at);
      for (const r of (meetRes.data || []) as any[]) marca(`proj:${r.project_id}`, r.created_at);
      const pulados: string[] = [];
      const pending = candidatos.filter((c) => {
        if (!c.g) return true;                       // nunca gerou
        if (c.g < limite7d) return true;             // velho demais, renova
        const nov = c.companyId ? ultimaNovidade.get(c.companyId) : null;
        const novProj = ultimaNovidade.get(`proj:${c.id}`);
        if ((nov && nov > c.g) || (novProj && novProj > c.g)) return true; // teve movimento
        pulados.push(c.id);
        return false;
      }).slice(0, BATCH_LIMIT);
      if (pulados.length) console.log(`[client-brain] batch: ${pulados.length} sem novidade, pulados`);

      const results: Record<string, unknown>[] = [];
      const newHighRisk: { companyName: string; brain: any }[] = [];
      for (const p of pending) {
        try {
          const r = await generateBrain(supabase, p.id);
          results.push({ project: p.id, empresa: r.companyName, termometro: r.brain?.termometro });
          if (r.becameHighRisk) newHighRisk.push({ companyName: r.companyName, brain: r.brain });
        } catch (e) {
          results.push({ project: p.id, error: String(e).slice(0, 120) });
        }
      }
      let alerted = false;
      if (newHighRisk.length > 0) {
        alerted = await sendWhatsApp(supabase, ALERT_PHONE, riskAlertText(newHighRisk));
      }
      return json({ ok: true, processed: results.length, skipped_sem_novidade: pulados.length, results, alerted });
    }

    // ── Modo single: {projectId, force?} ─────────────────────────────────
    const { projectId, force } = body;
    if (!projectId) return json({ error: "projectId obrigatório" }, 400);
    if (await projetoEhCockpit(supabase, projectId)) return json({ error: MOTIVO_SEM_IA, cockpit: true });

    const { data: cached } = await supabase
      .from("client_brain")
      .select("brain, generated_at")
      .eq("project_id", projectId)
      .maybeSingle();
    if (!force && cached && Date.now() - new Date(cached.generated_at).getTime() < CACHE_HOURS * 3600_000) {
      return json({ brain: cached.brain, generated_at: cached.generated_at, cached: true });
    }

    const r = await generateBrain(supabase, projectId, { forcaCompleto: true });
    if (r.becameHighRisk) {
      await sendWhatsApp(supabase, ALERT_PHONE, riskAlertText([{ companyName: r.companyName, brain: r.brain }]));
    }
    return json({ brain: r.brain, generated_at: r.generatedAt, cached: false });
  } catch (error) {
    console.error("client-brain error:", error);
    return json({ error: String(error).slice(0, 300) }, 500);
  }
});
