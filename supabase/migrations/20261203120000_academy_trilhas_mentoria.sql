-- Cliente que só tem a Mentoria Meta Batida vê apenas a trilha dela.
-- Outras trilhas aparecem quando a equipe libera em Academy > Acesso (academy_user_access).
create or replace function public.academy_trilhas_bloqueadas() returns uuid[]
language sql stable security definer set search_path to 'public' as $function$
  with eu as (
    select op.onboarding_company_id cid, ou.id ouid from onboarding_users ou join onboarding_projects op on op.id = ou.project_id where ou.user_id = auth.uid()
    union all
    select cs.company_id, null::uuid from company_salespeople cs where cs.user_id = auth.uid() and cs.is_active),
  ctx as (select
    exists (select 1 from onboarding_staff s where s.user_id = auth.uid() and s.is_active) equipe,
    exists (select 1 from onboarding_projects p where p.onboarding_company_id in (select cid from eu) and p.product_id = 'meta-batida')
      and not exists (select 1 from onboarding_projects p where p.onboarding_company_id in (select cid from eu)
        and coalesce(p.product_id, '') <> 'meta-batida' and p.status in ('active','cancellation_signaled','notice_period')) so_mentoria)
  select coalesce(array_agg(t.id), '{}'::uuid[])
  from academy_tracks t, ctx
  where not ctx.equipe and (
    (t.restricted_product is not null and not exists (
      select 1 from onboarding_projects p
      where p.product_id = t.restricted_product
        and p.status in ('active','cancellation_signaled','notice_period')
        and (p.contract_end_date is null or p.contract_end_date >= (now() at time zone 'America/Sao_Paulo')::date)
        and p.onboarding_company_id in (select cid from eu)))
    or (ctx.so_mentoria and t.restricted_product is null and not exists (
      select 1 from academy_user_access a
      where a.is_active and (a.expires_at is null or a.expires_at > now())
        and (a.track_id = t.id or (a.track_id is null and a.module_id is null and a.lesson_id is null))
        and (a.onboarding_user_id in (select ouid from eu) or a.company_id in (select cid from eu)))))
$function$;
