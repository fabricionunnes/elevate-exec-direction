-- 08/12/2026: as regras do histórico de tarefas faziam "task_id IN (todas as tarefas onde sou membro)",
-- rodando a checagem de permissão nas ~7 mil tarefas a cada gravação (média 3,7 s por INSERT).
-- Mesma permissão, agora olhando só a tarefa da linha.
begin;
drop policy if exists "Project members and staff can insert task history" on public.onboarding_task_history;
create policy "Project members and staff can insert task history" on public.onboarding_task_history
  for insert with check (
    (select public.is_onboarding_admin())
    or exists (select 1 from public.onboarding_staff os where os.user_id = (select auth.uid()) and os.is_active = true)
    or exists (select 1 from public.onboarding_tasks t where t.id = onboarding_task_history.task_id and public.is_onboarding_project_member(t.project_id))
  );
drop policy if exists "Project members and staff can view task history" on public.onboarding_task_history;
create policy "Project members and staff can view task history" on public.onboarding_task_history
  for select using (
    (select public.is_onboarding_admin())
    or exists (select 1 from public.onboarding_tasks t where t.id = onboarding_task_history.task_id
               and (public.is_onboarding_project_member(t.project_id) or public.is_onboarding_assigned_staff(t.project_id)))
  );
create index if not exists idx_onboarding_task_history_task_id on public.onboarding_task_history(task_id);
commit;
