-- Lembrete de reunião: 1 registro por regra por HORÁRIO (PR 663), não por reunião.
-- A trava UNIQUE antiga recusava o registro da reunião remarcada e o lembrete saía a cada 5 min (Edeval, 09/12/2026).
alter table public.crm_meeting_reminder_runs drop constraint if exists crm_meeting_reminder_runs_reminder_id_activity_id_key;
create index if not exists crm_meeting_reminder_runs_regra_reuniao_idx on public.crm_meeting_reminder_runs (reminder_id, activity_id, created_at);
