import { createClient } from "@supabase/supabase-js";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const jsonResponse = (body: object, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  try {
    const body = await req.json();
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    // ── Action: submit answers for an existing lead ──
    if (body.action === 'submit_answers') {
      const { lead_id, answers } = body;
      if (!lead_id || !answers || !Array.isArray(answers)) {
        return jsonResponse({ error: 'lead_id e answers são obrigatórios' }, 400);
      }

      const rows = answers.map((a: { question_id: string; answer_text: string }) => ({
        lead_id,
        question_id: a.question_id,
        answer_text: a.answer_text,
      }));

      if (rows.length > 0) {
        // Delete previous answers for this lead before inserting new ones
        await supabase.from('crm_lead_form_answers').delete().eq('lead_id', lead_id);

        const { error: insertErr } = await supabase.from('crm_lead_form_answers').insert(rows);
        if (insertErr) {
          console.error('[submit-pipeline-form] Answers insert error:', insertErr);
          return jsonResponse({ error: 'Erro ao salvar respostas' }, 500);
        }
      }

      // Update lead notes with answers
      const { data: answersData } = await supabase
        .from('crm_lead_form_answers')
        .select('answer_text, question_id')
        .eq('lead_id', lead_id);

      if (answersData && answersData.length > 0) {
        const questionIds = answersData.map((a: any) => a.question_id);
        const { data: questionsData } = await supabase
          .from('crm_pipeline_form_questions')
          .select('id, question_text')
          .in('id', questionIds);

        if (questionsData) {
          const qMap = new Map(questionsData.map((q: any) => [q.id, q.question_text]));
          const answerNotes = answersData
            .map((a: any) => `${qMap.get(a.question_id) || 'Pergunta'}: ${a.answer_text}`)
            .join(' | ');

          // Append to existing notes
          const { data: lead } = await supabase
            .from('crm_leads')
            .select('notes')
            .eq('id', lead_id)
            .single();

          const existingNotes = lead?.notes || '';
          const newNotes = existingNotes
            ? `${existingNotes} | ${answerNotes}`
            : answerNotes;

          await supabase
            .from('crm_leads')
            .update({ notes: newNotes })
            .eq('id', lead_id);
        }
      }

      // ── Move lead to "Triagem" stage (second stage) ──
      const { data: leadData } = await supabase
        .from('crm_leads')
        .select('pipeline_id')
        .eq('id', lead_id)
        .single();

      if (leadData) {
        // O front NÃO manda form_token na etapa 2 (e referenciar a const do
        // fluxo de criação aqui dava ReferenceError/TDZ e derrubava o submit
        // inteiro). Acha o formulário pelo funil do lead.
        const { data: formCfg } = body.form_token
          ? await supabase
              .from('crm_pipeline_forms')
              .select('target_stage_id')
              .eq('form_token', body.form_token)
              .maybeSingle()
          : await supabase
              .from('crm_pipeline_forms')
              .select('target_stage_id')
              .eq('pipeline_id', leadData.pipeline_id)
              .limit(1)
              .maybeSingle();
        const { data: triagemStage } = formCfg?.target_stage_id
          ? { data: { id: formCfg.target_stage_id } }
          : await supabase
              .from('crm_stages')
              .select('id')
              .eq('pipeline_id', leadData.pipeline_id)
              .order('sort_order', { ascending: true })
              .range(1, 1)
              .maybeSingle();

        if (triagemStage) {
          await supabase
            .from('crm_leads')
            .update({ stage_id: triagemStage.id })
            .eq('id', lead_id);

          // Log stage transition
          await supabase.from('crm_lead_stage_history').insert({
            lead_id,
            from_stage_id: null,
            to_stage_id: triagemStage.id,
            changed_by_staff_id: null,
          }).then(() => {});
        }

        // ── Notify master, head_comercial, SDR ──
        const { data: leadInfo } = await supabase
          .from('crm_leads')
          .select('name, email, company')
          .eq('id', lead_id)
          .single();

        if (leadInfo) {
          await sendInternalNotifications(
            supabase, lead_id,
            leadInfo.name, leadInfo.email,
            leadInfo.company || undefined,
            'Formulário Sessão Estratégica'
          );
        }
      }

      return jsonResponse({ success: true });
    }

    // ── Default action: create lead (step 1) ──
    const {
      form_token, nome, telefone, email, instagram, empresa, desafio, observacao, desqualificado,
      utm_source, utm_medium, utm_campaign, utm_content, utm_term,
      fbclid, ad_name, adset_name, campaign_name,
      meta_campaign_id, meta_adset_id, meta_ad_id,
      funcionarios, fora_icp, motivo_perda, ig_origem,
    } = body;

    if (!form_token) return jsonResponse({ error: 'Token do formulário é obrigatório' }, 400);
    // Lead desqualificado pelo próprio formulário (ex.: UNV Ads, faturamento até R$ 25 mil):
    // entra no funil direto na etapa Perdido, com motivo "Fora do ICP", e o aviso do time já diz isso.
    const desqMotivo: string | null = desqualificado ? String(desqualificado).slice(0, 120) : null;
    // Email é opcional: formulários de captação rápida (ex.: landing /sessao) coletam só nome + WhatsApp.
    if (!nome || !telefone) return jsonResponse({ error: 'Campos obrigatórios: nome, telefone' }, 400);

    const { data: form } = await supabase
      .from('crm_pipeline_forms')
      .select('id, pipeline_id, origin_name, is_active, target_stage_id, exige_email')
      .eq('form_token', form_token)
      .maybeSingle();

    if (!form || !form.is_active) return jsonResponse({ error: 'Formulário não encontrado ou inativo' }, 404);
    // Funil que exige contato completo (Live, 03/12/2026): sem e-mail e telefone com DDD não entra.
    if (form.exige_email) {
      if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(String(email || '').trim())) return jsonResponse({ error: 'E-mail obrigatório' }, 400);
      if (String(telefone).replace(/\D/g, '').length < 10) return jsonResponse({ error: 'Telefone com DDD obrigatório' }, 400);
    }

    // Fetch pipeline name
    const { data: pipelineData } = await supabase
      .from('crm_pipelines')
      .select('name')
      .eq('id', form.pipeline_id)
      .maybeSingle();
    const pipelineName = pipelineData?.name || 'Desconhecido';

    // ── Check for existing lead by email or phone in the same pipeline ──
    // Normaliza: se veio com DDI do Brasil (+55 31 99999-9999), tira o 55 pra não virar DDD
    const cleanPhone = (() => {
      let d = String(telefone).replace(/\D/g, '');
      if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
      return d.slice(0, 11);
    })();
    // Dedup por email quando houver; sempre por telefone.
    const dedupeFilters = [`phone.eq.${cleanPhone}`];
    if (email) dedupeFilters.unshift(`email.eq.${email}`);
    const { data: jaCadastrado } = await supabase
      .from('crm_leads')
      .select('id, pipeline_id, stage_id, tenant_id, notes')
      .eq('pipeline_id', form.pipeline_id)
      .or(dedupeFilters.join(','))
      .limit(1)
      .maybeSingle();
    let existingLead = jaCadastrado;

    // Comentou na live e abriu o link da DM (?ig=@usuario): completa o card do comentário em vez de
    // abrir um segundo. Só casa com card do MESMO funil que ainda não tem telefone nem e-mail.
    let cardDoComentario = false;
    const igUser = String(ig_origem || '').trim().replace(/^@/, '').toLowerCase();
    if (!existingLead && /^[a-z0-9._]{1,30}$/.test(igUser)) {
      const { data: doIg } = await supabase
        .from('crm_leads')
        .select('id, pipeline_id, stage_id, tenant_id, notes, phone, email')
        .eq('pipeline_id', form.pipeline_id)
        .in('instagram', [igUser, `@${igUser}`])
        .order('created_at', { ascending: false })
        .limit(5);
      const alvo = (doIg || []).find((l: { phone: string | null; email: string | null }) => !l.phone && !l.email);
      if (alvo) { existingLead = alvo; cardDoComentario = true; }
    }

    if (existingLead) {
      // Lead already exists — update name/phone/email but keep current stage
      const reentryAt = new Date().toISOString();
      const { data: entryStage } = await supabase
        .from('crm_stages')
        .select('id')
        .eq('pipeline_id', form.pipeline_id)
        .order('sort_order', { ascending: true })
        .limit(1)
        .maybeSingle();

      await supabase
        .from('crm_leads')
        .update({
          name: nome,
          phone: cleanPhone,
          ...(email ? { email } : {}),
          ...(instagram ? { instagram } : {}),
          entered_pipeline_at: reentryAt,
          ...(empresa ? { company: empresa } : {}),
          ...(desafio ? { main_pain: desafio } : {}),
          ...(funcionarios ? { employee_count: String(funcionarios).slice(0, 60) } : {}),
          ...(observacao && !(existingLead.notes || '').includes(String(observacao).slice(0, 300))
            ? { notes: existingLead.notes ? `${existingLead.notes} | ${String(observacao).slice(0, 300)}` : String(observacao).slice(0, 300) }
            : {}),
          ...(desqMotivo && !(existingLead.notes || '').includes('DESQUALIFICADO')
            ? { notes: `DESQUALIFICADO: ${desqMotivo}${existingLead.notes ? ' | ' + existingLead.notes : ''}` }
            : {}),
        })
        .eq('id', existingLead.id);

      if (cardDoComentario) {
        // o card nasceu sem telefone, então o fluxo de boas-vindas parou: grava a origem e roda de novo
        const partes = [existingLead.notes, desafio ? `Desafio: ${desafio}` : null, 'Preencheu o formulário pelo link da DM'].filter(Boolean);
        await supabase.from('crm_leads').update({
          notes: partes.join(' | '),
          utm_source: utm_source || null, utm_medium: utm_medium || null, utm_campaign: utm_campaign || null,
          utm_content: utm_content || null, utm_term: utm_term || null, fbclid: fbclid || null,
        }).eq('id', existingLead.id);
        const { error: evErr } = await supabase.from('crm_flow_events').insert({
          tenant_id: existingLead.tenant_id, lead_id: existingLead.id, trigger_type: 'lead_created',
          payload: { origem: 'formulario_apos_comentario' }, status: 'pending',
        });
        if (evErr) console.error('[submit-pipeline-form] fluxo do card do comentário:', evErr);
        const { error: capiErr } = await supabase.rpc('fire_capi', { p_lead_id: existingLead.id, p_event: 'Lead' });
        if (capiErr) console.error('[submit-pipeline-form] capi do card do comentário:', capiErr);
      }

      await reenrollApplicableCadences(supabase, {
        leadId: existingLead.id,
        pipelineId: existingLead.pipeline_id || form.pipeline_id,
        stageId: entryStage?.id || existingLead.stage_id,
        tenantId: existingLead.tenant_id,
        nowIso: reentryAt,
      });

      console.log('[submit-pipeline-form] Existing lead updated:', existingLead.id);

      // Still send notifications for returning leads
      const originName = form.origin_name || 'Formulário Público';
      await sendInternalNotifications(supabase, existingLead.id, nome, email, empresa, originName, desqMotivo);

      const { data: owner } = await supabase
        .from('onboarding_staff')
        .select('id, phone')
        .eq('is_active', true)
        .in('role', ['master', 'admin'])
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();

      await sendWhatsAppNotification(supabase, existingLead.id, nome, telefone, email, empresa, desafio, utm_source, owner, pipelineName, desqMotivo);

      return jsonResponse({ success: true, lead_id: existingLead.id, desqualificado: !!desqMotivo });
    }

    // ── New lead: create normally ──
    let { data: stage } = form.target_stage_id
      ? { data: { id: form.target_stage_id } }
      : await supabase
          .from('crm_stages')
          .select('id')
          .eq('pipeline_id', form.pipeline_id)
          .order('sort_order', { ascending: true })
          .limit(1)
          .maybeSingle();

    let lossReasonId: string | null = null;
    if (desqMotivo) {
      const { data: lostStage } = await supabase
        .from('crm_stages')
        .select('id')
        .eq('pipeline_id', form.pipeline_id)
        .eq('final_type', 'lost')
        .order('sort_order', { ascending: true })
        .limit(1)
        .maybeSingle();
      if (lostStage?.id) stage = lostStage;
      else console.warn('[submit-pipeline-form] Funil sem etapa Perdido; lead desqualificado entra na etapa inicial');
      const { data: reason } = await supabase
        .from('crm_loss_reasons')
        .select('id')
        .ilike('name', 'fora do icp')
        .limit(1)
        .maybeSingle();
      lossReasonId = reason?.id || null;
    }

    if (!stage) return jsonResponse({ error: 'Pipeline sem etapas configuradas' }, 500);

    // Fora do ICP (ex.: Finance com menos de 5 funcionários): o lead entra no CRM já como perdido,
    // na etapa final de perda do funil. Como a etapa inicial é final_type='lost', o gatilho capi_lead
    // não manda "Lead" pro Meta. Se o funil não tiver etapa de perda, entra normal.
    let lostInsert: Record<string, unknown> = {};
    let entryStageId = stage.id;
    if (fora_icp === true) {
      const { data: lostStage } = await supabase
        .from('crm_stages')
        .select('id')
        .eq('pipeline_id', form.pipeline_id)
        .eq('is_final', true)
        .eq('final_type', 'lost')
        .limit(1)
        .maybeSingle();
      if (lostStage) {
        const { data: reason } = await supabase
          .from('crm_loss_reasons')
          .select('id')
          .ilike('name', String(motivo_perda || 'Fora do ICP'))
          .eq('is_active', true)
          .limit(1)
          .maybeSingle();
        entryStageId = lostStage.id;
        lostInsert = { closed_at: new Date().toISOString(), loss_reason_id: reason?.id || null };
      }
    }

    const { data: owner } = await supabase
      .from('onboarding_staff')
      .select('id, phone')
      .eq('is_active', true)
      .in('role', ['master', 'admin'])
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    const originName = form.origin_name || 'Formulário Público';
    
    // Try to find matching origin: first by pipeline_id (most reliable), then by name similarity
    let origin: { id: string } | null = null;
    
    // 1. Best match: origin linked to the same pipeline
    const { data: pipelineOrigin } = await supabase
      .from('crm_origins')
      .select('id')
      .eq('pipeline_id', form.pipeline_id)
      .eq('is_active', true)
      .limit(1)
      .maybeSingle();
    
    if (pipelineOrigin) {
      origin = pipelineOrigin;
    } else {
      // 2. Fallback: match by name (try exact, then partial)
      const { data: exactOrigin } = await supabase
        .from('crm_origins')
        .select('id')
        .ilike('name', originName)
        .limit(1)
        .maybeSingle();
      
      if (exactOrigin) {
        origin = exactOrigin;
      } else {
        // 3. Try matching origin name contained in originName or vice-versa
        const { data: allOrigins } = await supabase
          .from('crm_origins')
          .select('id, name')
          .eq('is_active', true);
        
        if (allOrigins) {
          const matched = allOrigins.find((o: { id: string; name: string }) => 
            originName.toLowerCase().includes(o.name.toLowerCase()) || 
            o.name.toLowerCase().includes(originName.toLowerCase())
          );
          if (matched) origin = { id: matched.id };
        }
      }
    }

    const notesParts: string[] = [];
    if (desqMotivo) notesParts.push(`DESQUALIFICADO: ${desqMotivo}`);
    if (observacao) notesParts.push(String(observacao).slice(0, 300));
    if (desafio) notesParts.push(`Desafio: ${desafio}`);
    if (utm_source) notesParts.push(`UTM Source: ${utm_source}`);
    if (utm_medium) notesParts.push(`UTM Medium: ${utm_medium}`);
    if (utm_campaign) notesParts.push(`UTM Campaign: ${utm_campaign}`);
    notesParts.push(`Origem: ${originName}`);
    const notes = notesParts.join(' | ');

    const { data: lead, error: insertError } = await supabase
      .from('crm_leads')
      .insert({
        name: nome,
        phone: cleanPhone,
        email: email || null,
        instagram: instagram || null,
        company: empresa || null,
        main_pain: desafio || null,
        notes,
        urgency: 'medium',
        pipeline_id: form.pipeline_id,
        stage_id: entryStageId,
        ...lostInsert,
        ...(funcionarios ? { employee_count: String(funcionarios).slice(0, 60) } : {}),
        owner_staff_id: owner?.id || null,
        origin_id: origin?.id || null,
        entered_pipeline_at: new Date().toISOString(),
        ...(desqMotivo ? { loss_reason_id: lossReasonId, closed_at: new Date().toISOString() } : {}),
        utm_source: utm_source || null,
        utm_medium: utm_medium || null,
        utm_campaign: utm_campaign || null,
        utm_content: utm_content || null,
        utm_term: utm_term || null,
        fbclid: fbclid || null,
        ad_name: ad_name || null,
        adset_name: adset_name || null,
        campaign_name: campaign_name || null,
        meta_campaign_id: meta_campaign_id || null,
        meta_adset_id: meta_adset_id || null,
        meta_ad_id: meta_ad_id || null,
      })
      .select('id')
      .single();

    if (insertError) {
      console.error('[submit-pipeline-form] Insert error:', insertError);
      return jsonResponse({ error: 'Erro ao criar lead' }, 500);
    }

    console.log('[submit-pipeline-form] Lead created:', lead.id);

    // ── Internal notifications for head_comercial, sdr, master ──
    await sendInternalNotifications(supabase, lead.id, nome, email, empresa, originName, desqMotivo);

    // ── WhatsApp notification ──
    await sendWhatsAppNotification(supabase, lead.id, nome, telefone, email, empresa, desafio, utm_source, owner, pipelineName, desqMotivo);

    // Desqualificado não entra em automação nem em régua de mensagem: já nasceu Perdido.
    if (desqMotivo) {
      return jsonResponse({ success: true, lead_id: lead.id, desqualificado: true });
    }

    // ── Fire automation engine for lead_created ──
    try {
      await supabase.functions.invoke("automation-engine", {
        body: {
          trigger_type: "lead_created",
          trigger_data: {
            lead_id: lead.id,
            lead_name: nome,
            lead_phone: cleanPhone,
            company_name: empresa || "",
            pipeline_id: form.pipeline_id,
          },
        },
      });
    } catch (autoErr) {
      console.error("[submit-pipeline-form] Automation engine error:", autoErr);
    }

    // ── Enqueue CRM message rules (régua de mensagens para o cliente) ──
    try {
      await supabase.functions.invoke("crm-message-queue", {
        body: {
          action: "enqueue",
          trigger_type: "lead_created",
          lead_id: lead.id,
          lead_name: nome,
          lead_phone: cleanPhone,
          lead_email: email || "",
          company_name: empresa || "",
          pipeline_id: form.pipeline_id,
          pipeline_name: pipelineName,
          stage_id: entryStageId,
          stage_name: "",
        },
      });
    } catch (queueErr) {
      console.error("[submit-pipeline-form] Message queue error:", queueErr);
    }

    return jsonResponse({ success: true, lead_id: lead.id });

  } catch (error: unknown) {
    console.error('[submit-pipeline-form] Error:', error);
    return jsonResponse({ error: String(error) }, 500);
  }
});

