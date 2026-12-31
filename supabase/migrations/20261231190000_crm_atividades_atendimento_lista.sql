-- Listas por trás dos cartões de Atividades e de Atendimento do dashboard do CRM (Fabrício, 31/12/2026:
-- "pode fazer os cartões de atividades e atendimento abrirem a lista"). Mesmas regras, filtros e
-- recorte por papel de crm_atividades_dashboard e crm_atendimento_dashboard.

-- ------------------------------------------------------------------ atividades
create or replace function public.crm_atividades_lista_calc(
  p_from timestamptz, p_to timestamptz, p_dono uuid, p_tipo text, p_limit integer, p_ids uuid[]
) returns jsonb
language sql stable
set search_path to 'public'
as $$
  with base as (
    select a.id, coalesce(a.type, 'other') tipo, a.title, a.status, a.scheduled_at quando, a.completed_at,
           a.created_at, a.responsible_staff_id dono, a.lead_id, l.name lead_nome, l.company lead_empresa
      from crm_activities a left join crm_leads l on l.id = a.lead_id
     where a.status <> 'cancelled'
       and (p_dono is null or a.responsible_staff_id = p_dono)
       and (p_ids is null or a.responsible_staff_id = any(p_ids))
       and ((a.scheduled_at >= p_from and a.scheduled_at < p_to) or (a.completed_at >= p_from and a.completed_at < p_to))
  ),
  calc as (
    select b.*,
           (b.status <> 'completed' and b.quando is not null and b.quando < now()) atrasada,
           extract(epoch from (b.completed_at - b.created_at)) conclusao_s
      from base b
  ),
  sel as (
    select * from calc
     where case p_tipo
       when 'total' then true
       when 'concluidas' then status = 'completed'
       when 'no_prazo' then status = 'completed' and completed_at <= quando
       when 'abertas' then status <> 'completed'
       when 'atrasadas' then atrasada
       when 'lentas' then status = 'completed' and conclusao_s >= 0
       else false end
  )
  select jsonb_build_object(
    'total', (select count(*) from sel),
    'lista', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select jsonb_build_object('id', c.id, 'tipo', c.tipo, 'titulo', c.title, 'status', c.status, 'quando', c.quando,
                 'completed_at', c.completed_at, 'created_at', c.created_at, 'dono', st.name, 'lead_id', c.lead_id,
                 'lead', coalesce(c.lead_nome, c.lead_empresa), 'atrasada', c.atrasada, 'conclusao_s', c.conclusao_s) x
          from sel c left join onboarding_staff st on st.id = c.dono
         order by
           case when p_tipo = 'lentas' then c.conclusao_s end desc nulls last,
           case when p_tipo in ('abertas', 'atrasadas') then c.quando end asc nulls last,
           coalesce(c.completed_at, c.quando, c.created_at) desc
         limit greatest(1, least(coalesce(p_limit, 300), 500))) y)
  );
$$;

create or replace function public.crm_atividades_lista(
  p_from timestamptz, p_to timestamptz, p_dono uuid default null, p_tipo text default 'total', p_limit integer default 300
) returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $$
declare v_esc jsonb; v_ids uuid[];
begin
  if not exists (select 1 from onboarding_staff s where s.user_id = auth.uid() and coalesce(s.is_active, true)) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  v_esc := public.crm_escopo_atual();
  v_ids := public.crm_escopo_ids(v_esc);
  p_dono := case when v_ids is null then p_dono when p_dono = any(v_ids) then p_dono
                 when v_esc->>'papel' = 'head_comercial' then null else (v_esc->>'staff_id')::uuid end;
  return public.crm_atividades_lista_calc(p_from, p_to, p_dono, p_tipo, p_limit, v_ids);
end;
$$;

