-- Conferência de notas do mês (Fabrício, 17/12/2026): "quero um menu onde eu possa filtrar todos os
-- recebimentos do mês pra ver quais tem NF emitida e quais não tem poder emitir, e também todos os
-- pagamentos pra anexar a NF".
-- 1) nota emitida pode apontar pra um recebimento avulso (financial_receivables), além da parcela do cliente;
-- 2) conta a pagar guarda a NF do fornecedor (separada do boleto) e a marca de "não precisa de NF".

alter table public.nfse_records
  add column if not exists receivable_id uuid references public.financial_receivables(id) on delete set null;
create index if not exists nfse_records_receivable_idx on public.nfse_records (receivable_id) where receivable_id is not null;

alter table public.financial_payables
  add column if not exists nf_path text,
  add column if not exists nf_name text,
  add column if not exists nf_dispensada boolean not null default false;
