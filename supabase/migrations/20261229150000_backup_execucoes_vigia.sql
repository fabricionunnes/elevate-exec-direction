-- Registro das execuções do backup diário do Nexus e do vigia que confere se ele rodou.
-- Quem grava é a função backup-alerta (service_role). Ninguém lê pelo navegador.
create table if not exists public.backup_execucoes (
  id bigint generated always as identity primary key,
  criado_em timestamptz not null default now(),
  ok boolean not null,
  origem text not null default 'backup',
  arquivo text,
  tamanho_mb numeric,
  etapa text,
  motivo text,
  run_url text,
  avisado boolean not null default false,
  avisado_por text
);
create index if not exists backup_execucoes_criado_em_idx on public.backup_execucoes (criado_em desc);
alter table public.backup_execucoes enable row level security;
revoke all on public.backup_execucoes from anon, authenticated;
grant select, insert on public.backup_execucoes to service_role;

-- Token da rotina do vigia: fica no Vault e só a service_role lê.
create or replace function public.backup_segredo(p_nome text)
returns text
language sql
security definer
set search_path to ''
as $$
  select decrypted_secret from vault.decrypted_secrets
  where name = p_nome and p_nome like 'BACKUP\_%' limit 1
$$;
revoke all on function public.backup_segredo(text) from public, anon, authenticated;
grant execute on function public.backup_segredo(text) to service_role;