-- ------------------------------------------------------------------ atendimento
create or replace function public.crm_atendimento_lista_calc(
  p_from timestamptz, p_to timestamptz, p_atendente uuid, p_setor uuid, p_tipo text, p_limit integer, p_ids uuid[]
) returns jsonb
language sql stable
set search_path to 'public'
as $$
  with conv as (
    select c.id, 'whatsapp'::text plataforma, c.status, c.assigned_to, c.sector_id, c.lead_id, c.created_at, c.last_message_at,
           c.last_message_direction,
           coalesce(nullif(wi.display_name, ''), wi.instance_name, nullif(oi.display_name, ''), oi.phone_number, 'WhatsApp') canal,
           coalesce(nullif(ct.name, ''), ct.phone) contato
      from crm_whatsapp_conversations c
      left join whatsapp_instances wi on wi.id = c.instance_id
      left join whatsapp_official_instances oi on oi.id = c.official_instance_id
      left join crm_whatsapp_contacts ct on ct.id = c.contact_id
     where c.created_at >= p_from and c.created_at < p_to and c.merged_into is null
       and not wa_conversa_pessoal(c.instance_id)
       and (p_atendente is null or c.assigned_to = p_atendente)
       and (p_ids is null or c.assigned_to = any(p_ids))
       and (p_setor is null or c.sector_id = p_setor)
    union all
    select c.id, 'instagram', c.status, c.assigned_to, null::uuid, c.lead_id, c.created_at, c.last_message_at,
           (select m.direction from instagram_messages m where m.conversation_id = c.id order by coalesce(m.timestamp, m.created_at) desc limit 1),
           coalesce(nullif(ii.instagram_username, ''), ii.instance_name, 'Instagram'),
           coalesce(nullif(ct.name, ''), ct.username)
      from instagram_conversations c
      left join instagram_instances ii on ii.id = c.instance_id
      left join instagram_contacts ct on ct.id = c.contact_id
     where c.created_at >= p_from and c.created_at < p_to
       and (p_atendente is null or c.assigned_to = p_atendente)
       and (p_ids is null or c.assigned_to = any(p_ids))
       and p_setor is null
  ),
  tempos as (
    select cv.*, x.first_in, x.first_out, x.first_human,
           extract(epoch from (x.first_out - x.first_in)) inicio_s,
           extract(epoch from (x.first_human - x.first_in)) resposta_s,
           case when x.first_out is not null then public.crm_business_seconds_between(x.first_in, x.first_out) end inicio_util_s,
           case when x.first_human is not null then public.crm_business_seconds_between(x.first_in, x.first_human) end resposta_util_s,
           (x.first_in is not null and public.crm_business_seconds_between(x.first_in, x.first_in + interval '1 second') = 0) fora_expediente
      from conv cv
      left join lateral (
        select fi.first_in,
               (select min(m.created_at) from crm_whatsapp_messages m
                 where m.conversation_id = cv.id and m.direction = 'outbound' and m.deleted_at is null and m.created_at > fi.first_in) first_out,
               (select min(m.created_at) from crm_whatsapp_messages m
                 where m.conversation_id = cv.id and m.direction = 'outbound' and m.deleted_at is null
                   and m.sent_by is not null and coalesce(m.is_ai, false) = false and m.created_at > fi.first_in) first_human
          from (select min(m.created_at) first_in from crm_whatsapp_messages m
                 where m.conversation_id = cv.id and m.direction = 'inbound' and m.deleted_at is null) fi
         where cv.plataforma = 'whatsapp'
        union all
        select fi.first_in,
               (select min(coalesce(m.timestamp, m.created_at)) from instagram_messages m
                 where m.conversation_id = cv.id and m.direction = 'outbound' and coalesce(m.timestamp, m.created_at) > fi.first_in),
               (select min(coalesce(m.timestamp, m.created_at)) from instagram_messages m
                 where m.conversation_id = cv.id and m.direction = 'outbound'
                   and m.sent_by is not null and coalesce(m.is_ai, false) = false and coalesce(m.timestamp, m.created_at) > fi.first_in)
          from (select min(coalesce(m.timestamp, m.created_at)) first_in from instagram_messages m
                 where m.conversation_id = cv.id and m.direction = 'inbound') fi
         where cv.plataforma = 'instagram'
      ) x on true
  ),
  sel as (
    select * from tempos
     where case p_tipo
       when 'iniciadas' then true
       when 'recebidas' then first_in is not null
       when 'finalizadas' then status = 'closed'
       when 'abertas' then status <> 'closed'
       when 'aguardando' then status <> 'closed' and last_message_direction = 'inbound'
       when 'sem_resposta' then first_in is not null and first_out is null
       when 'resposta' then inicio_util_s is not null
       when 'humana' then resposta_util_s is not null
       when 'fora_5min' then first_in is not null and (inicio_util_s is null or inicio_util_s > 300)
       when 'fora_expediente' then fora_expediente
       else false end
  )
  select jsonb_build_object(
    'total', (select count(*) from sel),
    'lista', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select jsonb_build_object('id', tp.id, 'plataforma', tp.plataforma, 'contato', tp.contato, 'lead_id', tp.lead_id,
                 'status', tp.status, 'aguardando', (tp.status <> 'closed' and tp.last_message_direction = 'inbound'),
                 'atendente', st.name, 'setor', s.name, 'canal', tp.canal,
                 'created_at', tp.created_at, 'last_message_at', tp.last_message_at,
                 'resposta_s', tp.resposta_s, 'inicio_s', tp.inicio_s, 'recebeu', (tp.first_in is not null),
                 'inicio_util_s', tp.inicio_util_s, 'resposta_util_s', tp.resposta_util_s, 'fora_expediente', tp.fora_expediente) x
          from sel tp left join onboarding_staff st on st.id = tp.assigned_to left join crm_service_sectors s on s.id = tp.sector_id
         order by
           case when p_tipo = 'fora_5min' then coalesce(tp.inicio_util_s, 1e12) end desc nulls last,
           case when p_tipo = 'resposta' then tp.inicio_util_s end desc nulls last,
           case when p_tipo = 'humana' then tp.resposta_util_s end desc nulls last,
           case when p_tipo in ('aguardando', 'sem_resposta') then tp.last_message_at end asc nulls last,
           tp.created_at desc
         limit greatest(1, least(coalesce(p_limit, 300), 500))) y)
  );
