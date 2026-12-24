-- Cockpit do Diretor (Fabrício, 24/12/2026), etapa 4: avisos por regra, sem IA.
-- NÃO APLICAR em produção antes do ok do Fabrício. Aplicar ANTES do deploy das edge functions desta
-- etapa: o resumo do dia das empresas do Cockpit lê cockpit_numeros_mes (sem ela, o resumo dessas
-- empresas não sai; as demais empresas não usam nada daqui).
--
-- O que esta migração faz:
--   1. cockpit_numeros_mes(empresa, dia): mês contra a meta, falta por dia útil e quem está abaixo de 85%
--      do ritmo, com as MESMAS regras do painel (cockpit_painel / modelo.ts). Usada pelo resumo do dia.
--   2. cockpit_acoes: a lista FIXA das ações da leitura da semana, cada uma com a regra que a acende.
--   3. cockpit_leituras_semana: a leitura de cada semana fechada (segunda a domingo), guardada pra tela
--      "Leitura da semana" e pro envio no grupo de gestão.
--   4. cockpit_avisos_config: chaves gerais. O ENVIO da leitura no WhatsApp começa DESLIGADO
--      (leitura_semana_envio = false) até o Fabrício aprovar o texto.
--   5. Alerta de ligação: 2 semanas seguidas abaixo de 80% do que a semana pedia cria uma tarefa interna
--      de ligação de 20 minutos pro consultor do projeto (onboarding_tasks), sem duplicar tarefa aberta.
--   6. cockpit_leitura_semana(projeto): RPC da tela, com o corte da etapa 2 (vendedor vê só o dele e o %
--      dos colegas).
--   7. Agenda no pg_cron: segunda às 8h de Brasília (11h UTC) gera as leituras e os alertas de ligação.
--
-- Nada aqui chama IA nem manda mensagem. O envio da leitura (quando ligado) sai pelo resumo-diario-gestao,
-- no mesmo grupo e pela mesma instância do resumo do dia.

-- ---------------------------------------------------------------------------
-- 0. Apoio
-- ---------------------------------------------------------------------------

-- Mesmos KPIs do cockpit_painel: faturamento (monetário) e vendas (quantidade)
create or replace function public.cockpit_kpis(p_company uuid, out kf uuid, out kv uuid)
language sql
stable
security definer
set search_path to 'public'
as $$
  select
    (select id from public.company_kpis where company_id = p_company and is_active and kpi_type = 'monetary'
      order by (name ilike 'fatura%') desc, coalesce(is_main_goal, false) desc, sort_order nulls last, created_at limit 1),
    (select id from public.company_kpis where company_id = p_company and is_active and kpi_type <> 'monetary'
      order by (name ilike 'venda%') desc, sort_order nulls last, created_at limit 1);
$$;

revoke all on function public.cockpit_kpis(uuid) from public, anon, authenticated;
grant execute on function public.cockpit_kpis(uuid) to service_role;

-- "R$ 48.200" (sem centavos, como no resumo do dia)
create or replace function public.cockpit_brl(p numeric)
returns text
language sql
immutable
as $$
  select case when p is null then '-'
    else (case when p < 0 then '-' else '' end) || 'R$ ' || replace(to_char(round(abs(p)), 'FM999,999,999,990'), ',', '.') end;
$$;

-- 0,9234 -> "92%"
create or replace function public.cockpit_pct(p numeric)
returns text
language sql
immutable
as $$
  select case when p is null then '-' else round(p * 100)::int || '%' end;
$$;

-- "Ana Paula Souza" -> "Ana Souza" (mesma regra de primeiroNome do painel)
create or replace function public.cockpit_nome(p text)
returns text
language sql
immutable
as $$
  select case
    when array_length(x, 1) is null then coalesce(p, '')
    when array_length(x, 1) = 1 then x[1]
    when length(x[array_length(x, 1)]) > 2 then x[1] || ' ' || x[array_length(x, 1)]
    else x[1] || ' ' || x[2] end
  from (select regexp_split_to_array(btrim(coalesce(p, '')), '\s+') x) s;
$$;

-- troca {chave} pelos valores de p_vars
create or replace function public.cockpit_preencher(p_texto text, p_vars jsonb)
returns text
language plpgsql
immutable
as $$
declare
  k text;
  v text;
  t text := coalesce(p_texto, '');
begin
  for k, v in select key, value from jsonb_each_text(coalesce(p_vars, '{}'::jsonb)) loop
    t := replace(t, '{' || k || '}', coalesce(v, ''));
  end loop;
  return t;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. Números do mês até um dia (resumo do dia e leitura da semana)
-- ---------------------------------------------------------------------------
-- Regras do painel: dias úteis de company_daily_goal_settings; meta do time = soma das metas individuais
-- (sem meta individual, vale a meta da empresa); esperado = meta x dias úteis passados / dias úteis do mês;
-- ritmo = vendido / esperado. "Abaixo de 85%" segue o percentual MOSTRADO (inteiro), como no semáforo.
-- Dias úteis passados contam até p_dia inclusive.
create or replace function public.cockpit_numeros_mes(p_company uuid, p_dia date)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_kf uuid;
  v_kv uuid;
  v_sab boolean;
  v_dom boolean;
  v_fer boolean;
  v_ini date := date_trunc('month', p_dia)::date;
  v_fim date := (date_trunc('month', p_dia) + interval '1 month' - interval '1 day')::date;
  v_ym text := to_char(p_dia, 'YYYY-MM');
  v_total int;
  v_pass int;
  v_meta_ind numeric;
  v_meta_emp numeric;
  v_meta numeric;
  v_fat numeric;
  v_vendas numeric;
  v_dia_fat numeric;
  v_dia_vendas numeric;
  v_dia_n int;
  v_esp numeric;
  v_pessoas jsonb;
  v_fontes int;
