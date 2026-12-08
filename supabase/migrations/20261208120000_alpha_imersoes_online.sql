-- Mastermind Alpha reestruturado (08/12/2026): 3 imersões presenciais de 2 dias (mar, jun, nov)
-- e 2 encontros online por mês (1 nos meses de imersão). Conta quantos online o membro fez no mês.
alter table public.alpha_encontros
  add column if not exists onlines_presente smallint check (onlines_presente between 0 and 2);
