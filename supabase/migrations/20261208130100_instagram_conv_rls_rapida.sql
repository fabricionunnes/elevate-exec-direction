-- 08/12/2026: a regra de leitura de instagram_conversations conferia o staff logado e o acesso à conta
-- conversa por conversa (subconsulta correlacionada, ~0,34 ms × 1.190 linhas ≈ 360 ms por carga).
-- Mesma permissão (master vê tudo; os demais veem as contas do Instagram liberadas com can_view),
-- agora calculada uma vez por consulta.
begin;
drop policy if exists "Staff can view instagram conversations they have access to" on public.instagram_conversations;
create policy "Staff can view instagram conversations they have access to" on public.instagram_conversations
  for select using (
    exists (select 1 from public.onboarding_staff os
            where os.user_id = (select auth.uid()) and os.is_active = true and os.role = 'master')
    or instance_id in (select ia.instance_id from public.instagram_instance_access ia
                       join public.onboarding_staff os on os.id = ia.staff_id
                       where os.user_id = (select auth.uid()) and os.is_active = true and ia.can_view = true)
  );
commit;
