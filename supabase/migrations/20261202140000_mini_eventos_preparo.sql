-- Formulário de preparo do mini-evento (02/12/2026): quem pagou responde na véspera e o Fabrício monta o conteúdo do dia.
alter table public.miniev_turmas add column if not exists grupo_jid text;

create table if not exists public.miniev_preparo (
  id uuid primary key default gen_random_uuid(),
  turma_id uuid not null references public.miniev_turmas(id) on delete cascade,
  inscricao_id uuid references public.miniev_inscricoes(id) on delete set null,   -- nulo = respondeu com telefone que não é o da compra
  lead_id uuid,
  nome text not null, telefone text, chave text not null,                          -- chave = DDD + 8 últimos dígitos
  respostas jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (turma_id, chave)
);
alter table public.miniev_preparo enable row level security;
revoke all on public.miniev_preparo from anon, authenticated;
grant all on public.miniev_preparo to service_role;
grant select on public.miniev_preparo to authenticated;
drop policy if exists miniev_preparo_staff on public.miniev_preparo;
create policy miniev_preparo_staff on public.miniev_preparo for select to authenticated using ((select public.is_master()));

update public.miniev_turmas set grupo_jid = '120363412050314221@g.us' where slug = 'bh-10dez';
