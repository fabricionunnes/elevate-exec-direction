-- 11/12/2026, Fabrício: o membro do Mastermind Alpha pode cadastrar outras empresas dele e trocar entre elas
-- no topo do painel; ao trocar, TODOS os menus passam a mostrar e gravar só os dados da empresa escolhida.
-- Cada empresa extra é um projeto Alpha próprio (todas as tabelas alpha_* e client_financial_* são por project_id),
-- ligado à empresa principal por alpha_principal_id. A empresa extra fica fora das telas e métricas da equipe
-- (oculta + is_simulator, mesmo padrão da empresa interna da UNV) e o projeto fica em status 'interno'
-- (radar, churn e contagens só olham 'active'; também fica fora do sorteio de pares da mesa).

alter table public.onboarding_projects
  add column if not exists alpha_principal_id uuid references public.onboarding_projects(id) on delete cascade;
create index if not exists onboarding_projects_alpha_principal_idx on public.onboarding_projects(alpha_principal_id);

-- Acesso: quem vê a empresa principal vê as empresas extras dela.
create or replace function public.alpha_pode_ver(p_project uuid)
 returns boolean language sql stable security definer set search_path to 'public'
as $function$
  with alvo as (
    select coalesce((select p.alpha_principal_id from public.onboarding_projects p where p.id = p_project), p_project) as pid
  )
  select exists (
           select 1 from public.onboarding_users ou, alvo
           where ou.project_id in (p_project, alvo.pid) and ou.user_id = auth.uid()
             and ou.role in ('client', 'admin', 'cs', 'consultant'))
      or public.is_onboarding_assigned_staff(p_project)
      or public.is_onboarding_assigned_staff((select pid from alvo))
      or public.is_staff_admin_or_master();
$function$;

-- Empresas do membro: a principal primeiro, depois as extras na ordem de cadastro.
create or replace function public.alpha_empresas(p_project uuid)
 returns table(project_id uuid, empresa text, principal boolean)
 language plpgsql stable security definer set search_path to 'public'
as $function$
declare v_pid uuid;
begin
  if not public.alpha_pode_ver(p_project) then
    raise exception 'sem acesso';
  end if;
  select coalesce(p.alpha_principal_id, p.id) into v_pid from public.onboarding_projects p where p.id = p_project;
  return query
    select p.id, c.name, p.alpha_principal_id is null
      from public.onboarding_projects p
      left join public.onboarding_companies c on c.id = p.onboarding_company_id
     where (p.id = v_pid or p.alpha_principal_id = v_pid)
       and p.status not in ('cancelled', 'closed')
     order by (p.alpha_principal_id is null) desc, p.created_at;
end $function$;

-- Cadastra uma empresa extra do membro e devolve o projeto dela.
create or replace function public.alpha_criar_empresa(p_project uuid, p_nome text, p_cnpj text default null)
 returns uuid language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_pid uuid; v_comp uuid; v_new_comp uuid; v_new_proj uuid; v_nome text := btrim(coalesce(p_nome, ''));
  v_consultor uuid; v_cs uuid; v_tenant uuid; v_inicio date;
begin
  if not public.alpha_pode_ver(p_project) then
    raise exception 'sem acesso';
  end if;
  if length(v_nome) < 2 then
    raise exception 'informe o nome da empresa';
  end if;
  select coalesce(p.alpha_principal_id, p.id) into v_pid from public.onboarding_projects p where p.id = p_project;
  if (select count(*) from public.onboarding_projects where alpha_principal_id = v_pid) >= 20 then
    raise exception 'limite de 20 empresas extras';
  end if;
  select p.onboarding_company_id, p.contract_start_date, p.tenant_id into v_comp, v_inicio, v_tenant
    from public.onboarding_projects p where p.id = v_pid;
  select c.consultant_id, c.cs_id into v_consultor, v_cs from public.onboarding_companies c where c.id = v_comp;

  insert into public.onboarding_companies (name, cnpj, consultant_id, cs_id, status, is_simulator, oculta, tenant_id)
  values (v_nome, nullif(btrim(coalesce(p_cnpj, '')), ''), v_consultor, v_cs, 'active', true, true, v_tenant)
  returning id into v_new_comp;

  insert into public.onboarding_projects (onboarding_company_id, product_id, product_name, status, alpha_principal_id,
                                          contract_start_date, consultant_id, cs_id, tenant_id)
  values (v_new_comp, 'mastermind-alpha', 'UNV Mastermind Alpha', 'interno', v_pid, v_inicio, v_consultor, v_cs, v_tenant)
  returning id into v_new_proj;

  -- o gatilho de criação semeia tarefas padrão e avisa "empresa sem consultor": nada disso vale pra empresa extra
  delete from public.onboarding_tasks where project_id = v_new_proj;
  delete from public.onboarding_notifications where reference_id = v_new_comp;

  -- mesma estrutura de categorias (e grupos do DRE) da empresa principal
  insert into public.client_financial_categories (project_id, name, type, dre_grupo, is_active)
  select v_new_proj, c.name, c.type, c.dre_grupo, coalesce(c.is_active, true)
    from public.client_financial_categories c where c.project_id = v_pid;

  return v_new_proj;
end $function$;

revoke all on function public.alpha_empresas(uuid) from public;
revoke all on function public.alpha_criar_empresa(uuid, text, text) from public;
grant execute on function public.alpha_empresas(uuid) to authenticated;
grant execute on function public.alpha_criar_empresa(uuid, text, text) to authenticated;

-- A mesa: a empresa extra não entra como membro novo; só aparece pra ela mesma (como o simulador).
create or replace function public.alpha_projetos_da_mesa(p_project uuid)
 returns table(project_id uuid, empresa text)
 language sql stable security definer set search_path to 'public'
as $function$
  select p.id, c.name
  from public.onboarding_projects p
  join public.onboarding_companies c on c.id = p.onboarding_company_id
  where (p.product_id = 'mastermind-alpha' or p.product_name = 'UNV Mastermind Alpha')
    and ((p.status = 'active' and p.alpha_principal_id is null
          and (coalesce(c.is_simulator, false) = false or p.id = p_project))
         or (p.id = p_project and p.alpha_principal_id is not null));
$function$;

-- Capital: as mensalidades do Alpha são cobradas na empresa principal.
CREATE OR REPLACE FUNCTION public.alpha_capital(p_project uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_company uuid; v jsonb;
begin
  if not public.alpha_pode_ver(p_project) then
    raise exception 'sem acesso';
  end if;
  -- empresa extra: as mensalidades são da empresa principal
  select onboarding_company_id into v_company from public.onboarding_projects
   where id = coalesce((select alpha_principal_id from public.onboarding_projects where id = p_project), p_project);
  if v_company is null then
    return jsonb_build_object('atrasadas', 0, 'pagas', 0, 'abertas', 0);
  end if;
  select jsonb_build_object(
    'atrasadas', count(*) filter (where status = 'overdue' or (status = 'pending' and due_date < current_date)),
    'pagas', count(*) filter (where status = 'paid'),
    'abertas', count(*) filter (where status = 'pending' and due_date >= current_date))
  into v
  from public.company_invoices
  where company_id = v_company and due_date >= current_date - interval '13 months';
  return v;
end $function$
;
