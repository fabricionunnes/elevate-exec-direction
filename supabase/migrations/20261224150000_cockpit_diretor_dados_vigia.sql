-- Cockpit do Diretor (Fabrício, 24/12/2026), etapa 3: dados e vigia.
-- NÃO APLICAR em produção antes do ok do Fabrício. Aplicar ANTES do deploy das edge functions
-- desta etapa: as funções do RD passam a ler a empresa de rdstation_sync_configs.
--
-- O que esta migração faz:
--   1. cockpit_fontes: uma linha por empresa, sistema e rotina, gravada no fim de toda rodada das ligações
--      (Bling, Kommo, RD Station), com ou sem venda nova. Separa "dia sem venda" de "dado parado".
--   2. cockpit_orcamentos: orçamentos/negócios em aberto lidos do sistema de vendas, SEM nome, telefone,
--      e-mail ou CPF do comprador (só id no sistema, vendedor, valor, situação e datas).
--      Só é preenchida para empresas com projeto do Cockpit em andamento (a função de gravação recusa as demais).
--   3. rdstation_sync_configs: o RD Station sai do código (empresa fixa) e vai pra uma tabela, no molde de
--      kommo_sync_configs. A Brasil Importex entra aqui com os MESMOS valores que estavam fixos no código.
--      O token continua no Vault (rdstation_token_*); a tabela guarda só o NOME do segredo.
--   4. Vigia por regra (sem IA): 1 dia útil inteiro sem leitura boa avisa a UNV por aviso_enviar.
--      O cliente não recebe aviso; o painel mostra até quando os números valem.
--   5. cockpit_painel passa a devolver orçamentos parados, as ligações (fontes) e até quando os números valem.
--   6. Agenda a vigia no pg_cron (dias úteis, 09h10 de Brasília).
--
-- Nada aqui chama IA.

-- ---------------------------------------------------------------------------
-- 1. Ligações (fontes)
-- ---------------------------------------------------------------------------
create table if not exists public.cockpit_fontes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.onboarding_companies(id) on delete cascade,
  sistema text not null check (sistema in ('bling', 'kommo', 'rdstation')),
  -- vendas: lançamentos de venda/faturamento; orcamentos: lista de orçamentos em aberto; reunioes: reuniões do RD
  rotina text not null default 'vendas' check (rotina in ('vendas', 'orcamentos', 'reunioes')),
  ultima_tentativa timestamptz,
  ultima_leitura_boa timestamptz,
  erro text,
  detalhe jsonb,
  -- último aviso da vigia para esta ligação (no máximo um por dia enquanto estiver atrasada)
  avisado_em timestamptz,
  criado_em timestamptz not null default now(),
  unique (company_id, sistema, rotina)
);

comment on table public.cockpit_fontes is
  'Cockpit do Diretor: status de cada ligação com o sistema de vendas, gravado no fim de toda rodada (com ou sem venda nova).';

alter table public.cockpit_fontes enable row level security;
drop policy if exists "cockpit_fontes_staff_le" on public.cockpit_fontes;
create policy "cockpit_fontes_staff_le" on public.cockpit_fontes
  for select to authenticated using ((select public.gv_is_staff()));
-- gravação só por cockpit_fonte_registrar (service_role, chamada pelas edge functions)
revoke all on public.cockpit_fontes from anon;
grant select on public.cockpit_fontes to authenticated;
grant all on public.cockpit_fontes to service_role;

-- Empresa com projeto do Cockpit em andamento (mesmo critério de cockpit_empresas_so_leitura,
-- mas sem exigir que seja o único produto: uma empresa com outro produto também tem o painel).
create or replace function public.cockpit_empresa_ativa(p_company uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1 from public.onboarding_projects p
    where p.onboarding_company_id = p_company
      and coalesce(p.status, '') not in ('closed', 'completed')
      and public.cockpit_eh_produto(p.product_id, p.product_name)
  );
$$;

revoke all on function public.cockpit_empresa_ativa(uuid) from public, anon;
grant execute on function public.cockpit_empresa_ativa(uuid) to authenticated, service_role;

