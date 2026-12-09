-- Mini-eventos: cada número do painel passa a ser do evento escolhido (Fabrício, 09/12/2026).
-- Antes os leads eram "funil + criados desde a data X": a turma de 19/12 cairia inteira dentro da de 10/12.
-- Agora o lead é do evento em que ele tem registro (miniev_eventos ou miniev_inscricoes). Um lead pode estar em dois eventos.

create index if not exists miniev_eventos_lead on public.miniev_eventos (lead_id, turma_id) where lead_id is not null;

-- Leads de um evento + o evento por onde cada um entrou pela primeira vez (origem).
-- Lead do funil sem nenhum registro (criado à mão) fica no primeiro evento com data igual ou posterior à criação dele.
create or replace function public.miniev_leads_da_turma(p_turma uuid)
returns table (lead_id uuid, origem_turma uuid)
language sql stable security definer set search_path to 'public' as $$
  with t as (select id, pipeline_id from miniev_turmas where id = p_turma),
  v as (
    select x.lead_id, x.turma_id, min(x.em) as em from (
      select e.lead_id, e.turma_id, e.em from miniev_eventos e where e.lead_id is not null
      union all
      select i.lead_id, i.turma_id, i.criado_em from miniev_inscricoes i where i.lead_id is not null
    ) x group by 1, 2
  ), o as (select distinct on (v.lead_id) v.lead_id, v.turma_id from v order by v.lead_id, v.em)
  select l.id, coalesce(o.turma_id, p_turma)
  from crm_leads l join t on t.pipeline_id = l.pipeline_id left join o on o.lead_id = l.id
  where exists (select 1 from v where v.lead_id = l.id and v.turma_id = p_turma)
     or (o.lead_id is null and p_turma = coalesce(
          (select x.id from miniev_turmas x where x.pipeline_id = l.pipeline_id and x.data_evento >= (l.created_at at time zone 'America/Sao_Paulo')::date order by x.data_evento limit 1),
          (select x.id from miniev_turmas x where x.pipeline_id = l.pipeline_id order by x.data_evento desc limit 1)))
$$;
revoke all on function public.miniev_leads_da_turma(uuid) from public, anon, authenticated;
grant execute on function public.miniev_leads_da_turma(uuid) to service_role;

-- Quem veio de outro evento: leads deste evento que entraram por outro, quantos compraram aqui e quantos já tinham comprado lá.
-- E o inverso: leads que entraram por este evento e compraram um evento diferente.
create or replace function public.miniev_cruzado_turma(p_turma uuid)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with m as (select * from miniev_leads_da_turma(p_turma)),
  pg as (select distinct lead_id, turma_id from miniev_inscricoes where status = 'pago' and lead_id is not null),
  vindos as (
    select m.origem_turma, count(*) as leads,
           count(*) filter (where exists (select 1 from pg where pg.lead_id = m.lead_id and pg.turma_id = p_turma)) as compraram,
           count(*) filter (where exists (select 1 from pg where pg.lead_id = m.lead_id and pg.turma_id = p_turma)
                              and exists (select 1 from pg where pg.lead_id = m.lead_id and pg.turma_id = m.origem_turma)) as recompra
    from m where m.origem_turma <> p_turma group by 1
  ), foram as (
    select pg.turma_id, count(distinct pg.lead_id) as compraram
    from m join pg on pg.lead_id = m.lead_id where m.origem_turma = p_turma and pg.turma_id <> p_turma group by 1
  )
  select jsonb_build_object(
    'novos', (select count(*) from m where origem_turma = p_turma),
    'novos_compraram', (select count(*) from m where origem_turma = p_turma and exists (select 1 from pg where pg.lead_id = m.lead_id and pg.turma_id = p_turma)),
    'vindos', coalesce((select jsonb_agg(jsonb_build_object('slug', x.slug, 'nome', x.nome, 'data_evento', x.data_evento, 'leads', v.leads, 'compraram', v.compraram, 'recompra', v.recompra) order by x.data_evento)
                        from vindos v join miniev_turmas x on x.id = v.origem_turma), '[]'::jsonb),
    'foram', coalesce((select jsonb_agg(jsonb_build_object('slug', x.slug, 'nome', x.nome, 'data_evento', x.data_evento, 'compraram', f.compraram) order by x.data_evento)
                       from foram f join miniev_turmas x on x.id = f.turma_id), '[]'::jsonb))
