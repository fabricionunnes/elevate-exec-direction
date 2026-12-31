-- Lista por trás dos cartões da área Negócios do dashboard do CRM (Fabrício, 31/12/2026):
-- clicar em Ganhos, Perdidos, Criados ou Em aberto mostra os negócios que formam o número.
-- Mesmas regras de crm_negocios_dashboard (período, funil, dono e recorte por papel).

create or replace function public.crm_negocios_lista_calc(
  p_from timestamptz, p_to timestamptz, p_pipeline uuid, p_owner uuid, p_tipo text, p_limit integer, p_ids uuid[]
) returns jsonb
language sql stable
set search_path to 'public'
as $$
  with base as (
    select l.id, l.name, l.company, l.opportunity_value::numeric valor, l.owner_staff_id, l.created_at, l.loss_reason_id,
           coalesce(l.closed_at, l.stage_entered_at) fechado_em,
           s.name etapa, coalesce(s.is_final, false) is_final, s.final_type, p.name funil, p.is_active funil_ativo
      from crm_leads l
      left join crm_stages s on s.id = l.stage_id
      left join crm_pipelines p on p.id = l.pipeline_id
     where (p_pipeline is null or l.pipeline_id = p_pipeline)
       and (p_owner is null or l.owner_staff_id = p_owner)
       and (p_ids is null or l.owner_staff_id = any(p_ids) or l.closer_staff_id = any(p_ids) or l.sdr_staff_id = any(p_ids))
  ),
  sel as (
    select * from base
     where case p_tipo
       when 'criados' then created_at >= p_from and created_at < p_to
       when 'ganhos' then final_type = 'won' and fechado_em >= p_from and fechado_em < p_to
       when 'perdidos' then final_type = 'lost' and fechado_em >= p_from and fechado_em < p_to
       when 'abertos_periodo' then not is_final and coalesce(funil_ativo, true) and created_at >= p_from and created_at < p_to
       when 'abertos' then not is_final and coalesce(funil_ativo, true)
       else false end
  )
  select jsonb_build_object(
    'total', (select count(*) from sel),
    'valor', (select coalesce(sum(valor), 0) from sel),
    'lista', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select jsonb_build_object('id', b.id, 'nome', b.name, 'empresa', b.company, 'funil', b.funil, 'etapa', b.etapa,
                 'dono', st.name, 'valor', b.valor, 'created_at', b.created_at,
                 'fechado_em', case when b.is_final then b.fechado_em end, 'motivo', r.name) x
          from sel b
          left join onboarding_staff st on st.id = b.owner_staff_id
          left join crm_loss_reasons r on r.id = b.loss_reason_id
         order by b.valor desc nulls last, coalesce(case when b.is_final then b.fechado_em end, b.created_at) desc
         limit greatest(1, least(coalesce(p_limit, 300), 500))) y)
  );
$$;

create or replace function public.crm_negocios_lista(
  p_from timestamptz, p_to timestamptz, p_pipeline uuid default null, p_owner uuid default null,
  p_tipo text default 'ganhos', p_limit integer default 300
) returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $$
declare v_esc jsonb; v_ids uuid[];
begin
  if not exists (select 1 from onboarding_staff s where s.user_id = auth.uid() and coalesce(s.is_active, true)) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  -- mesmo recorte por papel do painel: closer/sdr só o próprio; head a equipe comercial; master/admin tudo
  v_esc := public.crm_escopo_atual();
  v_ids := public.crm_escopo_ids(v_esc);
  p_owner := case when v_ids is null then p_owner when p_owner = any(v_ids) then p_owner
                  when v_esc->>'papel' = 'head_comercial' then null else (v_esc->>'staff_id')::uuid end;
  return public.crm_negocios_lista_calc(p_from, p_to, p_pipeline, p_owner, p_tipo, p_limit, v_ids);
end;
$$;

revoke all on function public.crm_negocios_lista_calc(timestamptz, timestamptz, uuid, uuid, text, integer, uuid[]) from public, anon, authenticated;
revoke all on function public.crm_negocios_lista(timestamptz, timestamptz, uuid, uuid, text, integer) from public, anon;
grant execute on function public.crm_negocios_lista(timestamptz, timestamptz, uuid, uuid, text, integer) to authenticated, service_role;
