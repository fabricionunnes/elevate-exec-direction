-- Cockpit do Diretor (Fabrício, 24/12/2026), etapa 2: tela e acesso.
-- NÃO APLICAR em produção antes do ok do Fabrício.
--
-- O que esta migração faz:
--   1. Funções de apoio: reconhecer o produto, dias úteis da empresa e quais empresas são "só leitura".
--   2. RPC cockpit_painel(p_project, p_mes): números do painel com a trava de acesso NO BANCO.
--        - client, gerente, admin, cs e consultant do projeto, staff da UNV ligado ao projeto (CS/consultor)
--          e admin/master da UNV recebem tudo;
--        - vendedor recebe só os próprios valores e, dos colegas, apenas o percentual (ritmo e % da meta).
--   3. Só leitura nas empresas do Cockpit: cliente e vendedor não gravam nem leem direto kpi_entries,
--      não gravam kpi_monthly_targets e não lançam por código (kpi_entry_salvar, kpi_manager_save).
--      Equipe UNV (onboarding_staff ativo) e integrações (service_role) continuam gravando.
--      As policies novas são RESTRICTIVE e só somam a condição "não é empresa do Cockpit":
--      para as demais empresas o resultado é exatamente o de antes.
--
-- Nada aqui chama IA.

-- ---------------------------------------------------------------------------
-- 1. Apoio
-- ---------------------------------------------------------------------------

-- Mesmo critério de isCockpitDiretor (src/data/cockpitDiretor.ts): slug, id do serviço ou nome.
create or replace function public.cockpit_eh_produto(p_product_id text, p_product_name text)
returns boolean
language sql
immutable
set search_path to 'public'
as $$
  select coalesce(btrim(p_product_id), '') in ('cockpit-diretor', 'ce52dd80-ad59-4c48-ba2c-6b8bb933f8a3')
      or lower(coalesce(p_product_name, '')) ~ 'cockpit\s*(do\s*)?diretor';
$$;

-- Feriados nacionais: a mesma lista de src/lib/businessDays.ts (2026 a 2028).
create or replace function public.cockpit_feriados()
returns date[]
language sql
immutable
as $$
  select array[
    '2026-01-01','2026-02-16','2026-02-17','2026-04-03','2026-04-21','2026-05-01','2026-06-04','2026-09-07',
    '2026-10-12','2026-11-02','2026-11-15','2026-11-20','2026-12-25',
    '2027-01-01','2027-02-08','2027-02-09','2027-03-26','2027-04-21','2027-05-01','2027-05-27','2027-09-07',
    '2027-10-12','2027-11-02','2027-11-15','2027-11-20','2027-12-25',
    '2028-01-01','2028-02-28','2028-02-29','2028-04-14','2028-04-21','2028-05-01','2028-06-15','2028-09-07',
    '2028-10-12','2028-11-02','2028-11-15','2028-11-20','2028-12-25'
  ]::date[];
$$;

-- Dia útil pela regra de company_daily_goal_settings (a mesma do DailyGoalCard):
-- sábado e domingo só contam se ligados; feriado só conta se "incluir feriados" estiver ligado.
create or replace function public.cockpit_dia_util(p_dia date, p_sabado boolean, p_domingo boolean, p_feriados boolean)
returns boolean
language sql
immutable
as $$
  select case extract(isodow from p_dia)::int when 6 then coalesce(p_sabado, false) when 7 then coalesce(p_domingo, false) else true end
     and (coalesce(p_feriados, false) or not (p_dia = any (public.cockpit_feriados())));
$$;

-- Empresas "só leitura": têm projeto do Cockpit em andamento e NENHUM outro projeto em andamento.
-- (Uma empresa que ainda tem outro produto ativo continua lançando como antes, para não quebrar o outro produto.)
create or replace function public.cockpit_empresas_so_leitura()
returns setof uuid
language sql
stable
security definer
set search_path to 'public'
as $$
  select p.onboarding_company_id
  from public.onboarding_projects p
  where p.onboarding_company_id is not null
    and coalesce(p.status, '') not in ('closed', 'completed')
  group by p.onboarding_company_id
  having bool_or(public.cockpit_eh_produto(p.product_id, p.product_name))
     and bool_and(public.cockpit_eh_produto(p.product_id, p.product_name));
$$;

revoke all on function public.cockpit_empresas_so_leitura() from public, anon;
grant execute on function public.cockpit_empresas_so_leitura() to authenticated, service_role;

