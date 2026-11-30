-- Agendador de mensagens de grupo: suporte a menção (@) de participante.
-- Pedido do Fabrício em 30/11/2026: mensagem nos grupos de gestão "chamando o dono".
alter table public.grupo_msg_agendada add column if not exists mencionar text[];

create or replace function public.enviar_grupo_msg_agendadas()
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'net'
as $function$
declare m record; inst record; rid bigint; corpo jsonb;
begin
  update grupo_msg_agendada set status = 'atrasada' where status = 'agendada' and envio_em < now() - interval '60 minutes';
  for m in select * from grupo_msg_agendada where status = 'agendada' and envio_em <= now() order by envio_em, id for update skip locked loop
    select instance_name, api_url, api_key into inst from whatsapp_instances where id = m.instance_id;
    if inst is null then update grupo_msg_agendada set status = 'erro_instancia' where id = m.id; continue; end if;
    corpo := jsonb_build_object('number', m.grupo_jid, 'text', m.texto);
    if m.mencionar is not null and cardinality(m.mencionar) > 0 then
      corpo := corpo || jsonb_build_object('mentioned', to_jsonb(m.mencionar));
    end if;
    select net.http_post(
      url := rtrim(inst.api_url, '/') || '/message/sendText/' || inst.instance_name,
      body := corpo,
      headers := jsonb_build_object('apikey', inst.api_key, 'Content-Type', 'application/json')
    ) into rid;
    update grupo_msg_agendada set status = 'enviada', enviado_em = now(), request_id = rid where id = m.id;
  end loop;
end $function$;
