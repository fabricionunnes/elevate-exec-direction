-- Leitura dos relatórios diários dos vendedores nos grupos de WhatsApp (01/12/2026).
-- Usado pela função grupo-relatorio-vendas. Aplicado no projeto em 01/12/2026.
create table if not exists public.grupo_relatorio_estado (
  group_jid text primary key,
  company_id uuid,
  ultimo_ts timestamptz,
  atualizado_em timestamptz default now()
);
create table if not exists public.grupo_relatorio_log (
  id uuid primary key default gen_random_uuid(),
  group_jid text,
  company_id uuid,
  message_id text,
  vendedor text,
  data_ref date,
  lancados jsonb,
  ignorado text,
  criado_em timestamptz default now()
);
create unique index if not exists grupo_relatorio_log_msg on public.grupo_relatorio_log (message_id);
alter table public.grupo_relatorio_estado enable row level security;
alter table public.grupo_relatorio_log enable row level security;
-- o projeto não dá permissão automática em tabela nova pro service_role
grant select, insert, update, delete on public.grupo_relatorio_log to service_role;
grant select, insert, update, delete on public.grupo_relatorio_estado to service_role;
