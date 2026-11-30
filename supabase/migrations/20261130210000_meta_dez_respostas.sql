-- Aviso ao Fabrício quando um cliente responde a mensagem da meta de dezembro nos grupos de gestão (30/11/2026).
-- Estado por grupo: até onde as mensagens já foram lidas e o que foi avisado. Função meta-dezembro-respostas.
create table if not exists public.meta_dez_respostas (
  grupo_jid text primary key,
  empresa text,
  ultimo_ts timestamptz,
  avisado_em timestamptz,
  ultima_analise jsonb,
  atualizado_em timestamptz not null default now()
);
alter table public.meta_dez_respostas enable row level security;
revoke all on public.meta_dez_respostas from anon, authenticated;
grant all on public.meta_dez_respostas to service_role;
