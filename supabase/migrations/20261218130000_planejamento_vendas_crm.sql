-- Realizado das vendas novas no Planejamento: vem das vendas fechadas no CRM (crm_sales).
-- Ingresso de evento, permuta (valor simbólico) e renovação no funil Expansão não são venda nova.
create or replace function planejamento_fonte_venda(p_produto text, p_funil text, p_etapa text, p_valor numeric)
returns text language sql immutable set search_path to 'public' as $$
  select case
    when p_valor > 0 and p_valor < 1 then null
    when p_funil ~* 'palestra' then null
    when p_produto ~* 'mastermind' then 'venda_mastermind'
    when p_produto = 'UNV Partners' and p_funil ~* 'mastermind' then 'venda_mastermind'
    when p_produto = 'UNV Ads' then 'venda_ads'
    when p_produto in ('UNV Sales Acceleration', 'UNV Partners', 'UNV Core', 'UNV Sales Force', 'UNV Leadership')
      then case when p_funil ~* '^expans' then null else 'venda_consultoria' end
    when p_produto is not null then null
    -- lead sem produto: decide pela etapa e pelo funil
    when p_etapa ~* 'mastermind' or p_funil ~* 'mastermind' then 'venda_mastermind'
    when p_etapa ~* '^comprou' or p_funil ~* 'evento|mans(ã|a)o|imers(ã|a)o|mesa empreendedora|kart|camisa|m(ó|o)dulos|social|finance|start|^expans' then null
    when p_funil ~* 'tr(á|a)fego' then 'venda_ads'
    else 'venda_consultoria'
  end
$$;

CREATE OR REPLACE FUNCTION public.planejamento_realizado_interno(p_ano integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  ini date := make_date(p_ano, 1, 1);
  fim date := make_date(p_ano, 12, 31);
  out jsonb := '{}'::jsonb;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  with
  -- produto principal de cada empresa, para classificar o que não tem pista na descrição
  prod as (
    select distinct on (company_id) company_id, product_name
      from onboarding_projects
     where product_name is not null
     order by company_id, created_at
  ),
  receita as (
    select planejamento_fonte_receita(coalesce(i.description, ''), p.product_name, cc.name) as fonte,
           extract(month from (i.paid_at at time zone 'America/Sao_Paulo'))::int as mes,
           coalesce(i.paid_amount_cents, i.amount_cents)::numeric / 100 as valor
      from company_invoices i
      left join prod p on p.company_id = i.company_id
      left join staff_financial_cost_centers cc on cc.id = i.cost_center_id
     where i.status = 'paid' and i.paid_at is not null
       and (i.paid_at at time zone 'America/Sao_Paulo')::date between ini and fim
    union all
    select planejamento_fonte_receita(coalesce(r.description, ''), p.product_name),
           extract(month from r.paid_date)::int,
           coalesce(r.paid_amount, r.amount)
      from financial_receivables r
      left join prod p on p.company_id = r.company_id
     where r.paid_date between ini and fim
       and r.tenant_id is null
  ),
  despesa as (
    select case
             when c.name = 'Comissões' then 'custo_comissao'
             when c.name = 'Imposto' or c.name ilike '%impostos sobre receita%' then 'custo_imposto'
             when c.name = 'Tráfego Pago' then 'custo_trafego'
             when c.dre_line = 'despesas_pessoal' then 'custo_pessoal'
             when c.dre_line = 'despesas_admin' then 'custo_admin'
             when c.dre_line = 'despesas_comerciais' then 'custo_comercial'
             when c.dre_line = 'despesas_financeiras' then 'custo_financeiro'
             when c.dre_line = 'investimentos' then 'custo_investimento'
             else 'custo_outros'
           end as fonte,
           extract(month from d.paid_date)::int as mes,
           coalesce(d.paid_amount, d.amount) as valor
      from financial_payables d
      left join staff_financial_categories c on c.id = d.category_id
     where d.status = 'paid' and d.paid_date between ini and fim
       and d.tenant_id is null
  ),
  -- clientes ativos no fim de cada mês do ano
  clientes as (
    select m.mes, 'qtd_clientes_ativos' as fonte,
           (select count(*) from onboarding_companies e
             where e.status = 'active'
               and e.created_at < (make_date(p_ano, m.mes, 1) + interval '1 month'))::numeric as valor
      from generate_series(1, 12) m(mes)
      -- mês que ainda não começou não tem realizado
     where make_date(p_ano, m.mes, 1) <= hoje
  ),
  -- carteira da meta do closer: foto dos meses fechados, ao vivo no mês corrente
  carteira as (
    select 'carteira_meta_closer' as fonte, c.mes, c.valor
      from planejamento_carteira_mes c
     where c.ano = p_ano
       and (c.ano, c.mes) <> (extract(year from hoje)::int, extract(month from hoje)::int)
    union all
    select 'carteira_meta_closer', extract(month from hoje)::int, planejamento_carteira_agora()
     where extract(year from hoje)::int = p_ano
  ),
  -- vendas novas fechadas no CRM, por produto. Mês já iniciado sem venda vale zero
  vendas as (
    select v.fonte, m.mes,
           (select count(*) from crm_sales s
              join crm_leads l on l.id = s.lead_id
              join crm_pipelines pl on pl.id = coalesce(l.pipeline_id, s.pipeline_id)
              join crm_stages st on st.id = l.stage_id
              left join onboarding_services os on os.id = l.product_id
             where pl.tenant_id is null
               and s.sale_date >= make_date(p_ano, m.mes, 1)
               and s.sale_date < (make_date(p_ano, m.mes, 1) + interval '1 month')::date
               and planejamento_fonte_venda(os.name, pl.name, st.name, s.billing_value) = v.fonte)::numeric as valor
      from (values ('venda_consultoria'), ('venda_mastermind'), ('venda_ads')) v(fonte)
      cross join generate_series(1, 12) m(mes)
     where make_date(p_ano, m.mes, 1) <= hoje
  ),
  tudo as (
    select fonte, mes, sum(valor) valor from receita group by 1, 2
    union all
    select fonte, mes, sum(valor) from despesa group by 1, 2
    union all
    select fonte, mes, valor from clientes
    union all
    select fonte, mes, valor from carteira
    union all
    select fonte, mes, valor from vendas
  )
  select coalesce(jsonb_object_agg(fonte, meses), '{}'::jsonb) into out
    from (
      select fonte, jsonb_object_agg(mes::text, round(valor, 2)) as meses
        from tudo
       where valor is not null
       group by fonte
    ) z;

  return out;
end $function$;

update planejamento_linhas set fonte = 'venda_consultoria', observacao = observacao || ' Realizado: vendas fechadas no CRM, pela data da venda. Renovação no funil Expansão e permuta não contam.' where ano >= 2027 and linha = 'Vendas novas de consultoria' and fonte is null;
update planejamento_linhas set fonte = 'venda_mastermind', observacao = observacao || ' Realizado: vendas fechadas no CRM, pela data da venda.' where ano >= 2027 and linha = 'Vendas novas do Mastermind' and fonte is null;
update planejamento_linhas set fonte = 'venda_ads', observacao = observacao || ' Realizado: vendas fechadas no CRM, pela data da venda.' where ano >= 2027 and linha = 'Vendas novas do UNV Ads' and fonte is null;

notify pgrst, 'reload schema';
