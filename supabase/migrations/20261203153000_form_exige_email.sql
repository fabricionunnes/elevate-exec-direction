-- Formulário do funil que só aceita lead com e-mail válido e telefone com DDD (Live, 03/12/2026)
alter table public.crm_pipeline_forms add column if not exists exige_email boolean not null default false;
