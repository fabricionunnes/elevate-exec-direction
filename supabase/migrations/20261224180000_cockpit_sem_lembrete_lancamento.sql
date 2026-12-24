-- notif_run_scheduled: o código que está no ar (o repositório tinha a versão de 20260918171000; no ar, o
-- academy_digest já ignora as trilhas restritas a um produto), com uma mudança só:
-- Cockpit do Diretor: o lembrete "Lance suas vendas de hoje" (kpi_reminder, cron notif-kpi-reminder 18h)
-- não vai pra quem é de empresa do Cockpit. Lá os números vêm do sistema de vendas e o cliente nunca é
-- cobrado de lançar. As outras empresas seguem iguais.
-- Depende de public.cockpit_empresa_ativa (migração 20261224150000).
create or replace function public.notif_run_scheduled(p_kind text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare r record; n int := 0; v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if p_kind = 'meeting_reminder' then
    for r in select id, project_id, meeting_title, meeting_date, meeting_link from onboarding_meeting_notes
      where not coalesce(is_internal,false) and not coalesce(is_finalized,false) and project_id is not null
        and meeting_date between now() + interval '45 minutes' and now() + interval '70 minutes' loop
      n := n + app_notify_project_clients(r.project_id, 'client_meeting_reminder', 'Reunião em 1 hora',
        coalesce(r.meeting_title,'Reunião') || ' às ' || to_char(r.meeting_date at time zone 'America/Sao_Paulo','HH24:MI') || coalesce('. Link: ' || nullif(r.meeting_link,''), ''),
        r.id, 'meeting_reminder', '/#/onboarding-client/' || r.project_id, null, true);
    end loop;
  elsif p_kind = 'invoices' then
    for r in select id, description, amount_cents, due_date from company_invoices where status in ('pending','overdue') and due_date in (v_hoje + 3, v_hoje, v_hoje - 1) loop
      if r.due_date = v_hoje + 3 then
        n := n + notif_invoice_clients(r.id, 'client_invoice_due', 'Fatura vence em 3 dias', coalesce(r.description,'Fatura') || ' de ' || notif_brl(r.amount_cents) || ' vence em ' || to_char(r.due_date,'DD/MM') || '.', 'invoice_d3');
      elsif r.due_date = v_hoje then
        n := n + notif_invoice_clients(r.id, 'client_invoice_due', 'Fatura vence hoje', coalesce(r.description,'Fatura') || ' de ' || notif_brl(r.amount_cents) || ' vence hoje.', 'invoice_d0');
      else
        n := n + notif_invoice_clients(r.id, 'client_invoice_overdue', 'Fatura vencida', coalesce(r.description,'Fatura') || ' de ' || notif_brl(r.amount_cents) || ' venceu ontem. Se já pagou, desconsidere.', 'invoice_overdue');
      end if;
    end loop;
  elsif p_kind = 'task_due' then
    for r in select t.id, t.title, t.project_id, u.id uid from onboarding_tasks t join onboarding_users u on u.id = t.assignee_id and u.user_id is not null
      where t.completed_at is null and not coalesce(t.is_internal,false) and t.due_date = v_hoje + 1 loop
      if not exists (select 1 from onboarding_notifications where user_id = r.uid and type = 'client_task_due' and reference_id = r.id) then
        if app_notify(null, r.uid, 'client_task_due', 'Tarefa vence amanhã', r.title, r.project_id, r.id, 'task', '/#/onboarding-client/' || r.project_id) is not null then n := n + 1; end if;
      end if;
    end loop;
  elsif p_kind = 'kpi_reminder' then
    for r in select u.id uid, u.project_id from onboarding_users u join onboarding_projects p on p.id = u.project_id and p.status = 'active'
      where u.user_id is not null and u.salesperson_id is not null
        and not public.cockpit_empresa_ativa(p.onboarding_company_id)
        and not exists (select 1 from kpi_entries e where e.salesperson_id = u.salesperson_id and e.entry_date = v_hoje)
        and not exists (select 1 from onboarding_notifications x where x.user_id = u.id and x.type = 'client_kpi_reminder' and x.created_at::date = current_date) loop
      if app_notify(null, r.uid, 'client_kpi_reminder', 'Lance suas vendas de hoje', 'Você ainda não registrou os números de hoje. Leva menos de um minuto.', r.project_id, null, 'kpi', '/#/onboarding-client/' || r.project_id) is not null then n := n + 1; end if;
    end loop;
  elsif p_kind = 'academy_digest' then
    select count(*) into n from academy_lessons l where l.is_active and l.created_at > now() - interval '24 hours' and not exists (select 1 from academy_tracks t where t.id = l.track_id and t.restricted_product is not null);
    if n > 0 then
      for r in select u.id uid, u.project_id from onboarding_users u join onboarding_projects p on p.id = u.project_id and p.status = 'active' where u.user_id is not null loop
        perform app_notify(null, r.uid, 'client_academy_new', case when n = 1 then 'Aula nova no Academy' else n || ' aulas novas no Academy' end, 'Tem conteúdo novo esperando por você.', r.project_id, null, 'academy', '/#/academy');
      end loop;
    end if;
  end if;
  return jsonb_build_object('kind', p_kind, 'notificadas', n);
end $function$;
