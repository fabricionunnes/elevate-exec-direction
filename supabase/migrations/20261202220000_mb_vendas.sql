create table if not exists mb_vendas(
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references onboarding_companies(id) on delete cascade,
  data date not null,
  cliente text not null default '',
  vendedor text not null default '',
  valor numeric(14,2) not null check (valor > 0),
  criado_por uuid default auth.uid(),
  criado_em timestamptz not null default now()
);
create index if not exists mb_vendas_empresa_data on mb_vendas(company_id, data desc);
alter table mb_vendas enable row level security;
create policy mb_v_acesso on mb_vendas for all to authenticated
  using (company_id = any((select mb_empresas(true))::uuid[]) and not current_user_is_tenant())
  with check (company_id = any((select mb_empresas(true))::uuid[]) and not current_user_is_tenant());
revoke all on mb_vendas from anon;
grant select, insert, update, delete on mb_vendas to authenticated;
grant all on mb_vendas to service_role;
notify pgrst, 'reload schema';
