-- Quantidade de vendas na grade do Planejamento: cada receita passa a mostrar,
-- logo abaixo, as vendas novas do mês e quantos estão pagando (novos + recorrência).
alter table planejamento_linhas add column if not exists sob_fonte text;
alter table planejamento_linhas add column if not exists venda boolean not null default false;
comment on column planejamento_linhas.sob_fonte is 'fonte da receita sob a qual esta quantidade aparece na grade';
comment on column planejamento_linhas.venda is 'quantidade de venda nova: entra no total de vendas do mês';

update planejamento_linhas set linha = 'Vendas novas de consultoria', sob_fonte = 'receita_consultoria', venda = true where linha = 'Contratos novos no mês';
update planejamento_linhas set linha = 'Clientes ativos (novos + recorrência)', sob_fonte = 'receita_consultoria' where ano = 2027 and linha = 'Clientes ativos';
update planejamento_linhas set linha = 'Vendas novas do Mastermind', sob_fonte = 'receita_mastermind', venda = true where linha = 'Mastermind vendidos nos eventos';
update planejamento_linhas set linha = 'Membros pagando (novos + recorrência)', sob_fonte = 'receita_mastermind' where linha = 'Membros do Mastermind Alpha';
update planejamento_linhas set linha = 'Ingressos vendidos', sob_fonte = 'receita_eventos' where linha = 'Pagantes nos eventos';

insert into planejamento_linhas (ano, grupo, linha, fonte, unidade, ordem, acumulacao, valores, observacao, sob_fonte, venda)
select 2027, 'indicador', 'Vendas novas do UNV Ads', null, 'qtd', 11, 'soma', array[0,0,1,0,1,0,1,0,1,0,1,0]::numeric[],
       'Um cliente novo de R$ 925 a cada dois meses, a partir de março.', 'receita_ads', true
 where exists (select 1 from planejamento_linhas where ano = 2027 and fonte = 'receita_ads')
   and not exists (select 1 from planejamento_linhas where ano = 2027 and linha = 'Vendas novas do UNV Ads');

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
  tudo as (
    select fonte, mes, sum(valor) valor from receita group by 1, 2
    union all
    select fonte, mes, sum(valor) from despesa group by 1, 2
    union all
    select fonte, mes, valor from clientes
    union all
    select fonte, mes, valor from carteira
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

notify pgrst, 'reload schema';
