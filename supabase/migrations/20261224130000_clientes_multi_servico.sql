-- Clientes com mais de um serviço (24/12/2026)
-- Card da tela inicial e duas linhas de indicador no Planejamento.
-- Régua: empresa ativa (fora simuladora, oculta e white-label) e os serviços que ela tem hoje.
-- Um serviço entra por projeto em andamento ou por cobrança que nomeia o produto na descrição.
-- "Mensalidade - Fulano" não nomeia produto e por isso não cria serviço.

-- Linha de serviço a partir do nome do produto do projeto
create or replace function public.servico_linha_produto(p_nome text)
returns text
language sql
immutable
set search_path to 'public'
as $$
  select case
    when coalesce(btrim(p_nome), '') = '' then null
    -- ingresso de evento não é serviço contratado
    when p_nome ~* 'mans(ã|a)o|imers(ã|a)o|growth room|evento|palestra|ingresso' then null
    when p_nome ~* 'cockpit' then 'Cockpit do Diretor'
    when p_nome ~* 'mastermind|alpha' then 'Mastermind Alpha'
    when p_nome ~* 'social' then 'Social media'
    when p_nome ~* '\mads\M|tr(á|a)fego' then 'Tráfego pago'
    when p_nome ~* 'meta batida' then 'Mentoria Meta Batida'
    when p_nome ~* 'sales acceleration|partners|diretor comercial|dire(ç|c)(ã|a)o comercial|sales ops|sales force|fractional|execution|leadership|\mcore\M'
      then 'Acompanhamento comercial'
    when p_nome ~* '\mcrm\M|unv sales|advisor|time de ia|ai sales|\mcontrol\M' then 'CRM e IA'
    else btrim(p_nome)
  end
$$;

-- Linha de serviço a partir da descrição de uma cobrança: só quando o produto está escrito
create or replace function public.servico_linha_cobranca(p_desc text)
returns text
language sql
immutable
set search_path to 'public'
as $$
  select case
    when p_desc is null then null
    when p_desc ~* 'mastermind' then 'Mastermind Alpha'
    when p_desc ~* 'unv social|social media' then 'Social media'
    when p_desc ~* 'unv ads|tr(á|a)fego' then 'Tráfego pago'
    when p_desc ~* 'unv sales(?!\s+acceleration)|\mcrm\M|inst(â|a)ncia' then 'CRM e IA'
    else null
  end
$$;

-- Uma linha por cliente ativo, com os serviços que ele tem hoje
create or replace function public.clientes_servicos_interno()
returns table(company_id uuid, empresa text, servicos text[], projeto_id uuid)
language sql
stable
security definer
set search_path to 'public'
as $$
  with h as (select (now() at time zone 'America/Sao_Paulo')::date d),
  emp as (
    select c.id, c.name
      from onboarding_companies c
     where c.status = 'active'
       and not coalesce(c.is_simulator, false)
       and not coalesce(c.oculta, false)
       and c.tenant_id is null
  ),
  linhas as (
    -- projeto em andamento; produto "A + B" conta como dois serviços
    select e.id, servico_linha_produto(parte) linha
      from emp e
      join onboarding_projects p on p.onboarding_company_id = e.id
       and p.status in ('active', 'cancellation_signaled', 'notice_period')
      cross join lateral regexp_split_to_table(coalesce(p.product_name, ''), '\s*\+\s*') parte
    union
    select e.id, servico_linha_cobranca(r.description)
      from emp e
      join company_recurring_charges r on r.company_id = e.id and r.is_active
    union
    select e.id, servico_linha_cobranca(i.description)
      from emp e
      join company_invoices i on i.company_id = e.id
      cross join h
     where i.status in ('paid', 'pending', 'overdue')
       and i.due_date between h.d - 45 and h.d + 45
  )
  select e.id, e.name,
         array_agg(distinct l.linha order by l.linha),
         (select p.id from onboarding_projects p
           where p.onboarding_company_id = e.id
             and p.status in ('active', 'cancellation_signaled', 'notice_period')
           order by p.created_at limit 1)
    from emp e
    join linhas l on l.id = e.id and l.linha is not null
   group by e.id, e.name
$$;

revoke all on function public.clientes_servicos_interno() from public, anon, authenticated;

create or replace function public.clientes_multi_servico_interno()
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  with c as (select *, cardinality(servicos) n from clientes_servicos_interno()),
  s as (
    select servico, count(*) clientes, count(*) filter (where c.n > 1) com_outro
      from c cross join lateral unnest(c.servicos) servico
     group by servico
  )
  select jsonb_build_object(
    'base', (select count(*) from c),
    'multi', (select count(*) from c where n > 1),
    'pct', (select case when count(*) > 0 then round(100.0 * count(*) filter (where n > 1) / count(*), 1) end from c),
    'clientes', coalesce((select jsonb_agg(jsonb_build_object(
        'id', company_id, 'empresa', empresa, 'servicos', to_jsonb(servicos), 'n', n, 'projeto_id', projeto_id)
        order by n desc, empresa) from c), '[]'::jsonb),
    'por_servico', coalesce((select jsonb_agg(jsonb_build_object(
        'servico', servico, 'clientes', clientes, 'com_outro', com_outro)
        order by clientes desc, servico) from s), '[]'::jsonb),
    'gerado_em', now()
  )
