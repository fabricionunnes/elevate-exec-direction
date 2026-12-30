-- Linhas que o painel de Negativados deve esconder (botão Ignorar, 30/12/2026).
-- chave: "p:<id da parcela>" ou "n:<id da negativação no Asaas>". Só a função asaas-negativacoes lê e grava.
create table if not exists public.asaas_negativacao_ignorados (
  chave text primary key,
  ignorado_por text,
  criado_em timestamptz not null default now()
);
alter table public.asaas_negativacao_ignorados enable row level security;
revoke all on public.asaas_negativacao_ignorados from anon, authenticated;
grant all on public.asaas_negativacao_ignorados to service_role;
