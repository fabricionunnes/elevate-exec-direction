-- O funil Mini-eventos manda o Lead pro Meta pela própria função mini-evento, como evento do SITE (com página,
-- IP, navegador e cookies do pixel), no mesmo código do Lead que a página dispara. O gatilho genérico mandava
-- "system_generated" sem navegador, que a campanha de conversão no site não conta (30/11/2026).
create or replace function public.trg_capi_lead()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if NEW.pipeline_id = 'e1e00000-0000-4000-8000-000000000001' then
    return NEW;
  end if;
  if exists (select 1 from crm_stages s where s.id = NEW.stage_id and s.final_type = 'lost') then
    return NEW;
  end if;
  if (NEW.fbclid is not null and NEW.fbclid <> '')
     or (NEW.utm_source ~* '(facebook|meta|instagram|\mfb\M|\mig\M)') then
    perform public.fire_capi(NEW.id, 'Lead', null);
  end if;
  return NEW;
end; $function$;
