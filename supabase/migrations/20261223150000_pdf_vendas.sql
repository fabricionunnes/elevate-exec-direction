-- PDF de vendas no grupo (23/12/2026): a empresa manda no grupo de gestão o PDF de vendas do próprio
-- sistema; o Marcelo lê, alimenta os indicadores e agenda a análise e o ranking (resumo-diario-gestao).
create table if not exists public.pdf_vendas_configs (
  company_id uuid primary key references public.onboarding_companies(id) on delete cascade,
  enabled boolean not null default true,
  espera_min int not null default 30,
  kpis jsonb not null default '{}'::jsonb,          -- { vendas, itens, pecas, valor } -> id do indicador
  vendedores jsonb not null default '{}'::jsonb,    -- código do vendedor no sistema da empresa -> id do vendedor
  sufixo_unidade jsonb not null default '{}'::jsonb, -- sufixo do nome no PDF -> id da unidade
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.pdf_vendas_recebidos (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.onboarding_companies(id) on delete cascade,
  group_jid text,
  message_id text not null unique,
  arquivo text,
  remetente text,
  recebido_em timestamptz not null default now(),
  status text not null default 'ok',               -- ok | erro
  detalhe jsonb,
  primeiro_dia date,
  ultimo_dia date,
  dias int,
  total numeric,
  enviar_em timestamptz,
  enviado_em timestamptz,
  analise_enviada boolean not null default false,
  tentativas int not null default 0,
  envio_resultado jsonb
);
create index if not exists pdf_vendas_recebidos_fila on public.pdf_vendas_recebidos (enviar_em) where enviado_em is null and status = 'ok';
alter table public.pdf_vendas_configs enable row level security;
alter table public.pdf_vendas_recebidos enable row level security;
revoke all on public.pdf_vendas_configs, public.pdf_vendas_recebidos from anon, authenticated;
grant select, insert, update, delete on public.pdf_vendas_configs, public.pdf_vendas_recebidos to service_role;