async function sendInternalNotifications(
  supabase: any, leadId: string,
  nome: string, email: string,
  empresa?: string, originName?: string,
  desqMotivo?: string | null
) {
  try {
    const { data: rawStaff } = await supabase
      .from('onboarding_staff')
      .select('id, role')
      .eq('is_active', true)
      .in('role', ['master', 'head_comercial', 'sdr']);

    const nonMasterIds = (rawStaff || [])
      .filter((s: any) => s.role !== 'master')
      .map((s: any) => s.id);
    let crmEnabledIds = new Set<string>();
    if (nonMasterIds.length > 0) {
      const { data: perms } = await supabase
        .from('staff_menu_permissions')
        .select('staff_id')
        .eq('menu_key', 'crm')
        .in('staff_id', nonMasterIds);
      crmEnabledIds = new Set((perms || []).map((p: any) => p.staff_id));
    }
    const staffToNotify = (rawStaff || []).filter(
      (s: any) => s.role === 'master' || crmEnabledIds.has(s.id)
    );

    if (!staffToNotify || staffToNotify.length === 0) return;

    const title = desqMotivo ? `⛔ Lead desqualificado: ${nome}` : `🚀 Novo Lead: ${nome}`;
    const message = (desqMotivo ? `Lead DESQUALIFICADO (${desqMotivo}) via formulário, entrou como Perdido: ${nome}` : `Novo lead via formulário: ${nome}`) +
      (empresa ? ` | Empresa: ${empresa}` : '') +
      ` | Email: ${email}` +
      (originName ? ` | Origem: ${originName}` : '');

    const notifications = staffToNotify.map((s: { id: string }) => ({
      staff_id: s.id,
      type: 'new_lead',
      title,
      message,
      reference_id: leadId,
      reference_type: 'lead',
    }));

    const { error } = await supabase.from('onboarding_notifications').insert(notifications);
    if (error) console.error('[submit-pipeline-form] Notification insert error:', error);
  } catch (e) {
    console.error('[submit-pipeline-form] Internal notification error:', e);
  }
}

