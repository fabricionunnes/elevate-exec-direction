create table if not exists mb_vendedores(
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references onboarding_companies(id) on delete cascade,
  nome text not null check (length(btrim(nome)) > 0),
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  unique (id, company_id)
);
create unique index if not exists mb_vendedores_nome on mb_vendedores(company_id, lower(btrim(nome)));
alter table mb_vendedores enable row level security;
create policy mb_vd_acesso on mb_vendedores for all to authenticated
  using (company_id = any((select mb_empresas(true))::uuid[]) and not current_user_is_tenant())
  with check (company_id = any((select mb_empresas(true))::uuid[]) and not current_user_is_tenant());
revoke all on mb_vendedores from anon, authenticated;
grant select, insert, update on mb_vendedores to authenticated;
grant all on mb_vendedores to service_role;

alter table mb_vendas add column if not exists vendedor_id uuid;
alter table mb_vendas add constraint mb_vendas_vendedor_fk foreign key (vendedor_id, company_id) references mb_vendedores(id, company_id);

insert into mb_vendedores(company_id, nome)
  select distinct on (company_id, lower(btrim(vendedor))) company_id, btrim(vendedor) from mb_vendas where btrim(vendedor) <> ''
  on conflict do nothing;
update mb_vendas v set vendedor_id = d.id, vendedor = d.nome from mb_vendedores d
  where d.company_id = v.company_id and lower(btrim(d.nome)) = lower(btrim(v.vendedor));

-- O nome gravado na venda vem sempre do cadastro.
create or replace function mb_venda_nome() returns trigger language plpgsql as $$
begin
  new.vendedor := coalesce((select nome from mb_vendedores where id = new.vendedor_id and company_id = new.company_id), '');
  return new;
end $$;
create trigger mb_venda_nome before insert or update on mb_vendas for each row execute function mb_venda_nome();
create or replace function mb_vendedor_renomeado() returns trigger language plpgsql as $$
begin
  update mb_vendas set vendedor = new.nome where vendedor_id = new.id and company_id = new.company_id;
  return new;
end $$;
create trigger mb_vendedor_renomeado after update of nome on mb_vendedores for each row execute function mb_vendedor_renomeado();
notify pgrst, 'reload schema';
