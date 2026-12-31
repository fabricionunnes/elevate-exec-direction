-- Faturamento x receita no dashboard do CRM (31/12/2026).
-- Faturamento = total vendido (crm_sales). Receita = o que entrou de fato, lido das parcelas
-- do Financeiro da empresa (company_invoices). A venda se liga à empresa pelo projeto criado
-- a partir do lead ou pelo CNPJ do lead. Cada parcela pertence à venda da empresa mais próxima
-- da data em que a parcela foi criada (aceita parcela criada até 15 dias antes da venda).
-- As parcelas contam em ordem de vencimento até cobrir o valor vendido; o que passa disso é
-- mensalidade seguinte e fica de fora. Devolve as vendas do período com a situação de cada
-- uma e os pagamentos que caíram no período (inclusive de vendas de meses anteriores).
-- Quem tem recorte por papel (closer, SDR, head) só recebe as vendas do próprio recorte,
-- pela mesma regra do crm_visao_geral (crm_escopo_atual).

drop function if exists public.crm_vendas_recebido(date, date);
drop function if exists public.crm_vendas_financeiro_calc(date, date);

create or replace function public.crm_vendas_financeiro_calc(p_inicio date, p_fim date, p_ids uuid[])
returns jsonb
language sql
stable
set search_path = public
as $$
  with v as (
    select s.id, s.lead_id, s.sale_date, s.closer_staff_id, s.sdr_staff_id, s.pipeline_id,
           l.origin_id, l.meta_campaign_id,
           coalesce(nullif(s.billing_value, 0), s.revenue_value, 0)::numeric as vendido,
           coalesce(nullif(trim(l.company), ''), l.name) as cliente,
           pl.name as funil,
           coalesce(pr.name, s.product_name) as produto,
           nullif(regexp_replace(coalesce(l.document, ''), '\D', '', 'g'), '') as doc
    from crm_sales s
    left join crm_leads l on l.id = s.lead_id
    left join crm_pipelines pl on pl.id = s.pipeline_id
    left join onboarding_services pr on pr.id = s.product_id
    where s.sale_date between p_inicio - 550 and p_fim
  ), e as (
    select v.*, coalesce(
      (select p.onboarding_company_id from onboarding_projects p
        where p.crm_lead_id = v.lead_id and p.onboarding_company_id is not null
        order by p.created_at desc limit 1),
      (select c.id from onboarding_companies c
        where v.doc is not null and length(v.doc) >= 11
          and regexp_replace(coalesce(c.cnpj, ''), '\D', '', 'g') = v.doc
        order by c.created_at desc limit 1)
    ) as empresa_id
    from v
  ), inv as (
    select i.id, i.amount_cents / 100.0 as nominal, i.status, i.due_date,
           coalesce(i.paid_at, i.due_date::timestamptz) as paid_at,
           coalesce(i.paid_amount_cents, i.amount_cents) / 100.0 as pago,
           i.installment_number, i.total_installments,
           (select e.id from e
             where e.empresa_id = i.company_id and e.sale_date - 15 <= i.created_at::date
             order by abs(i.created_at::date - e.sale_date), e.sale_date desc, e.id
             limit 1) as sale_id
    from company_invoices i
    where i.status <> 'cancelled'
      and i.created_at >= (p_inicio - 600)
      and i.company_id in (select empresa_id from e where empresa_id is not null)
  ), par as (
    select inv.*, e.vendido, e.sale_date, e.lead_id, e.closer_staff_id, e.sdr_staff_id, e.pipeline_id,
           e.origin_id, e.meta_campaign_id, e.cliente, e.funil, e.produto,
           coalesce(sum(inv.nominal) over (partition by inv.sale_id order by inv.due_date, inv.id
             rows between unbounded preceding and 1 preceding), 0) as antes
    from inv join e on e.id = inv.sale_id
  ), p2 as (
    select par.*,
           case when nominal > 0 then greatest(0, least(nominal, vendido - antes)) / nominal else 0 end as fr,
           -- baixa lançada só com a data fica à meia-noite UTC: vale o dia gravado, sem recuar pelo fuso
           case when (paid_at at time zone 'UTC')::time = time '00:00' then (paid_at at time zone 'UTC')::date
                else (paid_at at time zone 'America/Sao_Paulo')::date end as pago_em
    from par
  ), pv as (
    select sale_id,
           coalesce(sum(pago * fr) filter (where status = 'paid'), 0) as recebido,
           coalesce(sum((nominal - pago) * fr) filter (where status = 'paid'), 0) as desconto,
           coalesce(sum(nominal * fr) filter (where status = 'overdue'), 0) as em_atraso,
           coalesce(sum(nominal * fr) filter (where status = 'pending'), 0) as a_vencer,
           coalesce(sum(nominal * fr), 0) as coberto,
           jsonb_agg(jsonb_build_object(
             'n', installment_number, 't', total_installments, 'venc', due_date,
             'pago_em', case when status = 'paid' then pago_em end,
             'valor', round(nominal * fr, 2),
             'pago', case when status = 'paid' then round(pago * fr, 2) end,
             'status', status) order by due_date, id) filter (where fr > 0) as parcelas
    from p2 group by sale_id
  )
  select jsonb_build_object(
    'vendas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'sale_id', e.id, 'empresa_id', e.empresa_id, 'vendido', e.vendido, 'sale_date', e.sale_date,
        'lead_id', e.lead_id, 'cliente', e.cliente, 'funil', e.funil, 'produto', e.produto,
        'closer_staff_id', e.closer_staff_id, 'sdr_staff_id', e.sdr_staff_id, 'pipeline_id', e.pipeline_id,
        'origin_id', e.origin_id, 'meta_campaign_id', e.meta_campaign_id,
        'recebido', round(coalesce(pv.recebido, 0), 2),
        'desconto', round(coalesce(pv.desconto, 0), 2),
        'em_atraso', round(coalesce(pv.em_atraso, 0), 2),
        'a_vencer', round(coalesce(pv.a_vencer, 0), 2),
        'sem_parcela', round(greatest(0, e.vendido - coalesce(pv.coberto, 0)), 2),
        'parcelas', coalesce(pv.parcelas, '[]'::jsonb)))
      from e left join pv on pv.sale_id = e.id
      where e.sale_date between p_inicio and p_fim
        and (p_ids is null or e.closer_staff_id = any(p_ids) or e.sdr_staff_id = any(p_ids))), '[]'::jsonb),
    'pagamentos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'sale_id', p2.sale_id, 'sale_date', p2.sale_date, 'lead_id', p2.lead_id,
        'closer_staff_id', p2.closer_staff_id, 'sdr_staff_id', p2.sdr_staff_id, 'pipeline_id', p2.pipeline_id,
        'origin_id', p2.origin_id, 'meta_campaign_id', p2.meta_campaign_id, 'vendido', p2.vendido,
        'cliente', p2.cliente, 'funil', p2.funil,
        'produto', p2.produto, 'pago_em', p2.pago_em, 'valor', round(p2.pago * p2.fr, 2))
        order by p2.pago_em, p2.id)
      from p2
      where p2.status = 'paid' and p2.fr > 0 and p2.pago_em between p_inicio and p_fim
        and (p_ids is null or p2.closer_staff_id = any(p_ids) or p2.sdr_staff_id = any(p_ids))), '[]'::jsonb)
  );
$$;

create or replace function public.crm_vendas_financeiro(p_inicio date, p_fim date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_ids uuid[];
begin
  if not exists (select 1 from onboarding_staff st where st.user_id = auth.uid() and st.is_active) then
    return jsonb_build_object('vendas', '[]'::jsonb, 'pagamentos', '[]'::jsonb);
  end if;
  v_ids := public.crm_escopo_ids(public.crm_escopo_atual());
  return public.crm_vendas_financeiro_calc(p_inicio, p_fim, v_ids);
end;
$$;

revoke all on function public.crm_vendas_financeiro_calc(date, date, uuid[]) from public, anon, authenticated;
revoke all on function public.crm_vendas_financeiro(date, date) from public, anon;
grant execute on function public.crm_vendas_financeiro(date, date) to authenticated, service_role;
