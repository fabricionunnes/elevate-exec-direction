create or replace function public.kpis2_dados(p_company uuid, p_meses int default 4)
returns jsonb language sql stable security invoker set search_path = public as $$
with lim as (
  select h.hoje,
         (date_trunc('month', h.hoje) - make_interval(months => greatest(2, least(coalesce(p_meses, 4), 12)) - 1))::date as ini_d,
         (date_trunc('month', h.hoje) - interval '12 months')::date as ini_m
  from (select (now() at time zone 'America/Sao_Paulo')::date as hoje) h
)
select jsonb_build_object(
  'hoje', (select hoje from lim),
  'ini_diario', (select ini_d from lim),
  'empresa', (select name from onboarding_companies where id = p_company),
  'cfg', (select jsonb_build_object('sab', include_saturday, 'dom', include_sunday, 'fer', include_holidays)
          from company_daily_goal_settings where company_id = p_company limit 1),
  'kpis', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nome', name, 'tipo', kpi_type, 'periodo', periodicity,
            'meta', target_value, 'principal', coalesce(is_main_goal, false), 'escopo', scope, 'unidade', unit_id,
            'time', team_id, 'pessoa', salesperson_id) order by sort_order, name)
          from company_kpis where company_id = p_company and is_active), '[]'::jsonb),
  'pessoas', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nome', name, 'ativo', is_active, 'unidade', unit_id,
            'time', team_id, 'setor', sector_id, 'fora_ranking', coalesce(exclude_from_ranking, false),
            'fora_cobranca', coalesce(exclude_from_launch_check, false)) order by name)
          from company_salespeople where company_id = p_company), '[]'::jsonb),
  'unidades', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nome', name) order by name)
          from company_units where company_id = p_company and is_active), '[]'::jsonb),
  'times', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nome', name, 'unidade', unit_id) order by name)
          from company_teams where company_id = p_company and is_active), '[]'::jsonb),
  'setores', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nome', name) order by name)
          from company_sectors where company_id = p_company and is_active), '[]'::jsonb),
  'metas', coalesce((select jsonb_agg(jsonb_build_array(month_year, kpi_id, level_name, target_value, unit_id, team_id, salesperson_id) order by level_order)
          from kpi_monthly_targets where company_id = p_company and month_year >= to_char((select ini_m from lim), 'YYYY-MM')), '[]'::jsonb),
  'diario', coalesce((select jsonb_agg(jsonb_build_array(entry_date, salesperson_id, kpi_id, value))
          from kpi_entries where company_id = p_company
            and entry_date >= (select ini_d from lim) and entry_date <= (select hoje from lim)), '[]'::jsonb),
  'mensal', coalesce((select jsonb_agg(jsonb_build_array(x.m, x.kpi_id, x.t))
          from (select to_char(entry_date, 'YYYY-MM') m, kpi_id, sum(value) t from kpi_entries
                where company_id = p_company and entry_date >= (select ini_m from lim) and entry_date <= (select hoje from lim)
                group by 1, 2) x), '[]'::jsonb)
);
$$;
revoke all on function public.kpis2_dados(uuid, int) from public, anon;
grant execute on function public.kpis2_dados(uuid, int) to authenticated, service_role;
