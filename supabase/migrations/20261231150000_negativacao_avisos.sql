-- Aviso ao cliente de que a negativação passou a valer no Serasa (31/12/2026).
-- Pedido do Fabrício: dois avisos na negativação, um de que vai ser negativado (já existe: regra "Véspera da
-- negativação" na régua) e um de que foi negativado, automático no dia em que efetivar, dizendo o CPF ou CNPJ.
-- O Asaas não informa esse dia: a rotina anota quando a negativação entrou em "Em negativação" e calcula o dia
-- em que passa a valer (5 dias da carta + prazo do estado + 1). Só a função asaas-negativacoes lê e grava.
alter table public.asaas_negativacao_config
  add column if not exists aviso_efetivada_ativo boolean not null default true,
  add column if not exists aviso_efetivada_texto text,
  add column if not exists aviso_efetivada_instancia text,
  add column if not exists aviso_efetivada_desde timestamptz;

create table if not exists public.asaas_negativacao_avisos (
  dunning_id text primary key,            -- id da negativação no Asaas
  payment_id text,
  invoice_id uuid,
  company_id uuid,
  documento text,                          -- CPF ou CNPJ negativado, só números
  uf text,
  em_negativacao_em date,                  -- dia em que a rotina viu "Em negativação" (nulo: já estava antes)
  efetiva_em date,                         -- dia calculado em que passa a valer no Serasa
  status text not null default 'aguardando'
    check (status in ('aguardando', 'enviado', 'falhou', 'sem_telefone', 'anterior', 'encerrada', 'desligado')),
  origem text,
  telefone text,
  mensagem text,
  motivo text,
  tentativas integer not null default 0,
  enviado_em timestamptz,
  alertado_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists asaas_negativacao_avisos_status_idx on public.asaas_negativacao_avisos (status);
alter table public.asaas_negativacao_avisos enable row level security;
revoke all on public.asaas_negativacao_avisos from anon, authenticated;
grant all on public.asaas_negativacao_avisos to service_role;