begin
  select k.kf, k.kv into v_kf, v_kv from public.cockpit_kpis(p_company) k;

  select coalesce(g.include_saturday, false), coalesce(g.include_sunday, false), coalesce(g.include_holidays, false)
    into v_sab, v_dom, v_fer
  from public.company_daily_goal_settings g where g.company_id = p_company limit 1;
  v_sab := coalesce(v_sab, false); v_dom := coalesce(v_dom, false); v_fer := coalesce(v_fer, false);

  select count(*) filter (where u), count(*) filter (where u and d <= p_dia)
    into v_total, v_pass
  from (select d::date d, public.cockpit_dia_util(d::date, v_sab, v_dom, v_fer) u
        from generate_series(v_ini, v_fim, interval '1 day') d) x;

  select coalesce(sum(e.value) filter (where e.kpi_id = v_kf), 0),
         coalesce(sum(e.value) filter (where e.kpi_id = v_kv), 0),
         coalesce(sum(e.value) filter (where e.kpi_id = v_kf and e.entry_date = p_dia), 0),
         coalesce(sum(e.value) filter (where e.kpi_id = v_kv and e.entry_date = p_dia), 0)
    into v_fat, v_vendas, v_dia_fat, v_dia_vendas
  from public.kpi_entries e
  where e.company_id = p_company and e.kpi_id in (v_kf, v_kv) and e.entry_date between v_ini and p_dia;

  -- qualquer indicador com número no dia (o "dado novo" do resumo)
  select count(*) into v_dia_n from public.kpi_entries e where e.company_id = p_company and e.entry_date = p_dia;

  -- pessoas: fora do ranking não entram; inativas só se venderam no mês
  with p as (
    select s.id, s.name, s.is_active,
           coalesce((select sum(e.value) from public.kpi_entries e
                      where e.company_id = p_company and e.salesperson_id = s.id and e.kpi_id = v_kf
                        and e.entry_date between v_ini and p_dia), 0) fat,
           (select sum(t.target_value) from public.kpi_monthly_targets t
             where t.company_id = p_company and t.salesperson_id = s.id and t.kpi_id = v_kf and t.month_year = v_ym
               and coalesce(t.level_order, 1) = 1 and t.unit_id is null and t.team_id is null and t.sector_id is null) meta
    from public.company_salespeople s
    where s.company_id = p_company and not coalesce(s.exclude_from_ranking, false)
  ), q as (
    select p.*, case when p.meta > 0 and v_pass > 0 and v_total > 0 then p.fat / (p.meta * v_pass / v_total) end ritmo
    from p where (p.is_active or p.fat <> 0) and (coalesce(p.meta, 0) > 0 or p.fat <> 0)
  )
  select coalesce(sum(meta) filter (where meta > 0), 0),
         coalesce(jsonb_agg(jsonb_build_object('id', id, 'nome', public.cockpit_nome(name), 'fat', fat, 'meta', meta,
                    'ritmo', round(ritmo, 4)) order by ritmo nulls last, name), '[]'::jsonb)
    into v_meta_ind, v_pessoas
  from q;

  select sum(t.target_value) into v_meta_emp
  from public.kpi_monthly_targets t
  where t.company_id = p_company and t.salesperson_id is null and t.kpi_id = v_kf and t.month_year = v_ym
    and coalesce(t.level_order, 1) = 1 and t.unit_id is null and t.team_id is null and t.sector_id is null;

  v_meta := case when coalesce(v_meta_ind, 0) > 0 then v_meta_ind else nullif(v_meta_emp, 0) end;
  v_esp := case when v_meta > 0 and v_total > 0 then v_meta * v_pass / v_total end;

  select count(*) into v_fontes from public.cockpit_fontes f where f.company_id = p_company and f.rotina = 'vendas';

  return jsonb_build_object(
    'kpis', jsonb_build_object('fat', v_kf, 'vendas', v_kv),
    'dia', jsonb_build_object('data', p_dia, 'fat', v_dia_fat, 'vendas', v_dia_vendas, 'lancamentos', v_dia_n),
    'mes', jsonb_build_object(
      'inicio', v_ini, 'fat', v_fat, 'vendas', v_vendas, 'meta', v_meta,
      'esperado', round(v_esp, 2),
      'ritmo', case when v_esp > 0 then round(v_fat / v_esp, 4) end,
      'pct_meta', case when v_meta > 0 then round(v_fat / v_meta, 4) end,
      'falta', case when v_meta > 0 then greatest(v_meta - v_fat, 0) end,
      'dias_total', v_total, 'dias_passados', v_pass, 'dias_restantes', v_total - v_pass,
      'por_dia', case when v_meta > 0 and v_total - v_pass > 0 then round(greatest(v_meta - v_fat, 0) / (v_total - v_pass), 2) end,
      'media_dia', case when v_pass > 0 then round(v_fat / v_pass, 2) end,
      'projecao', case when v_pass > 0 then round(v_fat / v_pass * v_total, 2) end
    ),
    'pessoas', v_pessoas,
    'com_meta_individual', exists (select 1 from jsonb_array_elements(v_pessoas) x where (x->>'meta')::numeric > 0),
    'abaixo_85', coalesce((
      select jsonb_agg(x order by (x->>'ritmo')::numeric)
      from jsonb_array_elements(v_pessoas) x
      where (x->>'meta')::numeric > 0 and x->>'ritmo' is not null and round((x->>'ritmo')::numeric * 100) < 85
    ), '[]'::jsonb),
    -- ligação com o sistema (regra da vigia). Sem ligação registrada: atrasado = false.
    'ligado', v_fontes > 0,
    'atrasado', exists (select 1 from public.cockpit_fontes f
                        where f.company_id = p_company and f.rotina = 'vendas'
                          and public.cockpit_fonte_atrasada(p_company, coalesce(f.ultima_leitura_boa, f.criado_em))),
    'valem_ate', (select min(f.ultima_leitura_boa) from public.cockpit_fontes f where f.company_id = p_company and f.rotina = 'vendas')
  );
end;
$$;

revoke all on function public.cockpit_numeros_mes(uuid, date) from public, anon, authenticated;
grant execute on function public.cockpit_numeros_mes(uuid, date) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Lista fixa de ações
-- ---------------------------------------------------------------------------
-- A regra de cada código está em cockpit_leitura_semana_gerar (abaixo). Aqui ficam o texto, a explicação
-- e a prioridade (menor = mais importante). Linha nova sem regra correspondente no código nunca acende.
-- {chaves} são trocadas pelos números da semana.
create table if not exists public.cockpit_acoes (
  codigo text primary key,
  prioridade int not null,
  regra text not null,
  texto text not null,
  porque text not null,
  -- ação sobre um vendedor (o vendedor vê no painel dele). Na leitura, cada código entra uma vez só.
  por_vendedor boolean not null default false,
  ativo boolean not null default true,
  atualizado_em timestamptz not null default now()
);

comment on table public.cockpit_acoes is
  'Cockpit do Diretor: lista fixa das ações da leitura da semana. A regra que acende cada código está em cockpit_leitura_semana_gerar.';

