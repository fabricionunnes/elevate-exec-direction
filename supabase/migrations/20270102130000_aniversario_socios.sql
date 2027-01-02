-- Aniversário de sócios (pedido do Fabrício, 02/01/2027)
-- 1. CRM, aba Dados Contratuais: data de nascimento do representante legal (crm_leads).
-- 2. Empresa, aba Sócios: vários sócios por empresa, cada um com nome e data de nascimento.
-- 3. Aviso pro Fabrício 7 dias antes e no dia do aniversário, todo dia às 8h (Brasília).

-- 1. CRM
alter table public.crm_leads add column if not exists legal_representative_birth_date date;

-- 2. Sócios da empresa
create table if not exists public.empresa_socios (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.onboarding_companies(id) on delete cascade,
  tenant_id uuid,
  nome text not null check (length(btrim(nome)) > 0),
  data_nascimento date,
  origem_lead_id uuid references public.crm_leads(id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists empresa_socios_company_idx on public.empresa_socios (company_id);
create index if not exists empresa_socios_lead_idx on public.empresa_socios (origem_lead_id) where origem_lead_id is not null;

-- o tenant vem sempre da empresa, nunca de quem grava
create or replace function public.empresa_socios_preenche()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select c.tenant_id into new.tenant_id from onboarding_companies c where c.id = new.company_id;
  new.nome := btrim(new.nome);
  new.atualizado_em := now();
  return new;
end $$;
drop trigger if exists empresa_socios_preenche on public.empresa_socios;
create trigger empresa_socios_preenche before insert or update on public.empresa_socios
  for each row execute function public.empresa_socios_preenche();

alter table public.empresa_socios enable row level security;
revoke all on public.empresa_socios from anon;
grant select, insert, update, delete on public.empresa_socios to authenticated;
drop policy if exists empresa_socios_staff on public.empresa_socios;
-- só equipe ativa do mesmo tenant da empresa; cliente e link público não veem
create policy empresa_socios_staff on public.empresa_socios for all to authenticated
  using (exists (select 1 from onboarding_staff s
                  where s.user_id = auth.uid() and s.is_active
                    and s.tenant_id is not distinct from empresa_socios.tenant_id))
  with check (exists (select 1 from onboarding_staff s
                  where s.user_id = auth.uid() and s.is_active
                    and s.tenant_id is not distinct from empresa_socios.tenant_id));

-- sócio que já estava na empresa (campo "dono") entra na lista, sem data, pra completar
insert into public.empresa_socios (company_id, nome)
select c.id, btrim(c.owner_name)
  from public.onboarding_companies c
 where c.tenant_id is null
   and length(btrim(coalesce(c.owner_name, ''))) > 0
   and not exists (select 1 from public.empresa_socios s where s.company_id = c.id);

-- data segura: texto AAAA-MM-DD válido vira data, o resto vira nulo
create or replace function public.data_segura(p text)
returns date language plpgsql immutable as $$
begin
  if p is null or p !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if;
  return p::date;
exception when others then return null;
end $$;

-- representante legal do lead vira sócio da empresa quando o negócio fecha
create or replace function public.socio_do_lead_para_empresa(p_lead uuid, p_company uuid)
returns void language plpgsql security invoker set search_path = public as $$
declare v_nome text; v_data date;
begin
  select nullif(btrim(l.legal_representative_name), ''), l.legal_representative_birth_date
    into v_nome, v_data from crm_leads l where l.id = p_lead;
  if v_nome is null or p_company is null then return; end if;
  update empresa_socios s
     set data_nascimento = coalesce(v_data, s.data_nascimento),
         origem_lead_id = coalesce(s.origem_lead_id, p_lead)
   where s.company_id = p_company and lower(s.nome) = lower(v_nome);
  if not found then
    insert into empresa_socios (company_id, nome, data_nascimento, origem_lead_id)
    values (p_company, v_nome, v_data, p_lead);
  end if;
end $$;
revoke all on function public.socio_do_lead_para_empresa(uuid, uuid) from public, anon;
grant execute on function public.socio_do_lead_para_empresa(uuid, uuid) to authenticated;

-- link público dos dados contratuais: passa a ler e gravar a data de nascimento
create or replace function public.contract_form_get(p_token text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', l.id, 'name', l.name, 'company', l.company, 'trade_name', l.trade_name,
    'document', l.document, 'email', l.email, 'phone', l.phone, 'legal_representative_name', l.legal_representative_name,
    'legal_representative_birth_date', l.legal_representative_birth_date,
    'cpf', l.cpf, 'rg', l.rg, 'marital_status', l.marital_status, 'address', l.address, 'address_number', l.address_number,
    'address_complement', l.address_complement, 'address_neighborhood', l.address_neighborhood,
    'city', l.city, 'state', l.state, 'zipcode', l.zipcode)
  from crm_leads l
  where length(coalesce(p_token,'')) >= 12 and l.contract_form_token = p_token
  limit 1;
$$;

create or replace function public.contract_form_save(p_token text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_lead uuid; v_company uuid; v_addr text;
  d jsonb := coalesce(p_data, '{}'::jsonb);
begin
  if length(coalesce(p_token,'')) < 12 or length(d::text) > 20000 then return jsonb_build_object('ok', false); end if;
  update crm_leads l set
    company = nullif(d->>'company',''), trade_name = nullif(d->>'trade_name',''), document = nullif(d->>'document',''),
    email = nullif(d->>'email',''), phone = nullif(d->>'phone',''),
    legal_representative_name = nullif(d->>'legal_representative_name',''), cpf = nullif(d->>'cpf',''), rg = nullif(d->>'rg',''),
    -- página antiga em cache não manda a data: aí a data que já existe fica
    legal_representative_birth_date = case when d ? 'legal_representative_birth_date'
      then data_segura(d->>'legal_representative_birth_date') else l.legal_representative_birth_date end,
    marital_status = nullif(d->>'marital_status',''), address = nullif(d->>'address',''),
    address_number = nullif(d->>'address_number',''), address_complement = nullif(d->>'address_complement',''),
    address_neighborhood = nullif(d->>'address_neighborhood',''), city = nullif(d->>'city',''),
    state = nullif(d->>'state',''), zipcode = nullif(d->>'zipcode','')
  where l.contract_form_token = p_token
  returning l.id into v_lead;
  if v_lead is null then return jsonb_build_object('ok', false); end if;

  -- espelha na aba Empresa do lead (campos personalizados)
  insert into crm_custom_field_values (lead_id, field_id, value)
  select v_lead, m.field_id, btrim(m.val)
  from (values
    ('7b67f652-0241-4ce4-a0a1-55f662156798'::uuid, d->>'company'),
    ('b3466b71-9393-421f-9de6-5f3e78a64d75'::uuid, d->>'document'),
    ('2625e412-c60b-44b2-9b95-9ffb4206ba3b'::uuid, d->>'phone'),
    ('80a12445-cd5e-41ad-a3ec-41990b2dd2ff'::uuid, d->>'email'),
    ('dd91421b-6808-421b-b7b4-da7e81d87702'::uuid, d->>'city'),
    ('e26503ad-13b4-41fd-9e7b-bc5b8efee7af'::uuid, d->>'state'),
    ('244d8391-d3ca-4b59-b343-68809511076a'::uuid, d->>'zipcode')
  ) m(field_id, val)
  where btrim(coalesce(m.val,'')) <> '' and exists (select 1 from crm_custom_fields f where f.id = m.field_id)
  on conflict (lead_id, field_id) do update set value = excluded.value;

  -- espelha na empresa vinculada ao lead, se já existir projeto
  select p.onboarding_company_id into v_company from onboarding_projects p
  where p.crm_lead_id = v_lead and p.onboarding_company_id is not null limit 1;
  if v_company is not null then
    v_addr := nullif(concat_ws(', ', nullif(d->>'address',''), nullif(d->>'address_number',''), nullif(d->>'address_complement','')), '');
    update onboarding_companies c set
      cnpj = nullif(d->>'document',''), name = coalesce(nullif(d->>'company',''), c.name), address = v_addr,
      address_number = nullif(d->>'address_number',''), address_complement = nullif(d->>'address_complement',''),
      address_neighborhood = nullif(d->>'address_neighborhood',''), address_zipcode = nullif(d->>'zipcode',''),
      address_city = nullif(d->>'city',''), address_state = nullif(d->>'state',''),
      phone = nullif(d->>'phone',''), email = nullif(d->>'email',''),
      owner_name = nullif(d->>'legal_representative_name',''), owner_cpf = nullif(d->>'cpf',''),
      owner_rg = nullif(d->>'rg',''), owner_marital_status = nullif(d->>'marital_status','')
    where c.id = v_company;
    perform socio_do_lead_para_empresa(v_lead, v_company);
  end if;
  return jsonb_build_object('ok', true, 'lead_id', v_lead);
end $$;

-- 3. Aviso de aniversário
insert into public.notification_types (key, audience, category, label, description, default_inapp, default_push, mandatory, sort)
values ('aniversario_socio', 'staff', 'Clientes', 'Aniversário de sócio de cliente',
        '1 semana antes e no dia do aniversário', true, true, false, 90)
on conflict (key) do nothing;

-- aniversário de uma data num ano (29/02 vira 28/02 quando o ano não é bissexto)
create or replace function public.aniversario_no_ano(p_nasc date, p_ano int)
returns date language sql immutable as $$
  select make_date(p_ano, extract(month from p_nasc)::int,
    least(extract(day from p_nasc)::int,
          extract(day from (make_date(p_ano, extract(month from p_nasc)::int, 1) + interval '1 month - 1 day'))::int));
$$;

create or replace function public.notificar_aniversarios_socios(
  p_hoje date default (now() at time zone 'America/Sao_Paulo')::date)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_staff constant uuid := 'b1a918b1-8776-4962-898e-5d97c7cc80c1'; -- Fabrício
  v_total int := 0; r record; v_titulo text; v_msg text; v_idade int;
begin
  for r in
    with pessoas as (
      -- sócios das empresas-cliente ativas da UNV
      select s.id as ref_id, 'empresa_socio'::text as ref_type, s.nome, s.data_nascimento as nasc,
             c.name as empresa, '/onboarding-tasks/companies/' || c.id || '?tab=socios' as url
        from empresa_socios s
        join onboarding_companies c on c.id = s.company_id
       where s.data_nascimento is not null and c.tenant_id is null
         and c.status = 'active' and not coalesce(c.oculta, false)
      union all
      -- representante legal de lead do CRM da UNV que ainda não virou sócio de empresa
      select l.id, 'crm_lead', btrim(l.legal_representative_name), l.legal_representative_birth_date,
             coalesce(nullif(l.trade_name, ''), nullif(l.company, ''), l.name), '/crm/leads/' || l.id
        from crm_leads l
        left join crm_stages st on st.id = l.stage_id
       where l.legal_representative_birth_date is not null
         and length(btrim(coalesce(l.legal_representative_name, ''))) > 0
         and l.tenant_id is null
         and coalesce(st.final_type, '') <> 'lost'
         and not exists (select 1 from empresa_socios s where s.origem_lead_id = l.id)
         and not exists (select 1 from onboarding_projects p
                           join empresa_socios s on s.company_id = p.onboarding_company_id
                          where p.crm_lead_id = l.id
                            and lower(s.nome) = lower(btrim(l.legal_representative_name)))
    ), proximos as (
      select p.*,
             case when aniversario_no_ano(p.nasc, extract(year from p_hoje)::int) >= p_hoje
                  then aniversario_no_ano(p.nasc, extract(year from p_hoje)::int)
                  else aniversario_no_ano(p.nasc, extract(year from p_hoje)::int + 1) end as prox
        from pessoas p
    )
    select * from proximos where prox in (p_hoje, p_hoje + 7)
  loop
    v_idade := case when extract(year from r.nasc) > 1900
                    then extract(year from r.prox)::int - extract(year from r.nasc)::int end;
    if r.prox = p_hoje then
      v_titulo := 'Aniversário hoje: ' || r.nome;
      v_msg := r.nome || coalesce(' (' || r.empresa || ')', '') || ' faz aniversário hoje'
               || coalesce(', ' || v_idade || ' anos', '') || '.';
    else
      v_titulo := 'Aniversário em 1 semana: ' || r.nome;
      v_msg := r.nome || coalesce(' (' || r.empresa || ')', '') || ' faz aniversário em '
               || to_char(r.prox, 'DD/MM') || coalesce(', ' || v_idade || ' anos', '') || '.';
    end if;

    -- uma vez por pessoa, por aviso, por dia
    if not exists (select 1 from onboarding_notifications n
                    where n.staff_id = v_staff and n.type = 'aniversario_socio'
                      and n.reference_id = r.ref_id and n.title = v_titulo
                      and n.created_at > now() - interval '20 hours') then
      insert into onboarding_notifications (staff_id, type, title, message, reference_id, reference_type, action_url, category, priority)
      values (v_staff, 'aniversario_socio', v_titulo, v_msg, r.ref_id, r.ref_type, r.url, 'Clientes',
              case when r.prox = p_hoje then 'high' else 'normal' end);
      v_total := v_total + 1;
    end if;
  end loop;
  return v_total;
end $$;
revoke all on function public.notificar_aniversarios_socios(date) from public, anon, authenticated;

-- todo dia às 8h de Brasília (11h UTC)
select cron.unschedule(jobid) from cron.job where jobname = 'aniversario-socios';
select cron.schedule('aniversario-socios', '0 11 * * *', 'select public.notificar_aniversarios_socios();');
