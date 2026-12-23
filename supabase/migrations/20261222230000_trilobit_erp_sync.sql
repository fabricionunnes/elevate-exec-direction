-- ERP Trilobit -> indicadores do Nexus (22/12/2026). Função trilobit-erp-sync.
create table if not exists public.erp_sync_configs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.onboarding_companies(id) on delete cascade,
  label text not null,
  api_base text not null,
  empresa text not null,
  secret_user text not null,
  secret_pass text not null,
  kpi_vendas uuid not null,
  kpi_faturamento uuid not null,
  estagio_ganho text not null default 'Fechado Ganho',
  seller_overrides jsonb not null default '{}'::jsonb,
  start_date date not null,
  enabled boolean not null default true,
  token_cache text,
  ultima_assinatura text,
  last_run_at timestamptz,
  last_result jsonb,
  falhas_seguidas int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, empresa)
);
alter table public.erp_sync_configs enable row level security;
revoke all on public.erp_sync_configs from anon, authenticated;
grant select, insert, update, delete on public.erp_sync_configs to service_role;

insert into public.erp_sync_configs (company_id, label, api_base, empresa, secret_user, secret_pass, kpi_vendas, kpi_faturamento, start_date)
values ('084c1d6e-467e-4ae3-a8c1-6b73cf71641e', 'ERP Trilobit', 'https://trilobit.meu-login.com/erp/api/api.php', 'trilobit',
        'ERP_TRILOBIT_USER', 'ERP_TRILOBIT_PASS', 'c178caff-42fc-4d9d-8f10-227c789cf1aa', '852e3ec8-8236-426f-9741-af3ec71201c1', '2026-11-01')
on conflict (company_id, empresa) do nothing;

create or replace view public.company_kpi_integrations as
 select company_id, 'Datacrazy'::text as source from public.datacrazy_sync_configs where enabled
union all
 select company_id, 'Kommo'::text as source from public.kommo_sync_configs where enabled
union all
 select company_id, 'CRM T-Novas'::text as source from public.tnovas_sync_configs where enabled
union all
 select company_id, label as source from public.erp_sync_configs where enabled
union all
 select fixas.company_id, fixas.source
   from ( values ('6e94acf4-4888-4c1c-bacd-0861ced43a87'::uuid,'Agendor'::text), ('7bae5004-0493-4186-974d-aa2710a7cf78'::uuid,'WinDash'::text), ('8ec159d5-c560-4556-85e5-b69a04bc7f21'::uuid,'Bitrix24'::text), ('2f7c4597-1943-4ded-ad7c-0f0ac3a82ae9'::uuid,'UNV Sales'::text), ('c4194510-1090-47ac-bd09-be8fe04718ca'::uuid,'UNV Sales'::text)) fixas(company_id, source);
