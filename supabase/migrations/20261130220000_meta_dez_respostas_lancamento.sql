-- Meta de dezembro lançada a partir da resposta do cliente no grupo (30/11/2026).
-- Guarda o que foi lançado pra poder atualizar só a própria meta e desfazer fácil:
-- delete from kpi_monthly_targets where id in (select meta_target_id from meta_dez_respostas where meta_target_id is not null);
alter table public.meta_dez_respostas
  add column if not exists company_id uuid,
  add column if not exists kpi_id uuid,
  add column if not exists meta_lancada numeric,
  add column if not exists meta_target_id uuid,
  add column if not exists lancado_em timestamptz;
