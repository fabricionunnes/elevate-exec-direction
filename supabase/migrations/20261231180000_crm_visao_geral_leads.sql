-- Lista de leads por trás dos gráficos da Visão geral do CRM (Fabrício, 31/12/2026: "tudo tem que
-- ser clicável mas algo que de fato faça sentido"). Mesmas regras e filtros de crm_visao_geral.
--   pipeline_etapa: leads vivos (abertos, funil ativo, criados nos últimos 120 dias) da etapa p_a no funil p_b
--   origem:         leads criados no período com a origem p_a
--   semana:         leads criados no período na semana que começa em p_a (AAAA-MM-DD); p_b = 'pago' | 'organico' | null
--   periodo:        todos os leads criados no período

create or replace function public.crm_visao_geral_leads_calc(
  p_from timestamptz, p_to timestamptz, p_origin uuid, p_campaign text, p_product text, p_staff uuid, p_pipeline uuid,
  p_tipo text, p_a text, p_b text, p_limit integer, p_ids uuid[]
) returns jsonb
language sql stable
set search_path to 'public'
as $$
  with base as (
    select l.id, l.name, l.company, l.opportunity_value::numeric valor, l.owner_staff_id, l.created_at,
           s.name etapa, coalesce(s.is_final, false) is_final, p.name funil, coalesce(p.is_active, false) funil_ativo,
           coalesce(o.name, nullif(l.origin, ''), 'Sem origem') origem,
           (l.meta_campaign_id is not null or l.meta_lead_id is not null or l.fbclid is not null or l.utm_source is not null
             or coalesce(o.name, '') ~* 'tr[aá]fego' or coalesce(g.name, '') ~* 'tr[aá]fego') pago
      from crm_leads l
      left join crm_stages s on s.id = l.stage_id
      left join crm_pipelines p on p.id = l.pipeline_id
      left join crm_origins o on o.id = l.origin_id
      left join crm_origin_groups g on g.id = o.group_id
     where l.tenant_id is null
       and coalesce(s.exclude_from_lead_count, false) = false
       and (case when p_tipo = 'pipeline_etapa' then l.created_at > now() - interval '120 days'
                 else l.created_at >= p_from and l.created_at < p_to end)
       and (p_origin is null or l.origin_id = p_origin) and (p_pipeline is null or l.pipeline_id = p_pipeline)
       and (p_campaign is null or l.meta_campaign_id = p_campaign)
       and (p_product is null or l.product_id in (select id from onboarding_services where name = p_product))
       and (p_staff is null or l.owner_staff_id = p_staff or l.sdr_staff_id = p_staff or l.closer_staff_id = p_staff)
       and (p_ids is null or l.owner_staff_id = any(p_ids) or l.sdr_staff_id = any(p_ids) or l.closer_staff_id = any(p_ids))
  ),
  sel as (
    select * from base
     where case p_tipo
       when 'pipeline_etapa' then not is_final and funil_ativo and etapa = p_a and funil = p_b
       when 'origem' then origem = p_a
       when 'semana' then to_char(date_trunc('week', created_at at time zone 'America/Sao_Paulo'), 'YYYY-MM-DD') = p_a
                          and (p_b is null or (p_b = 'pago' and pago) or (p_b = 'organico' and not pago))
       when 'periodo' then true
       else false end
  )
  select jsonb_build_object(
    'total', (select count(*) from sel),
    'valor', (select coalesce(sum(valor), 0) from sel),
    'lista', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select jsonb_build_object('id', b.id, 'nome', coalesce(b.name, b.company, 'Lead'), 'empresa', case when b.name is not null then b.company end,
                 'funil', b.funil, 'etapa', b.etapa, 'dono', st.name, 'valor', b.valor, 'created_at', b.created_at,
                 'origem', b.origem, 'pago', b.pago) x
          from sel b left join onboarding_staff st on st.id = b.owner_staff_id
         order by b.valor desc nulls last, b.created_at desc
         limit greatest(1, least(coalesce(p_limit, 300), 500))) y)
  );
$$;

create or replace function public.crm_visao_geral_leads(
  p_from timestamptz, p_to timestamptz, p_origin uuid default null, p_campaign text default null, p_product text default null,
  p_staff uuid default null, p_pipeline uuid default null, p_tipo text default 'periodo', p_a text default null, p_b text default null,
  p_limit integer default 300
) returns jsonb
language plpgsql stable security definer
set search_path to 'public'
as $$
declare v_esc jsonb; v_ids uuid[];
begin
  if not exists (select 1 from onboarding_staff s where s.user_id = auth.uid() and coalesce(s.is_active, true)) then
    raise exception 'Sem permissão' using errcode = '42501';
  end if;
  v_esc := public.crm_escopo_atual();
  v_ids := public.crm_escopo_ids(v_esc);
  p_staff := case when v_ids is null then p_staff when p_staff = any(v_ids) then p_staff
                  when v_esc->>'papel' = 'head_comercial' then null else (v_esc->>'staff_id')::uuid end;
  return public.crm_visao_geral_leads_calc(p_from, p_to, p_origin, p_campaign, p_product, p_staff, p_pipeline, p_tipo, p_a, p_b, p_limit, v_ids);
end;
$$;

revoke all on function public.crm_visao_geral_leads_calc(timestamptz, timestamptz, uuid, text, text, uuid, uuid, text, text, text, integer, uuid[]) from public, anon, authenticated;
revoke all on function public.crm_visao_geral_leads(timestamptz, timestamptz, uuid, text, text, uuid, uuid, text, text, text, integer) from public, anon;
grant execute on function public.crm_visao_geral_leads(timestamptz, timestamptz, uuid, text, text, uuid, uuid, text, text, text, integer) to authenticated, service_role;
