-- Formato novo do Sales Acceleration (30/11/2026)
-- Reunião com tipo, roteiro, formulário obrigatório e tarefas que nascem das respostas.
-- Tudo nasce DESLIGADO: só vale para a empresa com a automação 'formato_novo' ligada à mão
-- em company_automation_settings (cartão no painel de Automações da empresa).

-- 1. Tipos de reunião -------------------------------------------------------
create table if not exists public.reuniao_tipos (
  key text primary key,
  nome text not null,
  fase text not null check (fase in ('implantacao', 'rotina')),
  ordem integer not null default 0,
  duracao_min integer,
  participantes text,
  quando text,
  roteiro jsonb not null default '[]'::jsonb,
  formulario jsonb not null default '[]'::jsonb,
  tarefas jsonb not null default '[]'::jsonb,
  ativo boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.reuniao_tipos enable row level security;

drop policy if exists reuniao_tipos_staff_le on public.reuniao_tipos;
create policy reuniao_tipos_staff_le on public.reuniao_tipos
  for select to authenticated
  using (exists (select 1 from public.onboarding_staff os where os.user_id = auth.uid() and os.is_active = true));

drop policy if exists reuniao_tipos_admin_edita on public.reuniao_tipos;
create policy reuniao_tipos_admin_edita on public.reuniao_tipos
  for all to authenticated
  using (exists (select 1 from public.onboarding_staff os where os.user_id = auth.uid() and os.is_active = true and os.role in ('master', 'admin')))
  with check (exists (select 1 from public.onboarding_staff os where os.user_id = auth.uid() and os.is_active = true and os.role in ('master', 'admin')));

revoke all on public.reuniao_tipos from anon;
grant select, insert, update, delete on public.reuniao_tipos to authenticated;
grant all on public.reuniao_tipos to service_role;

-- 2. Formulário preenchido de cada reunião ----------------------------------
-- Fica fora de onboarding_meeting_notes de propósito: o cliente lê a reunião finalizada
-- pelo portal, e o formulário tem campos que são só da equipe (risco, resistência, objeção).
create table if not exists public.reuniao_formularios (
  meeting_id uuid primary key references public.onboarding_meeting_notes(id) on delete cascade,
  project_id uuid not null,
  tipo_key text not null references public.reuniao_tipos(key),
  respostas jsonb not null default '{}'::jsonb,
  blocos_cumpridos jsonb not null default '[]'::jsonb,
  observacoes text,
  completo boolean not null default false,
  tarefas_criadas integer not null default 0,
  preenchido_por uuid,
  finalizado_em timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists reuniao_formularios_project_idx on public.reuniao_formularios (project_id);

alter table public.reuniao_formularios enable row level security;

drop policy if exists reuniao_formularios_staff_le on public.reuniao_formularios;
create policy reuniao_formularios_staff_le on public.reuniao_formularios
  for select to authenticated
  using (exists (select 1 from public.onboarding_staff os where os.user_id = auth.uid() and os.is_active = true));

-- escrita só pelas funções abaixo
revoke all on public.reuniao_formularios from anon;
revoke all on public.reuniao_formularios from authenticated;
grant select on public.reuniao_formularios to authenticated;
grant all on public.reuniao_formularios to service_role;

-- 3. A chave por empresa -----------------------------------------------------
create or replace function public.formato_novo_ligado(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.onboarding_projects p
    join public.company_automation_settings s on s.company_id = p.onboarding_company_id
    where p.id = p_project_id
      and s.automation_key = 'formato_novo'
      and s.enabled = true
  );
$$;

revoke all on function public.formato_novo_ligado(uuid) from public, anon;
grant execute on function public.formato_novo_ligado(uuid) to authenticated, service_role;

-- 4. Condição de campo (usada em tarefa condicional e em campo obrigatório condicional)
create or replace function public.formato_novo_condicao(p_se jsonb, p_resp jsonb)
returns boolean
language plpgsql
immutable
set search_path = public
as $$
declare
  v text;
  alvo text;
  op text;
  n numeric;
  a numeric;
begin
  if p_se is null or jsonb_typeof(p_se) <> 'object' then
    return true;
  end if;
  v := btrim(coalesce(p_resp ->> (p_se ->> 'campo'), ''));
  alvo := coalesce(p_se ->> 'valor', '');
  op := coalesce(p_se ->> 'op', 'igual');
  if op = 'preenchido' then return v <> ''; end if;
  if op = 'vazio' then return v = ''; end if;
  if op = 'igual' then return lower(v) = lower(alvo); end if;
  if op = 'diferente' then return v <> '' and lower(v) <> lower(alvo); end if;
  if op = 'contem' then return position(lower(alvo) in lower(v)) > 0; end if;
  begin
    n := replace(v, ',', '.')::numeric;
    a := replace(alvo, ',', '.')::numeric;
  exception when others then
    return false;
  end;
  return case op
    when 'menor' then n < a
    when 'menor_igual' then n <= a
    when 'maior' then n > a
    when 'maior_igual' then n >= a
    else false
  end;
end;
$$;

revoke all on function public.formato_novo_condicao(jsonb, jsonb) from public, anon;
grant execute on function public.formato_novo_condicao(jsonb, jsonb) to authenticated, service_role;

-- 5. Salvar rascunho (o consultor preenche durante a reunião) ----------------
create or replace function public.reuniao_formulario_salvar(
  p_meeting_id uuid,
  p_tipo text,
  p_respostas jsonb,
  p_blocos jsonb default '[]'::jsonb,
  p_observacoes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff uuid;
  m record;
begin
  select id into v_staff from public.onboarding_staff where user_id = auth.uid() and is_active = true limit 1;
  if v_staff is null then
    raise exception 'Só a equipe pode preencher o formulário da reunião.';
  end if;
  select id, project_id, is_finalized into m from public.onboarding_meeting_notes where id = p_meeting_id;
  if not found then
    raise exception 'Reunião não encontrada.';
  end if;
  if m.is_finalized then
    raise exception 'Esta reunião já foi finalizada.';
  end if;
  if not public.formato_novo_ligado(m.project_id) then
    raise exception 'O formato novo está desligado para esta empresa.';
  end if;
  if not exists (select 1 from public.reuniao_tipos where key = p_tipo and ativo) then
    raise exception 'Tipo de reunião inválido.';
  end if;

  insert into public.reuniao_formularios (meeting_id, project_id, tipo_key, respostas, blocos_cumpridos, observacoes, preenchido_por)
  values (p_meeting_id, m.project_id, p_tipo, coalesce(p_respostas, '{}'::jsonb), coalesce(p_blocos, '[]'::jsonb), nullif(btrim(coalesce(p_observacoes, '')), ''), v_staff)
  on conflict (meeting_id) do update
    set tipo_key = excluded.tipo_key,
        respostas = excluded.respostas,
        blocos_cumpridos = excluded.blocos_cumpridos,
        observacoes = excluded.observacoes,
        preenchido_por = excluded.preenchido_por,
        updated_at = now();

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.reuniao_formulario_salvar(uuid, text, jsonb, jsonb, text) from public, anon;
grant execute on function public.reuniao_formulario_salvar(uuid, text, jsonb, jsonb, text) to authenticated, service_role;

-- 6. Finalizar a reunião com o formulário e criar as tarefas -----------------
create or replace function public.reuniao_formulario_finalizar(
  p_meeting_id uuid,
  p_tipo text,
  p_respostas jsonb,
  p_blocos jsonb default '[]'::jsonb,
  p_observacoes text default null,
  p_participantes text default null,
  p_gravacao text default null,
  p_no_show boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff uuid;
  m record;
  t record;
  v_consultor uuid;
  v_empresa text;
  v_resp jsonb := coalesce(p_respostas, '{}'::jsonb);
  v_obs text := nullif(btrim(coalesce(p_observacoes, '')), '');
  v_dia text;
  c jsonb;
  tk jsonb;
  k text;
  v_val text;
  v_obrig boolean;
  faltam text[] := '{}';
  v_notes text := '';
  v_titulo text;
  v_quem text;
  v_due date;
  itens text[];
  it text;
  criadas jsonb := '[]'::jsonb;
  v_n integer := 0;
begin
  select id into v_staff from public.onboarding_staff where user_id = auth.uid() and is_active = true limit 1;
  if v_staff is null then
    raise exception 'Só a equipe pode finalizar reunião.';
  end if;

  select * into m from public.onboarding_meeting_notes where id = p_meeting_id for update;
  if not found then
    raise exception 'Reunião não encontrada.';
  end if;
  if m.is_finalized then
    raise exception 'Esta reunião já foi finalizada.';
  end if;
  if not public.formato_novo_ligado(m.project_id) then
    raise exception 'O formato novo está desligado para esta empresa.';
  end if;

  select * into t from public.reuniao_tipos where key = p_tipo and ativo;
  if not found then
    raise exception 'Tipo de reunião inválido.';
  end if;

  select coalesce(p.consultant_id, co.consultant_id), co.name
    into v_consultor, v_empresa
  from public.onboarding_projects p
  left join public.onboarding_companies co on co.id = p.onboarding_company_id
  where p.id = m.project_id;
  v_consultor := coalesce(v_consultor, v_staff);
  v_dia := to_char(m.meeting_date at time zone 'America/Sao_Paulo', 'DD/MM');
  perform set_config('app.formato_novo_finalizando', '1', true);

  -- cliente não compareceu: sem formulário, com tarefa de remarcar
  if coalesce(p_no_show, false) then
    update public.onboarding_meeting_notes
       set notes = coalesce(v_obs, 'Cliente não compareceu à reunião (No Show)'),
           is_finalized = true,
           is_no_show = true
     where id = p_meeting_id;

    insert into public.onboarding_tasks (project_id, title, description, due_date, status, responsible_staff_id, priority, tags, is_internal)
    values (m.project_id, left('Remarcar: ' || t.nome, 240),
            'O cliente não compareceu em ' || v_dia || '. Remarcar em até 48 horas.',
            current_date + 2, 'pending', v_consultor, 'high', array['formato_novo', t.key], true);

    if t.key in ('quinzenal', 'fechamento_mes', 'renovacao') then
      insert into public.onboarding_notifications (staff_id, project_id, type, title, message, reference_id, reference_type, priority)
      select s.id, m.project_id, 'formato_novo_alerta',
             'Dono faltou: ' || t.nome,
             coalesce(v_empresa, 'Cliente') || ' não compareceu em ' || v_dia || '.',
             p_meeting_id, 'meeting', 'high'
      from public.onboarding_staff s
      where s.is_active = true and s.role = 'master';
    end if;

    insert into public.reuniao_formularios (meeting_id, project_id, tipo_key, respostas, blocos_cumpridos, observacoes, completo, tarefas_criadas, preenchido_por, finalizado_em)
    values (p_meeting_id, m.project_id, p_tipo, v_resp, coalesce(p_blocos, '[]'::jsonb), v_obs, false, 1, v_staff, now())
    on conflict (meeting_id) do update
      set tipo_key = excluded.tipo_key, respostas = excluded.respostas, blocos_cumpridos = excluded.blocos_cumpridos,
          observacoes = excluded.observacoes, completo = false, tarefas_criadas = 1,
          preenchido_por = excluded.preenchido_por, finalizado_em = now(), updated_at = now();

    return jsonb_build_object('ok', true, 'no_show', true, 'tarefas',
      jsonb_build_array(jsonb_build_object('titulo', 'Remarcar: ' || t.nome, 'prazo', current_date + 2, 'quem', 'consultor')));
  end if;

  -- campos obrigatórios e resumo que vai para as anotações da reunião (sem os campos internos)
  for c in select * from jsonb_array_elements(t.formulario) loop
    v_val := btrim(coalesce(v_resp ->> (c ->> 'key'), ''));
    v_obrig := coalesce((c ->> 'obrigatorio')::boolean, false)
               or (c ? 'obrigatorio_se' and public.formato_novo_condicao(c -> 'obrigatorio_se', v_resp));
    if v_obrig and v_val = '' then
      faltam := faltam || (c ->> 'label');
    end if;
    if v_val <> '' and not coalesce((c ->> 'interno')::boolean, false) then
      v_notes := v_notes || (c ->> 'label') || ': ' ||
        case c ->> 'tipo'
          when 'sim_nao' then case when lower(v_val) = 'sim' then 'Sim' else 'Não' end
          when 'lista' then E'\n- ' || array_to_string(array(
                 select btrim(x) from regexp_split_to_table(v_val, E'\n') as x where btrim(x) <> ''), E'\n- ')
          when 'moeda' then 'R$ ' || v_val
          when 'data' then case when v_val ~ '^\d{4}-\d{2}-\d{2}$' then to_char(v_val::date, 'DD/MM/YYYY') else v_val end
          when 'nota' then v_val || ' de 10'
          else v_val
        end || E'\n';
    end if;
  end loop;

  if array_length(faltam, 1) > 0 then
    raise exception 'Faltam campos obrigatórios: %', array_to_string(faltam, '; ');
  end if;

  v_notes := t.nome || E'\n\n' || v_notes;
  if v_obs is not null then
    v_notes := v_notes || E'\nObservações: ' || v_obs;
  end if;

  update public.onboarding_meeting_notes
     set notes = v_notes,
         attendees = coalesce(nullif(btrim(coalesce(p_participantes, '')), ''), attendees),
         recording_link = coalesce(nullif(btrim(coalesce(p_gravacao, '')), ''), recording_link),
         is_finalized = true,
         is_no_show = false
   where id = p_meeting_id;

  -- mesma regra da finalização comum: a tarefa ligada ao link da reunião fica concluída
  if m.meeting_link is not null and btrim(m.meeting_link) <> '' then
    update public.onboarding_tasks
       set status = 'completed', completed_at = now()
     where project_id = m.project_id
       and meeting_link = m.meeting_link
       and status <> 'completed';
  end if;

  -- tarefas que nascem das respostas
  for tk in select * from jsonb_array_elements(t.tarefas) loop
    if tk ? 'se' and not public.formato_novo_condicao(tk -> 'se', v_resp) then
      continue;
    end if;
    v_quem := coalesce(tk ->> 'quem', 'consultor');

    if tk ? 'data_campo' and btrim(coalesce(v_resp ->> (tk ->> 'data_campo'), '')) ~ '^\d{4}-\d{2}-\d{2}$' then
      v_due := (v_resp ->> (tk ->> 'data_campo'))::date;
    else
      v_due := current_date + coalesce((tk ->> 'prazo_dias')::integer, 3);
    end if;

    if tk ? 'por_item' then
      itens := array(
        select btrim(x) from regexp_split_to_table(coalesce(v_resp ->> (tk ->> 'por_item'), ''), E'\n') as x where btrim(x) <> '');
    else
      itens := array[''];
    end if;

    foreach it in array itens loop
      v_titulo := replace(tk ->> 'titulo', '{item}', it);
      for k in select jsonb_object_keys(v_resp) loop
        v_titulo := replace(v_titulo, '{' || k || '}', btrim(coalesce(v_resp ->> k, '')));
      end loop;
      v_titulo := left(btrim(v_titulo), 240);

      if v_quem = 'alerta' then
        insert into public.onboarding_notifications (staff_id, project_id, type, title, message, reference_id, reference_type, priority)
        select s.id, m.project_id, 'formato_novo_alerta', left(v_titulo, 200),
               coalesce(v_empresa, 'Cliente') || ' · ' || t.nome || ' de ' || v_dia,
               p_meeting_id, 'meeting', 'high'
        from public.onboarding_staff s
        where s.is_active = true and s.role = 'master';
      end if;

      insert into public.onboarding_tasks (project_id, title, description, due_date, status, responsible_staff_id, priority, tags, is_internal)
      values (m.project_id,
              case when v_quem = 'cliente' then 'Cliente: ' else '' end || v_titulo,
              'Gerada pela reunião "' || t.nome || '" de ' || v_dia || '.',
              v_due, 'pending', v_consultor,
              coalesce(tk ->> 'prioridade', case when v_quem = 'alerta' then 'high' else 'medium' end),
              array['formato_novo', t.key],
              v_quem <> 'cliente');

      v_n := v_n + 1;
      criadas := criadas || jsonb_build_object(
        'titulo', case when v_quem = 'cliente' then 'Cliente: ' else '' end || v_titulo,
        'prazo', v_due, 'quem', v_quem);
    end loop;
  end loop;

  insert into public.reuniao_formularios (meeting_id, project_id, tipo_key, respostas, blocos_cumpridos, observacoes, completo, tarefas_criadas, preenchido_por, finalizado_em)
  values (p_meeting_id, m.project_id, p_tipo, v_resp, coalesce(p_blocos, '[]'::jsonb), v_obs, true, v_n, v_staff, now())
  on conflict (meeting_id) do update
    set tipo_key = excluded.tipo_key, respostas = excluded.respostas, blocos_cumpridos = excluded.blocos_cumpridos,
        observacoes = excluded.observacoes, completo = true, tarefas_criadas = excluded.tarefas_criadas,
        preenchido_por = excluded.preenchido_por, finalizado_em = now(), updated_at = now();

  return jsonb_build_object('ok', true, 'no_show', false, 'tarefas', criadas);
end;
$$;

revoke all on function public.reuniao_formulario_finalizar(uuid, text, jsonb, jsonb, text, text, text, boolean) from public, anon;
grant execute on function public.reuniao_formulario_finalizar(uuid, text, jsonb, jsonb, text, text, text, boolean) to authenticated, service_role;

-- 6b. A regra vale em qualquer tela: empresa com a chave ligada só finaliza reunião pelo formulário.
-- Reunião interna fica de fora. Rotina automática (sem usuário) não finaliza: a reunião continua pendente.
create or replace function public.trg_formato_novo_exige_formulario()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.is_finalized is true and coalesce(old.is_finalized, false) = false
     and coalesce(new.is_internal, false) = false
     and coalesce(current_setting('app.formato_novo_finalizando', true), '') <> '1'
     and public.formato_novo_ligado(new.project_id) then
    if auth.uid() is null then
      new.is_finalized := false;
      return new;
    end if;
    raise exception 'Esta empresa está no formato novo: finalize a reunião pela aba Reuniões do projeto, com o roteiro e o formulário.';
  end if;
  return new;
end;
$$;

drop trigger if exists aa_formato_novo_exige_formulario on public.onboarding_meeting_notes;
create trigger aa_formato_novo_exige_formulario
  before update of is_finalized on public.onboarding_meeting_notes
  for each row execute function public.trg_formato_novo_exige_formulario();

-- 7. Os nove tipos ----------------------------------------------------------
insert into public.reuniao_tipos (key, nome, fase, ordem, duracao_min, participantes, quando, roteiro, formulario, tarefas) values
  ('inicio', 'Reunião 1: início com o dono', 'implantacao', 1, 90, 'Dono e gestor', 'Dia 1', '[{"minutos": 10, "texto": "O que foi contratado e as três condições do contrato."}, {"minutos": 20, "texto": "O funil de hoje: de onde vem o lead, quem atende e por quais etapas passa."}, {"minutos": 20, "texto": "Os números atuais, mesmo que estimados."}, {"minutos": 15, "texto": "Meta do mês e meta de cada vendedor."}, {"minutos": 15, "texto": "Acessos ao WhatsApp, à base de leads e à agenda."}, {"minutos": 10, "texto": "Próximos passos, com data."}]'::jsonb, '[{"key": "modo", "label": "Modo de entrada", "tipo": "escolha", "obrigatorio": true, "opcoes": ["Completo (CRM da UNV)", "Conectado (mantém o CRM dele)"]}, {"key": "crm_cliente", "label": "CRM do cliente", "tipo": "texto_longo", "ajuda": "Qual CRM, se tem como integrar e quem responde por ele no cliente.", "obrigatorio_se": {"campo": "modo", "op": "contem", "valor": "Conectado"}}, {"key": "canais", "label": "Canais de origem dos leads", "tipo": "lista", "obrigatorio": true}, {"key": "vendedores", "label": "Nome de cada vendedor", "tipo": "lista", "obrigatorio": true}, {"key": "etapas", "label": "Etapas do funil", "tipo": "lista", "obrigatorio": true}, {"key": "leads_mes", "label": "Leads por mês", "tipo": "numero", "obrigatorio": true}, {"key": "vendas_mes", "label": "Vendas por mês", "tipo": "numero", "obrigatorio": true}, {"key": "ticket_medio", "label": "Ticket médio", "tipo": "moeda", "obrigatorio": true}, {"key": "meta_mes", "label": "Meta do mês", "tipo": "moeda", "obrigatorio": true}, {"key": "meta_vendedor", "label": "Meta por vendedor", "tipo": "lista", "obrigatorio": true, "ajuda": "Um vendedor por linha, com o valor."}, {"key": "whatsapp", "label": "Número do WhatsApp comercial", "tipo": "texto", "obrigatorio": true}, {"key": "gestor", "label": "Quem é o gestor do dia a dia", "tipo": "texto", "obrigatorio": true}, {"key": "horario", "label": "Horário de atendimento", "tipo": "texto", "obrigatorio": true}, {"key": "grupos", "label": "Os grupos de vendedores e de gestão já existem?", "tipo": "sim_nao", "obrigatorio": true}, {"key": "data_sessao", "label": "Data da sessão com o time", "tipo": "data", "obrigatorio": true}, {"key": "riscos", "label": "Riscos que o consultor percebeu", "tipo": "texto_longo", "interno": true}]'::jsonb, '[{"titulo": "Configurar o funil no CRM", "quem": "consultor", "prazo_dias": 3, "se": {"campo": "modo", "op": "contem", "valor": "Completo"}}, {"titulo": "Importar a base de leads", "quem": "consultor", "prazo_dias": 5, "se": {"campo": "modo", "op": "contem", "valor": "Completo"}}, {"titulo": "Liberar o acesso ao CRM atual para a integração", "quem": "cliente", "prazo_dias": 3, "se": {"campo": "modo", "op": "contem", "valor": "Conectado"}}, {"titulo": "Ligar a integração com o CRM do cliente", "quem": "consultor", "prazo_dias": 10, "se": {"campo": "modo", "op": "contem", "valor": "Conectado"}}, {"titulo": "Conectar o WhatsApp comercial ao sistema", "quem": "consultor", "prazo_dias": 2}, {"titulo": "Criar os grupos e colocar o Marcelo", "quem": "consultor", "prazo_dias": 2}, {"titulo": "Cadastrar a meta do mês e a meta por vendedor", "quem": "consultor", "prazo_dias": 2}, {"titulo": "Enviar base de leads, tabela de preços e perguntas frequentes", "quem": "cliente", "prazo_dias": 3}, {"titulo": "Reunião 2: sessão de uso com os vendedores", "quem": "consultor", "data_campo": "data_sessao"}, {"titulo": "Reunião 3: revisão do agente com o dono", "quem": "consultor", "prazo_dias": 16}, {"titulo": "Reunião 4: ativação da rotina", "quem": "consultor", "prazo_dias": 23}, {"titulo": "Reunião 5: entrega da implantação", "quem": "consultor", "prazo_dias": 44}]'::jsonb),
  ('sessao_vendedores', 'Reunião 2: sessão de uso com os vendedores', 'implantacao', 2, 60, 'Vendedores e gestor', 'Semana 2', '[{"minutos": 5, "texto": "Por que isso existe, e a regra de que lead fora do sistema não existe."}, {"minutos": 20, "texto": "Demonstração: receber, responder, mover e registrar a venda."}, {"minutos": 20, "texto": "Cada vendedor faz um lead de verdade."}, {"minutos": 10, "texto": "Como responder as perguntas do robô e o fechamento do dia no grupo."}, {"minutos": 5, "texto": "Combinados."}]'::jsonb, '[{"key": "participantes", "label": "Quem participou", "tipo": "lista", "obrigatorio": true}, {"key": "fizeram_sozinhos", "label": "Quem conseguiu fazer sozinho", "tipo": "lista", "obrigatorio": true}, {"key": "reforco", "label": "Quem precisa de reforço individual", "tipo": "lista"}, {"key": "duvidas", "label": "Dúvidas que apareceram", "tipo": "lista"}, {"key": "ajustes", "label": "Ajustes de etapa ou campo pedidos pelo time", "tipo": "lista"}, {"key": "equipamentos", "label": "Celular e computador de todos funcionando?", "tipo": "sim_nao", "obrigatorio": true}, {"key": "data_meta_dia", "label": "Data para ligar a meta do dia no grupo", "tipo": "data", "obrigatorio": true}, {"key": "resistencia", "label": "Vendedor com resistência", "tipo": "texto_longo", "interno": true}]'::jsonb, '[{"titulo": "Reforço individual: {item}", "quem": "consultor", "prazo_dias": 3, "por_item": "reforco"}, {"titulo": "Ajuste pedido pelo time: {item}", "quem": "consultor", "prazo_dias": 2, "por_item": "ajustes"}, {"titulo": "Resolver celular ou computador que não funcionou na sessão", "quem": "cliente", "prazo_dias": 2, "se": {"campo": "equipamentos", "op": "igual", "valor": "nao"}}, {"titulo": "Ligar a meta do dia no grupo de vendedores", "quem": "consultor", "data_campo": "data_meta_dia"}]'::jsonb),
  ('revisao_agente', 'Reunião 3: revisão do agente com o dono', 'implantacao', 3, 45, 'Dono', 'Semana 3', '[{"minutos": 10, "texto": "O que o agente sabe sobre a empresa."}, {"minutos": 20, "texto": "Leitura de 20 conversas reais: o que acertou e o que errou."}, {"minutos": 10, "texto": "Regras de passagem para humano, horário e o que o agente nunca diz."}, {"minutos": 5, "texto": "Decisão de ligar ou ajustar."}]'::jsonb, '[{"key": "nota", "label": "Nota do dono para o agente", "tipo": "nota", "obrigatorio": true}, {"key": "erros", "label": "Erros encontrados", "tipo": "lista"}, {"key": "perguntas_faltam", "label": "Perguntas que faltam na base", "tipo": "lista"}, {"key": "regra_passagem", "label": "Regra de passagem para o vendedor", "tipo": "texto_longo", "obrigatorio": true}, {"key": "horario_agente", "label": "Horário do agente", "tipo": "texto", "obrigatorio": true}, {"key": "franquia_explicada", "label": "A franquia de IA foi explicada ao dono?", "tipo": "sim_nao", "obrigatorio": true}, {"key": "decisao", "label": "Decisão", "tipo": "escolha", "obrigatorio": true, "opcoes": ["Ligar", "Ajustar", "Testar de novo"]}, {"key": "data_ligar", "label": "Data para ligar o agente", "tipo": "data", "obrigatorio_se": {"campo": "decisao", "op": "igual", "valor": "Ligar"}}]'::jsonb, '[{"titulo": "Corrigir no agente: {item}", "quem": "consultor", "prazo_dias": 2, "por_item": "erros"}, {"titulo": "Incluir na base do agente: {item}", "quem": "consultor", "prazo_dias": 2, "por_item": "perguntas_faltam"}, {"titulo": "Ligar o agente de IA", "quem": "consultor", "se": {"campo": "decisao", "op": "igual", "valor": "Ligar"}, "data_campo": "data_ligar"}, {"titulo": "Novo teste do agente com o dono", "quem": "consultor", "prazo_dias": 5, "se": {"campo": "nota", "op": "menor", "valor": "8"}}]'::jsonb),
  ('ativacao_rotina', 'Reunião 4: ativação da rotina', 'implantacao', 4, 30, 'Dono e gestor', 'Semana 4', '[{"minutos": 10, "texto": "O painel do dono e os cinco números."}, {"minutos": 10, "texto": "O que sai no grupo e a que horas."}, {"minutos": 5, "texto": "A régua de cobrança das perguntas do robô."}, {"minutos": 5, "texto": "Dia e hora fixos da reunião quinzenal."}]'::jsonb, '[{"key": "painel_aberto", "label": "O dono abriu o painel no próprio celular?", "tipo": "sim_nao", "obrigatorio": true}, {"key": "horarios_aprovados", "label": "Os horários das mensagens foram aprovados?", "tipo": "sim_nao", "obrigatorio": true}, {"key": "quem_recebe_subida", "label": "Quem recebe a subida quando o vendedor não responde", "tipo": "texto", "obrigatorio": true}, {"key": "redistribuicao", "label": "Redistribuição de lead qualificado ligada?", "tipo": "sim_nao", "obrigatorio": true}, {"key": "quinzenal", "label": "Dia e hora da reunião quinzenal", "tipo": "texto", "obrigatorio": true}]'::jsonb, '[{"titulo": "Ligar a cobrança diária e as perguntas no grupo", "quem": "consultor", "prazo_dias": 1}, {"titulo": "Criar a recorrência da reunião quinzenal na agenda", "quem": "consultor", "prazo_dias": 1}, {"titulo": "Conferir se o dono abriu o painel sozinho", "quem": "consultor", "prazo_dias": 3}, {"titulo": "Abrir o painel no celular do dono junto com ele", "quem": "consultor", "prazo_dias": 2, "se": {"campo": "painel_aberto", "op": "igual", "valor": "nao"}}]'::jsonb),
  ('entrega_implantacao', 'Reunião 5: entrega da implantação', 'implantacao', 5, 60, 'Dono', 'Dia 45', '[{"minutos": 15, "texto": "O retrato dos 30 dias: leads, tempo de resposta, reuniões, vendas e distância da meta."}, {"minutos": 15, "texto": "O que o agente e o robô carregaram."}, {"minutos": 10, "texto": "O que travou e quem."}, {"minutos": 10, "texto": "As três prioridades do próximo mês."}, {"minutos": 10, "texto": "Lista de pronto e início da gestão mensal."}]'::jsonb, '[{"key": "leads", "label": "Leads no período", "tipo": "numero", "obrigatorio": true}, {"key": "tempo_resposta", "label": "Tempo até a primeira resposta", "tipo": "texto", "obrigatorio": true}, {"key": "reunioes", "label": "Reuniões no período", "tipo": "numero", "obrigatorio": true}, {"key": "vendas", "label": "Vendas no período", "tipo": "moeda", "obrigatorio": true}, {"key": "distancia_meta", "label": "Distância da meta", "tipo": "texto", "obrigatorio": true}, {"key": "pronto_leads", "label": "Lista de pronto: todo lead do mês está no sistema, com origem?", "tipo": "sim_nao", "obrigatorio": true}, {"key": "pronto_agente", "label": "Lista de pronto: o agente responde em menos de um minuto?", "tipo": "sim_nao", "obrigatorio": true}, {"key": "pronto_meta", "label": "Lista de pronto: cada vendedor tem meta do dia e ela aparece no grupo?", "tipo": "sim_nao", "obrigatorio": true}, {"key": "pronto_painel", "label": "Lista de pronto: o dono abriu o painel sozinho na semana?", "tipo": "sim_nao", "obrigatorio": true}, {"key": "prioridades", "label": "Três prioridades do próximo mês", "tipo": "lista", "obrigatorio": true, "ajuda": "Uma por linha."}, {"key": "nota", "label": "Nota do dono para a implantação", "tipo": "nota", "obrigatorio": true}, {"key": "autoriza_caso", "label": "Autoriza usar o caso como prova?", "tipo": "sim_nao", "obrigatorio": true}]'::jsonb, '[{"titulo": "Prioridade do mês: {item}", "quem": "consultor", "prazo_dias": 30, "por_item": "prioridades"}, {"titulo": "Lista de pronto pendente: colocar todo lead no sistema, com origem", "quem": "consultor", "prazo_dias": 5, "se": {"campo": "pronto_leads", "op": "igual", "valor": "nao"}, "prioridade": "high"}, {"titulo": "Lista de pronto pendente: agente respondendo em menos de um minuto", "quem": "consultor", "prazo_dias": 5, "se": {"campo": "pronto_agente", "op": "igual", "valor": "nao"}, "prioridade": "high"}, {"titulo": "Lista de pronto pendente: meta do dia de cada vendedor no grupo", "quem": "consultor", "prazo_dias": 5, "se": {"campo": "pronto_meta", "op": "igual", "valor": "nao"}, "prioridade": "high"}, {"titulo": "Lista de pronto pendente: dono abrindo o painel sozinho", "quem": "consultor", "prazo_dias": 5, "se": {"campo": "pronto_painel", "op": "igual", "valor": "nao"}, "prioridade": "high"}, {"titulo": "Pedir depoimento ao dono", "quem": "consultor", "prazo_dias": 3, "se": {"campo": "nota", "op": "maior_igual", "valor": "9"}}, {"titulo": "Alerta de risco: nota {nota} na entrega da implantação", "quem": "alerta", "prazo_dias": 1, "se": {"campo": "nota", "op": "menor_igual", "valor": "6"}}]'::jsonb),
  ('semanal', 'Reunião semanal com o gestor', 'rotina', 6, 30, 'Gestor ou dono', 'Toda semana', '[{"minutos": 5, "texto": "Número da semana contra a meta."}, {"minutos": 10, "texto": "Em que etapa o funil está parando."}, {"minutos": 10, "texto": "Quem está abaixo e por quê."}, {"minutos": 5, "texto": "Uma ação para a semana."}]'::jsonb, '[{"key": "meta_semana", "label": "Meta da semana", "tipo": "moeda", "obrigatorio": true}, {"key": "realizado_semana", "label": "Realizado da semana", "tipo": "moeda", "obrigatorio": true}, {"key": "etapa_queda", "label": "Etapa do funil com queda", "tipo": "texto", "obrigatorio": true}, {"key": "vendedor_abaixo", "label": "Vendedor abaixo da meta", "tipo": "lista"}, {"key": "perguntas_sem_resposta", "label": "Perguntas do robô sem resposta", "tipo": "numero"}, {"key": "acao", "label": "Ação da semana", "tipo": "texto", "obrigatorio": true}, {"key": "dono_acao", "label": "Quem faz a ação no cliente", "tipo": "texto", "obrigatorio": true}, {"key": "treino", "label": "Treino curto marcado para", "tipo": "lista", "ajuda": "Um vendedor por linha."}]'::jsonb, '[{"titulo": "{acao} (responsável: {dono_acao})", "quem": "cliente", "prazo_dias": 7}, {"titulo": "Treino curto com {item}", "quem": "consultor", "prazo_dias": 7, "por_item": "treino"}]'::jsonb),
  ('quinzenal', 'Reunião quinzenal com o dono', 'rotina', 7, 45, 'Dono', 'A cada 15 dias', '[{"minutos": 10, "texto": "Painel: meta, conversão, tempo de resposta e taxa de resposta dos vendedores."}, {"minutos": 10, "texto": "O que foi decidido na última reunião e o que foi feito."}, {"minutos": 15, "texto": "O gargalo da quinzena."}, {"minutos": 10, "texto": "Uma decisão."}]'::jsonb, '[{"key": "numeros", "label": "Números da quinzena", "tipo": "texto_longo", "obrigatorio": true}, {"key": "decisoes_cumpridas", "label": "As decisões anteriores foram cumpridas?", "tipo": "escolha", "obrigatorio": true, "opcoes": ["Sim", "Em parte", "Não"]}, {"key": "gargalo", "label": "Gargalo da quinzena", "tipo": "texto_longo", "obrigatorio": true}, {"key": "decisao", "label": "Decisão tomada", "tipo": "texto", "obrigatorio": true}, {"key": "dono_decisao", "label": "Quem executa a decisão", "tipo": "texto", "obrigatorio": true}, {"key": "prazo_decisao", "label": "Prazo da decisão", "tipo": "data", "obrigatorio": true}, {"key": "satisfacao", "label": "Satisfação do dono", "tipo": "nota", "obrigatorio": true}, {"key": "sinal_risco", "label": "Sinal de risco", "tipo": "escolha", "obrigatorio": true, "interno": true, "opcoes": ["Nenhum", "Preço", "Resultado", "Time"]}]'::jsonb, '[{"titulo": "Decisão da quinzenal: {decisao} (responsável: {dono_decisao})", "quem": "cliente", "data_campo": "prazo_decisao"}, {"titulo": "Alerta de risco na quinzenal: {sinal_risco}", "quem": "alerta", "prazo_dias": 1, "se": {"campo": "sinal_risco", "op": "diferente", "valor": "Nenhum"}}, {"titulo": "Alerta de risco: satisfação {satisfacao} na quinzenal", "quem": "alerta", "prazo_dias": 1, "se": {"campo": "satisfacao", "op": "menor_igual", "valor": "6"}}]'::jsonb),
  ('fechamento_mes', 'Fechamento do mês', 'rotina', 8, 30, 'Dono', 'Todo mês', '[{"minutos": 10, "texto": "Relatório de uma página."}, {"minutos": 5, "texto": "Bateu a meta ou não, e o bônus."}, {"minutos": 15, "texto": "Plano do mês seguinte."}]'::jsonb, '[{"key": "resultado_mes", "label": "Resultado do mês", "tipo": "moeda", "obrigatorio": true}, {"key": "meta_batida", "label": "A meta do mês foi batida?", "tipo": "sim_nao", "obrigatorio": true}, {"key": "valor_bonus", "label": "Valor do bônus de meta", "tipo": "moeda", "ajuda": "Só para cliente que tem bônus no contrato."}, {"key": "prioridades", "label": "Três prioridades do mês seguinte", "tipo": "lista", "obrigatorio": true, "ajuda": "Uma por linha."}, {"key": "nota", "label": "Nota do dono", "tipo": "nota", "obrigatorio": true}]'::jsonb, '[{"titulo": "Emitir a cobrança do bônus de meta, R$ {valor_bonus}", "quem": "consultor", "prazo_dias": 2, "se": {"campo": "valor_bonus", "op": "maior", "valor": "0"}}, {"titulo": "Prioridade do mês: {item}", "quem": "consultor", "prazo_dias": 30, "por_item": "prioridades"}, {"titulo": "Alerta de risco: nota {nota} no fechamento do mês", "quem": "alerta", "prazo_dias": 1, "se": {"campo": "nota", "op": "menor_igual", "valor": "6"}}]'::jsonb),
  ('renovacao', 'Reunião de renovação', 'rotina', 9, 45, 'Dono', '45 dias antes do vencimento', '[{"minutos": 15, "texto": "Resultado desde o início, no painel."}, {"minutos": 10, "texto": "O que mudou na operação."}, {"minutos": 10, "texto": "Proposta do próximo ciclo, com o reajuste."}, {"minutos": 10, "texto": "Decisão ou data da decisão."}]'::jsonb, '[{"key": "resultado_acumulado", "label": "Resultado acumulado", "tipo": "texto_longo", "obrigatorio": true}, {"key": "valor_proposto", "label": "Valor proposto", "tipo": "moeda", "obrigatorio": true}, {"key": "resposta", "label": "Resposta do dono", "tipo": "escolha", "obrigatorio": true, "opcoes": ["Renova", "Vai pensar", "Não renova"]}, {"key": "objecao", "label": "Objeção", "tipo": "texto_longo", "interno": true}, {"key": "data_retorno", "label": "Data de retorno", "tipo": "data", "obrigatorio_se": {"campo": "resposta", "op": "igual", "valor": "Vai pensar"}}]'::jsonb, '[{"titulo": "Emitir o contrato novo da renovação", "quem": "consultor", "prazo_dias": 3, "se": {"campo": "resposta", "op": "igual", "valor": "Renova"}}, {"titulo": "Retorno da renovação", "quem": "consultor", "se": {"campo": "resposta", "op": "igual", "valor": "Vai pensar"}, "data_campo": "data_retorno"}, {"titulo": "Alerta de saída: cliente disse que não renova", "quem": "alerta", "prazo_dias": 1, "se": {"campo": "resposta", "op": "igual", "valor": "Não renova"}}]'::jsonb)
on conflict (key) do update set nome = excluded.nome, fase = excluded.fase, ordem = excluded.ordem, duracao_min = excluded.duracao_min,
  participantes = excluded.participantes, quando = excluded.quando, roteiro = excluded.roteiro, formulario = excluded.formulario,
  tarefas = excluded.tarefas, updated_at = now();

