-- Instância pessoal: só o dono enxerga a instância, as conversas e as mensagens.
-- Antes a tela escondia, mas a regra de acesso deixava qualquer pessoa da equipe ler.

alter table public.wa_instancias_pessoais
  add column if not exists dono_staff_id uuid references public.onboarding_staff(id) on delete set null;

update public.wa_instancias_pessoais p
   set dono_staff_id = i.created_by
  from public.whatsapp_instances i
 where i.instance_name = p.instance_name and i.is_personal and p.dono_staff_id is null and i.created_by is not null;

-- quem cria a instância pessoal vira o dono; recriar com o mesmo nome não troca o dono
create or replace function public.wa_instancia_pessoal_propaga()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.is_personal then
    insert into wa_instancias_pessoais (instance_name, dono_staff_id) values (new.instance_name, new.created_by)
    on conflict (instance_name) do update
      set dono_staff_id = coalesce(wa_instancias_pessoais.dono_staff_id, excluded.dono_staff_id);
  elsif tg_op = 'UPDATE' and old.is_personal then
    delete from wa_instancias_pessoais where instance_name = new.instance_name;
  end if;
  if tg_op = 'INSERT' or new.is_personal is distinct from old.is_personal then
    update crm_whatsapp_conversations set pessoal = coalesce(new.is_personal, false)
     where instance_id = new.id and pessoal is distinct from coalesce(new.is_personal, false);
  end if;
  return null;
end $$;

-- instâncias pessoais de quem está logado
create or replace function public.wa_minhas_instancias_pessoais()
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(i.id), '{}'::uuid[])
    from whatsapp_instances i
    join wa_instancias_pessoais p on p.instance_name = i.instance_name
   where i.is_personal and p.dono_staff_id is not null and p.dono_staff_id = get_current_staff_id()
$$;

-- o dono de uma instância pessoal (pras funções do servidor conferirem quem pede)
create or replace function public.wa_dono_instancia_pessoal(p_instance_id uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select p.dono_staff_id
    from whatsapp_instances i
    join wa_instancias_pessoais p on p.instance_name = i.instance_name
   where i.id = p_instance_id and i.is_personal
$$;

-- conversas pessoais que NÃO são de quem está logado (inclui as órfãs, sem instância)
create or replace function public.wa_conversas_pessoais_alheias()
returns setof uuid language sql stable security definer set search_path = public as $$
  select c.id from crm_whatsapp_conversations c
   where c.pessoal
     and (c.instance_id is null or not (c.instance_id = any ((select wa_minhas_instancias_pessoais())::uuid[])))
$$;

revoke all on function public.wa_minhas_instancias_pessoais() from public;
revoke all on function public.wa_conversas_pessoais_alheias() from public;
revoke all on function public.wa_dono_instancia_pessoal(uuid) from public, anon, authenticated;
grant execute on function public.wa_minhas_instancias_pessoais() to anon, authenticated, service_role;
grant execute on function public.wa_conversas_pessoais_alheias() to anon, authenticated, service_role;
grant execute on function public.wa_dono_instancia_pessoal(uuid) to service_role;

drop policy if exists "Instancia pessoal so do dono" on public.whatsapp_instances;
create policy "Instancia pessoal so do dono" on public.whatsapp_instances
  as restrictive for all to public
  using (not coalesce(is_personal, false) or id = any ((select public.wa_minhas_instancias_pessoais())::uuid[]))
  with check (not coalesce(is_personal, false) or id = any ((select public.wa_minhas_instancias_pessoais())::uuid[]));

drop policy if exists "Conversa pessoal so do dono" on public.crm_whatsapp_conversations;
create policy "Conversa pessoal so do dono" on public.crm_whatsapp_conversations
  as restrictive for all to public
  using (not pessoal or instance_id = any ((select public.wa_minhas_instancias_pessoais())::uuid[]))
  with check (not pessoal or instance_id = any ((select public.wa_minhas_instancias_pessoais())::uuid[]));

drop policy if exists "Mensagem de conversa pessoal so do dono" on public.crm_whatsapp_messages;
create policy "Mensagem de conversa pessoal so do dono" on public.crm_whatsapp_messages
  as restrictive for all to public
  using (conversation_id is null or conversation_id not in (select public.wa_conversas_pessoais_alheias()))
  with check (conversation_id is null or conversation_id not in (select public.wa_conversas_pessoais_alheias()));

notify pgrst, 'reload schema';

-- Instância pessoal: ninguém além do dono consegue apontar disparo, cadência, agente,
-- lembrete, regra de aviso, acesso ou reserva pra ela. Vale também pra rotina do servidor.

grant select on public.wa_instancias_pessoais to service_role;

create or replace function public.wa_bloqueia_uso_instancia_pessoal()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  col text := tg_argv[0];
  v text; v_old text; dono uuid; eh boolean;
begin
  v := to_jsonb(new) ->> col;
  if v is null or v = '' then return new; end if;
  if tg_op = 'UPDATE' then
    v_old := to_jsonb(old) ->> col;
    if v_old is not distinct from v then return new; end if;
  end if;
  select true, p.dono_staff_id into eh, dono
    from whatsapp_instances i
    left join wa_instancias_pessoais p on p.instance_name = i.instance_name
   where i.is_personal and (i.id::text = v or i.instance_name = v)
   limit 1;
  if coalesce(eh, false) and (dono is null or get_current_staff_id() is distinct from dono) then
    raise exception 'Instância pessoal: só o dono pode usar este número.' using errcode = '42501';
  end if;
  return new;
end $$;

do $$
declare r record;
begin
  for r in select * from (values
    ('whatsapp_campaigns','instance_id'), ('crm_scheduled_messages','instance_id'),
    ('crm_cadence_steps','whatsapp_instance_id'), ('crm_cadence_messages','whatsapp_instance_id'),
    ('crm_notification_rules','whatsapp_instance_id'), ('crm_meeting_reminders','instance_id'),
    ('crm_lead_followups','instance_id'), ('crm_ai_agent_channels','instance_id'),
    ('grupo_msg_agendada','instance_id'), ('lembrete_tarefas_grupo','instance_id'),
    ('hr_whatsapp_config','instance_id'), ('billing_agent_config','instance_id'),
    ('social_whatsapp_settings','whatsapp_instance_id'), ('whatsapp_saved_lists','instance_id'),
    ('ads_criativos','instancia_id'), ('onboarding_staff','default_whatsapp_instance_id'),
    ('whatsapp_instance_access','instance_id'), ('whatsapp_instances','failover_instance_id'),
    ('company_automation_settings','instance_name')
  ) x(tab, col) loop
    if exists (select 1 from information_schema.columns where table_schema='public' and table_name=r.tab and column_name=r.col) then
      execute format('drop trigger if exists wa_bloqueia_pessoal_%s on public.%I', r.col, r.tab);
      execute format('create trigger wa_bloqueia_pessoal_%s before insert or update of %I on public.%I for each row execute function public.wa_bloqueia_uso_instancia_pessoal(%L)', r.col, r.col, r.tab, r.col);
    end if;
  end loop;
end $$;
