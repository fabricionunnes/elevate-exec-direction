-- Briefing diário do funil de mini-eventos: o que deu certo, o que deu errado e o que fazer, um registro por turma e dia.
create table if not exists public.miniev_briefing (
  id uuid primary key default gen_random_uuid(),
  turma_id uuid not null references public.miniev_turmas(id) on delete cascade,
  data date not null,
  fase text,
  resumo text,
  numeros jsonb not null default '{}'::jsonb,
  deu_certo text[] not null default '{}',
  deu_errado text[] not null default '{}',
  decisoes text[] not null default '{}',
  licoes_funil text[] not null default '{}',
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (turma_id, data)
);
alter table public.miniev_briefing enable row level security;
drop policy if exists miniev_briefing_master on public.miniev_briefing;
create policy miniev_briefing_master on public.miniev_briefing for select to authenticated using ((select is_master()));
revoke all on public.miniev_briefing from anon, authenticated;
grant select on public.miniev_briefing to authenticated;
grant all on public.miniev_briefing to service_role;
