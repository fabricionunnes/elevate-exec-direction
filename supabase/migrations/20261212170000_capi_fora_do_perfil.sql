-- 12/12/2026: manda "ForaDoPerfil" pro Meta quando o card vai pra etapa "Fora do ICP" ou
-- "Fora do perfil" de qualquer funil (Fabrício: "Sim, monta"). É evento próprio, que nenhuma
-- campanha otimiza: serve pra montar o público de exclusão. Perdido comum NÃO manda nada, porque
-- mistura lead bom que só não comprou agora.
-- A etapa é reconhecida pelo nome, então funil novo que nascer com essa etapa já entra.
-- Um envio por lead: se já tem ForaDoPerfil aceito (200) no meta_capi_log, não repete.
create or replace function public.trg_capi_fora_do_perfil()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if NEW.stage_id is not distinct from OLD.stage_id then return NEW; end if;
  if not exists (
    select 1 from public.crm_stages s
    where s.id = NEW.stage_id and lower(btrim(s.name)) in ('fora do icp', 'fora do perfil')
  ) then
    return NEW;
  end if;
  if exists (select 1 from public.meta_capi_log l where l.lead_id = NEW.id and l.event_name = 'ForaDoPerfil' and l.status_code = 200) then
    return NEW;
  end if;
  perform public.fire_capi(NEW.id, 'ForaDoPerfil', null);
  return NEW;
exception when others then
  -- evento pro Meta nunca pode travar a mudança de etapa do card
  raise warning 'trg_capi_fora_do_perfil: %', sqlerrm;
  return NEW;
end;
$function$;

drop trigger if exists capi_fora_do_perfil on public.crm_leads;
create trigger capi_fora_do_perfil
  after update of stage_id on public.crm_leads
  for each row execute function public.trg_capi_fora_do_perfil();
