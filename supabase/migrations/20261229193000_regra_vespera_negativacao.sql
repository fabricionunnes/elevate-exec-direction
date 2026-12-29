-- Regra da véspera da negativação (29/12/2026): sai só para parcela com negativação ativa no Asaas
-- e continua valendo quando o agente de cobrança com IA está ligado.
alter table public.billing_notification_rules add column if not exists somente_negativacao boolean not null default false;
comment on column public.billing_notification_rules.somente_negativacao is 'Regra da véspera da negativação: só sai para parcela com negativação ativa no Asaas e não é substituída pelo agente de cobrança.';