$$;
revoke all on function public.miniev_cruzado_turma(uuid) from public, anon, authenticated;
grant execute on function public.miniev_cruzado_turma(uuid) to service_role;

CREATE OR REPLACE FUNCTION public.miniev_painel_interno(p_slug text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  t miniev_turmas%rowtype;
  v_ids uuid[]; v_cruzado jsonb;
  v_ads jsonb; v_leads jsonb; v_etapas jsonb; v_dias jsonb; v_fila jsonb; v_abertos jsonb; v_recentes jsonb; v_insc jsonb; v_paginas jsonb;
  v_gasto numeric; v_cliques numeric; v_impr numeric; v_n_leads int; v_pagina int; v_checkout int; v_pagos int; v_receita numeric; v_presentes int;
begin
  select * into t from miniev_turmas where slug = p_slug;
  if not found then return null; end if;
  -- leads da turma: quem tem evento ou inscrição NESTA turma (09/12/2026). Antes era funil + data, e a turma seguinte caía dentro da anterior.
  select coalesce(array_agg(m.lead_id), '{}') into v_ids from miniev_leads_da_turma(t.id) m;

  -- anúncios: gasto, cliques e leads do Meta por nome de anúncio + leads e ingressos do CRM
  with gasto as (
    select upper(ad_name) as chave, max(ad_name) as nome, max(adset_name) as conjunto,
           sum(spend) as gasto, sum(clicks) as cliques, sum(impressions) as impressoes
    from (
      -- leitura direta do Meta a cada poucos minutos (meta_vivo); sem ela, a sincronização de 2 em 2 horas do CRM
      select ad_name, adset_name, spend, clicks::numeric as clicks, impressions::numeric as impressions
        from crm_meta_ads_ads where campaign_id = any(t.meta_campaign_ids) and t.meta_vivo is null
      union all
      select r.ad_name, r.adset_name, r.spend, r.clicks, r.impressions
        from jsonb_to_recordset(coalesce(t.meta_vivo, '[]'::jsonb)) as r(ad_name text, adset_name text, spend numeric, clicks numeric, impressions numeric)
    ) x group by 1
  ), l as (
    select upper(coalesce(l.ad_name, '')) as chave, count(*) as leads,
           count(*) filter (where exists (select 1 from miniev_inscricoes i where i.lead_id = l.id and i.turma_id = t.id and i.status = 'pago')) as vendas
    from crm_leads l where l.id = any(v_ids) group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object('anuncio', g.nome, 'conjunto', g.conjunto, 'gasto', g.gasto, 'cliques', g.cliques,
           'impressoes', g.impressoes, 'leads', coalesce(l.leads, 0), 'vendas', coalesce(l.vendas, 0)) order by g.cliques desc nulls last), '[]'::jsonb),
         coalesce(sum(g.gasto), 0), coalesce(sum(g.cliques), 0), coalesce(sum(g.impressoes), 0)
    into v_ads, v_gasto, v_cliques, v_impr
  from gasto g left join l on l.chave = g.chave;

  v_n_leads := coalesce(array_length(v_ids, 1), 0);
  select coalesce(jsonb_agg(jsonb_build_object('etapa', s.name, 'ordem', s.sort_order, 'cor', s.color,
           'leads', (select count(*) from crm_leads l where l.stage_id = s.id and l.id = any(v_ids))) order by s.sort_order), '[]'::jsonb)
    into v_etapas from crm_stages s where s.pipeline_id = t.pipeline_id;

  select count(distinct coalesce(sessao, id::text)) into v_pagina from miniev_eventos where turma_id = t.id and tipo = 'pagina_vista';
  select count(*) into v_checkout from miniev_inscricoes where turma_id = t.id;
  select coalesce(sum(pessoas), 0), coalesce(sum(valor_cents), 0) / 100.0, coalesce(sum(pessoas) filter (where presente_em is not null), 0)
    into v_pagos, v_receita, v_presentes from miniev_inscricoes where turma_id = t.id and status = 'pago';

  select coalesce(jsonb_agg(jsonb_build_object('dia', d, 'vendas', n, 'receita', r) order by d), '[]'::jsonb) into v_dias from (
    select (pago_em at time zone 'America/Sao_Paulo')::date as d, sum(pessoas) as n, sum(valor_cents) / 100.0 as r
    from miniev_inscricoes where turma_id = t.id and status = 'pago' group by 1) x;

  -- fila: lead nas duas primeiras etapas (contato ou formulário completo) que ainda não recebeu a primeira mensagem, e checkout aberto sem pagamento
  select coalesce(jsonb_agg(jsonb_build_object('lead_id', l.id, 'nome', l.name, 'telefone', l.phone, 'anuncio', l.ad_name,
           'minutos', floor(extract(epoch from now() - l.created_at) / 60)) order by l.created_at), '[]'::jsonb)
    into v_fila from (
      select l.* from crm_leads l join crm_stages s on s.id = l.stage_id
      where l.id = any(v_ids) and s.sort_order <= 1
        and not exists (select 1 from miniev_eventos e where e.lead_id = l.id and e.turma_id = t.id and e.tipo = 'whatsapp_abordado')
      order by l.created_at limit 60) l;
  select coalesce(jsonb_agg(jsonb_build_object('inscricao_id', i.id, 'lead_id', i.lead_id, 'nome', i.nome, 'telefone', i.telefone,
           'valor', i.valor_cents / 100.0, 'minutos', floor(extract(epoch from now() - i.criado_em) / 60)) order by i.criado_em), '[]'::jsonb)
    into v_abertos from miniev_inscricoes i
    where i.turma_id = t.id and i.status = 'checkout'
      and not exists (select 1 from miniev_inscricoes p where p.turma_id = t.id and p.status = 'pago' and p.telefone = i.telefone);

  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'lead_id', i.lead_id, 'nome', i.nome, 'telefone', i.telefone, 'com_socio', i.com_socio, 'pessoas', i.pessoas, 'acompanhantes', i.acompanhantes,
           'socio_nome', i.socio_nome, 'valor', i.valor_cents / 100.0, 'pago_em', i.pago_em, 'presente_em', i.presente_em) order by i.nome), '[]'::jsonb)
    into v_insc from miniev_inscricoes i where i.turma_id = t.id and i.status = 'pago';

  select coalesce(jsonb_agg(x order by (x->>'em') desc), '[]'::jsonb) into v_recentes from (
    select jsonb_build_object('id', e.id, 'tipo', e.tipo, 'em', e.em, 'nome', coalesce(i.nome, l.name), 'dados', e.dados) as x
    from miniev_eventos e left join miniev_inscricoes i on i.id = e.inscricao_id left join crm_leads l on l.id = e.lead_id
    where e.turma_id = t.id order by e.em desc limit 40) y;

  -- por página (promessa ?p=N): visitas na captura, na página de venda, leads, checkouts e ingressos
  with ev as (
    select (e.dados->>'p')::int as p, e.tipo, e.lead_id from miniev_eventos e
    where e.turma_id = t.id and e.dados->>'p' ~ '^[0-9]{1,2}$' and e.tipo in ('captura_vista', 'pagina_vista', 'lead_criado', 'form_completo')
  ), vis as (
    select p, count(*) filter (where tipo = 'captura_vista') as captura, count(*) filter (where tipo = 'pagina_vista') as venda,
           count(distinct lead_id) filter (where tipo = 'lead_criado') as leads, count(distinct lead_id) filter (where tipo = 'form_completo') as completos
    from ev group by p
  ), ins as (
    select l.p, count(distinct i.lead_id) as checkouts, count(distinct i.lead_id) filter (where i.status = 'pago') as pagos
    from (select distinct p, lead_id from ev where tipo = 'lead_criado') l join miniev_inscricoes i on i.lead_id = l.lead_id and i.turma_id = t.id
    group by l.p
  )
  select coalesce(jsonb_agg(jsonb_build_object('p', v.p, 'captura', v.captura, 'venda', v.venda, 'leads', v.leads, 'completos', v.completos,
           'checkouts', coalesce(i.checkouts, 0), 'pagos', coalesce(i.pagos, 0)) order by v.p), '[]'::jsonb) into v_paginas
  from vis v left join ins i on i.p = v.p;

  v_cruzado := miniev_cruzado_turma(t.id);

  return jsonb_build_object(
    'turma', to_jsonb(t), 'cruzado', v_cruzado,
    'placar', jsonb_build_object('cliques', v_cliques, 'impressoes', v_impr, 'gasto', v_gasto, 'leads', v_n_leads, 'pagina', v_pagina,
              'checkout', v_checkout, 'ingressos', v_pagos, 'receita', v_receita, 'presentes', v_presentes),
    'anuncios', v_ads, 'etapas', v_etapas, 'dias', v_dias, 'fila', v_fila, 'checkouts_abertos', v_abertos,
    'inscritos', v_insc, 'paginas', v_paginas, 'recentes', v_recentes, 'agora', now());
