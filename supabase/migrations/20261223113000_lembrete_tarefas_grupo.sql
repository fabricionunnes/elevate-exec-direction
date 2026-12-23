-- 23/12/2026: lembrete das tarefas em aberto no grupo do cliente (segunda e quarta, 9h). Lê as pendências na hora do envio.
-- Quais projetos participam fica só no banco. JÁ APLICADA em produção em 23/12/2026.
create table if not exists public.lembrete_tarefas_grupo (
  project_id uuid primary key references public.onboarding_projects(id) on delete cascade,
  instance_id uuid not null,
  grupo_jid text not null,
  nome text not null,
  ativo boolean not null default true,
  ultimo_envio date,
  criado_em timestamptz not null default now()
);
alter table public.lembrete_tarefas_grupo enable row level security;
revoke all on public.lembrete_tarefas_grupo from anon, authenticated;
grant all on public.lembrete_tarefas_grupo to service_role;

-- pendências do cliente: tarefas "Cliente: ..." e ações do plano Alpha; concluída em um dos lugares, sai da lista
create or replace function public.lembrete_tarefas_texto(p_project uuid, p_nome text)
returns text language sql stable security definer set search_path = public as $fn$
  with t as (
    select btrim(regexp_replace(title, '^Cliente:\s*', '')) txt, due_date::date prazo, status = 'completed' feita, created_at
    from onboarding_tasks where project_id = p_project and title like 'Cliente:%' and coalesce(is_internal, false) = false and status <> 'inactive'
    union all
    select btrim(texto), prazo, status = 'feita', created_at
    from alpha_acoes where project_id = p_project and status <> 'cancelada'
  ), g as (
    select min(txt) txt, min(prazo) prazo, min(created_at) c from t group by lower(txt) having not bool_or(feita)
  ), n as (select row_number() over (order by prazo nulls last, c, txt) i, * from g)
  select case when count(*) = 0 then null else
    'Bom dia, ' || p_nome || '. Passando pra lembrar o que ficou combinado:' || E'\n\n'
    || string_agg(i || '. ' || txt || coalesce(' (até ' || to_char(prazo, 'DD/MM') || ')', ''), E'\n' order by i)
    || E'\n\nO que já estiver pronto, pode mandar aqui no grupo. Se travou em algum ponto, fala aqui também.' end
  from n;
$fn$;

create or replace function public.lembrete_tarefas_programar()
returns integer language plpgsql security definer set search_path = public as $fn$
declare c record; v_txt text; v_n integer := 0; v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if to_char(v_hoje, 'MM-DD') in ('01-01','04-21','05-01','09-07','10-12','11-02','11-15','11-20','12-24','12-25','12-31') then return 0; end if;
  for c in select l.* from lembrete_tarefas_grupo l join onboarding_projects p on p.id = l.project_id
           where l.ativo and p.status = 'active' and l.ultimo_envio is distinct from v_hoje for update of l loop
    -- em dia de reunião o assunto já é tratado nela
    if exists (select 1 from onboarding_meeting_notes m where m.project_id = c.project_id and (m.meeting_date at time zone 'America/Sao_Paulo')::date = v_hoje) then continue; end if;
    v_txt := lembrete_tarefas_texto(c.project_id, c.nome);
    if v_txt is null then continue; end if;
    insert into grupo_msg_agendada (instance_id, grupo_jid, titulo, texto, envio_em) values (c.instance_id, c.grupo_jid, 'Lembrete de tarefas do cliente', v_txt, now());
    update lembrete_tarefas_grupo set ultimo_envio = v_hoje where project_id = c.project_id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $fn$;
revoke all on function public.lembrete_tarefas_texto(uuid, text) from public, anon, authenticated;
revoke all on function public.lembrete_tarefas_programar() from public, anon, authenticated;
-- segunda e quarta, 9h de Brasília
select cron.schedule('lembrete-tarefas-cliente', '0 12 * * 1,3', 'select public.lembrete_tarefas_programar()');