-- Quem chama pelo app (anon ou authenticated) e não é da equipe UNV não grava em empresa do Cockpit.
-- service_role (integrações) e chamadas internas do banco (sem papel do PostgREST) passam.
create or replace function public.cockpit_bloqueia_gravacao(p_company uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select p_company is not null
     and coalesce(auth.role(), '') in ('anon', 'authenticated')
     and not public.gv_is_staff()
     and p_company in (select public.cockpit_empresas_so_leitura());
$$;

revoke all on function public.cockpit_bloqueia_gravacao(uuid) from public, anon;
grant execute on function public.cockpit_bloqueia_gravacao(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. RPC do painel
-- ---------------------------------------------------------------------------
create or replace function public.cockpit_painel(p_project uuid, p_mes text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_co uuid;
  v_prod text;
  v_pnome text;
  v_papel text;
  v_eu uuid;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_atual date := date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date;
  v_mes date;
  v_fim_mes date;
  v_ini date;
  v_fim date;
  v_kf uuid;
  v_kv uuid;
  v_sab boolean := false;
  v_dom boolean := false;
  v_fer boolean := false;
  v_corte int;
  v_total int;
  v_pass int;
  v_util jsonb;
  v_colegas jsonb;
begin
  if v_uid is null then
    raise exception 'sem acesso a este painel';
  end if;

  select p.onboarding_company_id, p.product_id, p.product_name into v_co, v_prod, v_pnome
  from public.onboarding_projects p where p.id = p_project;
  if v_co is null or not public.cockpit_eh_produto(v_prod, v_pnome) then
    raise exception 'este projeto não é do Cockpit do Diretor';
  end if;

  -- papel de quem pede: visão completa ou vendedor
  if exists (select 1 from public.onboarding_users ou
             where ou.project_id = p_project and ou.user_id = v_uid
               and ou.role in ('client', 'gerente', 'admin', 'cs', 'consultant'))
     or public.is_onboarding_assigned_staff(p_project)
     or public.is_staff_admin_or_master() then
    v_papel := 'dono';
  else
    select coalesce(
      (select s.id from public.onboarding_users ou
         join public.company_salespeople s on s.id = ou.salesperson_id
        where ou.project_id = p_project and ou.user_id = v_uid and ou.role = 'vendedor'
          and s.company_id = v_co and s.is_active = true
        order by s.created_at limit 1),
      (select s.id from public.company_salespeople s
        where s.user_id = v_uid and s.company_id = v_co and s.is_active = true
        order by s.created_at limit 1)
    ) into v_eu;
    if v_eu is null then
      raise exception 'sem acesso a este painel';
    end if;
    v_papel := 'vendedor';
  end if;

  -- mês pedido ('AAAA-MM' ou 'AAAA-MM-DD'); nunca no futuro
  v_mes := case when p_mes ~ '^\d{4}-\d{2}' then (substr(p_mes, 1, 7) || '-01')::date else v_atual end;
  if v_mes > v_atual then v_mes := v_atual; end if;
  v_fim_mes := (v_mes + interval '1 month' - interval '1 day')::date;
  v_ini := (v_atual - interval '12 months')::date;
  if v_mes < v_ini then v_ini := v_mes; end if;
  v_fim := (v_atual + interval '1 month' - interval '1 day')::date;

  -- dias úteis do mês pela configuração da empresa
  select coalesce(g.include_saturday, false), coalesce(g.include_sunday, false), coalesce(g.include_holidays, false)
    into v_sab, v_dom, v_fer
  from public.company_daily_goal_settings g where g.company_id = v_co limit 1;
  v_sab := coalesce(v_sab, false); v_dom := coalesce(v_dom, false); v_fer := coalesce(v_fer, false);
  v_corte := case when v_mes = v_atual then extract(day from v_hoje)::int else extract(day from v_fim_mes)::int end;

  select count(*) filter (where u), count(*) filter (where u and extract(day from d) <= v_corte), jsonb_agg(u order by d)
    into v_total, v_pass, v_util
  from (select d::date as d, public.cockpit_dia_util(d::date, v_sab, v_dom, v_fer) as u
        from generate_series(v_mes, v_fim_mes, interval '1 day') d) x;

  -- mesmos KPIs do painel_kpis_public: faturamento (monetário) e vendas (quantidade)
  select id into v_kf from public.company_kpis where company_id = v_co and is_active and kpi_type = 'monetary'
    order by (name ilike 'fatura%') desc, coalesce(is_main_goal, false) desc, sort_order nulls last, created_at limit 1;
  select id into v_kv from public.company_kpis where company_id = v_co and is_active and kpi_type <> 'monetary'
    order by (name ilike 'venda%') desc, sort_order nulls last, created_at limit 1;

  -- colegas: só percentual (ritmo e % da meta), nunca valor em reais. Só vai para o vendedor.
  if v_papel = 'vendedor' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'nome', nome, 'eu', eu,
             'ritmo', case when esperado > 0 then round(fat / esperado, 2) end,
             'pct_meta', round(fat / meta, 2)) order by (case when esperado > 0 then fat / esperado end) desc nulls last, nome), '[]'::jsonb)
      into v_colegas
    from (
      select s.name as nome, s.id = v_eu as eu, m.meta,
             coalesce((select sum(e.value) from public.kpi_entries e
                        where e.company_id = v_co and e.salesperson_id = s.id and e.kpi_id = v_kf
                          and e.entry_date between v_mes and v_fim_mes), 0) as fat,
             case when v_total > 0 then m.meta * v_pass / v_total end as esperado
      from public.company_salespeople s
      join lateral (
        select sum(t.target_value) as meta from public.kpi_monthly_targets t
        where t.company_id = v_co and t.salesperson_id = s.id and t.kpi_id = v_kf
          and t.month_year = to_char(v_mes, 'YYYY-MM')
          and coalesce(t.level_order, 1) = 1 and t.unit_id is null and t.team_id is null and t.sector_id is null
      ) m on m.meta > 0
      where s.company_id = v_co and not coalesce(s.exclude_from_ranking, false)
        and (s.is_active or s.id = v_eu)
    ) x;
  end if;

  return jsonb_build_object(
    'papel', v_papel,
    'eu', v_eu,
    'empresa', (select name from public.onboarding_companies where id = v_co),
    'hoje', v_hoje,
    'mes', v_mes,
    'atualizado_em', (select max(updated_at) from public.kpi_entries where company_id = v_co and kpi_id in (v_kf, v_kv)),
    'kpis', jsonb_build_object(
      'fat', (select jsonb_build_object('id', id, 'nome', name) from public.company_kpis where id = v_kf),
      'vendas', (select jsonb_build_object('id', id, 'nome', name) from public.company_kpis where id = v_kv)
    ),
    'dias', jsonb_build_object('total', v_total, 'passados', v_pass, 'restantes', v_total - v_pass,
      'corte', v_corte, 'fim', extract(day from v_fim_mes)::int, 'util', v_util),
    'config', jsonb_build_object('sabado', v_sab, 'domingo', v_dom, 'feriados', v_fer),
    'unidades', case when v_papel = 'dono' then coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nome', name) order by name)
      from public.company_units where company_id = v_co and coalesce(is_active, true)), '[]'::jsonb) else '[]'::jsonb end,
    'times', case when v_papel = 'dono' then coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nome', name, 'unidade', unit_id) order by name)
      from public.company_teams where company_id = v_co and coalesce(is_active, true)), '[]'::jsonb) else '[]'::jsonb end,
    'pessoas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'nome', s.name, 'ativo', s.is_active, 'ranking', not coalesce(s.exclude_from_ranking, false),
        'unidade', s.unit_id, 'time', s.team_id) order by s.name)
      from public.company_salespeople s
      where s.company_id = v_co
        and (v_papel = 'dono' or s.id = v_eu)
        and (s.is_active or s.id = v_eu
             or exists (select 1 from public.kpi_entries e where e.salesperson_id = s.id and e.entry_date between v_ini and v_fim))
    ), '[]'::jsonb),
    'mensal', coalesce((
      select jsonb_agg(jsonb_build_array(m, sp, fat, qtd) order by m, sp)
      from (
        select date_trunc('month', entry_date)::date m, salesperson_id sp,
               coalesce(sum(value) filter (where kpi_id = v_kf), 0) fat,
               coalesce(sum(value) filter (where kpi_id = v_kv), 0) qtd
        from public.kpi_entries
        where company_id = v_co and kpi_id in (v_kf, v_kv) and entry_date between v_ini and v_fim
          and (v_papel = 'dono' or salesperson_id = v_eu)
        group by 1, 2
      ) x
    ), '[]'::jsonb),
    -- vendedor não recebe a meta da empresa (linha sem vendedor) nem a dos colegas
    'metas', coalesce((
      select jsonb_agg(jsonb_build_array(m, sp, fat, qtd) order by m, sp)
      from (
        select (month_year || '-01')::date m, salesperson_id sp,
               sum(target_value) filter (where kpi_id = v_kf) fat,
               sum(target_value) filter (where kpi_id = v_kv) qtd
        from public.kpi_monthly_targets
        where company_id = v_co and kpi_id in (v_kf, v_kv)
          and coalesce(level_order, 1) = 1 and unit_id is null and team_id is null and sector_id is null
          and month_year between to_char(v_ini, 'YYYY-MM') and to_char(v_fim, 'YYYY-MM')
          and (v_papel = 'dono' or salesperson_id = v_eu)
        group by 1, 2
      ) x
    ), '[]'::jsonb),
    -- dia a dia do mês escolhido e do anterior (o anterior também serve à leitura da semana no começo do mês)
    'diario', coalesce((
      select jsonb_agg(jsonb_build_array(d, sp, fat, qtd) order by d, sp)
      from (
        select entry_date d, salesperson_id sp,
               coalesce(sum(value) filter (where kpi_id = v_kf), 0) fat,
               coalesce(sum(value) filter (where kpi_id = v_kv), 0) qtd
        from public.kpi_entries
        where company_id = v_co and kpi_id in (v_kf, v_kv)
          and entry_date between (v_mes - interval '1 month')::date and v_fim_mes
          and (v_papel = 'dono' or salesperson_id = v_eu)
        group by 1, 2
      ) x
    ), '[]'::jsonb),
    'colegas', v_colegas,
    -- etapa 3 (ingestão do sistema de vendas): orçamentos em aberto e origem das vendas ainda não existem
    'orcamentos', null,
    'origem', null,
    'so_leitura', v_co in (select public.cockpit_empresas_so_leitura())
  );
