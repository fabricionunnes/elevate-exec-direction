-- Painel da NFS-e (Fabrício, 17/12/2026): "imposto a pagar" = notas emitidas no mês × alíquota informada.
-- Coluna separada de percentual_trib_sn, que vai dentro do XML da nota (pTotTribSN): mexer nela mudaria a nota emitida.
alter table public.nfse_emitter_config
  add column if not exists aliquota_imposto_estimada numeric(6,3)
  check (aliquota_imposto_estimada is null or (aliquota_imposto_estimada >= 0 and aliquota_imposto_estimada <= 40));
comment on column public.nfse_emitter_config.aliquota_imposto_estimada is
  'Alíquota efetiva (%) usada só pra estimar o imposto no painel da NFS-e. Não entra no XML da nota.';
