-- 30/11/2026: finalizar com o formulário não apaga o que já estava nas anotações da reunião
-- (o UNV Copilot grava ali o resumo e os combinados antes de o consultor conferir o formulário).
CREATE OR REPLACE FUNCTION public.reuniao_formulario_finalizar(p_meeting_id uuid, p_tipo text, p_respostas jsonb, p_blocos jsonb DEFAULT '[]'::jsonb, p_observacoes text DEFAULT NULL::text, p_participantes text DEFAULT NULL::text, p_gravacao text DEFAULT NULL::text, p_no_show boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
     set notes = case when nullif(btrim(coalesce(m.notes, '')), '') is null then v_notes
                      else btrim(m.notes) || E'\n\n' || v_notes end,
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
$function$;
