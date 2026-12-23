-- 23/12/2026: corrige alpha_reuniao_monta_plano.
-- "50.000" passa a valer cinquenta mil; sem faturamento informado, os 12 meses saem de uma estimativa marcada como provisória;
-- despesas de pessoal e estrutura em branco são listadas como pendência; regravar um formulário já completo não duplica ações.
-- JÁ APLICADA em produção em 23/12/2026.
create or replace function public.alpha_reuniao_monta_plano()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  r jsonb := coalesce(new.respostas, '{}'::jsonb);
  v_data timestamptz;
  v_ano integer;
  v_cliente text;
  v_consultor uuid;
  x record;
  k text;
  t text;
  valores numeric[] := '{}';
  pesos numeric[];
  base numeric; origem_base text;
  cresc numeric; ded numeric; cv numeric; fixa numeric; fin numeric; inv numeric;
  cx_a numeric; cx_e numeric; rec_sem numeric; custo_sem numeric;
  faltam text[] := '{}';
  obs text;
  v_receita numeric;
  existia boolean;
begin
  -- só na finalização; regravar um formulário já completo não duplica nada
  if tg_op = 'UPDATE' and old.completo then return new; end if;
  begin
    -- campos numéricos do formulário usam ponto decimal; o que não for número vira nulo
    select
      max(v) filter (where key = 'faturamento_2026') fat, max(v) filter (where key = 'faturamento_nov') nov,
      max(v) filter (where key = 'lucro_2026') lucro, max(v) filter (where key = 'crescimento_pct') cresc,
      max(v) filter (where key = 'impostos_pct') imp, max(v) filter (where key = 'custo_variavel_pct') cv,
      max(v) filter (where key = 'preco_compra') compra, max(v) filter (where key = 'preco_atacado') p_a,
      max(v) filter (where key = 'preco_emporio') p_e, max(v) filter (where key = 'caixas_atacado') cx_a,
      max(v) filter (where key = 'caixas_emporio') cx_e, max(v) filter (where key = 'embalagem_caixa') emb,
      max(v) filter (where key = 'perdas') perdas, max(v) filter (where key = 'entregas_semana') ent,
      max(v) filter (where key = 'custo_entrega') c_ent, sum(v) filter (where key like 'fixa\_%') fixa,
      count(v) filter (where key in ('fixa_pessoal', 'fixa_estrutura')) n_fixa,
      max(v) filter (where key = 'financeiro_mes') fin, max(v) filter (where key = 'investimento_mes') inv,
      max(v) filter (where key = 'saldo_caixa') saldo, max(v) filter (where key = 'reserva_alvo') reserva,
      max(v) filter (where key = 'reinvestimento_pct') reinv
    into x
    from (select key, case when btrim(value) ~ '^\d{1,3}(\.\d{3})+(,\d+)?$' then replace(replace(btrim(value), '.', ''), ',', '.')::numeric -- "50.000" é cinquenta mil
             when btrim(value) ~ '^\d+([.,]\d+)?$' then replace(btrim(value), ',', '.')::numeric end v
          from jsonb_each_text(r)) n;

    select meeting_date into v_data from public.onboarding_meeting_notes where id = new.meeting_id;
    -- reunião de novembro ou dezembro planeja o ano seguinte
    v_ano := extract(year from (v_data at time zone 'America/Sao_Paulo') + interval '2 months')::integer;
    select name into v_cliente from public.onboarding_users where project_id = new.project_id and role = 'client' order by created_at limit 1;
    select coalesce(consultant_id, new.preenchido_por) into v_consultor from public.onboarding_projects where id = new.project_id;

    -- faturamento mês a mês: 12 linhas em formato brasileiro ("Jan 30.000,00") dão a sazonalidade
    for t in select btrim(l) from regexp_split_to_table(coalesce(r ->> 'faturamento_meses', ''), E'\n') l where btrim(l) <> '' loop
      t := substring(t from '([\d.,]+)\s*$');
      if t is null then continue; end if;
      if t ~ ',\d{1,2}$' then t := replace(replace(t, '.', ''), ',', '.');
      elsif t ~ '\.\d{1,2}$' then t := replace(t, ',', '');
      else t := replace(replace(t, '.', ''), ',', '');
      end if;
      if t ~ '^\d+(\.\d+)?$' then valores := valores || t::numeric; end if;
    end loop;
    if array_length(valores, 1) = 12 and (select sum(z) from unnest(valores) z) > 0 then
      pesos := array(select z / (select sum(y) from unnest(valores) y) from unnest(valores) with ordinality u(z, o) order by o);
    else
      pesos := array_fill(1 / 12::numeric, array[12]);
      if array_length(valores, 1) > 0 then faltam := faltam || 'faturamento mês a mês com 12 linhas'::text; end if;
    end if;

    cx_a := coalesce(x.cx_a, 0); cx_e := coalesce(x.cx_e, 0);
    rec_sem := cx_a * coalesce(x.p_a, 0) + cx_e * coalesce(x.p_e, 0);

    if x.fat > 0 then base := x.fat; origem_base := 'informado';
    elsif array_length(valores, 1) = 12 then base := (select sum(z) from unnest(valores) z); origem_base := 'soma dos 12 meses';
    elsif x.nov > 0 then base := x.nov * 12; origem_base := 'estimado: novembro x 12'; faltam := faltam || 'faturamento real do ano anterior'::text;
    elsif rec_sem > 0 then base := round(rec_sem * 52); origem_base := 'PROVISÓRIO, estimado por caixas por semana x preço x 52'; faltam := faltam || 'faturamento real do ano anterior'::text;
    else faltam := faltam || 'faturamento do ano anterior'::text;
    end if;

    cresc := coalesce(x.cresc, 15);
    ded := x.imp; if ded is null then faltam := faltam || 'percentual de impostos'::text; end if;

    cv := x.cv;
    if cv is null and rec_sem > 0 and x.compra > 0 then
      custo_sem := (cx_a + cx_e) * (x.compra * (1 + coalesce(x.perdas, 0) / 100) + coalesce(x.emb, 0)) + coalesce(x.ent, 0) * coalesce(x.c_ent, 0);
      cv := round(custo_sem / rec_sem * 100, 1);
      if x.emb is null then faltam := faltam || 'embalagem por caixa'::text; end if;
      if x.ent is null or x.c_ent is null then faltam := faltam || 'entregas por semana e custo da entrega'::text; end if;
    end if;
    if cv is null then faltam := faltam || 'custo variável (caixas por semana e preços)'::text; end if;

    fixa := coalesce(x.fixa, 0); if coalesce(x.n_fixa, 0) < 2 then faltam := faltam || 'despesas fixas de pessoal e estrutura'::text; end if;
    fin := coalesce(x.fin, 0); inv := coalesce(x.inv, 0);
    if x.saldo is null then faltam := faltam || 'saldo de caixa em 1º de janeiro'::text; end if;
    if x.reserva is null then faltam := faltam || 'reserva de caixa'::text; end if;

    obs := 'Montado pela reunião de ' || to_char(v_data at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') || '. Faturamento base: '
      || coalesce(origem_base, 'não informado') || '. Crescimento ' || replace(round(cresc, 1)::text, '.', ',') || '%, impostos '
      || coalesce(replace(round(ded, 1)::text, '.', ',') || '%', 'não informado') || ', custo variável '
      || coalesce(replace(round(cv, 1)::text, '.', ',') || '%', 'não informado')
      || case when x.cv is null and cv is not null then ' (calculado pelas caixas)' else '' end || '.'
      || case when array_length(faltam, 1) > 0 then ' Lucro ainda não confiável. Falta informar: ' || array_to_string(faltam, '; ') || '.' else '' end;

    -- plano que já existe nunca é sobrescrito
    existia := exists (select 1 from public.alpha_planos where project_id = new.project_id and ano = v_ano)
            or exists (select 1 from public.alpha_plano_meses where project_id = new.project_id and ano = v_ano);
    if existia then
      insert into public.onboarding_tasks (project_id, title, description, due_date, status, responsible_staff_id, priority, tags, is_internal)
      values (new.project_id, 'Conferir o planejamento de ' || v_ano || ' com as respostas da reunião',
              'Já existia um plano, então ele não foi alterado. ' || obs, current_date + 2, 'pending', v_consultor, 'high', array['formato_novo', new.tipo_key], true);
    else
      insert into public.alpha_planos (project_id, ano, crescimento_pct, faturamento_ano_anterior, lucro_ano_anterior, reserva_caixa_alvo, pct_reinvestimento, saldo_caixa_inicial, observacoes)
      values (new.project_id, v_ano, cresc, base, x.lucro, coalesce(x.reserva, 0), coalesce(x.reinv, 20), coalesce(x.saldo, 0), obs);
      if base is not null then
        for i in 1..12 loop
          v_receita := round(base * (1 + cresc / 100) * pesos[i]);
          insert into public.alpha_plano_meses (project_id, ano, mes, receita, deducoes, custo_variavel, despesa_fixa, financeiro, investimento)
          values (new.project_id, v_ano, i, v_receita, round(v_receita * coalesce(ded, 0) / 100), round(v_receita * coalesce(cv, 0) / 100), fixa, fin, inv);
        end loop;
      end if;
      if array_length(faltam, 1) > 0 then
        insert into public.onboarding_tasks (project_id, title, description, due_date, status, responsible_staff_id, priority, tags, is_internal)
        values (new.project_id, 'Completar o planejamento de ' || v_ano, 'Falta informar: ' || array_to_string(faltam, '; ') || '.',
                current_date + 7, 'pending', v_consultor, 'high', array['formato_novo', new.tipo_key], true);
        insert into public.alpha_acoes (project_id, ano, origem, texto, responsavel, prazo)
        values (new.project_id, v_ano, 'reuniao', 'Informar para o planejamento: ' || array_to_string(faltam, '; '), v_cliente, current_date + 13);
      end if;
    end if;

    -- metas de volume por mês, no mesmo crescimento do plano
    if not exists (select 1 from public.alpha_metas where project_id = new.project_id and ano = v_ano) then
      insert into public.alpha_metas (project_id, ano, mes, nivel, nome, unidade, meta, ordem)
      select new.project_id, v_ano, m, 'produto', z.nome, 'qtd', round(z.cx * 52 / 12 * (1 + cresc / 100)), z.o
      from generate_series(1, 12) m, (values ('Caixas no atacado', cx_a, 1), ('Caixas nos empórios', cx_e, 2)) z(nome, cx, o)
      where z.cx > 0;
    end if;

    -- compromissos do cliente aparecem no plano de ação do painel
    insert into public.alpha_acoes (project_id, ano, origem, texto, responsavel, prazo)
    select new.project_id, v_ano, 'reuniao', btrim(l), v_cliente, current_date + 13
    from regexp_split_to_table(coalesce(r ->> 'acoes_cliente', ''), E'\n') l where btrim(l) <> '';
  exception when others then
    -- a reunião nunca deixa de ser finalizada por causa do plano
    raise warning 'alpha_reuniao_monta_plano: %', sqlerrm;
    insert into public.onboarding_tasks (project_id, title, description, due_date, status, responsible_staff_id, priority, tags, is_internal)
    values (new.project_id, 'Montar o planejamento à mão', 'O plano automático falhou: ' || left(sqlerrm, 300), current_date + 1, 'pending', new.preenchido_por, 'high', array['formato_novo', new.tipo_key], true);
  end;
  return new;
end;
$fn$;
revoke all on function public.alpha_reuniao_monta_plano() from public, anon, authenticated;
drop trigger if exists trg_alpha_reuniao_monta_plano on public.reuniao_formularios;
create trigger trg_alpha_reuniao_monta_plano
  after insert or update on public.reuniao_formularios
  for each row when (new.completo and new.tipo_key = 'alpha_raiox_inicial')
  execute function public.alpha_reuniao_monta_plano();
