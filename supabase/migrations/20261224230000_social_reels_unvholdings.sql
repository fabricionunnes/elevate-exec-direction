-- Reels agendados no Instagram da UNV Holdings (@unvholdings): teste de 100 Reels em 30/12/2026.
-- Fabrício, 24/12/2026: "Pode preparar". Só preparação: nada posta, o agendador nasce DESLIGADO.
--
-- 1. Projeto interno "UNV Social (@unvholdings)" da UNV Holdings, status 'interno' (igual ao do Cockpit),
--    só para ter um quadro. O gatilho create_social_board_on_project cria o quadro e as etapas.
--    As 16 tarefas globais que o gatilho seed_global_project_tasks semeia são apagadas aqui mesmo.
-- 2. Travas contra post em dobro (valem para todos os quadros do UNV Social):
--    - social_card_reservar: só uma rodada pega cada cartão (trava de 10 min, maior que o limite da função).
--    - ig_publish_sent_at: marcado logo antes do media_publish. Se a resposta da Meta não voltar, o cartão
--      NÃO é tentado de novo sozinho: fica com erro pedindo conferência no Instagram.
-- 3. Pausa por quadro (auto_publish_paused): para tudo na hora, sem apagar nada.
--    Parada automática: 2 Reels seguidos com falha pausam o quadro (falhas_seguidas; zera a cada post certo).
-- 4. Cron social-scheduled-publish a cada minuto, criado desligado.

alter table public.social_content_boards add column if not exists auto_publish_paused boolean not null default false;
alter table public.social_content_boards add column if not exists falhas_seguidas int not null default 0;
alter table public.social_content_cards add column if not exists ig_publish_sent_at timestamptz;
alter table public.social_content_cards add column if not exists publish_lock_at timestamptz;

create or replace function public.social_card_reservar(p_card uuid)
returns boolean language sql security definer set search_path to 'public'
as $$
  with r as (
    update public.social_content_cards
       set publish_lock_at = now(), publish_attempts = coalesce(publish_attempts, 0) + 1, last_publish_attempt_at = now()
     where id = p_card and published_at is null and instagram_post_id is null and ig_publish_sent_at is null
       and coalesce(publish_attempts, 0) < 3
       and (publish_lock_at is null or publish_lock_at < now() - interval '10 minutes')
    returning 1)
  select exists (select 1 from r);
$$;
revoke all on function public.social_card_reservar(uuid) from public, anon, authenticated;
grant execute on function public.social_card_reservar(uuid) to service_role;

do $$
declare
  v_co uuid := '0cae8ce3-50a6-4fd0-9f61-96e6697723e9'; -- UNV Holdings
  v_p uuid;
begin
  select id into v_p from public.onboarding_projects
   where onboarding_company_id = v_co and product_id = 'social' and product_name = 'UNV Social (@unvholdings)';
  if v_p is null then
    insert into public.onboarding_projects (onboarding_company_id, product_id, product_name, status)
    values (v_co, 'social', 'UNV Social (@unvholdings)', 'interno')
    returning id into v_p;
    delete from public.onboarding_tasks where project_id = v_p;
  end if;
  -- quadro da UNV: 1 aprovação basta (os cartões entram direto em "Agendado", travados)
  update public.social_content_boards set name = 'Reels @unvholdings', required_approvals = 1 where project_id = v_p;
end;
$$;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'social-scheduled-publish') then
    perform cron.unschedule('social-scheduled-publish');
  end if;
  perform cron.schedule('social-scheduled-publish', '* * * * *',
    $c$select net.http_post(url := 'https://xrncvhzxjmddqluxoosu.supabase.co/functions/v1/social-scheduled-publish', headers := '{"Content-Type":"application/json","Authorization":"Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhybmN2aHp4am1kZHFsdXhvb3N1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzg4NjY3NjQsImV4cCI6MjA5NDQ0Mjc2NH0.9j-4JHscbdL4gcf0wbgcSBkxjuxg6TKjocAD2FJVHFk"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 300000);$c$);
  perform cron.alter_job((select jobid from cron.job where jobname = 'social-scheduled-publish'), active := false);
end;
$$;
