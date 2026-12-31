-- Atendimento agora (31/12/2026): fotografia da caixa de atendimento neste momento, para a Visão
-- geral do CRM. Não depende do período: conversas não lidas, quem espera resposta e há quanto tempo.
-- Mesmo recorte por papel do crm_atendimento_dashboard e fora o WhatsApp pessoal.
create or replace function public.crm_atendimento_agora_calc(p_ids uuid[])
returns jsonb language sql stable set search_path to 'public' as $$
  with conv as (
    select c.id, 'whatsapp'::text plataforma, c.assigned_to, c.lead_id, c.last_message_at,
           c.last_message_direction direcao, coalesce(c.unread_count, 0) nao_lidas, coalesce(c.unread_manual, false) marcada,
           coalesce(nullif(wi.display_name, ''), wi.instance_name, nullif(oi.display_name, ''), oi.phone_number, 'WhatsApp') canal,
           coalesce(nullif(ct.name, ''), ct.phone) contato
      from crm_whatsapp_conversations c
      left join whatsapp_instances wi on wi.id = c.instance_id
      left join whatsapp_official_instances oi on oi.id = c.official_instance_id
      left join crm_whatsapp_contacts ct on ct.id = c.contact_id
     where c.merged_into is null and coalesce(c.status, 'open') <> 'closed'
       and (coalesce(c.unread_count, 0) > 0 or coalesce(c.unread_manual, false)
            or (c.last_message_direction = 'inbound' and c.last_message_at >= now() - interval '30 days'))
       and not wa_conversa_pessoal(c.instance_id)
       and (p_ids is null or c.assigned_to = any(p_ids))
    union all
    select c.id, 'instagram', c.assigned_to, c.lead_id, c.last_message_at,
           (select m.direction from instagram_messages m where m.conversation_id = c.id order by coalesce(m.timestamp, m.created_at) desc limit 1),
           coalesce(c.unread_count, 0), coalesce(c.unread_manual, false),
           coalesce(nullif(ii.instagram_username, ''), ii.instance_name, 'Instagram'),
           coalesce(nullif(ct.name, ''), ct.username)
      from instagram_conversations c
      left join instagram_instances ii on ii.id = c.instance_id
      left join instagram_contacts ct on ct.id = c.contact_id
     where coalesce(c.status, 'open') <> 'closed'
       and (coalesce(c.unread_count, 0) > 0 or coalesce(c.unread_manual, false) or c.last_message_at >= now() - interval '30 days')
       and (p_ids is null or c.assigned_to = any(p_ids))
  ),
  base as (
    select cv.*, s.name atendente,
           (cv.nao_lidas > 0 or cv.marcada) nao_lida,
           (cv.direcao = 'inbound' and cv.last_message_at >= now() - interval '30 days') aguardando,
           greatest(0, extract(epoch from (now() - cv.last_message_at)))::bigint espera_s
      from conv cv left join onboarding_staff s on s.id = cv.assigned_to
  )
  select jsonb_build_object(
    'janela_dias', 30,
    'nao_lidas_conversas', count(*) filter (where nao_lida),
    'nao_lidas_mensagens', coalesce(sum(nao_lidas) filter (where nao_lida), 0),
    'aguardando', count(*) filter (where aguardando),
    'aguardando_1h', count(*) filter (where aguardando and espera_s > 3600),
    'aguardando_24h', count(*) filter (where aguardando and espera_s > 86400),
    'sem_atendente', count(*) filter (where aguardando and assigned_to is null),
    'espera_mediana_s', round((percentile_cont(0.5) within group (order by espera_s) filter (where aguardando))::numeric),
    'por_atendente', (select coalesce(jsonb_agg(x order by (x->>'aguardando')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('id', b.assigned_to, 'nome', coalesce(b.atendente, 'Sem atendente'),
                 'aguardando', count(*) filter (where b.aguardando), 'aguardando_24h', count(*) filter (where b.aguardando and b.espera_s > 86400),
                 'nao_lidas', count(*) filter (where b.nao_lida)) x
          from base b group by b.assigned_to, b.atendente) t),
    'lista', (select coalesce(jsonb_agg(to_jsonb(t) order by t.aguardando desc, t.last_message_at desc), '[]'::jsonb) from (
        select b.id, b.plataforma, b.canal, b.contato, b.lead_id, b.last_message_at, b.nao_lidas, b.nao_lida, b.aguardando, b.espera_s, b.assigned_to, b.atendente
          from base b order by b.aguardando desc, b.last_message_at desc nulls last limit 400) t)
  ) from base;
$$;
revoke all on function public.crm_atendimento_agora_calc(uuid[]) from public, anon, authenticated;

create or replace function public.crm_atendimento_agora()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v_esc jsonb;
begin
  if not exists (select 1 from onboarding_staff s where s.user_id = auth.uid() and coalesce(s.is_active, true)) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  v_esc := public.crm_escopo_atual();
  return public.crm_atendimento_agora_calc(public.crm_escopo_ids(v_esc)) || jsonb_build_object('escopo', v_esc);
end;
$$;
revoke all on function public.crm_atendimento_agora() from public, anon;
grant execute on function public.crm_atendimento_agora() to authenticated, service_role;
