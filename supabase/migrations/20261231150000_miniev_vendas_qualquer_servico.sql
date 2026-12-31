-- Mini eventos: o resultado da turma conta venda de QUALQUER serviço, não só o card em "Mastermind fechado".
-- Fabrício, 31/12/2026: "aqui quero um card de quantidade de vendas também" · "não de ingresso, mas de algum
-- serviço" · "seja ele qual for".
-- Conta toda venda registrada no CRM (crm_sales) para lead da turma, em qualquer etapa e em qualquer funil,
-- feita a partir do início da venda de ingressos da turma. Lead ligado a mais de uma turma: a venda fica com a
-- turma mais recente que já estava à venda na data, para não somar o mesmo dinheiro em duas turmas.
-- Card em "Mastermind fechado" sem venda registrada segue contando pelo valor da oportunidade.

create or replace function public.miniev_vendas_turma_interno(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  t miniev_turmas%rowtype;
  v_funil uuid[];
  v_cand uuid[];
  v_sales uuid[];
  v_ini date;
  v_fim date;
  v_vendas jsonb := '[]'::jsonb;
  v_sem_qtd int := 0;
  v_sem numeric := 0;
begin
  select * into t from miniev_turmas where slug = p_slug;
  if not found then return null; end if;

  select coalesce(array_agg(m.lead_id), '{}') into v_funil from miniev_leads_da_turma(t.id) m;

  select coalesce(array_agg(distinct x.lead_id), '{}') into v_cand from (
    select unnest(v_funil) as lead_id
    union all select e.lead_id from miniev_eventos e where e.turma_id = t.id and e.lead_id is not null
    union all select i.lead_id from miniev_inscricoes i where i.turma_id = t.id and i.lead_id is not null
  ) x;

  with lig as (
    select distinct x.lead_id, x.turma_id from (
      select e.lead_id, e.turma_id from miniev_eventos e where e.lead_id = any(v_cand)
      union all
      select i.lead_id, i.turma_id from miniev_inscricoes i where i.lead_id = any(v_cand)
    ) x
  )
  select coalesce(array_agg(s.id), '{}'), min(s.sale_date), max(s.sale_date)
    into v_sales, v_ini, v_fim
    from crm_sales s
   where s.lead_id = any(v_cand)
     and s.sale_date >= coalesce(t.venda_desde, t.data_evento - 30)
     and t.id = coalesce(
           (select x.id from lig join miniev_turmas x on x.id = lig.turma_id
             where lig.lead_id = s.lead_id and coalesce(x.venda_desde, x.data_evento - 30) <= s.sale_date
             order by x.data_evento desc limit 1),
           t.id);

  if v_ini is not null then
    select coalesce(jsonb_agg(x), '[]'::jsonb) into v_vendas
      from jsonb_array_elements(public.crm_vendas_financeiro_calc(v_ini, v_fim, null) -> 'vendas') x
     where (x ->> 'sale_id')::uuid = any(v_sales);
  end if;

  select count(*), coalesce(sum(l.opportunity_value), 0) into v_sem_qtd, v_sem
    from crm_leads l join crm_stages s on s.id = l.stage_id
   where l.id = any(v_funil) and s.name = 'Mastermind fechado'
     and not exists (select 1 from crm_sales x where x.lead_id = l.id);

  return jsonb_build_object(
    'vendas', cardinality(v_sales) + v_sem_qtd,
    'faturado', coalesce((select sum((x ->> 'vendido')::numeric) from jsonb_array_elements(v_vendas) x), 0) + v_sem,
    'recebido', coalesce((select sum((x ->> 'recebido')::numeric) from jsonb_array_elements(v_vendas) x), 0),
    'desconto', coalesce((select sum((x ->> 'desconto')::numeric) from jsonb_array_elements(v_vendas) x), 0),
    'em_atraso', coalesce((select sum((x ->> 'em_atraso')::numeric) from jsonb_array_elements(v_vendas) x), 0),
    'a_vencer', coalesce((select sum((x ->> 'a_vencer')::numeric) from jsonb_array_elements(v_vendas) x), 0),
    'sem_parcela', coalesce((select sum((x ->> 'sem_parcela')::numeric) from jsonb_array_elements(v_vendas) x), 0) + v_sem
  );
end $function$;

revoke all on function public.miniev_vendas_turma_interno(text) from public, anon, authenticated;
grant execute on function public.miniev_vendas_turma_interno(text) to service_role;
