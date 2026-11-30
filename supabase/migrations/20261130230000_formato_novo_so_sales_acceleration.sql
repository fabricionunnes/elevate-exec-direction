-- 30/11/2026: a chave 'formato_novo' é por empresa, mas o roteiro e o formulário são do Sales Acceleration.
-- Empresa com outros projetos (UNV Ads, Social) continua finalizando as reuniões deles como antes.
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
      and (p.product_id = 'sales-acceleration' or p.product_name ilike '%sales acceleration%')
  );
$$;

revoke all on function public.formato_novo_ligado(uuid) from public, anon;
grant execute on function public.formato_novo_ligado(uuid) to authenticated, service_role;