end $function$;

CREATE OR REPLACE FUNCTION public.miniev_trafego_interno(p_slug text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  t miniev_turmas%rowtype;
  v_ads jsonb; v_dias jsonb; v_camps jsonb; v_tot jsonb; v_sem jsonb;
begin
  select * into t from miniev_turmas where slug = p_slug;
  if not found then return null; end if;

  -- leads da turma com o anúncio de origem e o que cada um comprou (pedidos, pessoas e receita)
  create temp table if not exists _tl (id uuid, ad_id text, ad_name text, dia date, checkout boolean, pedidos int, pessoas int, receita numeric) on commit drop;
  truncate _tl;
  insert into _tl
  select l.id, l.meta_ad_id, l.ad_name, (l.created_at at time zone 'America/Sao_Paulo')::date,
         exists (select 1 from miniev_inscricoes i where i.lead_id = l.id and i.turma_id = t.id),
         (select count(*) from miniev_inscricoes i where i.lead_id = l.id and i.turma_id = t.id and i.status = 'pago'),
         (select coalesce(sum(i.pessoas), 0) from miniev_inscricoes i where i.lead_id = l.id and i.turma_id = t.id and i.status = 'pago'),
         (select coalesce(sum(i.valor_cents), 0) / 100.0 from miniev_inscricoes i where i.lead_id = l.id and i.turma_id = t.id and i.status = 'pago')
  from crm_leads l where l.id in (select m.lead_id from miniev_leads_da_turma(t.id) m);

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
    select generate_series(least((select min(data) from miniev_meta_dia where turma_id = t.id), coalesce((select min(dia) from _tl), current_date)),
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
end $function$;

-- "Todos os eventos": uma linha por evento, lado a lado, e a matriz de quem entrou por um e comprou outro.
create or replace function public.miniev_comparativo_interno()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare v_turmas jsonb; v_cruz jsonb; v_pessoas jsonb;
begin
  select coalesce(jsonb_agg(x.j order by x.d), '[]'::jsonb) into v_turmas from (
    select t.data_evento as d, jsonb_build_object(
      'slug', t.slug, 'nome', t.nome, 'data_evento', t.data_evento, 'horario', t.horario, 'cidade', t.cidade, 'vagas', t.vagas, 'preco', t.preco_cents / 100.0,
      'leads', (select count(*) from miniev_leads_da_turma(t.id)),
      'novos', (select count(*) from miniev_leads_da_turma(t.id) m where m.origem_turma = t.id),
      'completos', (select count(distinct e.lead_id) from miniev_eventos e where e.turma_id = t.id and e.tipo = 'form_completo'),
      'checkouts', (select count(distinct coalesce(i.lead_id::text, i.telefone)) from miniev_inscricoes i where i.turma_id = t.id),
      'compras', (select count(*) from miniev_inscricoes i where i.turma_id = t.id and i.status = 'pago'),
      'pessoas', (select coalesce(sum(i.pessoas), 0) from miniev_inscricoes i where i.turma_id = t.id and i.status = 'pago'),
      'receita', (select coalesce(sum(i.valor_cents), 0) / 100.0 from miniev_inscricoes i where i.turma_id = t.id and i.status = 'pago'),
      'presentes', (select coalesce(sum(i.pessoas) filter (where i.presente_em is not null), 0) from miniev_inscricoes i where i.turma_id = t.id and i.status = 'pago'),
      'gasto', (select coalesce(sum(d.spend), 0) from miniev_meta_dia d where d.turma_id = t.id),
      'impressoes', (select coalesce(sum(d.impressions), 0) from miniev_meta_dia d where d.turma_id = t.id),
      'cliques', (select coalesce(sum(d.link_clicks), 0) from miniev_meta_dia d where d.turma_id = t.id),
      'calls', (select count(*) from miniev_leads_da_turma(t.id) m join crm_leads l on l.id = m.lead_id join crm_stages s on s.id = l.stage_id
                where s.name in ('Call agendada', 'Call realizada', 'Mastermind fechado')),
      'fechados', (select count(*) from miniev_leads_da_turma(t.id) m join crm_leads l on l.id = m.lead_id join crm_stages s on s.id = l.stage_id
                   where s.name = 'Mastermind fechado')
    ) as j from miniev_turmas t) x;

  -- matriz: entrou pelo evento A (origem) e comprou o evento B
  with v as (
    select x.lead_id, x.turma_id, min(x.em) as em from (
      select e.lead_id, e.turma_id, e.em from miniev_eventos e where e.lead_id is not null
      union all select i.lead_id, i.turma_id, i.criado_em from miniev_inscricoes i where i.lead_id is not null) x group by 1, 2
  ), o as (select distinct on (lead_id) lead_id, turma_id as origem from v order by lead_id, em),
  pg as (select distinct lead_id, turma_id from miniev_inscricoes where status = 'pago' and lead_id is not null),
  par as (
    select o.origem, v.turma_id as destino, count(*) as leads,
           count(*) filter (where exists (select 1 from pg where pg.lead_id = v.lead_id and pg.turma_id = v.turma_id)) as compraram,
           count(*) filter (where exists (select 1 from pg where pg.lead_id = v.lead_id and pg.turma_id = v.turma_id)
                              and exists (select 1 from pg where pg.lead_id = v.lead_id and pg.turma_id = o.origem)) as recompra
    from v join o on o.lead_id = v.lead_id where v.turma_id <> o.origem group by 1, 2
  )
  select coalesce(jsonb_agg(jsonb_build_object('de', a.slug, 'de_nome', a.nome, 'de_data', a.data_evento, 'para', b.slug, 'para_nome', b.nome, 'para_data', b.data_evento,
           'leads', p.leads, 'compraram', p.compraram, 'recompra', p.recompra) order by a.data_evento, b.data_evento), '[]'::jsonb)
    into v_cruz from par p join miniev_turmas a on a.id = p.origem join miniev_turmas b on b.id = p.destino;

  -- quem comprou mais de um evento
  select coalesce(jsonb_agg(jsonb_build_object('nome', y.nome, 'eventos', y.n, 'receita', y.r) order by y.n desc, y.r desc), '[]'::jsonb) into v_pessoas from (
    select max(i.nome) as nome, count(distinct i.turma_id) as n, sum(i.valor_cents) / 100.0 as r
    from miniev_inscricoes i where i.status = 'pago' group by coalesce(i.lead_id::text, i.telefone) having count(distinct i.turma_id) > 1) y;

  return jsonb_build_object('turmas', v_turmas, 'cruzado', v_cruz, 'repetiram', v_pessoas, 'agora', now());
end $function$;
revoke all on function public.miniev_comparativo_interno() from public, anon, authenticated;
grant execute on function public.miniev_comparativo_interno() to service_role;

create or replace function public.miniev_comparativo()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if not public.is_master() then raise exception 'sem acesso'; end if;
  return public.miniev_comparativo_interno();
end $function$;
revoke all on function public.miniev_comparativo() from public, anon;
grant execute on function public.miniev_comparativo() to authenticated;
