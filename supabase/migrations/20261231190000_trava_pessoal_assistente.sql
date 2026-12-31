-- Instância pessoal: liberação estreita pra assistente do dono mandar mensagem agendada em grupo.
-- Fabrício, 31/12/2026: "Você consegue tirar essa trava só para você mandar?"
-- Passa SÓ quando tudo isto vale ao mesmo tempo:
--   - tabela grupo_msg_agendada, e só INSERT;
--   - acesso direto ao banco como postgres (session_user), sem usuário logado (auth.uid() nulo);
--   - a transação marcou, antes do insert: select set_config('unv.assistente_do_dono', '<id do dono>', true);
--     com o id de staff do dono daquela instância.
-- Equipe e usuários do sistema (PostgREST/authenticated), robôs, campanhas e cadências seguem bloqueados,
-- e as outras 18 tabelas com a trava não mudam.
create or replace function public.wa_bloqueia_uso_instancia_pessoal()
 returns trigger language plpgsql security definer set search_path = public
as $function$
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
    if tg_table_name = 'grupo_msg_agendada' and tg_op = 'INSERT' and dono is not null
       and session_user = 'postgres' and auth.uid() is null
       and coalesce(current_setting('unv.assistente_do_dono', true), '') = dono::text then
      return new;
    end if;
    raise exception 'Instância pessoal: só o dono pode usar este número.' using errcode = '42501';
  end if;
  return new;
end $function$;
