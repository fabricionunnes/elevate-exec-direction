-- 23/12/2026: o roteiro com formulário da reunião (chave 'formato_novo') passa a valer também para o Mastermind Alpha.
-- Continua desligado por padrão: só abre na empresa com a chave ligada em company_automation_settings.
-- JÁ APLICADA em produção em 23/12/2026.
create or replace function public.formato_novo_ligado(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.onboarding_projects p
    join public.company_automation_settings s on s.company_id = p.onboarding_company_id
    where p.id = p_project_id
      and s.automation_key = 'formato_novo'
      and s.enabled = true
      and (p.product_id in ('sales-acceleration', 'mastermind-alpha') or p.product_name ilike '%sales acceleration%')
  );
$$;

revoke all on function public.formato_novo_ligado(uuid) from public, anon;
grant execute on function public.formato_novo_ligado(uuid) to authenticated, service_role;