-- Chamada no fim de cada rodada de cada ligação. Grava para qualquer empresa (só status, nada do que é importado).
create or replace function public.cockpit_fonte_registrar(
  p_company uuid, p_sistema text, p_rotina text, p_ok boolean, p_erro text default null, p_detalhe jsonb default null)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if p_company is null then
    return;
  end if;
  insert into public.cockpit_fontes as f (company_id, sistema, rotina, ultima_tentativa, ultima_leitura_boa, erro, detalhe)
  values (p_company, p_sistema, coalesce(p_rotina, 'vendas'), now(),
          case when p_ok then now() end,
          case when p_ok then null else left(coalesce(p_erro, 'falha sem mensagem'), 500) end,
          p_detalhe)
  on conflict (company_id, sistema, rotina) do update
    set ultima_tentativa = now(),
        ultima_leitura_boa = case when p_ok then now() else f.ultima_leitura_boa end,
        erro = case when p_ok then null else left(coalesce(p_erro, 'falha sem mensagem'), 500) end,
        detalhe = coalesce(p_detalhe, f.detalhe);
end;
$$;

revoke all on function public.cockpit_fonte_registrar(uuid, text, text, boolean, text, jsonb) from public, anon, authenticated;
grant execute on function public.cockpit_fonte_registrar(uuid, text, text, boolean, text, jsonb) to service_role;

-- Regra da vigia: atrasada quando passou pelo menos 1 dia útil INTEIRO (pela configuração da empresa)
-- entre o dia da última leitura boa e hoje. Ex.: última leitura boa na segunda, terça inteira sem leitura,
-- na quarta a ligação está atrasada. p_ref = última leitura boa (ou a data em que a ligação foi criada).
create or replace function public.cockpit_fonte_atrasada(p_company uuid, p_ref timestamptz, p_agora timestamptz default now())
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  with cfg as (
    select coalesce(bool_or(g.include_saturday), false) sab,
           coalesce(bool_or(g.include_sunday), false) dom,
           coalesce(bool_or(g.include_holidays), false) fer
    from public.company_daily_goal_settings g where g.company_id = p_company
  )
  select p_ref is not null and exists (
    select 1
    from cfg, generate_series(((p_ref at time zone 'America/Sao_Paulo')::date + 1)::timestamp,
                              ((p_agora at time zone 'America/Sao_Paulo')::date - 1)::timestamp,
                              interval '1 day') d
    where public.cockpit_dia_util(d::date, cfg.sab, cfg.dom, cfg.fer)
  );
$$;

