-- Negativação padrão nas parcelas novas (29/12/2026).
-- asaas_negativacao_config: liga e desliga a rotina e guarda a partir de quando ela vale.
-- asaas_negativacao_auto: uma linha por parcela com o resultado (ativada, sem_dados, nao_permitida, erro, cancelada).
-- Quem grava é a função asaas-negativacoes (service_role). Nada disso é lido pelo navegador.
create table if not exists public.asaas_negativacao_config (
  id boolean primary key default true check (id),
  ativo boolean not null default false,
  desde timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create table if not exists public.asaas_negativacao_auto (
  invoice_id uuid primary key references public.company_invoices(id) on delete cascade,
  payment_id text,
  status text not null,
  dunning_id text,
  motivo text,
  origem text not null default 'rotina',
  tentativas integer not null default 1,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists asaas_negativacao_auto_status_idx on public.asaas_negativacao_auto (status);
alter table public.asaas_negativacao_config enable row level security;
alter table public.asaas_negativacao_auto enable row level security;
revoke all on public.asaas_negativacao_config, public.asaas_negativacao_auto from anon, authenticated;
grant select, insert, update on public.asaas_negativacao_config to service_role;
grant select, insert, update, delete on public.asaas_negativacao_auto to service_role;

-- Token da rotina agendada: fica no Vault e só a service_role lê.
create or replace function public.negativacao_segredo(p_nome text)
returns text
language sql
security definer
set search_path to ''
as $$
  select decrypted_secret from vault.decrypted_secrets
  where name = p_nome and p_nome like 'NEGATIVACAO\_%' limit 1
$$;
revoke all on function public.negativacao_segredo(text) from public, anon, authenticated;
grant execute on function public.negativacao_segredo(text) to service_role;
