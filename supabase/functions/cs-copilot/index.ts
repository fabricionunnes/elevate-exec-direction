import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { empresasDoCockpit } from "../_cockpit/cockpit.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

function normalizeBaseUrl(input: string) {
  return input.replace(/\/manager\/?$/i, "").replace(/\/+$/g, "");
}
function isManagerV2Url(input?: string | null): boolean {
  try {
    const hostname = new URL(String(input || "").replace(/\/+$/, "")).hostname.toLowerCase();
    return hostname.endsWith(".stevo.chat");
  } catch {
    return false;
  }
}
function buildEvolutionHeaders(apiKey: string) {
  return { "Content-Type": "application/json", apikey: apiKey, Authorization: `Bearer ${apiKey}`, "x-api-key": apiKey };
}

// Supervisores que recebem o consolidado de TODOS os consultores (decisão do Fabrício)
const SUPERVISOR_STAFF_IDS = [
  "b1a918b1-8776-4962-898e-5d97c7cc80c1", // Fabrício Nunes (master)
  "2ce5e7e7-e338-43a0-a6cd-8d022495d650", // Eva Castanon (admin)
];

const INTERNAL_COMPANY_IDS = new Set<string>([
  "dc9cc14b-d315-423a-b73b-6fa0a36253bb", // UNV própria
]);

const TYPE_LABEL: Record<string, string> = {
  reuniao: "Reunião",
  grupo: "Interação no grupo",
  plano: "Plano de ação",
  tarefa: "Tarefa",
  treinamento: "Treinamento",
  oferta: "Oferta de módulo",
};

function fmtPhone(raw: string | null): string | null {
  const c = (raw || "").replace(/\D/g, "");
  if (!c || c.length < 10) return null;
  return c.startsWith("55") ? c : `55${c}`;
}