function calcCadenceNextRun(now: Date, delayValue?: number | null, delayUnit?: string | null) {
  const safeValue = Number.isFinite(delayValue) ? Number(delayValue) : 0;
  const delayMs = delayUnit === 'minutes'
    ? safeValue * 60 * 1000
    : delayUnit === 'hours'
      ? safeValue * 60 * 60 * 1000
      : safeValue * 24 * 60 * 60 * 1000;

  return new Date(now.getTime() + delayMs);
}

async function reenrollApplicableCadences(
  supabase: any,
  params: { leadId: string; pipelineId: string; stageId?: string | null; tenantId?: string | null; nowIso: string }
) {
  const { leadId, pipelineId, stageId, tenantId, nowIso } = params;
  const now = new Date(nowIso);

  const queries = [
    supabase
      .from('crm_cadences')
      .select('id')
      .eq('is_active', true)
      .eq('scope', 'pipeline')
      .eq('pipeline_id', pipelineId),
  ];

  if (stageId) {
    queries.push(
      supabase
        .from('crm_cadences')
        .select('id')
        .eq('is_active', true)
        .eq('scope', 'stage')
        .eq('stage_id', stageId)
    );
  }

  const results = await Promise.all(queries);
  const cadenceIds = [...new Set(results.flatMap((r: any) => (r.data || []).map((c: any) => c.id)))];

  for (const cadenceId of cadenceIds) {
    const { data: currentEnrollment } = await supabase
      .from('crm_cadence_enrollments')
      .select('id, status')
      .eq('cadence_id', cadenceId)
      .eq('lead_id', leadId)
      .maybeSingle();

    if (currentEnrollment?.status === 'active' || currentEnrollment?.status === 'paused') {
      continue;
    }

    const { data: firstStep } = await supabase
      .from('crm_cadence_steps')
      .select('delay_value, delay_unit')
      .eq('cadence_id', cadenceId)
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (!firstStep) continue;

    const nextRunAt = calcCadenceNextRun(now, firstStep.delay_value, firstStep.delay_unit).toISOString();
    const resetPayload = {
      current_step_index: 0,
      status: 'active',
      next_run_at: nextRunAt,
      enrolled_at: nowIso,
      completed_at: null,
      stopped_reason: null,
      last_message_sent_at: null,
      last_inbound_at: null,
      last_inbound_text: null,
    };

    if (currentEnrollment?.id) {
      const { error } = await supabase
        .from('crm_cadence_enrollments')
        .update(resetPayload)
        .eq('id', currentEnrollment.id);

      if (error) {
        console.error('[submit-pipeline-form] Cadence reenroll update error:', { cadenceId, leadId, error });
      }
      continue;
    }

    const { error } = await supabase
      .from('crm_cadence_enrollments')
      .insert({
        cadence_id: cadenceId,
        lead_id: leadId,
        ...resetPayload,
        tenant_id: tenantId || null,
      });

    if (error) {
      console.error('[submit-pipeline-form] Cadence reenroll insert error:', { cadenceId, leadId, error });
    }
  }
}

