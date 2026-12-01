-- Caso Rafael Lousa (01/12/2026): o disparo de reengajamento (marketing) foi pra 4 clientes ativos
-- e o agente marcou diagnóstico com um deles. Regra do Fabrício: cliente ativo nunca recebe
-- disparo de marketing. Template de utilidade (cobrança, aviso) continua liberado.

-- Chave do telefone: DDD + últimos 8 dígitos (tira o 55 e o 9 extra).
create or replace function public.chave_tel_br(p text)
returns text language sql immutable as $$
  select case when length(d) >= 10 then left(d, 2) || right(d, 8) end
  from (select case when length(x) >= 12 and left(x, 2) = '55' then substr(x, 3) else x end d
        from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') x) a) b
$$;

-- Cliente ativo: empresa do Nexus (fora simulador) ativa ou com projeto em andamento,
-- pelo telefone da empresa ou do dono. Mesma regra do agente (perfilPorTelefone).
create or replace function public.telefone_eh_cliente_ativo(p text)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from onboarding_companies c
     where coalesce(c.is_simulator, false) = false
       and public.chave_tel_br(p) is not null
       and public.chave_tel_br(p) in (public.chave_tel_br(c.phone), public.chave_tel_br(c.owner_phone))
       and (c.status = 'active' or exists (
             select 1 from onboarding_projects pr where pr.onboarding_company_id = c.id
                and pr.status in ('active', 'notice_period', 'cancellation_signaled', 'pending')))
  )
$$;

create or replace function public.wocr_sem_cliente_ativo()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare _cat text; _tel text;
begin
  if NEW.status is distinct from 'pending' then return NEW; end if;
  begin
    select upper(coalesce(template_category, 'MARKETING')) into _cat
      from whatsapp_official_campaigns where id = NEW.campaign_id;
    if coalesce(_cat, 'MARKETING') <> 'MARKETING' then return NEW; end if;
    _tel := NEW.phone;
    if public.telefone_eh_cliente_ativo(_tel)
       or (NEW.lead_id is not null and public.telefone_eh_cliente_ativo((select phone from crm_leads where id = NEW.lead_id))) then
      NEW.status := 'skipped';
      NEW.error_text := 'Cliente ativo da UNV: não recebe disparo de marketing';
    end if;
  exception when others then
    raise warning 'trava cliente ativo falhou: %', sqlerrm;
  end;
  return NEW;
end $$;

drop trigger if exists wocr_sem_cliente_ativo on public.whatsapp_official_campaign_recipients;
create trigger wocr_sem_cliente_ativo
  before insert or update of status on public.whatsapp_official_campaign_recipients
  for each row execute function public.wocr_sem_cliente_ativo();