$$;

create or replace function public.crm_atendimento_lista(
  p_from timestamptz, p_to timestamptz, p_atendente uuid default null, p_setor uuid default null,
  p_tipo text default 'iniciadas', p_limit integer default 300
) returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $$
declare v_esc jsonb; v_ids uuid[];
begin
  if not exists (select 1 from onboarding_staff s where s.user_id = auth.uid() and coalesce(s.is_active, true)) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  v_esc := public.crm_escopo_atual();
  v_ids := public.crm_escopo_ids(v_esc);
  p_atendente := case when v_ids is null then p_atendente when p_atendente = any(v_ids) then p_atendente
                      when v_esc->>'papel' = 'head_comercial' then null else (v_esc->>'staff_id')::uuid end;
  return public.crm_atendimento_lista_calc(p_from, p_to, p_atendente, p_setor, p_tipo, p_limit, v_ids);
end;
$$;

revoke all on function public.crm_atividades_lista_calc(timestamptz, timestamptz, uuid, text, integer, uuid[]) from public, anon, authenticated;
revoke all on function public.crm_atividades_lista(timestamptz, timestamptz, uuid, text, integer) from public, anon;
grant execute on function public.crm_atividades_lista(timestamptz, timestamptz, uuid, text, integer) to authenticated, service_role;
revoke all on function public.crm_atendimento_lista_calc(timestamptz, timestamptz, uuid, uuid, text, integer, uuid[]) from public, anon, authenticated;
revoke all on function public.crm_atendimento_lista(timestamptz, timestamptz, uuid, uuid, text, integer) from public, anon;
grant execute on function public.crm_atendimento_lista(timestamptz, timestamptz, uuid, uuid, text, integer) to authenticated, service_role;
