-- Live 24h do @ofabricionunnes (30/11/2026): contador de visitas da página /live/ e painel de métricas por chave.
-- A página /live/ chama live_registrar_visita (anon). O painel /live/painel/#k=<chave> chama live_painel (anon + chave).

create table if not exists public.live_visitas (
  id bigserial primary key,
  criado_em timestamptz not null default now(),
  sessao text not null,
  utm_source text, utm_medium text, utm_campaign text, utm_content text,
  referrer text
);
create index if not exists live_visitas_criado_idx on public.live_visitas (criado_em);
create index if not exists live_visitas_sessao_idx on public.live_visitas (sessao, criado_em);
alter table public.live_visitas enable row level security;   -- sem política: só as funções abaixo leem e escrevem

create table if not exists public.live_painel_config (
  id int primary key default 1 check (id = 1),
  chave_sha256 text not null
);
alter table public.live_painel_config enable row level security;

create or replace function public.live_registrar_visita(p_sessao text, p_utm jsonb default '{}'::jsonb, p_ua text default null, p_ref text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(length(p_sessao), 0) < 8 or length(p_sessao) > 80 then return; end if;
  -- robôs (revisão do Meta, buscadores, pré-visualização de link) não contam
  if p_ua ~* '(bot|crawl|spider|facebookexternalhit|meta-externalagent|headless|preview|lighthouse|python|curl)' then return; end if;
  -- a mesma sessão conta uma vez a cada 30 minutos
  if exists (select 1 from live_visitas where sessao = p_sessao and criado_em > now() - interval '30 minutes') then return; end if;
  insert into live_visitas (sessao, utm_source, utm_medium, utm_campaign, utm_content, referrer)
  values (p_sessao, left(p_utm->>'utm_source', 120), left(p_utm->>'utm_medium', 120), left(p_utm->>'utm_campaign', 120),
          left(p_utm->>'utm_content', 200), left(p_ref, 300));
end $$;

create or replace function public.live_painel(p_chave text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _pipe constant uuid := 'a11e0000-0000-4000-8000-000000000001';
  _novo constant uuid := 'a11e0000-0000-4000-8000-000000000100';
  _sem constant uuid := 'a11e0000-0000-4000-8000-000000000107';
  _hoje timestamptz := date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  _r jsonb := '{}'::jsonb; _ini timestamptz; _per text;
begin
  if p_chave is null or not exists (select 1 from live_painel_config
       where chave_sha256 = encode(extensions.digest(p_chave, 'sha256'), 'hex')) then
    raise exception 'chave inválida';
  end if;
  foreach _per in array array['hoje', '7d', 'total'] loop
    _ini := case _per when 'hoje' then _hoje when '7d' then _hoje - interval '6 days' else '2026-11-30'::timestamptz end;
    _r := _r || jsonb_build_object(_per, (
      with leads as (
        select l.id, l.stage_id, l.opportunity_value, s.final_type
          from crm_leads l left join crm_stages s on s.id = l.stage_id
         where l.pipeline_id = _pipe and l.created_at >= _ini
      ), reun as (
        select m.event_type, count(distinct m.lead_id) n
          from crm_meeting_events m join leads on leads.id = m.lead_id group by 1
      )
      select jsonb_build_object(
        'visitas', (select count(*) from live_visitas where criado_em >= _ini),
        'cadastros', (select count(*) from leads),
        'responderam', (select count(*) from leads where stage_id not in (_novo, _sem)),
        'agendados', coalesce((select n from reun where event_type = 'scheduled'), 0),
        'realizados', coalesce((select sum(n) from reun where event_type in ('realized', 'realized_out_of_icp')), 0),
        'no_show', coalesce((select n from reun where event_type = 'no_show'), 0),
        'fechados', (select count(*) from leads where final_type = 'won'),
        'valor_fechado', (select coalesce(sum(opportunity_value), 0) from leads where final_type = 'won'),
        'sem_resposta', (select count(*) from leads where stage_id = _sem)
      )));
  end loop;
  _r := _r || jsonb_build_object('dias', (
    select jsonb_agg(jsonb_build_object('dia', to_char(d, 'DD/MM'),
      'visitas', (select count(*) from live_visitas v where v.criado_em >= d and v.criado_em < d + interval '1 day'),
      'cadastros', (select count(*) from crm_leads l where l.pipeline_id = _pipe and l.created_at >= d and l.created_at < d + interval '1 day'),
      'agendados', (select count(distinct m.lead_id) from crm_meeting_events m join crm_leads l on l.id = m.lead_id
                     where l.pipeline_id = _pipe and m.event_type = 'scheduled' and m.created_at >= d and m.created_at < d + interval '1 day'))
      order by d)
    from generate_series(greatest(_hoje - interval '13 days', '2026-11-30 00:00-03'::timestamptz), _hoje, interval '1 day') d));
  _r := _r || jsonb_build_object('etapas', (
    select jsonb_agg(jsonb_build_object('etapa', s.name, 'n', (select count(*) from crm_leads l where l.stage_id = s.id)) order by s.sort_order)
      from crm_stages s where s.pipeline_id = _pipe));
  -- Instagram: coletado a cada minuto por live_ig_coletar (migração 20261130230000)
  _r := _r || jsonb_build_object('instagram', (
    select jsonb_build_object(
      'ao_vivo', e.ao_vivo, 'inicio', to_char(e.inicio at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI'),
      'minutos_no_ar', case when e.ao_vivo and e.inicio is not null then floor(extract(epoch from now() - e.inicio) / 60) end,
      'comentarios', coalesce(e.comentarios, 0), 'erro', e.erro,
      'coletado', to_char(e.atualizado_em at time zone 'America/Sao_Paulo', 'HH24:MI'),
      'comentarios_total', (select count(*) from live_ig_comentarios),
      'ultimos', coalesce((select jsonb_agg(x) from (
          select jsonb_build_object('usuario', c.username, 'texto', c.texto,
                 'hora', to_char(c.criado_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI')) x
            from live_ig_comentarios c order by c.criado_em desc limit 12) t), '[]'::jsonb))
    from live_ig_estado e where e.id = 1));
  _r := _r || jsonb_build_object('atualizado_em', to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI'));
  return _r;
end $$;

revoke all on function public.live_registrar_visita(text, jsonb, text, text) from public;
revoke all on function public.live_painel(text) from public;
grant execute on function public.live_registrar_visita(text, jsonb, text, text) to anon, authenticated;
grant execute on function public.live_painel(text) to anon, authenticated;
