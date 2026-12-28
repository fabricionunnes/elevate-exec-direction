-- Cobranças de aluguel da Alude -> contas a pagar (28/12/2026).
-- A função alude-contas-pagar lê as mensagens de cobrança que chegam por WhatsApp, segue o link
-- "Pagar agora" e mantém o lançamento do contas a pagar com o valor do dia (multa e juros inclusos).
-- As regras (de qual conversa ler, qual contrato, qual lançamento) ficam só no banco.

create table if not exists public.alude_regras (
  id uuid primary key default gen_random_uuid(),
  ativo boolean not null default true,
  nome text not null,
  instance_name text not null,
  remote_jid text not null,
  contract_id text not null unique,
  supplier_name text not null,
  descricao_busca text not null,
  descricao_nova text not null,
  category_id uuid,
  cost_center_id uuid,
  cost_type text,
  vigente_desde date not null,
  created_at timestamptz not null default now()
);

create table if not exists public.alude_cobrancas (
  billing_id text primary key,
  contract_id text not null,
  regra_id uuid not null references public.alude_regras(id) on delete cascade,
  mensagem_em timestamptz,
  reference_month date,
  due_date date,
  status text,
  valor_original numeric,
  valor_atual numeric,
  valor_pago numeric,
  pago_em timestamptz,
  final boolean not null default false,
  payable_id uuid references public.financial_payables(id) on delete set null,
  consultado_em timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists alude_cobrancas_regra_idx on public.alude_cobrancas (regra_id, reference_month);

alter table public.alude_regras enable row level security;
alter table public.alude_cobrancas enable row level security;

revoke all on public.alude_regras, public.alude_cobrancas from anon, authenticated;
grant all on public.alude_regras, public.alude_cobrancas to service_role;

-- Token da rotina agendada: fica no Vault e só a service_role lê.
create or replace function public.alude_segredo(p_nome text)
returns text
language sql
security definer
set search_path to ''
as $$
  select decrypted_secret from vault.decrypted_secrets
  where name = p_nome and p_nome like 'ALUDE\_%' limit 1
$$;

revoke all on function public.alude_segredo(text) from public, anon, authenticated;
grant execute on function public.alude_segredo(text) to service_role;