alter table public.cockpit_acoes enable row level security;
drop policy if exists "cockpit_acoes_staff_le" on public.cockpit_acoes;
create policy "cockpit_acoes_staff_le" on public.cockpit_acoes for select to authenticated using ((select public.gv_is_staff()));
drop policy if exists "cockpit_acoes_admin_grava" on public.cockpit_acoes;
create policy "cockpit_acoes_admin_grava" on public.cockpit_acoes for update to authenticated
  using (public.is_staff_admin_or_master()) with check (public.is_staff_admin_or_master());
revoke all on public.cockpit_acoes from anon;
grant select, update on public.cockpit_acoes to authenticated;
grant all on public.cockpit_acoes to service_role;

insert into public.cockpit_acoes (codigo, prioridade, por_vendedor, regra, texto, porque) values
  ('DADO_ATRASADO', 10, false,
   'Alguma ligação de vendas com o sistema passou 1 dia útil inteiro sem leitura boa (mesma regra da vigia).',
   'Antes de decidir com estes números, conferir as vendas da semana no seu sistema: a leitura automática atrasou e a UNV já está verificando a ligação.',
   'Entrou porque a última leitura boa do sistema de vendas foi em {desde}.'),
  ('VENDEDOR_ABAIXO_70', 20, true,
   'Vendedor com meta no mês e ritmo do mês abaixo de 70% do esperado até o domingo da semana.',
   'Sentar 15 minutos com {nome} e revisar juntos cada orçamento em aberto.',
   'Entrou porque {nome} está em {pct} do ritmo do mês, menos de 70%.'),
  ('ORCAMENTOS_PARADOS', 30, false,
   'Há orçamento em aberto sem mudança há 7 dias ou mais, lido do sistema de vendas.',
   'Retomar os {n} orçamentos parados há 7 dias ou mais, do maior pro menor. Somam {valor}.',
   'Entrou porque há {n} orçamentos sem avanço há 7 dias ou mais.'),
  ('FALTA_POR_DIA_ALTA', 40, false,
   'Mês em andamento, abaixo da meta, e o que falta por dia útil é 30% ou mais acima da média vendida por dia útil até aqui.',
   'Combinar com o time a meta de cada dia até o fim do mês: faltam {falta} em {dias}, {por_dia} por dia.',
   'Entrou porque o que falta por dia útil ({por_dia}) está bem acima da média vendida por dia útil até aqui ({media_dia}).'),
  ('VENDEDOR_ABAIXO_85', 50, true,
   'Vendedor com meta no mês e ritmo do mês de 70% a 84% do esperado.',
   'Acompanhar {nome} de perto esta semana: olhar juntos, na quarta, as vendas e os orçamentos em aberto.',
   'Entrou porque {nome} está em {pct} do ritmo do mês, abaixo de 85%.'),
  ('TICKET_CAINDO', 70, false,
   'Ticket médio da semana 15% ou mais abaixo do ticket das 4 semanas anteriores (com 3 vendas ou mais na semana).',
   'Revisar descontos e a oferta: o ticket médio da semana foi {ticket}, contra {ticket_ant} nas 4 semanas anteriores.',
   'Entrou porque o ticket médio caiu {queda}.'),
  ('SEMANA_CAIU', 80, false,
   'Vendido na semana 20% ou mais abaixo do vendido na semana anterior.',
   'Rever com o time a lista de contatos desta semana: a semana passada vendeu {queda} menos que a anterior.',
   'Entrou porque o vendido caiu de {antes} para {agora}.'),
  ('MES_ABAIXO_RITMO', 90, false,
   'Mês em andamento com ritmo abaixo de 85% do esperado.',
   'Escolher com o time os 10 clientes com mais chance de fechar e falar com todos até quarta-feira.',
   'Entrou porque o mês está em {ritmo} do ritmo esperado.'),
  ('MES_NO_RITMO', 100, false,
   'Mês em andamento com ritmo de 100% ou mais do esperado.',
   'Combinar com o time um segundo alvo pro mês: no ritmo atual, o mês fecha em {projecao}.',
   'Entrou porque o mês está em {ritmo} do ritmo esperado, no ritmo ou acima dele.'),
  ('PADRAO_ITEM_A_MAIS', 900, false,
   'Sempre acende. Só entra quando as regras acima não completam 3 ações.',
   'Oferecer um item a mais em cada venda da semana.',
   'Entrou por ser uma das ações padrão, usadas quando as regras acima não completam 3.'),
  ('PADRAO_RECOMPRA', 910, false,
   'Sempre acende. Só entra quando as regras acima não completam 3 ações.',
   'Separar 10 clientes que compraram há mais de 60 dias e falar com eles esta semana.',
   'Entrou por ser uma das ações padrão, usadas quando as regras acima não completam 3.'),
  ('PADRAO_REUNIAO', 920, false,
   'Sempre acende. Só entra quando as regras acima não completam 3 ações.',
   'Fazer 15 minutos com o time na segunda, olhando juntos este painel e a meta do dia.',
   'Entrou por ser uma das ações padrão, usadas quando as regras acima não completam 3.')
on conflict (codigo) do nothing;

-- ---------------------------------------------------------------------------
-- 3. Leituras da semana e chaves gerais
-- ---------------------------------------------------------------------------
create table if not exists public.cockpit_leituras_semana (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.onboarding_companies(id) on delete cascade,
  semana_ini date not null,
  semana_fim date not null,
  -- números da semana, da anterior, do mês e de cada vendedor (ver cockpit_leitura_semana_gerar)
  dados jsonb not null,
  -- as 3 ações: [{codigo, texto, porque, vendedor}]
  acoes jsonb not null default '[]'::jsonb,
  -- mensagem pro grupo de gestão (o que o dono recebe quando o envio for ligado)
  texto text not null,
  gerada_em timestamptz not null default now(),
  enviado_em timestamptz,
  envio_resultado jsonb,
  ligacao_tarefa_id uuid,
  unique (company_id, semana_ini)
);

comment on table public.cockpit_leituras_semana is
  'Cockpit do Diretor: leitura de cada semana fechada (segunda a domingo), por regra, sem IA. A tela lê pela RPC cockpit_leitura_semana.';

alter table public.cockpit_leituras_semana enable row level security;
drop policy if exists "cockpit_leituras_staff_le" on public.cockpit_leituras_semana;
create policy "cockpit_leituras_staff_le" on public.cockpit_leituras_semana for select to authenticated using ((select public.gv_is_staff()));
revoke all on public.cockpit_leituras_semana from anon;
grant select on public.cockpit_leituras_semana to authenticated;
grant all on public.cockpit_leituras_semana to service_role;

