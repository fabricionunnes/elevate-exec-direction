-- Agente de cobrança: marca de IA fora do ar (23/12/2026). Com a marca, a régua (billing-notifications)
-- volta a mandar as mensagens de atraso no lugar do agente. O próprio agente põe e tira a marca.
alter table public.billing_agent_config add column if not exists ia_fora_desde timestamptz;