$$;

revoke all on function public.clientes_multi_servico_interno() from public, anon, authenticated;

-- Porta da tela inicial: só master e admin da UNV
create or replace function public.clientes_multi_servico()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if not exists (
    select 1 from onboarding_staff s
     where s.user_id = auth.uid() and s.is_active
       and s.role in ('master', 'admin') and s.tenant_id is null
  ) then
    raise exception 'sem acesso' using errcode = '42501';
  end if;
  return clientes_multi_servico_interno();
end
$$;

revoke all on function public.clientes_multi_servico() from public, anon;
grant execute on function public.clientes_multi_servico() to authenticated;

-- Foto do mês, para o realizado do Planejamento nos meses fechados
create table if not exists public.clientes_multi_servico_mes (
  ano int not null,
  mes int not null,
  base int not null,
  multi int not null,
  atualizado_em timestamptz not null default now(),
  primary key (ano, mes)
);
alter table public.clientes_multi_servico_mes enable row level security;
revoke all on public.clientes_multi_servico_mes from anon, authenticated;

create or replace function public.clientes_multi_servico_fotografar()
returns void
language sql
security definer
set search_path to 'public'
as $$
  insert into clientes_multi_servico_mes (ano, mes, base, multi)
  select extract(year from h)::int, extract(month from h)::int,
         (select count(*) from clientes_servicos_interno()),
         (select count(*) from clientes_servicos_interno() where cardinality(servicos) > 1)
    from (select (now() at time zone 'America/Sao_Paulo') h) t
  on conflict (ano, mes) do update
     set base = excluded.base, multi = excluded.multi, atualizado_em = now();
$$;

revoke all on function public.clientes_multi_servico_fotografar() from public, anon, authenticated;

-- A rotina diária que já fotografa a carteira (23h50) passa a fotografar também este indicador
create or replace function public.planejamento_carteira_fotografar()
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  insert into planejamento_carteira_mes (ano, mes, valor)
  select extract(year from h)::int, extract(month from h)::int, planejamento_carteira_agora()
    from (select (now() at time zone 'America/Sao_Paulo') h) t
  on conflict (ano, mes) do update set valor = excluded.valor, atualizado_em = now();

  perform clientes_multi_servico_fotografar();
end
$$;

-- Realizado do Planejamento: entram as fontes qtd_multi_servico e pct_multi_servico,
-- e a contagem de clientes ativos deixa de somar empresa simuladora.
create or replace function public.planejamento_realizado_interno(p_ano integer)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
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
  -- clientes ativos no fim de cada mês do ano (empresa simuladora não é cliente)
  clientes as (
    select m.mes, 'qtd_clientes_ativos' as fonte,
           (select count(*) from onboarding_companies e
             where e.status = 'active'
               and not coalesce(e.is_simulator, false)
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
  -- clientes com mais de um serviço: foto dos meses fechados, ao vivo no mês corrente
  multi_mes as (
    select c.mes, c.base::numeric as base, c.multi::numeric as multi
      from clientes_multi_servico_mes c
     where c.ano = p_ano
       and (c.ano, c.mes) <> (extract(year from hoje)::int, extract(month from hoje)::int)
    union all
    select extract(month from hoje)::int, count(*)::numeric,
           (count(*) filter (where cardinality(s.servicos) > 1))::numeric
      from clientes_servicos_interno() s
     where extract(year from hoje)::int = p_ano
    having extract(year from hoje)::int = p_ano
  ),
  multi as (
    select 'qtd_multi_servico' as fonte, mes, multi as valor from multi_mes
    union all
    select 'pct_multi_servico', mes, case when base > 0 then round(100.0 * multi / base, 1) end from multi_mes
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
    select fonte, mes, valor from multi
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

-- Visão geral do CRM: a contagem de clientes ativos por estado deixa de somar empresa simuladora
do $$
declare
  d text;
  novo text;
begin
  select pg_get_functiondef(p.oid) into d
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'crm_visao_geral'
   limit 1;
  novo := replace(d,
    'where c.status = ''active'' and c.tenant_id is null and v_ids is null',
    'where c.status = ''active'' and not coalesce(c.is_simulator, false) and c.tenant_id is null and v_ids is null');
  if d is null or novo = d then
    raise notice 'crm_visao_geral: trecho não encontrado, nada alterado';
  else
    execute novo;
  end if;
end $$;

notify pgrst, 'reload schema';
