-- Todo comentário de live que aciona gatilho leva o lead pro funil do gatilho (Fabrício, 02/12/2026:
-- "sempre que vier no de live tem que ir para o funil de live"). O instagram-webhook só roteia lead
-- recém-criado; aqui entra quem já tinha conversa. Ficam onde estão: ganho, lead com reunião marcada
-- e lead em etapa de negociação (Agendado, Realizado, Forecast, Proposta).
create or replace function public.ig_live_roteia_lead() returns trigger
language plpgsql security definer set search_path = public as $$
declare t record; l record; v_stage uuid;
begin
  if new.lead_id is null or new.error is not null then return new; end if;
  select trigger_type, pipeline_id, stage_id, create_lead into t from crm_ig_triggers where id = new.trigger_id;
  if not found or t.trigger_type <> 'live_comment' or t.pipeline_id is null or not coalesce(t.create_lead, false) then return new; end if;

  select c.id, c.pipeline_id, s.name as etapa, s.final_type, p.name as funil into l
    from crm_leads c left join crm_stages s on s.id = c.stage_id left join crm_pipelines p on p.id = c.pipeline_id
   where c.id = new.lead_id;
  if not found or l.pipeline_id = t.pipeline_id then return new; end if;
  if coalesce(l.final_type, '') = 'won' or coalesce(l.etapa, '') ~* '(agendad|realizad|forecast|proposta|negocia)' then return new; end if;
  if exists (select 1 from crm_activities a where a.lead_id = l.id and a.type = 'meeting' and a.completed_at is null
               and coalesce(a.status, '') not in ('cancelled', 'canceled') and a.scheduled_at > now()) then return new; end if;

  v_stage := t.stage_id;
  if v_stage is null then
    select id into v_stage from crm_stages where pipeline_id = t.pipeline_id and final_type is null order by sort_order limit 1;
  end if;
  update crm_leads set pipeline_id = t.pipeline_id, stage_id = v_stage, stage_entered_at = now(), entered_pipeline_at = now(),
         loss_reason_id = null, closed_at = null, updated_at = now()
   where id = l.id;
  insert into crm_lead_history (lead_id, action, field_changed, old_value, new_value, notes)
  values (l.id, 'reentrada', 'pipeline', l.funil, 'Live', 'Comentou na live do Instagram e foi pro funil do gatilho');
  return new;
exception when others then
  raise warning 'ig_live_roteia_lead: %', sqlerrm;
  return new; -- nunca trava o registro do gatilho
end $$;
revoke all on function public.ig_live_roteia_lead() from public, anon, authenticated;
drop trigger if exists ig_live_roteia_lead on public.crm_ig_trigger_runs;
create trigger ig_live_roteia_lead after insert or update of lead_id on public.crm_ig_trigger_runs
  for each row execute function public.ig_live_roteia_lead();

update public.crm_ig_triggers set pipeline_id = 'a11e0000-0000-4000-8000-000000000001',
       stage_id = 'a11e0000-0000-4000-8000-000000000100', updated_at = now()
 where id = '9df99aae-2a5c-4d1b-ba24-73b2a2c3bf71';

-- Fluxo de boas-vindas: lead que chega só com o Instagram (sem telefone) não entra na sequência de WhatsApp.
update public.crm_flows f set
  nodes = (select jsonb_agg(case when n->>'id' = 'av' then jsonb_set(n, '{data,message}', '"Lead novo da live: {nome} {telefone}. {link_lead}"') else n end) from jsonb_array_elements(f.nodes) n)
    || '[{"id":"c_tel","type":"condition","position":{"x":620,"y":340},"data":{"label":"Tem telefone?","logic":"and","rules":[{"op":"not_empty","field":"phone","value":""}]}},{"id":"fim_tel","type":"end","position":{"x":880,"y":490},"data":{}}]'::jsonb,
  edges = (select jsonb_agg(e) from jsonb_array_elements(f.edges) e where e->>'id' <> 'av-default-w0')
    || '[{"id":"av-default-c_tel","source":"av","target":"c_tel","sourceHandle":"default"},{"id":"c_tel-yes-w0","source":"c_tel","target":"w0","sourceHandle":"yes"},{"id":"c_tel-no-fim_tel","source":"c_tel","target":"fim_tel","sourceHandle":"no"}]'::jsonb,
  updated_at = now()
 where f.id = 'a11e0000-0000-4000-8000-000000000041' and not exists (select 1 from jsonb_array_elements(f.nodes) n where n->>'id' = 'c_tel');
