-- Sistemas do cliente por projeto (Fabrício, 17/12/2026): o botão "CRM" do projeto virou "Sistemas",
-- com vários sistemas por projeto, cada um com nome, link, login e senha.
-- Acesso só da equipe UNV. Os campos antigos crm_link/crm_login/crm_password de onboarding_projects
-- continuam existindo porque ihelp-sync e onichat-sync leem as credenciais de lá: a linha de origem
-- 'crm_legado' espelha as alterações de volta nesses campos.

create table if not exists public.onboarding_project_systems (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.onboarding_projects(id) on delete cascade,
  nome text not null check (btrim(nome) <> ''),
  url text,
  login text,
  senha text,
  ordem integer not null default 0,
  origem text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists onboarding_project_systems_project_idx
  on public.onboarding_project_systems (project_id, ordem, created_at);
create unique index if not exists onboarding_project_systems_legado_uq
  on public.onboarding_project_systems (project_id) where origem = 'crm_legado';

alter table public.onboarding_project_systems enable row level security;

revoke all on public.onboarding_project_systems from anon;
grant select, insert, update, delete on public.onboarding_project_systems to authenticated;
grant all on public.onboarding_project_systems to service_role;

-- Só a equipe (ativa) enxerga e mexe; o "exists" no projeto herda o isolamento por tenant.
drop policy if exists "Equipe gerencia sistemas do projeto" on public.onboarding_project_systems;
create policy "Equipe gerencia sistemas do projeto" on public.onboarding_project_systems
  for all to authenticated
  using (
    (public.is_active_internal_staff() or public.is_onboarding_staff(project_id))
    and exists (select 1 from public.onboarding_projects p where p.id = project_id)
  )
  with check (
    (public.is_active_internal_staff() or public.is_onboarding_staff(project_id))
    and exists (select 1 from public.onboarding_projects p where p.id = project_id)
  );

create or replace function public.onboarding_project_systems_sync()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if tg_op = 'DELETE' then
    if old.origem = 'crm_legado'
       and not exists (select 1 from ihelp_sync_configs c where c.project_id = old.project_id)
       and not exists (select 1 from onichat_sync_configs c where c.project_id = old.project_id) then
      update onboarding_projects
         set crm_link = null, crm_login = null, crm_password = null
       where id = old.project_id
         and (crm_link is not null or crm_login is not null or crm_password is not null);
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' then
    new.updated_at := now();
    new.project_id := old.project_id;
    new.origem := old.origem;
  end if;
  return new;
end;
$$;

create or replace function public.onboarding_project_systems_espelha()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.origem = 'crm_legado' then
    update onboarding_projects
       set crm_link = nullif(btrim(coalesce(new.url, '')), ''),
           crm_login = nullif(btrim(coalesce(new.login, '')), ''),
           crm_password = nullif(coalesce(new.senha, ''), '')
     where id = new.project_id
       and (crm_link, crm_login, crm_password) is distinct from
           (nullif(btrim(coalesce(new.url, '')), ''), nullif(btrim(coalesce(new.login, '')), ''), nullif(coalesce(new.senha, ''), ''));
  end if;
  return null;
end;
$$;

drop trigger if exists onboarding_project_systems_sync_biud on public.onboarding_project_systems;
create trigger onboarding_project_systems_sync_biud
  before update or delete on public.onboarding_project_systems
  for each row execute function public.onboarding_project_systems_sync();

drop trigger if exists onboarding_project_systems_espelha_au on public.onboarding_project_systems;
create trigger onboarding_project_systems_espelha_au
  after update on public.onboarding_project_systems
  for each row execute function public.onboarding_project_systems_espelha();

revoke all on function public.onboarding_project_systems_sync() from public, anon, authenticated;
revoke all on function public.onboarding_project_systems_espelha() from public, anon, authenticated;

-- Leva os acessos de CRM já cadastrados pra lista nova, como o primeiro sistema de cada projeto.
insert into public.onboarding_project_systems (project_id, nome, url, login, senha, origem, created_by)
select p.id, 'CRM', nullif(btrim(p.crm_link), ''), nullif(btrim(coalesce(p.crm_login, '')), ''), nullif(p.crm_password, ''), 'crm_legado', null
  from public.onboarding_projects p
 where coalesce(btrim(p.crm_link), '') <> '' or coalesce(btrim(p.crm_login), '') <> '' or coalesce(p.crm_password, '') <> ''
on conflict do nothing;