// Pede ao Marcelo pra postar no grupo de consultores (o Nexus não tem acesso ao
// Stevo do Marcelo nem o número está no grupo).
async function postToConsultoresGroup(text: string): Promise<{ ok: boolean; error?: string }> {
  const webhookUrl = Deno.env.get("MARCELO_WEBHOOK_URL") || "";
  const secret = Deno.env.get("COPILOT_POST_SECRET") || "";
  const jid = Deno.env.get("CONSULTORES_GROUP_JID") || "";
  if (!webhookUrl || !secret || !jid) return { ok: false, error: "config do grupo ausente" };
  try {
    const r = await fetch(`${webhookUrl}?post-group=1`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, group_jid: jid, text }),
    });
    if (r.ok) return { ok: true };
    return { ok: false, error: (await r.text()).slice(0, 150) };
  } catch (e: any) {
    return { ok: false, error: e?.message || "erro" };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const diagnostics: Record<string, any> = {};

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY") || "";
    const EVOLUTION_API_URL = Deno.env.get("EVOLUTION_API_URL") || "";
    const EVOLUTION_API_KEY = Deno.env.get("EVOLUTION_API_KEY") || "";

    let body: any = {};
    try { body = await req.json(); } catch { /* agendado */ }
    const dryRun = body?.dry_run === true;
    const force = body?.force === true;
    const skipDispatch = body?.skip_dispatch === true;
    const testPhone: string | null = body?.test_phone ? String(body.test_phone).replace(/\D/g, "") : null;
    const scope: string = body?.scope || "rolling"; // rolling | at_risk | all
    const onlyCompanyId: string | null = body?.company_id || null;
    const topN = Math.max(1, Math.min(Number(body?.top_n) || 8, 25));

    const groupDigestOnly = body?.group_digest_only === true;
    const today = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().split("T")[0];
    const monthStart = today.slice(0, 7) + "-01";
    diagnostics.date = today;

    // Modo "só grupo": posta o consolidado de hoje no grupo de consultores, sem gerar nem mandar DM
    if (groupDigestOnly) {
      const { data: sugs } = await supabase
        .from("cs_action_suggestions")
        .select("assigned_staff_id, title, status, onboarding_companies(name)")
        .eq("suggestion_date", today)
        .in("status", ["pending", "task_created"]);
      if (!sugs || sugs.length === 0) {
        return new Response(JSON.stringify({ posted: false, message: "Sem ações hoje." }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const sids = [...new Set(sugs.map((s: any) => s.assigned_staff_id).filter(Boolean))];
      const { data: st } = await supabase.from("onboarding_staff").select("id, name").in("id", sids.length ? sids : ["x"]);
      const nameOf = new Map((st || []).map((s: any) => [s.id, s.name]));
      const byStaff = new Map<string, any[]>();
      sugs.forEach((s: any) => { const a = byStaff.get(s.assigned_staff_id) || []; a.push(s); byStaff.set(s.assigned_staff_id, a); });
      const lines = [`*Copiloto — ações de hoje (${today.split("-").reverse().slice(0, 2).join("/")})*`, ""];
      for (const [sid, items] of byStaff) {
        lines.push(`*${nameOf.get(sid) || "—"}* (${items.length})`);
        const byComp = new Map<string, any[]>();
        items.forEach((it: any) => { const c = it.onboarding_companies?.name || "Cliente"; const a = byComp.get(c) || []; a.push(it); byComp.set(c, a); });
        for (const [comp, acts] of byComp) lines.push(`• ${comp}: ${acts.map((a: any) => a.title).join(" | ")}`);
        lines.push("");
      }
      const r = await postToConsultoresGroup(lines.join("\n"));
      return new Response(JSON.stringify({ posted: r.ok, error: r.ok ? null : r.error }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // 1. Empresas-alvo
    let companyQuery = supabase
      .from("onboarding_companies")
      .select("id, name, segment, main_challenges, goals_short_term, objectives_with_unv, consultant_id, cs_id, status, is_simulator")
      .eq("status", "active");
    if (onlyCompanyId) companyQuery = companyQuery.eq("id", onlyCompanyId);
    const { data: allCompanies, error: compErr } = await companyQuery;
    if (compErr) throw new Error(`companies: ${compErr.message}`);
    // Cockpit do Diretor (etapa 4, 24/12/2026): produto sem IA. Empresa com projeto do Cockpit não entra no copiloto.
    const cockpit = await empresasDoCockpit(supabase);
    let companies = (allCompanies || []).filter((c: any) => !c.is_simulator && !INTERNAL_COMPANY_IDS.has(c.id) && !cockpit.has(c.id));
    diagnostics.cockpit_fora = (allCompanies || []).filter((c: any) => cockpit.has(c.id)).length;

    // Projetos ativos dessas empresas
    const companyIds = companies.map((c: any) => c.id);
    const { data: projects } = await supabase
      .from("onboarding_projects")
      .select("id, onboarding_company_id, consultant_id, product_name, status")
      .in("onboarding_company_id", companyIds)
      .eq("status", "active");
    const projectByCompany = new Map<string, any>();
    (projects || []).forEach((p: any) => { if (!projectByCompany.has(p.onboarding_company_id)) projectByCompany.set(p.onboarding_company_id, p); });

    // Health + churn (pra rankear "em risco")
    const projectIds = (projects || []).map((p: any) => p.id);
    const [{ data: healths }, { data: churns }] = await Promise.all([
      supabase.from("client_health_scores").select("project_id, total_score, risk_level").in("project_id", projectIds),
      supabase.from("churn_predictions").select("project_id, churn_probability, risk_level, prediction_date").eq("prediction_date", today).in("project_id", projectIds),
    ]);
    const healthByProject = new Map((healths || []).map((h: any) => [h.project_id, h]));
    const churnByProject = new Map((churns || []).map((c: any) => [c.project_id, c]));

    // Score de risco por empresa (igual radar): 0.6*(100-health) + 0.4*churn
    const scored = companies.map((c: any) => {
      const proj = projectByCompany.get(c.id);
      const h: any = proj ? healthByProject.get(proj.id) : null;
      const ch: any = proj ? churnByProject.get(proj.id) : null;
      const health = typeof h?.total_score === "number" ? h.total_score : 50;
      const churn = Number(ch?.churn_probability) || 0;
      return { company: c, project: proj, health, churn, risk: 0.6 * (100 - health) + 0.4 * churn };
    }).filter((s) => !!s.project && !!s.company.consultant_id); // só clientes com CONSULTOR; CS/admin (ex: Carol) não recebe ação

    let targets = scored;
    if (!onlyCompanyId) {
      const ranked = [...scored].sort((a, b) => b.risk - a.risk);
      if (scope === "all") {
        targets = ranked;
      } else if (scope === "at_risk") {
        targets = ranked.slice(0, topN);
      } else {
        // rolling (padrão): segunda começa pelas de MAIOR risco; distribui a base
        // ao longo de seg-sex (cada dia pega o próximo lote do ranking de risco).
        const wd = new Date(today + "T12:00:00Z").getUTCDay(); // 0=dom..6=sáb
        const dayIdx = Math.min(Math.max(wd, 1), 5) - 1; // seg=0 .. sex=4
        const bucket = Math.max(1, Math.ceil(ranked.length / 5));
        targets = ranked.slice(dayIdx * bucket, (dayIdx + 1) * bucket);
        diagnostics.rolling_day = dayIdx + 1;
        diagnostics.rolling_bucket = bucket;
      }
    }
    diagnostics.targets = targets.length;

    if (targets.length === 0) {
      return new Response(JSON.stringify({ generated: 0, message: "Nenhuma empresa-alvo.", diagnostics }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const targetProjectIds = targets.map((t) => t.project.id);

    // 2. Sinais: transcrições recentes, tarefas, KPI MTD
    const [{ data: meetings }, { data: tasks }, { data: mainKpis }, { data: entries }, { data: monthlyTargets }, { data: staff }] = await Promise.all([
      supabase.from("onboarding_meeting_notes").select("project_id, meeting_date, transcript").in("project_id", targetProjectIds).not("transcript", "is", null).order("meeting_date", { ascending: false }),
      supabase.from("onboarding_tasks").select("project_id, title, status, due_date").in("project_id", targetProjectIds),
      supabase.from("company_kpis").select("id, company_id, name, kpi_type").eq("is_main_goal", true).eq("is_active", true).in("company_id", companyIds),
      supabase.from("kpi_entries").select("company_id, kpi_id, value, entry_date").in("company_id", targets.map((t) => t.company.id)).gte("entry_date", monthStart).lte("entry_date", today),
      supabase.from("kpi_monthly_targets").select("company_id, kpi_id, target_value, level_name, unit_id, team_id, salesperson_id").eq("month_year", today.slice(0, 7)).in("company_id", targets.map((t) => t.company.id)),
      supabase.from("onboarding_staff").select("id, name, phone, role").eq("is_active", true),
    ]);
    const staffMap = new Map((staff || []).map((s: any) => [s.id, s]));

    // 2b. Conversas recentes dos grupos de WhatsApp (banco do Marcelo, cross-projeto)
    const groupConvByCompany = new Map<string, string>();
    const MARCELO_URL = Deno.env.get("MARCELO_SUPABASE_URL") || "";
    const MARCELO_KEY = Deno.env.get("MARCELO_SERVICE_KEY") || "";
    if (MARCELO_URL && MARCELO_KEY) {
      try {
        const targetCompanyIds = targets.map((t) => t.company.id);
        const mh = { apikey: MARCELO_KEY, Authorization: `Bearer ${MARCELO_KEY}` };
        // grupos -> company
        const grpResp = await fetch(`${MARCELO_URL}/rest/v1/marcelo_groups?select=company_id,group_jid,group_name&company_id=in.(${targetCompanyIds.join(",")})`, { headers: mh });
        const groups = grpResp.ok ? await grpResp.json() : [];
        const jidToCompany = new Map<string, string>();
        const jids: string[] = [];
        for (const g of groups) { if (g.group_jid && g.company_id) { jidToCompany.set(g.group_jid, g.company_id); jids.push(g.group_jid); } }
        if (jids.length > 0) {
          const since = new Date(Date.now() - 7 * 86400000).toISOString();
          const jidList = jids.map((j) => `"${j}"`).join(",");
          const msgResp = await fetch(`${MARCELO_URL}/rest/v1/marcelo_group_messages?select=group_jid,group_name,sender_name,message_text,msg_timestamp&group_jid=in.(${jidList})&msg_timestamp=gte.${since}&message_text=not.is.null&order=msg_timestamp.desc&limit=2500`, { headers: mh });
          const msgs = msgResp.ok ? await msgResp.json() : [];
          const byCompany = new Map<string, any[]>();
          for (const m of msgs) {
            const cid = jidToCompany.get(m.group_jid);
            if (!cid) continue;
            const arr = byCompany.get(cid) || [];
            if (arr.length < 30) arr.push(m); // últimas 30 por empresa (já vem desc)
            byCompany.set(cid, arr);
          }
          for (const [cid, arr] of byCompany) {
            const block = arr.reverse().map((m: any) => {
              const isVend = /vend/i.test(m.group_name || "");
              const tag = isVend ? "[vendas]" : "[gestão]";
              const who = (m.sender_name || "").split(/\s+/)[0] || "?";
              return `${tag} ${who}: ${String(m.message_text).slice(0, 220)}`;
            }).join("\n").slice(0, 3000);
            groupConvByCompany.set(cid, block);
          }
        }
        diagnostics.group_conv_companies = groupConvByCompany.size;
      } catch (e: any) {
        diagnostics.group_conv_error = e?.message || "erro";
      }
    }

    const meetingsByProject = new Map<string, any[]>();
    (meetings || []).forEach((m: any) => { const a = meetingsByProject.get(m.project_id) || []; a.push(m); meetingsByProject.set(m.project_id, a); });
    const tasksByProject = new Map<string, any[]>();
    (tasks || []).forEach((t: any) => { const a = tasksByProject.get(t.project_id) || []; a.push(t); tasksByProject.set(t.project_id, a); });

    // 3. Gerar sugestões por empresa
    const generated: any[] = [];
    const SUG_SCHEMA_HINT = `Responda APENAS um JSON array (1 a 3 itens). Cada item:
{"type":"reuniao|grupo|plano|tarefa|treinamento|oferta","priority":"alta|media|baixa","title":"ação curta e imperativa (um verbo no comando: 'Agende...', 'Envie...', 'Ligue...')","rationale":"por que, ancorado em fato concreto do contexto (cite a reunião/número/conversa)","metric":"o resultado MENSURÁVEL esperado, com número (ex: 'agendar 1 reunião', '+10 leads na semana', 'meta de R$ X cadastrada')","deadline":"o PRAZO claro (ex: 'até sexta 13/06', 'em 2 dias úteis')","generates_result":true ou false (true se a ação gera um RESULTADO DE NEGÓCIO mensurável — venda, fechamento, lead, reunião marcada, faturamento; false se é operacional/setup como configurar ferramenta ou organizar processo),"next_step":"o COMO FAZER em passo a passo numerado e pronto pra executar — se for reunião, a pauta com as perguntas exatas; se for mensagem de grupo, o texto pronto pra copiar e colar; se for tarefa, o checklist de execução. Específico e acionável, nunca vago."}`;

    for (const t of targets) {
      const c = t.company;
      const proj = t.project;
      const mtgs = (meetingsByProject.get(proj.id) || []).slice(0, 2);
      const projTasks = tasksByProject.get(proj.id) || [];
      const pending = projTasks.filter((x: any) => x.status !== "completed");
      const overdue = pending.filter((x: any) => x.due_date && x.due_date < today);

      // KPI MTD (meta principal monetária)
      const cKpis = (mainKpis || []).filter((k: any) => k.company_id === c.id);
      const cKpiIds = new Set(cKpis.map((k: any) => k.id));
      const realized = (entries || []).filter((e: any) => e.company_id === c.id && cKpiIds.has(e.kpi_id)).reduce((s: number, e: any) => s + Number(e.value || 0), 0);
      const compTargets = (monthlyTargets || []).filter((mt: any) => mt.company_id === c.id && cKpiIds.has(mt.kpi_id) && mt.salesperson_id === null);
      const targetVal = compTargets.filter((mt: any) => mt.level_name === "Meta").reduce((s: number, mt: any) => s + Number(mt.target_value || 0), 0)
        || compTargets.reduce((s: number, mt: any) => s + Number(mt.target_value || 0), 0);
      const attain = targetVal > 0 ? Math.round((realized / targetVal) * 100) : null;

      const transcriptBlock = mtgs.length > 0
        ? mtgs.map((m: any) => `Reunião ${m.meeting_date}:\n${String(m.transcript).slice(0, 1800)}`).join("\n---\n")
        : "(sem transcrição recente)";

      const context = `EMPRESA: ${c.name}${c.segment ? ` (${c.segment})` : ""}
DESAFIOS: ${c.main_challenges || "—"}
META DE CURTO PRAZO: ${c.goals_short_term || "—"}
OBJETIVO COM A UNV: ${c.objectives_with_unv || "—"}
HEALTH SCORE: ${Math.round(t.health)}/100 | RISCO DE CHURN: ${Math.round(t.churn)}%
META DO MÊS: ${attain !== null ? `${attain}% (R$ ${realized.toLocaleString("pt-BR")} de R$ ${targetVal.toLocaleString("pt-BR")})` : "sem meta monetária clara"}
TAREFAS: ${pending.length} pendentes, ${overdue.length} atrasadas. Recentes: ${pending.slice(0, 5).map((x: any) => x.title).join("; ") || "—"}
CONVERSAS RECENTES NOS GRUPOS (gestão e vendedores, últimos 7 dias):
${groupConvByCompany.get(c.id) || "(sem conversas recentes capturadas)"}
TRANSCRIÇÕES RECENTES DE REUNIÃO:
${transcriptBlock}`;

      let actions: any[] = [];
      if (ANTHROPIC_API_KEY) {
        try {
          const resp = await fetch("https://api.anthropic.com/v1/messages", {
            method: "POST",
            headers: { "x-api-key": ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
            body: JSON.stringify({
              model: Deno.env.get("CS_COPILOT_MODEL") || "claude-sonnet-4-6",
              max_tokens: 2800,
              system: `Você é o diretor de resultados da UNV — experiente, direto e ASSERTIVO. Com base em TODO o contexto de um cliente, gere as 1 a 3 ações de maior alavancagem que o consultor deve executar nos próximos dias para esse cliente bater meta.

TODA ação DEVE seguir o formato SMART:
- eSpecífica: ação clara e única (não "melhorar vendas", mas "agendar reunião de funil")
- Mensurável: tem um número/resultado verificável (campo metric)
- Atingível: realista para o consultor executar no prazo
- Relevante: ligada à meta/dor real do cliente (campo rationale)
- Temporal: tem prazo claro (campo deadline)

REGRAS:
- Seja ASSERTIVO: comande a ação ("Agende", "Envie", "Ligue", "Cobre"), nunca sugira de forma frouxa ("considere", "talvez").
- SEMPRE inclua o COMO FAZER detalhado no next_step: passo a passo numerado, com o texto/pauta/checklist pronto pra usar. O consultor tem que conseguir executar sem pensar.
- Ancore cada ação em FATO concreto do contexto. PRIORIZE o que foi realmente DITO nas conversas dos grupos (gestão e vendedores) e nas transcrições das reuniões — cite a fala/reclamação/pedido específico que motivou a ação. Esse é o sinal mais valioso.
- Mesmo se o contexto for pobre (sem meta, sem reunião), a ação tem que ser concreta, SMART e detalhada — ex: a reunião de diagnóstico vem com as perguntas exatas a fazer.
- Português brasileiro, direto, sem emojis, sem enrolação.
${SUG_SCHEMA_HINT}`,
              messages: [{ role: "user", content: context }],
              temperature: 0.4,
            }),
          });
          if (resp.ok) {
            const data = await resp.json();
            const text = data.content?.[0]?.text || "";
            const match = text.match(/\[[\s\S]*\]/);
            if (match) actions = JSON.parse(match[0]);
          } else {
            diagnostics[`ai_err_${c.id}`] = `HTTP ${resp.status}: ${(await resp.text()).slice(0, 200)}`;
          }
        } catch (e: any) {
          diagnostics[`ai_err_${c.id}`] = e?.message || "erro";
        }
      }

      const assignedStaffId = c.consultant_id;
      const assignedRole = "consultant";

      const companyRows: any[] = [];
      for (const a of actions.slice(0, 3)) {
        // SMART: prefixa meta mensurável + prazo no passo a passo
        const smartHeader = [a.metric ? `Meta: ${a.metric}` : "", a.deadline ? `Prazo: ${a.deadline}` : ""].filter(Boolean).join(" | ");
        const nextStep = smartHeader ? `${smartHeader}\n\n${a.next_step || ""}`.trim() : (a.next_step || null);
        const row = {
          company_id: c.id,
          project_id: proj.id,
          suggestion_date: today,
          assigned_staff_id: assignedStaffId,
          assigned_role: assignedRole,
          type: (a.type || "tarefa").toLowerCase(),
          priority: (a.priority || "media").toLowerCase(),
          title: String(a.title || "").slice(0, 200),
          rationale: a.rationale || null,
          next_step: nextStep,
          generates_result: a.generates_result === true,
          source_signals: { health: Math.round(t.health), churn: Math.round(t.churn), attain, meetings: mtgs.length, overdue: overdue.length },
          status: "pending",
        };
        if (!row.title) continue;
        companyRows.push(row);
        generated.push({ ...row, _companyName: c.name, _staffName: staffMap.get(assignedStaffId)?.name });
      }

      // Persiste por empresa (resiliente a timeout: não perde o que já gerou)
      if (!dryRun && companyRows.length > 0) {
        const { error: insErr } = await supabase.from("cs_action_suggestions").upsert(companyRows, { onConflict: "company_id,suggestion_date,title", ignoreDuplicates: true });
        if (insErr) diagnostics.insert_error = insErr.message;
      }
    }
    diagnostics.generated = generated.length;

    if (dryRun) {
      return new Response(JSON.stringify({ dry_run: true, generated: generated.length, items: generated, diagnostics }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // 5. Dispatch WhatsApp: cada consultor recebe as suas; supervisores recebem TUDO.
    // Mensagens só de segunda a sexta (trava de fim de semana; test_phone/force ignoram).
    const dow = new Date(today + "T12:00:00Z").getUTCDay();
    const isWeekend = dow === 0 || dow === 6;
    if (isWeekend && !force && !testPhone) {
      diagnostics.dispatch = "fim de semana — envio suspenso (seg-sex)";
      return new Response(JSON.stringify({ generated: generated.length, sent: 0, diagnostics }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    if (!skipDispatch) {
      const { data: whatsappInstances } = await supabase.from("whatsapp_instances").select("api_url, api_key, instance_name, is_default, status").eq("status", "connected").eq("is_personal", false);
      const usable = (whatsappInstances || []).map((i: any) => ({ ...i, api_url: normalizeBaseUrl(i.api_url || EVOLUTION_API_URL), api_key: i.api_key || EVOLUTION_API_KEY })).filter((i: any) => i.api_url && i.api_key);
      // Preferir a instância do Fabrício (não a do financeiro)
      const PREFERRED = (Deno.env.get("WHATSAPP_PREFERRED_INSTANCE") || "fabricionunnes").toLowerCase();
      const instance = usable.find((i: any) => (i.instance_name || "").toLowerCase().includes(PREFERRED)) || usable.find((i: any) => i.is_default) || usable[0];
      diagnostics.instance = instance?.instance_name || null;

      if (instance) {
        const send = async (phone: string, text: string) => {
          const isV2 = isManagerV2Url(instance.api_url);
          const url = isV2 ? `${instance.api_url}/send/text` : `${instance.api_url}/message/sendText/${instance.instance_name}`;
          const headers = isV2 ? { "Content-Type": "application/json", apikey: instance.api_key } : buildEvolutionHeaders(instance.api_key);
          const r = await fetch(url, { method: "POST", headers, body: JSON.stringify({ number: phone, text }) });
          return r.ok;
        };

        // Follow-up: ações ainda PENDENTES de dias anteriores desta semana (evolução)
        const d0 = new Date(today + "T12:00:00Z");
        const dow0 = d0.getUTCDay();
        const mondayDate = new Date(d0);
        mondayDate.setUTCDate(d0.getUTCDate() - (dow0 === 0 ? 6 : dow0 - 1));
        const weekMonday = mondayDate.toISOString().split("T")[0];
        const pendingByStaff = new Map<string, any[]>();
        if (weekMonday < today) {
          const { data: weekPending } = await supabase
            .from("cs_action_suggestions")
            .select("assigned_staff_id, title, type, suggestion_date, onboarding_companies(name)")
            .gte("suggestion_date", weekMonday)
            .lt("suggestion_date", today)
            .eq("status", "pending");
          (weekPending || []).forEach((p: any) => {
            if (!p.assigned_staff_id) return;
            const a = pendingByStaff.get(p.assigned_staff_id) || [];
            a.push(p); pendingByStaff.set(p.assigned_staff_id, a);
          });
        }
        diagnostics.week_pending = [...pendingByStaff.values()].reduce((s, a) => s + a.length, 0);

        // agrupar ações de HOJE por consultor
        const byStaff = new Map<string, any[]>();
        for (const g of generated) {
          const a = byStaff.get(g.assigned_staff_id) || [];
          a.push(g); byStaff.set(g.assigned_staff_id, a);
        }

        const renderForStaff = (items: any[], staffName: string, pending: any[]) => {
          const lines = [`*Ações sugeridas — ${today.split("-").reverse().join("/")}*`, staffName ? `Para ${staffName}` : "", ""];
          if (items.length > 0) {
            const byCompany = new Map<string, any[]>();
            items.forEach((it) => { const a = byCompany.get(it._companyName) || []; a.push(it); byCompany.set(it._companyName, a); });
            for (const [comp, acts] of byCompany) {
              lines.push(`*${comp}*`);
              acts.forEach((a, i) => {
                lines.push(`${i + 1}. [${TYPE_LABEL[a.type] || a.type}] ${a.title}`);
                if (a.rationale) lines.push(`Por quê: ${a.rationale}`);
                if (a.next_step) lines.push(`Como fazer:\n${a.next_step}`);
                lines.push("");
              });
            }
          } else {
            lines.push("Sem novas ações hoje — foco em concluir as pendentes abaixo.", "");
          }
          if (pending && pending.length > 0) {
            lines.push(`*Pendentes da semana (ainda não feitas):*`);
            pending.forEach((p: any) => {
              const nm = p.onboarding_companies?.name || "Cliente";
              const dt = p.suggestion_date.split("-").reverse().slice(0, 2).join("/");
              lines.push(`• ${nm}: ${p.title} (desde ${dt})`);
            });
            lines.push("");
          }
          lines.push("_Crie a tarefa e acompanhe no Nexus em Copiloto de Resultados._");
          return lines.join("\n");
        };

        let sent = 0;
        const sentToStaff = new Set<string>();
        // união: consultores com ação nova hoje OU com pendência da semana
        const allStaffIds = new Set<string>([...byStaff.keys(), ...pendingByStaff.keys()]);
        for (const staffId of allStaffIds) {
          if (SUPERVISOR_STAFF_IDS.includes(staffId)) continue; // supervisor recebe o consolidado
          const st: any = staffMap.get(staffId);
          const phone = testPhone ? fmtPhone(testPhone) : fmtPhone(st?.phone);
          if (!phone) continue;
          const items = byStaff.get(staffId) || [];
          const pending = pendingByStaff.get(staffId) || [];
          if (items.length === 0 && pending.length === 0) continue;
          if (await send(phone, renderForStaff(items, st?.name, pending))) { sent++; sentToStaff.add(staffId); }
        }
        // supervisores: consolidado de todos
        const allByStaff = [...byStaff.entries()].map(([sid, items]) => ({ name: staffMap.get(sid)?.name || "—", items }));
        const supLines = [`*Copiloto — consolidado de todos os consultores — ${today.split("-").reverse().join("/")}*`, ""];
        for (const grp of allByStaff) {
          supLines.push(`*Consultor: ${grp.name}* (${grp.items.length} ações)`);
          const byComp = new Map<string, any[]>();
          grp.items.forEach((it: any) => { const a = byComp.get(it._companyName) || []; a.push(it); byComp.set(it._companyName, a); });
          for (const [comp, acts] of byComp) {
            supLines.push(`• ${comp}: ${acts.map((a: any) => a.title).join(" | ")}`);
          }
          supLines.push("");
        }
        const supMsg = supLines.join("\n");
        for (const supId of SUPERVISOR_STAFF_IDS) {
          const st: any = staffMap.get(supId);
          const phone = testPhone ? fmtPhone(testPhone) : fmtPhone(st?.phone);
          if (!phone) continue;
          if (await send(phone, supMsg)) sent++;
          if (testPhone) break; // no teste, manda só uma vez pro número de teste
        }
        diagnostics.sent = sent;

        // Posta SEMPRE o consolidado do dia no grupo de consultores (o Marcelo posta a pedido)
        if (!testPhone && generated.length > 0) {
          const gr = await postToConsultoresGroup(supMsg);
          diagnostics.consultores_group = gr.ok ? "ok" : gr.error;
        }
      } else {
        diagnostics.dispatch = "sem instância WhatsApp";
      }
    }

    return new Response(JSON.stringify({ generated: generated.length, diagnostics }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (error) {
    console.error("[cs-copilot] Error:", error);
    const msg = error instanceof Error ? error.message : "Unknown error";
    return new Response(JSON.stringify({ error: msg, diagnostics }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
