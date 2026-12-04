-- Painel de tráfego pago do mini-evento (04/12/2026, pedido do Fabrício: custo por lead, leads por dia, CAC,
-- taxa de clique por criativo e as demais métricas, só das campanhas da turma).
-- A função mini-evento grava aqui o resultado do Meta por dia e por anúncio; o painel cruza com o CRM.
create table if not exists public.miniev_meta_dia (
  turma_id uuid not null references public.miniev_turmas(id) on delete cascade,
  data date not null,
  ad_id text not null,
  ad_name text,
  adset_name text,
  campaign_id text,
  campaign_name text,
  spend numeric not null default 0,
  impressions integer not null default 0,
  reach integer not null default 0,
  link_clicks integer not null default 0,
  lpv integer not null default 0,
  leads_meta integer not null default 0,
  checkouts_meta integer not null default 0,
  compras_meta integer not null default 0,
  atualizado_em timestamptz not null default now(),
  primary key (turma_id, ad_id, data)
);
alter table public.miniev_meta_dia enable row level security;
revoke all on public.miniev_meta_dia from anon, authenticated;
grant select, insert, update, delete on public.miniev_meta_dia to service_role;
alter table public.miniev_turmas add column if not exists meta_dia_em timestamptz;

create or replace function public.miniev_trafego_interno(p_slug text)
returns jsonb language plpgsql volatile security definer set search_path to 'public' as $$
declare
  t miniev_turmas%rowtype;
  v_desde timestamptz;
  v_ads jsonb; v_dias jsonb; v_camps jsonb; v_tot jsonb; v_sem jsonb;
