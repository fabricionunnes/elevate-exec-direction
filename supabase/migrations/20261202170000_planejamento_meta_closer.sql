-- Meta do closer (R$ 60 mil): soma do valor mensal dos clientes pagantes, ao lado do planejado no menu Planejamento.
create table if not exists public.planejamento_carteira_fora (
  company_id uuid primary key references public.onboarding_companies(id) on delete cascade,
  motivo text not null,
  -- nulo = sempre fora; com data = fora enquanto o contrato não for renovado para depois dela
  ate_renovar_depois_de date,
  criado_em timestamptz not null default now()
);
create table if not exists public.planejamento_carteira_mes (
  ano int not null,
  mes int not null check (mes between 1 and 12),
  valor numeric not null,
  atualizado_em timestamptz not null default now(),
  primary key (ano, mes)
);
alter table public.planejamento_carteira_fora enable row level security;
alter table public.planejamento_carteira_mes enable row level security;
revoke all on public.planejamento_carteira_fora, public.planejamento_carteira_mes from anon, authenticated;

create or replace function public.planejamento_carteira_agora()
returns numeric language sql volatile security definer set search_path to 'public' as $$
  select coalesce(round(sum(r.monthly_cents) / 100.0, 2), 0)
    from carteira_consultores_raw() r
    left join planejamento_carteira_fora f on f.company_id = r.company_id
   where r.atual and not coalesce(r.saindo, false)
     and coalesce(r.product_name, '') <> 'UNV Social'
     -- valor mensal acima de R$ 50 mil é erro de cadastro, não cliente
     and r.monthly_cents <= 5000000
     and (f.company_id is null
          or (f.ate_renovar_depois_de is not null and r.contract_end_date > f.ate_renovar_depois_de));
$$;

create or replace function public.planejamento_carteira_fotografar()
returns void language sql volatile security definer set search_path to 'public' as $$
  insert into planejamento_carteira_mes (ano, mes, valor)
  select extract(year from h)::int, extract(month from h)::int, planejamento_carteira_agora()
    from (select (now() at time zone 'America/Sao_Paulo') h) t
  on conflict (ano, mes) do update set valor = excluded.valor, atualizado_em = now();
$$;
revoke all on function public.planejamento_carteira_agora() from public, anon, authenticated;
revoke all on function public.planejamento_carteira_fotografar() from public, anon, authenticated;

insert into public.planejamento_carteira_fora (company_id, motivo, ate_renovar_depois_de) values
  ('00835a2d-6b7f-4340-8fb4-cccf1c41949a', 'permuta', null),
  ('aa39ff16-6f3e-4dc2-a275-426d998157c4', 'isento', null),
  ('696880e3-054a-45a3-b3ae-268c41b34d5d', 'só conta depois de renovar', '2027-01-28'),
  ('1081cb78-bd6c-42b2-8a85-104ead3ecc18', 'não deve renovar', '2027-01-31'),
  ('a2b701e6-20ff-4951-8ef1-0ba6c5aa732f', 'não deve renovar', '2026-12-08')
on conflict (company_id) do nothing;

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

update public.planejamento_linhas set fonte = 'carteira_meta_closer', atualizado_em = now()
 where ano = 2027 and linha like 'META DO CLOSER%';

insert into public.planejamento_linhas (ano, grupo, linha, fonte, unidade, ordem, valores, observacao, acumulacao)
select 2026, 'indicador', 'META DO CLOSER: clientes somando R$ 60 mil por mês', 'carteira_meta_closer', 'brl', 5,
       array[0,0,0,0,0,0,0,0,0,0,0,56000]::numeric[],
       'Planejado de dezembro: R$ 44 mil de hoje mais as 6 vendas do mês a R$ 2 mil. O realizado é calculado sozinho pela carteira do Nexus.', 'ultimo'
 where not exists (select 1 from public.planejamento_linhas where ano = 2026 and linha like 'META DO CLOSER%');

select cron.schedule('planejamento-carteira-diario', '50 2 * * *', 'select public.planejamento_carteira_fotografar()');
select public.planejamento_carteira_fotografar();
