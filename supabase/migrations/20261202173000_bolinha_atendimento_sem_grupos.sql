-- Pontinho do menu Atendimento: com os grupos desligados na lista, grupo não lido não acende (Fabrício, 02/12/2026).
-- p_grupos tem padrão true: quem chama só com p_filtro continua funcionando.
drop function if exists public.crm_inbox_nao_lidas(text);
CREATE OR REPLACE FUNCTION public.crm_inbox_nao_lidas(p_filtro text DEFAULT 'all'::text, p_grupos boolean DEFAULT true)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_tipo text; v_id uuid; v_wa int := 0; v_ig int := 0;
begin
  if (select get_current_staff_id()) is null then return 0; end if;
  if coalesce(p_filtro, 'all') <> 'all' and position(':' in p_filtro) > 0 then
    v_tipo := split_part(p_filtro, ':', 1);
    begin v_id := split_part(p_filtro, ':', 2)::uuid; exception when others then v_id := null; end;
  end if;
  if v_tipo is null or v_tipo in ('evo', 'off') then
    select count(*) into v_wa from crm_whatsapp_conversations c
      left join whatsapp_instances i on i.id = c.instance_id
      left join whatsapp_official_instances o on o.id = c.official_instance_id
      left join crm_whatsapp_contacts ct on ct.id = c.contact_id
     where c.unread_count > 0 and c.merged_into is null and coalesce(c.status, 'open') <> 'closed'
       and not coalesce(i.is_personal, false)
       and not coalesce(c.pessoal, false)
       and not exists (select 1 from crm_whatsapp_ignored_chats g where g.phone = ct.phone)
       -- mesma regra de src/lib/inboxGrupos.ts (ehConversaDeGrupo)
       and (coalesce(p_grupos, true) or not (coalesce(ct.phone, '') like '%@g.us%'
            or regexp_replace(coalesce(ct.phone, ''), '\D', '', 'g') ~ '^120363[0-9]{10,}$'))
       and ((i.id is not null and coalesce(i.show_in_inbox, true)) or (o.id is not null and coalesce(o.show_in_inbox, true)))
       and (v_tipo is null
            or (v_tipo = 'evo' and c.instance_id = v_id)
            or (v_tipo = 'off' and c.official_instance_id = v_id and c.instance_id is null));
  end if;
  if v_tipo is null or v_tipo = 'ig' then
    select count(*) into v_ig from instagram_conversations c
      left join instagram_instances i on i.id = c.instance_id
     where c.unread_count > 0 and coalesce(c.status, 'open') <> 'closed' and coalesce(i.show_in_inbox, true)
       and (v_tipo is null or c.instance_id = v_id);
  end if;
  return v_wa + v_ig;
end $function$;
revoke all on function public.crm_inbox_nao_lidas(text, boolean) from public, anon;
grant execute on function public.crm_inbox_nao_lidas(text, boolean) to authenticated, service_role;
notify pgrst, 'reload schema';