create table if not exists public.cockpit_avisos_config (
  id boolean primary key default true check (id),
  -- envio da leitura da semana no grupo de gestão: DESLIGADO até o Fabrício aprovar o texto
  leitura_semana_envio boolean not null default false,
  -- tarefa de ligação de 20 minutos (2 semanas seguidas abaixo de 80%). Interna: o cliente não vê.
  ligacao_tarefa boolean not null default true,
  atualizado_em timestamptz not null default now()
);
insert into public.cockpit_avisos_config (id) values (true) on conflict (id) do nothing;

alter table public.cockpit_avisos_config enable row level security;
drop policy if exists "cockpit_avisos_config_staff_le" on public.cockpit_avisos_config;
create policy "cockpit_avisos_config_staff_le" on public.cockpit_avisos_config for select to authenticated using ((select public.gv_is_staff()));
drop policy if exists "cockpit_avisos_config_admin_grava" on public.cockpit_avisos_config;
create policy "cockpit_avisos_config_admin_grava" on public.cockpit_avisos_config for update to authenticated
  using (public.is_staff_admin_or_master()) with check (public.is_staff_admin_or_master());
revoke all on public.cockpit_avisos_config from anon;
grant select, update on public.cockpit_avisos_config to authenticated;
grant all on public.cockpit_avisos_config to service_role;