revoke all on function public.cockpit_fonte_atrasada(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.cockpit_fonte_atrasada(uuid, timestamptz, timestamptz) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Orçamentos em aberto
-- ---------------------------------------------------------------------------
create table if not exists public.cockpit_orcamentos (
  company_id uuid not null references public.onboarding_companies(id) on delete cascade,
  sistema text not null check (sistema in ('bling', 'kommo', 'rdstation')),
  id_externo text not null,
  salesperson_id uuid references public.company_salespeople(id) on delete set null,
  -- id do vendedor/usuário no sistema de vendas (não é dado do comprador)
  vendedor_externo text,
  valor numeric(14, 2) not null default 0,
  situacao text,
  aberto boolean not null default true,
  criado_em timestamptz,
  ultima_mudanca timestamptz not null default now(),
  lido_em timestamptz not null default now(),
  primary key (company_id, sistema, id_externo)
);

comment on table public.cockpit_orcamentos is
  'Cockpit do Diretor: orçamentos em aberto lidos do sistema de vendas. Sem nome, telefone, e-mail ou CPF do comprador.';

create index if not exists cockpit_orcamentos_parados on public.cockpit_orcamentos (company_id, ultima_mudanca) where aberto;

alter table public.cockpit_orcamentos enable row level security;
drop policy if exists "cockpit_orcamentos_staff_le" on public.cockpit_orcamentos;
create policy "cockpit_orcamentos_staff_le" on public.cockpit_orcamentos
  for select to authenticated using ((select public.gv_is_staff()));
-- cliente e vendedor leem só pela RPC cockpit_painel (com o corte do vendedor); gravação só por cockpit_orcamentos_gravar
revoke all on public.cockpit_orcamentos from anon;
grant select on public.cockpit_orcamentos to authenticated;
grant all on public.cockpit_orcamentos to service_role;

-- Grava a foto dos orçamentos de uma ligação. Itens: [{id, salesperson_id?, vendedor_externo?, valor, situacao,
-- aberto, criado_em?, ultima_mudanca?}]. Qualquer outra chave é ignorada (não há onde guardar dado do comprador).
-- ultima_mudanca: quando o sistema informa (Kommo, RD), vale a dele; quando não informa (Bling), é a hora em que
-- o valor, a situação ou o "aberto" mudaram entre uma rodada e outra.
-- Orçamento aberto que sumiu da lista (criado a partir de p_desde) passa a fechado.
create or replace function public.cockpit_orcamentos_gravar(p_company uuid, p_sistema text, p_itens jsonb, p_desde timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_informa boolean;
  v_ids text[];
  n_grav int := 0;
  n_fech int := 0;
begin
  if not public.cockpit_empresa_ativa(p_company) then
    return jsonb_build_object('ok', true, 'ignorado', 'empresa sem projeto do Cockpit em andamento');
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' then
    raise exception 'lista de orçamentos inválida';
  end if;

  select bool_or(nullif(x->>'ultima_mudanca', '') is not null),
         array_agg(distinct x->>'id') filter (where nullif(x->>'id', '') is not null)
    into v_informa, v_ids
  from jsonb_array_elements(p_itens) x;
  v_informa := coalesce(v_informa, false);
  v_ids := coalesce(v_ids, '{}');

  insert into public.cockpit_orcamentos as o
    (company_id, sistema, id_externo, salesperson_id, vendedor_externo, valor, situacao, aberto, criado_em, ultima_mudanca, lido_em)
  select p_company, p_sistema, i.id,
         (select s.id from public.company_salespeople s where s.id = i.sp and s.company_id = p_company),
         i.vend, i.valor, i.sit, i.aberto, i.criado, coalesce(i.mud, i.criado, now()), now()
  from (
    select distinct on (x->>'id')
           x->>'id' id,
           case when (x->>'salesperson_id') ~* '^[0-9a-f-]{36}$' then (x->>'salesperson_id')::uuid end sp,
           left(nullif(x->>'vendedor_externo', ''), 80) vend,
           round(coalesce(nullif(x->>'valor', '')::numeric, 0), 2) valor,
           left(nullif(x->>'situacao', ''), 80) sit,
           coalesce((x->>'aberto')::boolean, true) aberto,
           nullif(x->>'criado_em', '')::timestamptz criado,
           nullif(x->>'ultima_mudanca', '')::timestamptz mud
    from jsonb_array_elements(p_itens) x
    where nullif(x->>'id', '') is not null
    order by x->>'id'
  ) i
  on conflict (company_id, sistema, id_externo) do update
    set ultima_mudanca = case
          when v_informa then excluded.ultima_mudanca
          when o.valor is distinct from excluded.valor or o.situacao is distinct from excluded.situacao
               or o.aberto is distinct from excluded.aberto then now()
          else o.ultima_mudanca end,
        salesperson_id = excluded.salesperson_id,
        vendedor_externo = coalesce(excluded.vendedor_externo, o.vendedor_externo),
        valor = excluded.valor,
        situacao = excluded.situacao,
        aberto = excluded.aberto,
        criado_em = coalesce(excluded.criado_em, o.criado_em),
        lido_em = now();
  get diagnostics n_grav = row_count;

  update public.cockpit_orcamentos o
     set aberto = false, ultima_mudanca = now(), lido_em = now()
   where o.company_id = p_company and o.sistema = p_sistema and o.aberto
     and (p_desde is null or o.criado_em >= p_desde)
     and not (o.id_externo = any (v_ids));
  get diagnostics n_fech = row_count;

  return jsonb_build_object('ok', true, 'gravados', n_grav, 'fechados', n_fech);
end;
$$;

revoke all on function public.cockpit_orcamentos_gravar(uuid, text, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.cockpit_orcamentos_gravar(uuid, text, jsonb, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- 3. RD Station para qualquer cliente
-- ---------------------------------------------------------------------------
create table if not exists public.rdstation_sync_configs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null unique references public.onboarding_companies(id) on delete cascade,
  label text,
  -- NOME do segredo no Vault (o valor nunca fica aqui). rdstation_segredo só lê nomes rdstation_token_*.
  secret_name text not null check (secret_name like 'rdstation\_token\_%'),
  enabled boolean not null default true,
  -- rdstation-sync (vendas ganhas): KPIs e data a partir da qual os ganhos contam
  kpi_vendas uuid,
  kpi_faturamento uuid,
  desde date,
  -- rdstation-abertas (propostas em aberto): KPIs da foto, tarefa do projeto com a lista e funis que ficam fora
  kpi_abertas_qtd uuid,
  kpi_abertas_valor uuid,
  abertas_projeto uuid,
  abertas_titulo text not null default 'Propostas em aberto (RD Station)',
  funis_fora text not null default 'nao utilizar',
  -- rdstation-reunioes: KPIs e data de início
  kpi_reunioes_agendadas uuid,
  kpi_reunioes_realizadas uuid,
  reunioes_desde date,
  last_run_at timestamptz,
  last_result jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.rdstation_sync_configs is
  'RD Station CRM por empresa (rdstation-sync, rdstation-abertas, rdstation-reunioes). Token no Vault pelo nome em secret_name.';

alter table public.rdstation_sync_configs enable row level security;
drop policy if exists "rdstation_sync_configs_staff" on public.rdstation_sync_configs;
create policy "rdstation_sync_configs_staff" on public.rdstation_sync_configs
  for all to authenticated using (public.is_staff_admin_or_master()) with check (public.is_staff_admin_or_master());
revoke all on public.rdstation_sync_configs from anon;
grant select, insert, update, delete on public.rdstation_sync_configs to authenticated;
grant all on public.rdstation_sync_configs to service_role;

-- O cliente que já roda: exatamente os valores que estavam fixos no código das três funções (lidos no ar em 24/12/2026).
insert into public.rdstation_sync_configs
  (company_id, label, secret_name, enabled, kpi_vendas, kpi_faturamento, desde,
   kpi_abertas_qtd, kpi_abertas_valor, abertas_projeto, abertas_titulo, funis_fora,
   kpi_reunioes_agendadas, kpi_reunioes_realizadas, reunioes_desde)
values
  ('271b9fa4-a6e3-47d8-8fde-37b727b41f93', 'Brasil Importex', 'rdstation_token_brasilimportex', true,
   '0e45a9b7-2845-4899-a1fe-fbe7b0896263', '19ef8f32-1376-42a9-8281-85be072cbf6e', '2026-12-01',
   '168bcd95-d1e8-4cac-a82e-e51e51f0830e', '674c1acc-4b66-4a26-b406-99a530957e9b', 'fb7494e0-fc0c-4fc4-86a5-bc382402854b',
   'Propostas em aberto (RD Station)', 'nao utilizar',
   '19cfcbb6-3339-4e96-b910-12fed37f3bb0', 'b6bb3083-0c4e-4047-904d-6525f0f7bb69', '2026-12-01')
on conflict (company_id) do nothing;

-- ---------------------------------------------------------------------------
-- 4. Vigia
-- ---------------------------------------------------------------------------
-- Junta num aviso só as ligações das empresas do Cockpit que passaram 1 dia útil inteiro sem leitura boa.
-- Cada ligação avisa no máximo uma vez por dia enquanto estiver atrasada. Vai só pra UNV (Central de Avisos).
-- p_simular = true devolve o texto que seria enviado, sem chamar aviso_enviar e sem marcar avisado_em.
create or replace function public.cockpit_vigia(p_simular boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_linhas text[] := '{}';
  v_ids uuid[] := '{}';
  v_texto text;
  v_aviso uuid;
  r record;
begin
  for r in
    select f.id, c.name as empresa, f.sistema, f.rotina, f.ultima_leitura_boa, f.ultima_tentativa, f.erro, f.criado_em
    from public.cockpit_fontes f
    join public.onboarding_companies c on c.id = f.company_id
    where public.cockpit_empresa_ativa(f.company_id)
      and public.cockpit_fonte_atrasada(f.company_id, coalesce(f.ultima_leitura_boa, f.criado_em))
      and (f.avisado_em is null or (f.avisado_em at time zone 'America/Sao_Paulo')::date < v_hoje)
    order by c.name, f.sistema, f.rotina
  loop
    v_linhas := v_linhas || format('• %s (%s, %s): %s%s',
      r.empresa,
      case r.sistema when 'rdstation' then 'RD Station' when 'kommo' then 'Kommo' else 'Bling' end,
      case r.rotina when 'orcamentos' then 'orçamentos' when 'reunioes' then 'reuniões' else 'vendas' end,
      case when r.ultima_leitura_boa is null
        then 'nenhuma leitura boa desde ' || to_char(r.criado_em at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24:MI')
        else 'última leitura boa em ' || to_char(r.ultima_leitura_boa at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24:MI') end,
      case
        when r.ultima_tentativa is null then '. Nenhuma rodada registrada.'
        when r.erro is not null then '. Último erro: ' || left(r.erro, 200)
        else '. A última rodada não deu erro, mas a leitura boa não foi registrada.' end);
    v_ids := v_ids || r.id;
  end loop;

  if cardinality(v_ids) = 0 then
    return jsonb_build_object('avisos', 0, 'simulado', p_simular);
  end if;

  v_texto := '*Cockpit do Diretor: dado do sistema de vendas não chegou*' || E'\n\n'
    || array_to_string(v_linhas, E'\n') || E'\n\n'
    || 'Passou 1 dia útil inteiro sem leitura boa. Verificar a ligação. O cliente não recebe este aviso; o painel dele mostra até quando os números valem.';

  if not p_simular then
    v_aviso := public.aviso_enviar('cockpit_dado_atrasado', v_texto, 'Cockpit do Diretor: dado do sistema de vendas atrasado', 'nexus', 'hora');
    update public.cockpit_fontes set avisado_em = now() where id = any (v_ids);
  end if;

  return jsonb_build_object('avisos', cardinality(v_ids), 'simulado', p_simular, 'aviso_id', v_aviso, 'texto', v_texto);
end;
$$;

revoke all on function public.cockpit_vigia(boolean) from public, anon, authenticated;
grant execute on function public.cockpit_vigia(boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 5. RPC do painel: a mesma da etapa 2, com orçamentos, fontes e "valem até"
-- ---------------------------------------------------------------------------
create or replace function public.cockpit_painel(p_project uuid, p_mes text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_co uuid;
  v_prod text;
  v_pnome text;
  v_papel text;
  v_eu uuid;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_atual date := date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date;
  v_mes date;
  v_fim_mes date;
  v_ini date;
  v_fim date;
  v_kf uuid;
  v_kv uuid;
  v_sab boolean := false;
  v_dom boolean := false;
  v_fer boolean := false;
  v_corte int;
  v_total int;
  v_pass int;
  v_util jsonb;
  v_colegas jsonb;
begin
  if v_uid is null then
    raise exception 'sem acesso a este painel';
  end if;

  select p.onboarding_company_id, p.product_id, p.product_name into v_co, v_prod, v_pnome
  from public.onboarding_projects p where p.id = p_project;
  if v_co is null or not public.cockpit_eh_produto(v_prod, v_pnome) then
    raise exception 'este projeto não é do Cockpit do Diretor';
  end if;

  -- papel de quem pede: visão completa ou vendedor
  if exists (select 1 from public.onboarding_users ou
             where ou.project_id = p_project and ou.user_id = v_uid
               and ou.role in ('client', 'gerente', 'admin', 'cs', 'consultant'))
     or public.is_onboarding_assigned_staff(p_project)
     or public.is_staff_admin_or_master() then
    v_papel := 'dono';
  else
    select coalesce(
      (select s.id from public.onboarding_users ou
         join public.company_salespeople s on s.id = ou.salesperson_id
        where ou.project_id = p_project and ou.user_id = v_uid and ou.role = 'vendedor'
          and s.company_id = v_co and s.is_active = true
        order by s.created_at limit 1),
      (select s.id from public.company_salespeople s
        where s.user_id = v_uid and s.company_id = v_co and s.is_active = true
        order by s.created_at limit 1)
    ) into v_eu;
    if v_eu is null then
      raise exception 'sem acesso a este painel';
    end if;
    v_papel := 'vendedor';
  end if;

  -- mês pedido ('AAAA-MM' ou 'AAAA-MM-DD'); nunca no futuro
  v_mes := case when p_mes ~ '^\d{4}-\d{2}' then (substr(p_mes, 1, 7) || '-01')::date else v_atual end;
  if v_mes > v_atual then v_mes := v_atual; end if;
  v_fim_mes := (v_mes + interval '1 month' - interval '1 day')::date;
  v_ini := (v_atual - interval '12 months')::date;
  if v_mes < v_ini then v_ini := v_mes; end if;
  v_fim := (v_atual + interval '1 month' - interval '1 day')::date;

  -- dias úteis do mês pela configuração da empresa
  select coalesce(g.include_saturday, false), coalesce(g.include_sunday, false), coalesce(g.include_holidays, false)
    into v_sab, v_dom, v_fer
  from public.company_daily_goal_settings g where g.company_id = v_co limit 1;
  v_sab := coalesce(v_sab, false); v_dom := coalesce(v_dom, false); v_fer := coalesce(v_fer, false);
  v_corte := case when v_mes = v_atual then extract(day from v_hoje)::int else extract(day from v_fim_mes)::int end;

  select count(*) filter (where u), count(*) filter (where u and extract(day from d) <= v_corte), jsonb_agg(u order by d)
    into v_total, v_pass, v_util
  from (select d::date as d, public.cockpit_dia_util(d::date, v_sab, v_dom, v_fer) as u
        from generate_series(v_mes, v_fim_mes, interval '1 day') d) x;

  -- mesmos KPIs do painel_kpis_public: faturamento (monetário) e vendas (quantidade)
  select id into v_kf from public.company_kpis where company_id = v_co and is_active and kpi_type = 'monetary'
    order by (name ilike 'fatura%') desc, coalesce(is_main_goal, false) desc, sort_order nulls last, created_at limit 1;
  select id into v_kv from public.company_kpis where company_id = v_co and is_active and kpi_type <> 'monetary'
    order by (name ilike 'venda%') desc, sort_order nulls last, created_at limit 1;

  -- colegas: só percentual (ritmo e % da meta), nunca valor em reais. Só vai para o vendedor.
  if v_papel = 'vendedor' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'nome', nome, 'eu', eu,
             'ritmo', case when esperado > 0 then round(fat / esperado, 2) end,
             'pct_meta', round(fat / meta, 2)) order by (case when esperado > 0 then fat / esperado end) desc nulls last, nome), '[]'::jsonb)
      into v_colegas
    from (
      select s.name as nome, s.id = v_eu as eu, m.meta,
             coalesce((select sum(e.value) from public.kpi_entries e
                        where e.company_id = v_co and e.salesperson_id = s.id and e.kpi_id = v_kf
                          and e.entry_date between v_mes and v_fim_mes), 0) as fat,
             case when v_total > 0 then m.meta * v_pass / v_total end as esperado
      from public.company_salespeople s
      join lateral (
        select sum(t.target_value) as meta from public.kpi_monthly_targets t
        where t.company_id = v_co and t.salesperson_id = s.id and t.kpi_id = v_kf
          and t.month_year = to_char(v_mes, 'YYYY-MM')
          and coalesce(t.level_order, 1) = 1 and t.unit_id is null and t.team_id is null and t.sector_id is null
      ) m on m.meta > 0
      where s.company_id = v_co and not coalesce(s.exclude_from_ranking, false)
        and (s.is_active or s.id = v_eu)
    ) x;
  end if;

  return jsonb_build_object(
    'papel', v_papel,
    'eu', v_eu,
    'empresa', (select name from public.onboarding_companies where id = v_co),
    'hoje', v_hoje,
    'mes', v_mes,
    'atualizado_em', (select max(updated_at) from public.kpi_entries where company_id = v_co and kpi_id in (v_kf, v_kv)),
    'kpis', jsonb_build_object(
      'fat', (select jsonb_build_object('id', id, 'nome', name) from public.company_kpis where id = v_kf),
      'vendas', (select jsonb_build_object('id', id, 'nome', name) from public.company_kpis where id = v_kv)
    ),
    'dias', jsonb_build_object('total', v_total, 'passados', v_pass, 'restantes', v_total - v_pass,
      'corte', v_corte, 'fim', extract(day from v_fim_mes)::int, 'util', v_util),
    'config', jsonb_build_object('sabado', v_sab, 'domingo', v_dom, 'feriados', v_fer),
    'unidades', case when v_papel = 'dono' then coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nome', name) order by name)
      from public.company_units where company_id = v_co and coalesce(is_active, true)), '[]'::jsonb) else '[]'::jsonb end,
    'times', case when v_papel = 'dono' then coalesce((select jsonb_agg(jsonb_build_object('id', id, 'nome', name, 'unidade', unit_id) order by name)
      from public.company_teams where company_id = v_co and coalesce(is_active, true)), '[]'::jsonb) else '[]'::jsonb end,
    'pessoas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'nome', s.name, 'ativo', s.is_active, 'ranking', not coalesce(s.exclude_from_ranking, false),
        'unidade', s.unit_id, 'time', s.team_id) order by s.name)
      from public.company_salespeople s
      where s.company_id = v_co
        and (v_papel = 'dono' or s.id = v_eu)
        and (s.is_active or s.id = v_eu
             or exists (select 1 from public.kpi_entries e where e.salesperson_id = s.id and e.entry_date between v_ini and v_fim))
    ), '[]'::jsonb),
    'mensal', coalesce((
      select jsonb_agg(jsonb_build_array(m, sp, fat, qtd) order by m, sp)
      from (
        select date_trunc('month', entry_date)::date m, salesperson_id sp,
               coalesce(sum(value) filter (where kpi_id = v_kf), 0) fat,
               coalesce(sum(value) filter (where kpi_id = v_kv), 0) qtd
        from public.kpi_entries
        where company_id = v_co and kpi_id in (v_kf, v_kv) and entry_date between v_ini and v_fim
          and (v_papel = 'dono' or salesperson_id = v_eu)
        group by 1, 2
      ) x
    ), '[]'::jsonb),
    -- vendedor não recebe a meta da empresa (linha sem vendedor) nem a dos colegas
    'metas', coalesce((
      select jsonb_agg(jsonb_build_array(m, sp, fat, qtd) order by m, sp)
      from (
        select (month_year || '-01')::date m, salesperson_id sp,
               sum(target_value) filter (where kpi_id = v_kf) fat,
               sum(target_value) filter (where kpi_id = v_kv) qtd
        from public.kpi_monthly_targets
        where company_id = v_co and kpi_id in (v_kf, v_kv)
          and coalesce(level_order, 1) = 1 and unit_id is null and team_id is null and sector_id is null
          and month_year between to_char(v_ini, 'YYYY-MM') and to_char(v_fim, 'YYYY-MM')
          and (v_papel = 'dono' or salesperson_id = v_eu)
        group by 1, 2
      ) x
    ), '[]'::jsonb),
    -- dia a dia do mês escolhido e do anterior (o anterior também serve à leitura da semana no começo do mês)
    'diario', coalesce((
      select jsonb_agg(jsonb_build_array(d, sp, fat, qtd) order by d, sp)
      from (
        select entry_date d, salesperson_id sp,
               coalesce(sum(value) filter (where kpi_id = v_kf), 0) fat,
               coalesce(sum(value) filter (where kpi_id = v_kv), 0) qtd
        from public.kpi_entries
        where company_id = v_co and kpi_id in (v_kf, v_kv)
          and entry_date between (v_mes - interval '1 month')::date and v_fim_mes
          and (v_papel = 'dono' or salesperson_id = v_eu)
        group by 1, 2
      ) x
    ), '[]'::jsonb),
    'colegas', v_colegas,
    -- etapa 3: orçamentos em aberto sem mudança há 7 dias ou mais, do maior pro menor.
    -- null enquanto a empresa não tem leitura boa de orçamentos (a tela mostra "Falta por dia útil").
    -- Vendedor recebe só os dele. Nada do comprador: só id no sistema, valor, situação e datas.
    'orcamentos', case when exists (select 1 from public.cockpit_fontes f
                                    where f.company_id = v_co and f.rotina = 'orcamentos' and f.ultima_leitura_boa is not null)
      then coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', o.id_externo, 'sistema', o.sistema, 'vendedor', o.salesperson_id, 'valor', o.valor,
                 'situacao', o.situacao, 'criado_em', o.criado_em, 'ultima_mudanca', o.ultima_mudanca,
                 'dias', v_hoje - (o.ultima_mudanca at time zone 'America/Sao_Paulo')::date)
               order by o.valor desc, o.ultima_mudanca)
        from (select * from public.cockpit_orcamentos o
              where o.company_id = v_co and o.aberto
                and v_hoje - (o.ultima_mudanca at time zone 'America/Sao_Paulo')::date >= 7
                and (v_papel = 'dono' or o.salesperson_id = v_eu)
              order by o.valor desc limit 500) o
      ), '[]'::jsonb)
      end,
    -- origem das vendas: fora desta etapa
    'origem', null,
    -- ligações com o sistema de vendas: hora da última tentativa e da última leitura boa.
    -- "atrasada" segue a regra da vigia (1 dia útil inteiro sem leitura boa). O erro técnico só vai pra equipe UNV.
    'fontes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'sistema', f.sistema, 'rotina', f.rotina,
               'ultima_tentativa', f.ultima_tentativa, 'ultima_leitura_boa', f.ultima_leitura_boa,
               'atrasada', public.cockpit_fonte_atrasada(v_co, coalesce(f.ultima_leitura_boa, f.criado_em)),
               'erro', case when public.gv_is_staff() then f.erro end)
             order by f.sistema, f.rotina)
      from public.cockpit_fontes f where f.company_id = v_co
    ), '[]'::jsonb),
    -- até quando os números de venda valem: a leitura boa mais antiga entre as ligações de vendas
    'valem_ate', (select min(f.ultima_leitura_boa) from public.cockpit_fontes f where f.company_id = v_co and f.rotina = 'vendas'),
    'so_leitura', v_co in (select public.cockpit_empresas_so_leitura())
  );
end;
$function$;

revoke all on function public.cockpit_painel(uuid, text) from public, anon;
grant execute on function public.cockpit_painel(uuid, text) to authenticated;
-- ---------------------------------------------------------------------------
-- 6. Agenda da vigia: segunda a sábado, 12h10 UTC = 09h10 de Brasília.
--    (A regra conta só os dias úteis de cada empresa; rodar no sábado só avisa o que a sexta deixou de ler.)
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'cockpit-vigia') then
      perform cron.unschedule('cockpit-vigia');
    end if;
    perform cron.schedule('cockpit-vigia', '10 12 * * 1-6', 'select public.cockpit_vigia();');
  end if;
end;
$$;