async function sendWhatsAppNotification(
  supabase: any, leadId: string,
  nome: string, telefone: string, email: string,
  empresa?: string, desafio?: string, utm_source?: string,
  owner?: { id: string; phone: string | null } | null,
  pipelineName?: string,
  desqMotivo?: string | null
) {
  const APP_URL = 'https://unvholdings.com.br';
  const leadLink = `${APP_URL}/#/crm/leads/${leadId}`;

  const message = (desqMotivo
    ? `⛔ *LEAD DESQUALIFICADO* (${desqMotivo})\n\n*${nome}* preencheu o formulário no funil *${pipelineName || 'Desconhecido'}* e entrou no CRM como *Perdido*. Não precisa atender.`
    : `📋 *${nome}* preencheu o formulário no funil *${pipelineName || 'Desconhecido'}*.`) +
    (telefone ? `\n\n📱 ${telefone}` : '') +
    `\n\n🔗 ${leadLink}`;

  // Read configured instance from crm_settings, fallback to "fabricionunnes"
  const { data: instanceSetting } = await supabase
    .from('crm_settings')
    .select('setting_value')
    .eq('setting_key', 'lead_notification_instance_name')
    .maybeSingle();

  const instanceName = (instanceSetting?.setting_value as string) || 'fabricionunnes';
  if (!instanceName) {
    console.log('[submit-pipeline-form] Lead notification instance not configured, skipping');
    return;
  }

  const { data: instance } = await supabase
    .from('whatsapp_instances')
    .select('instance_name, api_url, api_key')
    .eq('instance_name', instanceName)
    .maybeSingle();

  if (!instance?.api_url || !instance?.api_key || !instance?.instance_name) {
    console.warn('[submit-pipeline-form] Fabricio Nunnes WhatsApp instance not found or missing credentials');
    return;
  }

  // Get staff that should be notified:
  // - role = 'master' (always notified)
  // - OR role in (head_comercial, sdr) AND has CRM Comercial menu liberado (staff_menu_permissions.menu_key = 'crm')
  const { data: candidateStaff } = await supabase
    .from('onboarding_staff')
    .select('id, role, phone')
    .eq('is_active', true)
    .in('role', ['master', 'head_comercial', 'sdr'])
    .not('phone', 'is', null);

  const nonMasterIds = (candidateStaff || [])
    .filter((s: any) => s.role !== 'master')
    .map((s: any) => s.id);

  let crmEnabledIds = new Set<string>();
  if (nonMasterIds.length > 0) {
    const { data: menuPerms } = await supabase
      .from('staff_menu_permissions')
      .select('staff_id')
      .eq('menu_key', 'crm')
      .in('staff_id', nonMasterIds);
    crmEnabledIds = new Set((menuPerms || []).map((p: any) => p.staff_id));
  }

  const staffNumbers = (candidateStaff || []).filter(
    (s: any) => s.role === 'master' || crmEnabledIds.has(s.id)
  );

  const numbersToNotify: string[] = [];

  const normalizeBRPhone = (p: string) => {
    let clean = p.replace(/\D/g, '');
    if (clean.length === 10 || clean.length === 11) clean = '55' + clean;
    if (clean.length === 12 && clean.startsWith('55')) {
      clean = clean.slice(0, 4) + '9' + clean.slice(4);
    }
    return clean;
  };

  console.log('[submit-pipeline-form] Staff numbers raw:', JSON.stringify(staffNumbers));

  if (staffNumbers) {
    for (const s of staffNumbers) {
      const clean = normalizeBRPhone(s.phone || '');
      if (clean && !numbersToNotify.includes(clean)) numbersToNotify.push(clean);
    }
  }

  // Also include crm_lead_notification_numbers as fallback
  const { data: notifNumbers } = await supabase
    .from('crm_lead_notification_numbers')
    .select('phone')
    .eq('is_active', true);

  if (notifNumbers) {
    for (const n of notifNumbers) {
      const clean = normalizeBRPhone(n.phone || '');
      if (clean && !numbersToNotify.includes(clean)) numbersToNotify.push(clean);
    }
  }

  console.log('[submit-pipeline-form] Numbers to notify:', numbersToNotify);

  // Stevo Manager V2 (*.stevo.chat) usa POST /send/text (sem instance no path);
  // Evolution API padrão usa POST /message/sendText/{instance}. Detecta pelo host.
  const isV2 = (() => {
    try { return new URL(instance.api_url).hostname.toLowerCase().endsWith('.stevo.chat'); }
    catch { return false; }
  })();
  const sendUrl = isV2
    ? `${instance.api_url}/send/text`
    : `${instance.api_url}/message/sendText/${instance.instance_name}`;

  for (const phone of numbersToNotify) {
    const payload = JSON.stringify({ number: phone, text: message });
    const maxRetries = 2;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        console.log(`[submit-pipeline-form] Sending WhatsApp to ${phone} (attempt ${attempt}) via ${sendUrl}`);
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000); // 10s timeout

        const resp = await fetch(sendUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'apikey': instance.api_key },
          body: payload,
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        const respText = await resp.text();
        console.log(`[submit-pipeline-form] WhatsApp response for ${phone}: ${resp.status} - ${respText.slice(0, 200)}`);
        break; // success, no retry needed
      } catch (e) {
        console.error(`[submit-pipeline-form] WhatsApp error for ${phone} (attempt ${attempt}):`, e);
        if (attempt < maxRetries) {
          await new Promise(r => setTimeout(r, 1500)); // wait 1.5s before retry
        }
      }
    }
  }
}