-- ---------------------------------------------------------------------------
-- 4. Gerar a leitura de uma semana
-- ---------------------------------------------------------------------------
-- Semana = segunda a domingo. Sem p_semana_ini: a última semana fechada (a de antes da segunda de hoje).
-- "Pedia" (esperado da semana) = meta do mês de cada vendedor ÷ dias úteis do mês, somada nos dias úteis
-- da semana (mesma conta da tela). Sem meta individual no mês, vale a meta da empresa.
-- p_simular = true devolve tudo sem gravar.
create or replace function public.cockpit_leitura_semana_gerar(p_company uuid, p_semana_ini date default null, p_simular boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_ini date;
  v_fim date;
  v_ini_ant date;
  v_fim_ant date;
  v_kf uuid;
  v_kv uuid;
  v_sab boolean;
  v_dom boolean;
  v_fer boolean;
  v_uteis int;
  v_lanc int;
  v_pessoas jsonb;
  v_fat numeric; v_qtd numeric; v_fat_ant numeric; v_qtd_ant numeric;
  v_esp numeric; v_esp_ant numeric;
  v_fat_4s numeric; v_qtd_4s numeric;
  v_ticket numeric; v_ticket_4s numeric;
  v_mes jsonb;
  v_orc jsonb;
  v_cand jsonb := '[]'::jsonb;
  v_acoes jsonb;
  v_dados jsonb;
  v_texto text;
  v_m jsonb;
  v_pct numeric; v_pct_ant numeric;
  v_var numeric;
  v_atras text;
  v_lin text[];
  v_id uuid;
  r record;
  dm text := 'DD/MM';
begin
  v_ini := date_trunc('week', coalesce(p_semana_ini, v_hoje - 7))::date;
  v_fim := v_ini + 6;
  v_ini_ant := v_ini - 7;
  v_fim_ant := v_ini - 1;

  select k.kf, k.kv into v_kf, v_kv from public.cockpit_kpis(p_company) k;
  select coalesce(g.include_saturday, false), coalesce(g.include_sunday, false), coalesce(g.include_holidays, false)
    into v_sab, v_dom, v_fer
  from public.company_daily_goal_settings g where g.company_id = p_company limit 1;
  v_sab := coalesce(v_sab, false); v_dom := coalesce(v_dom, false); v_fer := coalesce(v_fer, false);

  select count(*) into v_uteis
  from generate_series(v_ini, v_fim, interval '1 day') d
  where public.cockpit_dia_util(d::date, v_sab, v_dom, v_fer);

  -- esperado por dia útil de cada vendedor (e da empresa, sp = null) nas duas semanas
  create temp table if not exists _cockpit_esp (sp uuid, d date, v numeric) on commit drop;
  truncate _cockpit_esp;
  insert into _cockpit_esp (sp, d, v)
  with dias as (
    select d::date d, date_trunc('month', d)::date m
    from generate_series(v_ini_ant, v_fim, interval '1 day') d
    where public.cockpit_dia_util(d::date, v_sab, v_dom, v_fer)
  ), tot as (
    select mm.m, count(*) filter (where public.cockpit_dia_util(x::date, v_sab, v_dom, v_fer)) n
    from (select distinct m from dias) mm,
         generate_series(mm.m, (mm.m + interval '1 month' - interval '1 day')::date, interval '1 day') x
    group by mm.m
  ), metas as (
    select (t.month_year || '-01')::date m, t.salesperson_id sp, sum(t.target_value) v
    from public.kpi_monthly_targets t
    where t.company_id = p_company and t.kpi_id = v_kf
      and t.month_year in (select to_char(m, 'YYYY-MM') from tot)
      and coalesce(t.level_order, 1) = 1 and t.unit_id is null and t.team_id is null and t.sector_id is null
    group by 1, 2
    having sum(t.target_value) > 0
  )
  select me.sp, dias.d, me.v / nullif(tot.n, 0)
  from dias join tot on tot.m = dias.m join metas me on me.m = dias.m;

  -- vendedores: fora do ranking não entram
  with s as (
    select s.id, s.name, s.is_active from public.company_salespeople s
    where s.company_id = p_company and not coalesce(s.exclude_from_ranking, false)
  ), v as (
    select e.salesperson_id sp,
           coalesce(sum(e.value) filter (where e.kpi_id = v_kf and e.entry_date between v_ini and v_fim), 0) fat,
           coalesce(sum(e.value) filter (where e.kpi_id = v_kv and e.entry_date between v_ini and v_fim), 0) qtd,
           coalesce(sum(e.value) filter (where e.kpi_id = v_kf and e.entry_date between v_ini_ant and v_fim_ant), 0) fat_ant
    from public.kpi_entries e
    where e.company_id = p_company and e.kpi_id in (v_kf, v_kv) and e.entry_date between v_ini_ant and v_fim
    group by 1
  ), x as (
    select s.id, public.cockpit_nome(s.name) nome, coalesce(v.fat, 0) fat, coalesce(v.qtd, 0) qtd, coalesce(v.fat_ant, 0) fat_ant,
           (select sum(e.v) from _cockpit_esp e where e.sp = s.id and e.d between v_ini and v_fim) esp,
           (select sum(e.v) from _cockpit_esp e where e.sp = s.id and e.d between v_ini_ant and v_fim_ant) esp_ant
    from s left join v on v.sp = s.id
    where s.is_active or coalesce(v.fat, 0) <> 0 or coalesce(v.fat_ant, 0) <> 0
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'nome', nome, 'fat', fat, 'vendas', qtd, 'esp', round(esp, 2),
           'pct', case when esp > 0 then round(fat / esp, 4) end,
           'pct_ant', case when esp_ant > 0 then round(fat_ant / esp_ant, 4) end)
         order by case when esp > 0 then fat / esp end nulls last, nome), '[]'::jsonb)
    into v_pessoas
  from x where fat <> 0 or coalesce(esp, 0) > 0;

  -- time: todas as vendas (inclusive sem vendedor)
  select coalesce(sum(value) filter (where kpi_id = v_kf and entry_date between v_ini and v_fim), 0),
         coalesce(sum(value) filter (where kpi_id = v_kv and entry_date between v_ini and v_fim), 0),
         coalesce(sum(value) filter (where kpi_id = v_kf and entry_date between v_ini_ant and v_fim_ant), 0),
         coalesce(sum(value) filter (where kpi_id = v_kv and entry_date between v_ini_ant and v_fim_ant), 0),
         coalesce(sum(value) filter (where kpi_id = v_kf and entry_date between v_ini - 28 and v_ini - 1), 0),
         coalesce(sum(value) filter (where kpi_id = v_kv and entry_date between v_ini - 28 and v_ini - 1), 0)
    into v_fat, v_qtd, v_fat_ant, v_qtd_ant, v_fat_4s, v_qtd_4s
  from public.kpi_entries
  where company_id = p_company and kpi_id in (v_kf, v_kv) and entry_date between v_ini - 28 and v_fim;

  -- esperado do time: soma das metas individuais; sem nenhuma, a meta da empresa
  select coalesce(sum(v) filter (where sp is not null and d between v_ini and v_fim), 0),
         coalesce(sum(v) filter (where sp is not null and d between v_ini_ant and v_fim_ant), 0)
    into v_esp, v_esp_ant from _cockpit_esp;
  if v_esp = 0 then select sum(v) into v_esp from _cockpit_esp where sp is null and d between v_ini and v_fim; end if;
  if v_esp_ant = 0 then select sum(v) into v_esp_ant from _cockpit_esp where sp is null and d between v_ini_ant and v_fim_ant; end if;
  v_esp := nullif(v_esp, 0); v_esp_ant := nullif(v_esp_ant, 0);
  v_pct := case when v_esp > 0 then v_fat / v_esp end;
  v_pct_ant := case when v_esp_ant > 0 then v_fat_ant / v_esp_ant end;
  v_var := case when v_fat_ant > 0 then v_fat / v_fat_ant - 1 end;
  v_ticket := case when v_qtd > 0 then v_fat / v_qtd end;
  select count(*) into v_lanc from public.kpi_entries where company_id = p_company and entry_date between v_ini and v_fim;
  v_ticket_4s := case when v_qtd_4s > 0 then v_fat_4s / v_qtd_4s end;

  -- mês até o domingo da semana
  v_mes := public.cockpit_numeros_mes(p_company, v_fim);
  v_m := v_mes->'mes';

  -- orçamentos parados (só quando a empresa tem leitura de orçamentos, como no painel)
  if exists (select 1 from public.cockpit_fontes f where f.company_id = p_company and f.rotina = 'orcamentos' and f.ultima_leitura_boa is not null) then
    select jsonb_build_object('n', count(*), 'valor', coalesce(sum(o.valor), 0)) into v_orc
    from public.cockpit_orcamentos o
    where o.company_id = p_company and o.aberto and v_hoje - (o.ultima_mudanca at time zone 'America/Sao_Paulo')::date >= 7;
  end if;

  v_dados := jsonb_build_object(
    'semana', jsonb_build_object('ini', v_ini, 'fim', v_fim, 'dias_uteis', v_uteis, 'lancamentos', v_lanc, 'fat', v_fat, 'vendas', v_qtd,
                                 'esp', round(v_esp, 2), 'pct', round(v_pct, 4), 'ticket', round(v_ticket, 2)),
    'anterior', jsonb_build_object('ini', v_ini_ant, 'fim', v_fim_ant, 'fat', v_fat_ant, 'vendas', v_qtd_ant,
                                   'esp', round(v_esp_ant, 2), 'pct', round(v_pct_ant, 4), 'variacao', round(v_var, 4)),
    'ticket_4s', round(v_ticket_4s, 2),
    'mes', v_m,
    'mes_pessoas', v_mes->'pessoas',
    'pessoas', v_pessoas,
    'orcamentos', v_orc,
    'atrasado', coalesce((v_mes->>'atrasado')::boolean, false),
    'valem_ate', v_mes->'valem_ate'
  );

  -- ---------------- regras das ações ----------------
  -- cada candidata: {codigo, ordem, vendedor, vars}
  if (v_dados->>'atrasado')::boolean then
    v_cand := v_cand || jsonb_build_object('codigo', 'DADO_ATRASADO', 'ordem', 0, 'vars', jsonb_build_object(
      'desde', coalesce(to_char((v_mes->>'valem_ate')::timestamptz at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24:MI'), 'nenhuma leitura ainda')));
  end if;

  for r in
    select x->>'id' id, x->>'nome' nome, (x->>'ritmo')::numeric ritmo
    from jsonb_array_elements(v_mes->'pessoas') x
    where (x->>'meta')::numeric > 0 and x->>'ritmo' is not null
  loop
    if round(r.ritmo * 100) < 70 then
      v_cand := v_cand || jsonb_build_object('codigo', 'VENDEDOR_ABAIXO_70', 'ordem', r.ritmo, 'vendedor', r.id,
        'vars', jsonb_build_object('nome', r.nome, 'pct', public.cockpit_pct(r.ritmo)));
    elsif round(r.ritmo * 100) < 85 then
      v_cand := v_cand || jsonb_build_object('codigo', 'VENDEDOR_ABAIXO_85', 'ordem', r.ritmo, 'vendedor', r.id,
        'vars', jsonb_build_object('nome', r.nome, 'pct', public.cockpit_pct(r.ritmo)));
    end if;
  end loop;

  if coalesce((v_orc->>'n')::int, 0) > 0 then
    v_cand := v_cand || jsonb_build_object('codigo', 'ORCAMENTOS_PARADOS', 'ordem', 0, 'vars', jsonb_build_object(
      'n', v_orc->>'n', 'valor', public.cockpit_brl((v_orc->>'valor')::numeric)));
  end if;

  if (v_m->>'meta')::numeric > 0 and (v_m->>'dias_restantes')::int > 0
     and (v_m->>'fat')::numeric < (v_m->>'meta')::numeric
     and (v_m->>'media_dia')::numeric > 0 and (v_m->>'por_dia')::numeric >= 1.3 * (v_m->>'media_dia')::numeric then
    v_cand := v_cand || jsonb_build_object('codigo', 'FALTA_POR_DIA_ALTA', 'ordem', 0, 'vars', jsonb_build_object(
      'falta', public.cockpit_brl((v_m->>'falta')::numeric),
      'dias', (v_m->>'dias_restantes') || case when (v_m->>'dias_restantes')::int = 1 then ' dia útil' else ' dias úteis' end,
      'por_dia', public.cockpit_brl((v_m->>'por_dia')::numeric),
      'media_dia', public.cockpit_brl((v_m->>'media_dia')::numeric)));
  end if;

  if v_qtd >= 3 and v_ticket_4s > 0 and v_ticket <= 0.85 * v_ticket_4s then
    v_cand := v_cand || jsonb_build_object('codigo', 'TICKET_CAINDO', 'ordem', 0, 'vars', jsonb_build_object(
      'ticket', public.cockpit_brl(v_ticket), 'ticket_ant', public.cockpit_brl(v_ticket_4s),
      'queda', public.cockpit_pct(1 - v_ticket / v_ticket_4s)));
  end if;

  if v_fat_ant > 0 and v_fat <= 0.8 * v_fat_ant then
    v_cand := v_cand || jsonb_build_object('codigo', 'SEMANA_CAIU', 'ordem', 0, 'vars', jsonb_build_object(
      'queda', public.cockpit_pct(1 - v_fat / v_fat_ant), 'antes', public.cockpit_brl(v_fat_ant), 'agora', public.cockpit_brl(v_fat)));
  end if;

  if (v_m->>'ritmo') is not null and (v_m->>'dias_restantes')::int > 0 then
    if round((v_m->>'ritmo')::numeric * 100) < 85 then
      v_cand := v_cand || jsonb_build_object('codigo', 'MES_ABAIXO_RITMO', 'ordem', 0, 'vars', jsonb_build_object(
        'ritmo', public.cockpit_pct((v_m->>'ritmo')::numeric)));
    elsif round((v_m->>'ritmo')::numeric * 100) >= 100 then
      v_cand := v_cand || jsonb_build_object('codigo', 'MES_NO_RITMO', 'ordem', 0, 'vars', jsonb_build_object(
        'ritmo', public.cockpit_pct((v_m->>'ritmo')::numeric), 'projecao', public.cockpit_brl((v_m->>'projecao')::numeric)));
    end if;
  end if;

  v_cand := v_cand || jsonb_build_object('codigo', 'PADRAO_ITEM_A_MAIS', 'ordem', 0, 'vars', '{}'::jsonb)
                    || jsonb_build_object('codigo', 'PADRAO_RECOMPRA', 'ordem', 0, 'vars', '{}'::jsonb)
                    || jsonb_build_object('codigo', 'PADRAO_REUNIAO', 'ordem', 0, 'vars', '{}'::jsonb);

  -- as 3 de maior prioridade: cada código entra uma vez só e cada vendedor aparece em uma ação só
  v_acoes := '[]'::jsonb;
  for r in
    select x->>'codigo' codigo, x->>'vendedor' vendedor, x->'vars' vars, a.texto, a.porque
    from jsonb_array_elements(v_cand) x
    join public.cockpit_acoes a on a.codigo = x->>'codigo' and a.ativo
    order by a.prioridade, coalesce((x->>'ordem')::numeric, 0), x->>'vendedor'
  loop
    exit when jsonb_array_length(v_acoes) >= 3;
    continue when exists (select 1 from jsonb_array_elements(v_acoes) e
                          where e->>'codigo' = r.codigo or (r.vendedor is not null and e->>'vendedor' = r.vendedor));
    v_acoes := v_acoes || jsonb_build_object('codigo', r.codigo, 'vendedor', r.vendedor,
      'texto', public.cockpit_preencher(r.texto, r.vars), 'porque', public.cockpit_preencher(r.porque, r.vars));
  end loop;

  -- ---------------- texto pro grupo de gestão ----------------
  v_lin := array['*Leitura da semana, ' || to_char(v_ini, dm) || ' a ' || to_char(v_fim, dm) || '*', ''];
  v_lin := v_lin || ('Vendido na semana: ' || public.cockpit_brl(v_fat)
    || case when v_kv is not null then ' em ' || round(v_qtd)::int || case when round(v_qtd) = 1 then ' venda' else ' vendas' end else '' end
    || case when v_pct is not null then ', ' || public.cockpit_pct(v_pct) || ' do que a semana pedia' else '' end || '.');
  if v_uteis = 0 then v_lin := v_lin || 'A semana não teve dia útil pela configuração da empresa.'::text; end if;
  v_lin := v_lin || ('Semana anterior: ' || public.cockpit_brl(v_fat_ant)
    || case when v_var is not null then ' (' || case when v_var >= 0 then '+' else '-' end || public.cockpit_pct(abs(v_var)) || ')' else '' end || '.');
  v_lin := v_lin || ''::text;

  if (v_m->>'meta')::numeric > 0 then
    v_lin := v_lin || ('No mês: ' || public.cockpit_brl((v_m->>'fat')::numeric) || ' de ' || public.cockpit_brl((v_m->>'meta')::numeric)
      || ' (' || public.cockpit_pct((v_m->>'pct_meta')::numeric) || ' da meta)'
      || case when v_m->>'ritmo' is not null then ', ' || public.cockpit_pct((v_m->>'ritmo')::numeric) || ' do ritmo esperado' else '' end || '.');
    if (v_m->>'fat')::numeric >= (v_m->>'meta')::numeric then
      v_lin := v_lin || 'Meta do mês batida.'::text;
    elsif (v_m->>'dias_restantes')::int > 0 then
      v_lin := v_lin || ('Pra bater a meta: ' || public.cockpit_brl((v_m->>'por_dia')::numeric) || ' por dia útil '
        || case when (v_m->>'dias_restantes')::int = 1 then 'no 1 dia útil que falta.' else 'nos ' || (v_m->>'dias_restantes') || ' dias úteis que faltam.' end);
    end if;
  else
    v_lin := v_lin || ('No mês: ' || public.cockpit_brl((v_m->>'fat')::numeric) || '. Sem meta cadastrada pra comparar.');
  end if;
  v_lin := v_lin || ''::text;

  if exists (select 1 from jsonb_array_elements(v_pessoas) x where (x->>'esp')::numeric > 0) then
    select 'Ficaram pra trás na semana: ' || string_agg((x->>'nome') || ' (' || public.cockpit_pct((x->>'pct')::numeric) || ')', ', '
             order by (x->>'pct')::numeric) || '.'
      into v_atras
    from jsonb_array_elements(v_pessoas) x
    where (x->>'esp')::numeric > 0 and round((x->>'pct')::numeric * 100) < 85;
    v_lin := v_lin || coalesce(v_atras, 'Ninguém com meta ficou abaixo de 85% do que a semana pedia.');
    v_lin := v_lin || ''::text;
  end if;

  v_lin := v_lin || '3 ações pra esta semana:'::text;
  for r in select a->>'texto' t, row_number() over () i from jsonb_array_elements(v_acoes) a loop
    v_lin := v_lin || (r.i || '. ' || r.t);
  end loop;

  if (v_dados->>'atrasado')::boolean then
    v_lin := v_lin || ''::text || 'Atenção: a leitura do sistema de vendas atrasou, então os números acima podem estar incompletos.'::text;
  elsif v_mes->>'valem_ate' is not null then
    v_lin := v_lin || ''::text || ('Números lidos do sistema de vendas até '
      || to_char((v_mes->>'valem_ate')::timestamptz at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24:MI') || '.');
  end if;
  v_texto := array_to_string(v_lin, E'\n');

  if not p_simular then
    insert into public.cockpit_leituras_semana as l (company_id, semana_ini, semana_fim, dados, acoes, texto)
    values (p_company, v_ini, v_fim, v_dados, v_acoes, v_texto)
    on conflict (company_id, semana_ini) do update
      set dados = excluded.dados, acoes = excluded.acoes, texto = excluded.texto, gerada_em = now()
      where l.enviado_em is null  -- leitura já enviada não muda
    returning id into v_id;
  end if;

  return jsonb_build_object('id', v_id, 'simulado', p_simular, 'semana_ini', v_ini, 'semana_fim', v_fim,
                            'dados', v_dados, 'acoes', v_acoes, 'texto', v_texto);
end;
$$;

revoke all on function public.cockpit_leitura_semana_gerar(uuid, date, boolean) from public, anon, authenticated;
grant execute on function public.cockpit_leitura_semana_gerar(uuid, date, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Alerta de ligação
-- ---------------------------------------------------------------------------
-- 2 semanas fechadas seguidas abaixo de 80% do que a semana pedia (time inteiro) -> tarefa interna de
-- ligação de 20 minutos no projeto do Cockpit, pro consultor do projeto (sem ele: CS do projeto, consultor
-- ou CS da empresa). Não cria se já houver uma tarefa dessas aberta no projeto, nem com a leitura do sistema
-- de vendas atrasada (número baixo por falta de leitura não é venda baixa).
create or replace function public.cockpit_ligacao_alerta(p_company uuid, p_leitura jsonb, p_simular boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_pct numeric := (p_leitura->'dados'->'semana'->>'pct')::numeric;
  v_pct_ant numeric := (p_leitura->'dados'->'anterior'->>'pct')::numeric;
  v_proj record;
  v_resp uuid;
  v_task uuid;
  v_prazo date := v_hoje + 1;
  v_emp text;
begin
  if v_pct is null or v_pct_ant is null or round(v_pct * 100) >= 80 or round(v_pct_ant * 100) >= 80 then
    return jsonb_build_object('criada', false, 'motivo', 'não ficou 2 semanas seguidas abaixo de 80%');
  end if;
  -- número baixo por leitura atrasada não é venda baixa: com a ligação atrasada, não cria
  if coalesce((p_leitura->'dados'->>'atrasado')::boolean, false) then
    return jsonb_build_object('criada', false, 'motivo', 'leitura do sistema de vendas atrasada');
  end if;
  if not coalesce((select ligacao_tarefa from public.cockpit_avisos_config where id), true) then
    return jsonb_build_object('criada', false, 'motivo', 'tarefa de ligação desligada em cockpit_avisos_config');
  end if;

  select p.id, p.consultant_id, p.cs_id into v_proj
  from public.onboarding_projects p
  where p.onboarding_company_id = p_company and coalesce(p.status, '') not in ('closed', 'completed')
    and public.cockpit_eh_produto(p.product_id, p.product_name)
  order by p.created_at desc limit 1;
  if v_proj.id is null then
    return jsonb_build_object('criada', false, 'motivo', 'empresa sem projeto do Cockpit em andamento');
  end if;

  if exists (select 1 from public.onboarding_tasks t
             where t.project_id = v_proj.id and 'cockpit_ligacao' = any (t.tags)
               and t.status in ('pending', 'in_progress')) then
    return jsonb_build_object('criada', false, 'motivo', 'já existe tarefa de ligação aberta no projeto');
  end if;

  select c.name, coalesce(v_proj.consultant_id, v_proj.cs_id, c.consultant_id, c.cs_id) into v_emp, v_resp
  from public.onboarding_companies c where c.id = p_company;

  -- prazo: próximo dia útil (segunda a sexta, fora de feriado nacional)
  while not public.cockpit_dia_util(v_prazo, false, false, false) loop v_prazo := v_prazo + 1; end loop;

  if p_simular then
    return jsonb_build_object('criada', false, 'simulado', true, 'projeto', v_proj.id, 'responsavel', v_resp, 'prazo', v_prazo);
  end if;

  insert into public.onboarding_tasks
    (project_id, title, description, due_date, start_date, status, priority, responsible_staff_id, is_internal, estimated_hours, tags, sort_order)
  values (
    v_proj.id,
    'Ligação de 20 minutos com o dono (Cockpit do Diretor)',
    'Aviso por regra do Cockpit do Diretor: o time da ' || coalesce(v_emp, 'empresa') || ' ficou abaixo de 80% do que a semana pedia em 2 semanas seguidas.' || E'\n'
      || '- Semana de ' || to_char((p_leitura->'dados'->'anterior'->>'ini')::date, 'DD/MM') || ' a ' || to_char((p_leitura->'dados'->'anterior'->>'fim')::date, 'DD/MM')
      || ': ' || public.cockpit_pct(v_pct_ant) || E'\n'
      || '- Semana de ' || to_char((p_leitura->'dados'->'semana'->>'ini')::date, 'DD/MM') || ' a ' || to_char((p_leitura->'dados'->'semana'->>'fim')::date, 'DD/MM')
      || ': ' || public.cockpit_pct(v_pct) || E'\n\n'
      || 'Ligar pro dono, 20 minutos, sem consultoria: entender o que travou e mostrar onde olhar no painel (Leitura da semana e Vendedores). '
      || 'Registrar nesta tarefa o que foi combinado.',
    v_prazo, v_hoje, 'pending', 'high', v_resp, true, 0.33, array['cockpit_ligacao'], 0)
  returning id into v_task;

  return jsonb_build_object('criada', true, 'tarefa', v_task, 'projeto', v_proj.id, 'responsavel', v_resp, 'prazo', v_prazo);
end;
$$;

revoke all on function public.cockpit_ligacao_alerta(uuid, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.cockpit_ligacao_alerta(uuid, jsonb, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 6. Rodada de segunda: leitura de cada empresa do Cockpit + alerta de ligação
-- ---------------------------------------------------------------------------
create or replace function public.cockpit_leitura_semana_rodar(p_simular boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  r record;
  v_l jsonb;
  v_a jsonb;
  v_out jsonb := '[]'::jsonb;
begin
  for r in
    select distinct c.id, c.name
    from public.onboarding_companies c
    where c.status = 'active' and public.cockpit_empresa_ativa(c.id)
    order by c.name
  loop
    begin
      v_l := public.cockpit_leitura_semana_gerar(r.id, null, p_simular);
      v_a := public.cockpit_ligacao_alerta(r.id, v_l, p_simular);
      if not p_simular and (v_a->>'criada')::boolean then
        update public.cockpit_leituras_semana set ligacao_tarefa_id = (v_a->>'tarefa')::uuid where id = (v_l->>'id')::uuid;
      end if;
      v_out := v_out || jsonb_build_object('empresa', r.name, 'semana', v_l->'semana_ini', 'acoes', jsonb_array_length(v_l->'acoes'), 'ligacao', v_a);
    exception when others then
      v_out := v_out || jsonb_build_object('empresa', r.name, 'erro', left(sqlerrm, 300));
    end;
  end loop;
  return jsonb_build_object('simulado', p_simular, 'empresas', v_out);
end;
$$;

revoke all on function public.cockpit_leitura_semana_rodar(boolean) from public, anon, authenticated;
grant execute on function public.cockpit_leitura_semana_rodar(boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 7. RPC da tela "Leitura da semana"
-- ---------------------------------------------------------------------------
-- Mesmo acesso do cockpit_painel. Dono e equipe: a leitura inteira. Vendedor: os próprios números, só o
-- percentual dos colegas, e só as ações que são sobre ele. Nada de valor da empresa pro vendedor.
create or replace function public.cockpit_leitura_semana(p_project uuid, p_semana date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_co uuid;
  v_prod text;
  v_pnome text;
  v_papel text;
  v_eu uuid;
  l public.cockpit_leituras_semana;
begin
  if v_uid is null then
    raise exception 'sem acesso a este painel';
  end if;
  select p.onboarding_company_id, p.product_id, p.product_name into v_co, v_prod, v_pnome
  from public.onboarding_projects p where p.id = p_project;
  if v_co is null or not public.cockpit_eh_produto(v_prod, v_pnome) then
    raise exception 'este projeto não é do Cockpit do Diretor';
  end if;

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

  select * into l from public.cockpit_leituras_semana
  where company_id = v_co and (p_semana is null or semana_ini = date_trunc('week', p_semana)::date)
  order by semana_ini desc limit 1;

  return jsonb_build_object(
    'papel', v_papel,
    'eu', v_eu,
    'semanas', coalesce((select jsonb_agg(semana_ini order by semana_ini desc)
                         from (select semana_ini from public.cockpit_leituras_semana where company_id = v_co
                               order by semana_ini desc limit 12) s), '[]'::jsonb),
    'leitura', case when l.id is null then null
      when v_papel = 'dono' then jsonb_build_object(
        'semana_ini', l.semana_ini, 'semana_fim', l.semana_fim, 'gerada_em', l.gerada_em, 'enviado_em', l.enviado_em,
        'dados', l.dados, 'acoes', l.acoes, 'texto', l.texto)
      else jsonb_build_object(
        'semana_ini', l.semana_ini, 'semana_fim', l.semana_fim, 'gerada_em', l.gerada_em,
        'dados', jsonb_build_object(
          'semana', jsonb_build_object('ini', l.dados->'semana'->'ini', 'fim', l.dados->'semana'->'fim', 'dias_uteis', l.dados->'semana'->'dias_uteis'),
          'atrasado', l.dados->'atrasado', 'valem_ate', l.dados->'valem_ate',
          'pessoas', coalesce((
            select jsonb_agg(case when x->>'id' = v_eu::text then x
                                  else jsonb_build_object('nome', x->>'nome', 'pct', x->'pct') end)
            from jsonb_array_elements(l.dados->'pessoas') x), '[]'::jsonb)),
        'acoes', coalesce((select jsonb_agg(a) from jsonb_array_elements(l.acoes) a where a->>'vendedor' = v_eu::text), '[]'::jsonb),
        'texto', null)
      end
  );
end;
$$;

revoke all on function public.cockpit_leitura_semana(uuid, date) from public, anon;
grant execute on function public.cockpit_leitura_semana(uuid, date) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Agenda: segunda, 11h UTC = 8h de Brasília. Gera as leituras e os alertas de ligação.
--    O envio no grupo (quando ligado) sai na rodada seguinte do resumo-gestao-agendado (a cada 5 min).
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'cockpit-leitura-semana') then
      perform cron.unschedule('cockpit-leitura-semana');
    end if;
    perform cron.schedule('cockpit-leitura-semana', '0 11 * * 1', 'select public.cockpit_leitura_semana_rodar();');
  end if;
end;
$$;