end;
$function$;

revoke all on function public.cockpit_painel(uuid, text) from public, anon;
grant execute on function public.cockpit_painel(uuid, text) to authenticated;

-- Projeto do Cockpit de um vendedor logado pelo cadastro de vendedor (company_salespeople.user_id),
-- para a página /vendedor/:id/kpis abrir o Cockpit no lugar dos KPIs.
create or replace function public.cockpit_projeto_do_vendedor(p_salesperson uuid)
returns uuid
language sql
stable
security definer
set search_path to 'public'
as $$
  select p.id
  from public.company_salespeople s
  join public.onboarding_projects p on p.onboarding_company_id = s.company_id
  where s.id = p_salesperson and s.user_id = auth.uid() and s.is_active = true
    and coalesce(p.status, '') not in ('closed', 'completed')
    and public.cockpit_eh_produto(p.product_id, p.product_name)
  order by p.created_at desc
  limit 1;
$$;

revoke all on function public.cockpit_projeto_do_vendedor(uuid) from public, anon;
grant execute on function public.cockpit_projeto_do_vendedor(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Só leitura nas empresas do Cockpit
-- ---------------------------------------------------------------------------

-- kpi_entries: leitura e gravação direta. RESTRICTIVE: soma a condição às policies que já existem.
drop policy if exists "Cockpit: so leitura para cliente e vendedor" on public.kpi_entries;
create policy "Cockpit: so leitura para cliente e vendedor" on public.kpi_entries
  as restrictive
  for all
  to authenticated
  using ((select public.gv_is_staff()) or company_id not in (select public.cockpit_empresas_so_leitura()))
  with check ((select public.gv_is_staff()) or company_id not in (select public.cockpit_empresas_so_leitura()));

-- kpi_monthly_targets: só a gravação (a leitura das metas segue como está).
drop policy if exists "Cockpit: metas sem gravacao (insert)" on public.kpi_monthly_targets;
create policy "Cockpit: metas sem gravacao (insert)" on public.kpi_monthly_targets
  as restrictive
  for insert
  to authenticated
  with check ((select public.gv_is_staff()) or company_id not in (select public.cockpit_empresas_so_leitura()));

drop policy if exists "Cockpit: metas sem gravacao (update)" on public.kpi_monthly_targets;
create policy "Cockpit: metas sem gravacao (update)" on public.kpi_monthly_targets
  as restrictive
  for update
  to authenticated
  using ((select public.gv_is_staff()) or company_id not in (select public.cockpit_empresas_so_leitura()))
  with check ((select public.gv_is_staff()) or company_id not in (select public.cockpit_empresas_so_leitura()));

drop policy if exists "Cockpit: metas sem gravacao (delete)" on public.kpi_monthly_targets;
create policy "Cockpit: metas sem gravacao (delete)" on public.kpi_monthly_targets
  as restrictive
  for delete
  to authenticated
  using ((select public.gv_is_staff()) or company_id not in (select public.cockpit_empresas_so_leitura()));

-- Lançamento por código (vendedor e gerente): mesmas funções de produção (lidas em 24/12/2026),
-- só com a trava do Cockpit no começo. As funções são SECURITY DEFINER e passam por cima do RLS,
-- por isso a trava precisa estar dentro delas.
create or replace function public.kpi_entry_salvar(p_company_id uuid, p_code text, p_date date, p_itens jsonb, p_observations text default null::text, p_unit_id uuid default null::uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  sp public.company_salespeople;
  k public.company_kpis;
  it jsonb;
  v_unit uuid;
  v_sectors uuid[];
  n int := 0;
begin
  if public.cockpit_bloqueia_gravacao(p_company_id) then
    raise exception 'Empresa do Cockpit do Diretor: os números vêm do sistema de vendas e não são lançados à mão.';
  end if;
  select * into sp from public.kpi_entry_vendedor(p_company_id, p_code);
  if sp.id is null then
    raise exception 'Código de acesso inválido';
  end if;
  if p_date is null then
    raise exception 'Data do lançamento não informada';
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) > 300 then
    raise exception 'Lançamento inválido';
  end if;

  select coalesce((select u.id from public.company_units u where u.id = p_unit_id and u.company_id = p_company_id), sp.unit_id)
    into v_unit;

  select array(
    select distinct x from (
      select ss.sector_id as x from public.salesperson_sectors ss where ss.salesperson_id = sp.id
      union
      select sp.sector_id
    ) q where x is not null
  ) into v_sectors;

  for it in select * from jsonb_array_elements(p_itens) loop
    select * into k from public.company_kpis c
     where c.id = nullif(it->>'kpi_id', '')::uuid and c.company_id = p_company_id and c.is_active;
    if k.id is null then
      continue;
    end if;
    insert into public.kpi_entries
      (company_id, salesperson_id, kpi_id, entry_date, value, observations, unit_id, team_id, sector_id, updated_at)
    values
      (p_company_id, sp.id, k.id, p_date, coalesce(nullif(it->>'value', '')::numeric, 0), p_observations, v_unit, sp.team_id,
       coalesce(k.sector_id, case when cardinality(v_sectors) = 1 then v_sectors[1] end), now())
    on conflict (salesperson_id, kpi_id, entry_date) do update
      set value = excluded.value,
          observations = excluded.observations,
          unit_id = excluded.unit_id,
          updated_at = now();
    n := n + 1;
  end loop;

  return jsonb_build_object('ok', true, 'salvos', n);
end;
$function$;

create or replace function public.kpi_manager_save(p_code text, p_date date, p_cells jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_company uuid := public.kpi_manager_empresa(p_code);
  sp public.company_salespeople;
  k public.company_kpis;
  it jsonb;
  v_sector uuid;
  n int := 0;
begin
  if v_company is null then
    raise exception 'Código inválido ou desativado';
  end if;
  if public.cockpit_bloqueia_gravacao(v_company) then
    raise exception 'Empresa do Cockpit do Diretor: os números vêm do sistema de vendas e não são lançados à mão.';
  end if;
  if p_date is null then
    raise exception 'Data do lançamento não informada';
  end if;
  if p_cells is null or jsonb_typeof(p_cells) <> 'array' or jsonb_array_length(p_cells) > 3000 then
    raise exception 'Lançamento inválido';
  end if;

  for it in select * from jsonb_array_elements(p_cells) loop
    select * into sp from public.company_salespeople s
     where s.id = nullif(it->>'salesperson_id', '')::uuid and s.company_id = v_company;
    select * into k from public.company_kpis c
     where c.id = nullif(it->>'kpi_id', '')::uuid and c.company_id = v_company;
    if sp.id is null or k.id is null or nullif(it->>'value', '') is null then
      continue;
    end if;

    select coalesce(k.sector_id, sp.sector_id, (
      select min(ss.sector_id::text)::uuid from public.salesperson_sectors ss
      where ss.salesperson_id = sp.id having count(*) = 1)) into v_sector;

    insert into public.kpi_entries
      (company_id, salesperson_id, kpi_id, entry_date, value, unit_id, team_id, sector_id, observations)
    values
      (v_company, sp.id, k.id, p_date, (it->>'value')::numeric, sp.unit_id, sp.team_id, v_sector, 'Lançamento gerencial')
    on conflict (salesperson_id, kpi_id, entry_date) do update
      set value = excluded.value, updated_at = now();
    n := n + 1;
  end loop;

  return jsonb_build_object('ok', true, 'salvos', n);
end;
$function$;