begin
  select * into t from miniev_turmas where slug = p_slug;
  if not found then return null; end if;
  v_desde := least(t.criado_em, coalesce(t.venda_desde::timestamptz, t.criado_em) - interval '10 days') - interval '1 hour';

  -- leads da turma com o anúncio de origem e o que cada um comprou (pedidos, pessoas e receita)
  create temp table if not exists _tl (id uuid, ad_id text, ad_name text, dia date, checkout boolean, pedidos int, pessoas int, receita numeric) on commit drop;
  truncate _tl;
  insert into _tl
  select l.id, l.meta_ad_id, l.ad_name, (l.created_at at time zone 'America/Sao_Paulo')::date,
         exists (select 1 from miniev_inscricoes i where i.lead_id = l.id and i.turma_id = t.id),
         (select count(*) from miniev_inscricoes i where i.lead_id = l.id and i.turma_id = t.id and i.status = 'pago'),
         (select coalesce(sum(i.pessoas), 0) from miniev_inscricoes i where i.lead_id = l.id and i.turma_id = t.id and i.status = 'pago'),
         (select coalesce(sum(i.valor_cents), 0) / 100.0 from miniev_inscricoes i where i.lead_id = l.id and i.turma_id = t.id and i.status = 'pago')
  from crm_leads l where l.pipeline_id = t.pipeline_id and l.created_at >= v_desde;

  -- por anúncio: Meta acumulado + CRM ligado pelo id do anúncio (cai pro nome quando o id não veio)
  with m as (
    select ad_id, max(ad_name) ad_name, max(adset_name) adset_name, max(campaign_id) campaign_id, max(campaign_name) campaign_name,
           sum(spend) spend, sum(impressions) impressions, sum(reach) reach_dias, sum(link_clicks) link_clicks, sum(lpv) lpv,
           sum(leads_meta) leads_meta, sum(checkouts_meta) checkouts_meta, sum(compras_meta) compras_meta, min(data) primeiro, max(data) ultimo
    from miniev_meta_dia where turma_id = t.id group by ad_id
  ), v as (
    select r.ad_id, r.status, r.reach from jsonb_to_recordset(coalesce(t.meta_vivo, '[]'::jsonb)) as r(ad_id text, status text, reach numeric)
  ), c as (
    select m.ad_id, count(l.id) leads, count(l.id) filter (where l.checkout) checkouts, coalesce(sum(l.pedidos), 0) pedidos,
           coalesce(sum(l.pessoas), 0) pessoas, coalesce(sum(l.receita), 0) receita
    from m left join _tl l on l.ad_id = m.ad_id or (l.ad_id is null and upper(l.ad_name) = upper(m.ad_name) and m.campaign_id = any(t.meta_campaign_ids)
      and not exists (select 1 from m m2 where upper(m2.ad_name) = upper(m.ad_name) and m2.ad_id <> m.ad_id))
    group by m.ad_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('ad_id', m.ad_id, 'anuncio', m.ad_name, 'conjunto', m.adset_name, 'campanha', m.campaign_name,
           'status', coalesce(v.status, 'DESCONHECIDO'), 'gasto', m.spend, 'impressoes', m.impressions, 'alcance', coalesce(v.reach, 0),
           'cliques', m.link_clicks, 'lpv', m.lpv, 'leads_meta', m.leads_meta, 'leads', c.leads, 'checkouts', c.checkouts,
           'vendas', c.pedidos, 'pessoas', c.pessoas, 'receita', c.receita, 'primeiro', m.primeiro, 'ultimo', m.ultimo)
         order by m.spend desc), '[]'::jsonb)
    into v_ads from m left join v on v.ad_id = m.ad_id left join c on c.ad_id = m.ad_id;

  -- por campanha (teste e escala)
  select coalesce(jsonb_agg(x order by (x->>'gasto')::numeric desc), '[]'::jsonb) into v_camps from (
    select jsonb_build_object('campanha', max(a->>'campanha'), 'gasto', sum((a->>'gasto')::numeric), 'impressoes', sum((a->>'impressoes')::numeric),
           'cliques', sum((a->>'cliques')::numeric), 'lpv', sum((a->>'lpv')::numeric), 'leads', sum((a->>'leads')::numeric),
           'checkouts', sum((a->>'checkouts')::numeric), 'vendas', sum((a->>'vendas')::numeric), 'pessoas', sum((a->>'pessoas')::numeric),
           'receita', sum((a->>'receita')::numeric), 'ativos', count(*) filter (where a->>'status' = 'ACTIVE')) as x
    from jsonb_array_elements(v_ads) a group by a->>'campanha') z;

  -- dia a dia: Meta pela data do Meta, CRM pela data de Brasília
  with d as (
    select generate_series(least((select min(data) from miniev_meta_dia where turma_id = t.id), (v_desde at time zone 'America/Sao_Paulo')::date + 1),
                           (now() at time zone 'America/Sao_Paulo')::date, interval '1 day')::date as dia
  ), md as (
    select data, sum(spend) spend, sum(impressions) impressions, sum(link_clicks) link_clicks, sum(lpv) lpv, sum(leads_meta) leads_meta
    from miniev_meta_dia where turma_id = t.id group by data
  ), ld as (
    select dia, count(*) leads, count(*) filter (where ad_id is not null) leads_anuncio from _tl group by dia
  ), vd as (
    select (i.pago_em at time zone 'America/Sao_Paulo')::date dia, count(*) vendas, sum(i.pessoas) pessoas, sum(i.valor_cents) / 100.0 receita
    from miniev_inscricoes i where i.turma_id = t.id and i.status = 'pago' group by 1
  ), cd as (
    select (i.criado_em at time zone 'America/Sao_Paulo')::date dia, count(distinct i.lead_id) checkouts
    from miniev_inscricoes i where i.turma_id = t.id group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object('dia', d.dia, 'gasto', coalesce(md.spend, 0), 'impressoes', coalesce(md.impressions, 0),
           'cliques', coalesce(md.link_clicks, 0), 'lpv', coalesce(md.lpv, 0), 'leads_meta', coalesce(md.leads_meta, 0),
           'leads', coalesce(ld.leads, 0), 'leads_anuncio', coalesce(ld.leads_anuncio, 0), 'checkouts', coalesce(cd.checkouts, 0),
           'vendas', coalesce(vd.vendas, 0), 'pessoas', coalesce(vd.pessoas, 0), 'receita', coalesce(vd.receita, 0)) order by d.dia), '[]'::jsonb)
    into v_dias from d left join md on md.data = d.dia left join ld on ld.dia = d.dia left join vd on vd.dia = d.dia left join cd on cd.dia = d.dia
    where coalesce(md.spend, 0) > 0 or coalesce(ld.leads, 0) > 0 or coalesce(vd.vendas, 0) > 0 or d.dia >= (select min(data) from miniev_meta_dia where turma_id = t.id);

  -- o que veio sem anúncio (WhatsApp, grupos, orgânico): entra no total do CRM, mas não no custo por lead do tráfego
  select jsonb_build_object('leads', count(*), 'vendas', coalesce(sum(pedidos), 0), 'pessoas', coalesce(sum(pessoas), 0), 'receita', coalesce(sum(receita), 0))
    into v_sem from _tl where ad_id is null and not exists (select 1 from jsonb_array_elements(v_ads) a where upper(a->>'anuncio') = upper(_tl.ad_name));

  select jsonb_build_object('leads', count(*), 'vendas', coalesce(sum(pedidos), 0), 'pessoas', coalesce(sum(pessoas), 0), 'receita', coalesce(sum(receita), 0),
           'checkouts', count(*) filter (where checkout)) into v_tot from _tl;

  return jsonb_build_object('anuncios', v_ads, 'campanhas', v_camps, 'dias', v_dias, 'crm', v_tot, 'sem_anuncio', v_sem,
    'lido_em', t.meta_dia_em, 'vivo_em', t.meta_vivo_em, 'agora', now());
end $$;

create or replace function public.miniev_trafego(p_slug text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.is_master() then raise exception 'sem acesso'; end if;
  return public.miniev_trafego_interno(p_slug);
end $$;
revoke all on function public.miniev_trafego_interno(text) from public, anon, authenticated;
grant execute on function public.miniev_trafego_interno(text) to service_role;
revoke all on function public.miniev_trafego(text) from public, anon;
grant execute on function public.miniev_trafego(text) to authenticated;
