-- Live 24h (30/11/2026): coleta, a cada minuto, a live atual do @ofabricionunnes e os comentários dela
-- pela API do Instagram (graph.instagram.com, token da conexão em instagram_instances), via pg_net.
-- Duas fases por execução: lê as respostas pedidas no minuto anterior e dispara os pedidos novos.

create table if not exists public.live_ig_estado (
  id int primary key default 1 check (id = 1),
  media_id text, inicio timestamptz, comentarios int default 0, curtidas int default 0, permalink text,
  ao_vivo boolean default false, req_media bigint, req_coment bigint, erro text,
  atualizado_em timestamptz default now()
);
insert into public.live_ig_estado (id) values (1) on conflict (id) do nothing;
alter table public.live_ig_estado enable row level security;

create table if not exists public.live_ig_comentarios (
  id text primary key, media_id text not null, username text, texto text, criado_em timestamptz,
  coletado_em timestamptz default now()
);
create index if not exists live_ig_comentarios_media_idx on public.live_ig_comentarios (media_id, criado_em desc);
alter table public.live_ig_comentarios enable row level security;

create or replace function public.live_ig_coletar()
returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  _e live_ig_estado; _tok text; _ig text; _resp record; _j jsonb; _m jsonb; _c jsonb;
begin
  select * into _e from live_ig_estado where id = 1 for update;
  select access_token, instagram_account_id into _tok, _ig
    from instagram_instances where instagram_username = 'ofabricionunnes' and status = 'active'
   order by updated_at desc limit 1;
  if _tok is null then update live_ig_estado set erro = 'sem conexão do Instagram', atualizado_em = now() where id = 1; return; end if;

  -- 1) resposta do pedido de live_media do minuto anterior
  if _e.req_media is not null then
    select status_code, content into _resp from net._http_response where id = _e.req_media;
    if found then
      _j := _resp.content::jsonb;
      if _resp.status_code = 200 then
        _m := _j->'data'->0;
        if _m is null then
          update live_ig_estado set ao_vivo = false, erro = null, req_media = null, atualizado_em = now() where id = 1;
        else
          update live_ig_estado set ao_vivo = true, erro = null, req_media = null, atualizado_em = now(),
                 media_id = _m->>'id', inicio = (_m->>'timestamp')::timestamptz,
                 comentarios = coalesce((_m->>'comments_count')::int, 0), curtidas = coalesce((_m->>'like_count')::int, 0)
           where id = 1;
        end if;
      else
        update live_ig_estado set erro = left(coalesce(_j->'error'->>'message', _resp.status_code::text), 200), req_media = null where id = 1;
      end if;
    end if;
  end if;

  -- 2) resposta do pedido de comentários do minuto anterior
  if _e.req_coment is not null then
    select status_code, content into _resp from net._http_response where id = _e.req_coment;
    if found then
      if _resp.status_code = 200 then
        for _c in select * from jsonb_array_elements(coalesce(_resp.content::jsonb->'data', '[]'::jsonb)) loop
          insert into live_ig_comentarios (id, media_id, username, texto, criado_em)
          values (_c->>'id', _e.media_id, _c->>'username', left(_c->>'text', 500), (_c->>'timestamp')::timestamptz)
          on conflict (id) do nothing;
        end loop;
      end if;
      update live_ig_estado set req_coment = null where id = 1;
    end if;
  end if;

  -- 3) pedidos novos (a resposta é lida no próximo minuto)
  select * into _e from live_ig_estado where id = 1;
  update live_ig_estado set req_media = net.http_get(
    'https://graph.instagram.com/v21.0/' || _ig || '/live_media?fields=id,media_type,timestamp,comments_count,like_count&access_token=' || _tok)
   where id = 1;
  if _e.ao_vivo and _e.media_id is not null then
    update live_ig_estado set req_coment = net.http_get(
      'https://graph.instagram.com/v21.0/' || _e.media_id || '/comments?fields=id,text,username,timestamp&limit=50&access_token=' || _tok)
     where id = 1;
  end if;
end $$;
revoke all on function public.live_ig_coletar() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'live-ig-coletar';
select cron.schedule('live-ig-coletar', '* * * * *', 'select public.live_ig_coletar()');
