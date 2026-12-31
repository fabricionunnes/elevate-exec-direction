-- Mini eventos: valor real das vendas do Mastermind Alpha de uma turma.
-- Fabrício, 31/12/2026: "aqui tá errado o que voltou em vendas, foram 4 vendas, das 4 eu faturei 30 mil,
-- pois teve uma de 24 mil, porém uma de 2 mil não pagou então faturamento foi 30 mas receita 28".
-- O painel multiplicava o número de vendas por R$ 2.000 fixos. Agora lê o valor de cada venda no CRM
-- (faturamento = vendido) e o que entrou de fato no financeiro (receita = recebido), pela mesma conta
-- do dashboard do CRM (crm_vendas_financeiro_calc), para o número ser um só nos dois lugares.
-- Fica fora do miniev_painel de propósito: aquele roda a cada 30 segundos e esta conta cruza parcelas.

create or replace function public.miniev_vendas_turma_interno(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  t miniev_turmas%rowtype;
  v_ids uuid[];
  v_ini date;
  v_fim date;
  v_vendas jsonb := '[]'::jsonb;
  v_sem numeric := 0;
begin
  select * into t from miniev_turmas where slug = p_slug;
  if not found then return null; end if;

  select coalesce(array_agg(l.id), '{}') into v_ids
    from miniev_leads_da_turma(t.id) m
    join crm_leads l on l.id = m.lead_id
    join crm_stages s on s.id = l.stage_id
   where s.name = 'Mastermind fechado';

  if cardinality(v_ids) = 0 then
    return jsonb_build_object('vendas', 0, 'faturado', 0, 'recebido', 0, 'desconto', 0, 'em_atraso', 0, 'a_vencer', 0, 'sem_parcela', 0);
  end if;

  select min(sale_date), max(sale_date) into v_ini, v_fim from crm_sales where lead_id = any(v_ids);
  if v_ini is not null then
    select coalesce(jsonb_agg(x), '[]'::jsonb) into v_vendas
      from jsonb_array_elements(public.crm_vendas_financeiro_calc(v_ini, v_fim, null) -> 'vendas') x
     where (x ->> 'lead_id')::uuid = any(v_ids);
  end if;

  -- card em Mastermind fechado sem venda registrada: entra pelo valor da oportunidade, sem recebido
  select coalesce(sum(l.opportunity_value), 0) into v_sem
    from crm_leads l
   where l.id = any(v_ids) and not exists (select 1 from crm_sales s where s.lead_id = l.id);

  return jsonb_build_object(
    'vendas', cardinality(v_ids),
    'faturado', coalesce((select sum((x ->> 'vendido')::numeric) from jsonb_array_elements(v_vendas) x), 0) + v_sem,
    'recebido', coalesce((select sum((x ->> 'recebido')::numeric) from jsonb_array_elements(v_vendas) x), 0),
    'desconto', coalesce((select sum((x ->> 'desconto')::numeric) from jsonb_array_elements(v_vendas) x), 0),
    'em_atraso', coalesce((select sum((x ->> 'em_atraso')::numeric) from jsonb_array_elements(v_vendas) x), 0),
    'a_vencer', coalesce((select sum((x ->> 'a_vencer')::numeric) from jsonb_array_elements(v_vendas) x), 0),
    'sem_parcela', coalesce((select sum((x ->> 'sem_parcela')::numeric) from jsonb_array_elements(v_vendas) x), 0) + v_sem
  );
end $function$;

create or replace function public.miniev_vendas_turma(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
  if not public.is_master() then raise exception 'sem acesso'; end if;
  return public.miniev_vendas_turma_interno(p_slug);
end $function$;

revoke all on function public.miniev_vendas_turma_interno(text) from public, anon, authenticated;
grant execute on function public.miniev_vendas_turma_interno(text) to service_role;
revoke all on function public.miniev_vendas_turma(text) from public, anon;
grant execute on function public.miniev_vendas_turma(text) to authenticated;
