-- 08/12/2026 (pedido do Fabrício): cada pessoa vê só as contas de Instagram liberadas pra ela.
-- Antes, a regra "Staff can manage" (ALL) liberava conversas e mensagens pra qualquer staff ativo e
-- anulava o controle por conta. Agora: master vê tudo; os demais, só contas com can_view em
-- instagram_instance_access. Funções de borda usam service_role e não passam por estas regras.
begin;

drop policy if exists "Staff can manage instagram conversations" on public.instagram_conversations;
drop policy if exists "Staff can view instagram conversations they have access to" on public.instagram_conversations;
create policy "Staff acessa conversas das contas de Instagram liberadas" on public.instagram_conversations
  for all
  using (
    exists (select 1 from public.onboarding_staff os
            where os.user_id = (select auth.uid()) and os.is_active = true and os.role = 'master')
    or instance_id in (select ia.instance_id from public.instagram_instance_access ia
                       join public.onboarding_staff os on os.id = ia.staff_id
                       where os.user_id = (select auth.uid()) and os.is_active = true and ia.can_view = true)
  )
  with check (
    exists (select 1 from public.onboarding_staff os
            where os.user_id = (select auth.uid()) and os.is_active = true and os.role = 'master')
    or instance_id in (select ia.instance_id from public.instagram_instance_access ia
                       join public.onboarding_staff os on os.id = ia.staff_id
                       where os.user_id = (select auth.uid()) and os.is_active = true and ia.can_view = true)
  );

-- mensagens seguem a conversa (a subconsulta já passa pela regra acima)
drop policy if exists "Staff can manage instagram messages" on public.instagram_messages;
drop policy if exists "Staff can view instagram messages" on public.instagram_messages;
create policy "Staff acessa mensagens das contas de Instagram liberadas" on public.instagram_messages
  for all
  using (conversation_id in (select c.id from public.instagram_conversations c))
  with check (conversation_id in (select c.id from public.instagram_conversations c));

commit;
