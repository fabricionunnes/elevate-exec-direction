-- Visão Geral do CRM: cliques e impressões do Meta no resumo de investimento, pra calcular custo por clique,
-- CTR e CPM (pedido do Fabrício em 30/11/2026). Mesma função de antes, com três campos a mais.
CREATE OR REPLACE FUNCTION public.crm_investment_summary(p_from timestamp with time zone, p_to timestamp with time zone, p_closer uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v jsonb; v_esc jsonb; v_ids uuid[];
  d_from date := (p_from at time zone 'America/Sao_Paulo')::date;
  d_to date := (p_to at time zone 'America/Sao_Paulo')::date;
begin
  if not exists (select 1 from onboarding_staff s where s.user_id = auth.uid() and coalesce(s.is_active, true)) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;

  -- Recorte por papel (Fabrício, 30/09/2026): closer/sdr só o próprio; head a equipe comercial; master/admin tudo.
  v_esc := public.crm_escopo_atual();
  v_ids := public.crm_escopo_ids(v_esc);
  p_closer := case when v_ids is null then p_closer when p_closer = any(v_ids) then p_closer
                  when v_esc->>'papel' = 'head_comercial' then null else (v_esc->>'staff_id')::uuid end;

  with gasto as (
    select c.campaign_id, c.campaign_name, sum(c.spend) spend,
           sum(coalesce(c.impressions, 0)) impressions, sum(coalesce(c.clicks, 0)) clicks
      from crm_meta_ads_campaigns c
     where c.tenant_id is null and c.date_start >= d_from and c.date_start <= d_to
     group by c.campaign_id, c.campaign_name
  ),
  vinculo as (
    select campaign_id, pipeline_id, coalesce(weight, 1) peso,
           coalesce(weight, 1) / nullif(sum(coalesce(weight, 1)) over (partition by campaign_id), 0) fracao
      from crm_meta_campaign_pipelines where tenant_id is null
  ),
  gasto_funil as (
    select v.pipeline_id, sum(g.spend * v.fracao) spend
      from gasto g join vinculo v on v.campaign_id = g.campaign_id
     group by v.pipeline_id
    union all
    select null::uuid, sum(g.spend) from gasto g where not exists (select 1 from vinculo v where v.campaign_id = g.campaign_id)
  ),
  custos as (
    select m.id, m.month, m.label, m.amount_cents / 100.0 valor,
           -- dias do período que caem dentro do mês do lançamento
           greatest(0, (least(d_to, (m.month + interval '1 month' - interval '1 day')::date) - greatest(d_from, m.month)) + 1) dias_no_periodo,
           extract(day from (m.month + interval '1 month' - interval '1 day'))::int dias_do_mes
      from crm_marketing_costs m
     where m.month <= d_to and (m.month + interval '1 month' - interval '1 day')::date >= d_from
  ),
  leads as (
    select l.id, l.pipeline_id,
           (case when p_closer is not null then (l.owner_staff_id = p_closer or l.closer_staff_id = p_closer)
                 when v_ids is not null then (l.owner_staff_id = any(v_ids) or l.closer_staff_id = any(v_ids))
                 else false end) do_closer
      from crm_leads l left join crm_stages s on s.id = l.stage_id
     where l.tenant_id is null and l.created_at >= p_from and l.created_at <= p_to
       and coalesce(s.exclude_from_lead_count, false) = false
  )
  select jsonb_build_object(
    'escopo', v_esc,
    'meta_spend_total', (select coalesce(sum(spend), 0) from gasto),
    -- Cliques e impressões do Meta no período (Fabrício, 30/11/2026: custo por clique na Visão Geral)
    'meta_impressions_total', (select coalesce(sum(impressions), 0) from gasto),
    'meta_clicks_total', (select coalesce(sum(clicks), 0) from gasto),
    'meta_campaigns', (select coalesce(jsonb_agg(jsonb_build_object('campaign_id', campaign_id, 'nome', campaign_name, 'spend', spend, 'impressions', impressions, 'clicks', clicks) order by spend desc), '[]'::jsonb) from gasto),
    'meta_spend_by_pipeline', (select coalesce(jsonb_agg(jsonb_build_object('pipeline_id', gf.pipeline_id, 'nome', p.name, 'spend', gf.spend)), '[]'::jsonb)
                                 from gasto_funil gf left join crm_pipelines p on p.id = gf.pipeline_id where gf.spend is not null),
    'meta_last_sync', (select max(synced_at) from crm_meta_ads_campaigns where tenant_id is null),
    'meta_last_day', (select max(date_start) from crm_meta_ads_campaigns where tenant_id is null),
    'manual_costs_total', (select coalesce(sum(valor * dias_no_periodo / dias_do_mes), 0) from custos),
    'manual_costs', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'month', month, 'label', label, 'valor_mes', valor, 'valor_rateado', valor * dias_no_periodo / dias_do_mes) order by month, label), '[]'::jsonb) from custos),
    'leads_total', (select count(*) from leads),
    'leads_closer', (select count(*) filter (where do_closer) from leads),
    'leads_by_pipeline', (select coalesce(jsonb_agg(jsonb_build_object('pipeline_id', x.pipeline_id, 'total', x.total, 'closer', x.closer)), '[]'::jsonb)
                            from (select pipeline_id, count(*) total, count(*) filter (where do_closer) closer from leads group by pipeline_id) x),
    'period_days', (d_to - d_from) + 1
  ) into v;
  return v;
end;
$function$;
