-- Diagnóstico de custos (só leitura): sai no log do deploy pra conferir insumos, entradas e receitas.
select json_build_object(
  'insumos', (select json_agg(json_build_object('n', name, 'u', unit, 'q', qty_on_hand, 'c', cost_per_unit, 'p', pack_size) order by name) from yasfood.ingredients),
  'entradas', (select json_agg(json_build_object('i', i.name, 'q', m.qty, 'uc', m.unit_cost, 't', m.total_cost, 'n', m.note, 'at', m.created_at) order by m.created_at desc)
               from (select * from yasfood.stock_movements where type = 'entrada' order by created_at desc limit 40) m
               join yasfood.ingredients i on i.id = m.ingredient_id),
  'receitas', (select json_agg(json_build_object('p', p.name, 'i', i.name, 'q', pi.qty, 'c', round(pi.qty * i.cost_per_unit, 2)) order by p.name, i.name)
               from yasfood.product_ingredients pi join yasfood.products p on p.id = pi.product_id join yasfood.ingredients i on i.id = pi.ingredient_id),
  'produtos', (select json_agg(row_to_json(pc)) from yasfood.product_costs pc),
  'clientes_duplicados', (select json_agg(json_build_object('n', c.name, 'tel', right(c.phone, 4), 'len', length(c.phone), 'kind', c.kind, 'pedidos', (select count(*) from yasfood.orders o where o.customer_id = c.id), 'criado', c.created_at) order by c.name)
                          from yasfood.customers c
                          where lower(c.name) like 'camila%' or lower(c.name) like 'fl_via%'
                             or exists (select 1 from yasfood.customers d where d.id <> c.id and right(regexp_replace(d.phone, '\D', '', 'g'), 8) = right(regexp_replace(c.phone, '\D', '', 'g'), 8))),
  'pedidos_sem_cliente', (select json_agg(json_build_object('code', o.code, 'n', o.customer_name, 'tel', right(o.customer_phone, 4), 'len', length(o.customer_phone), 'st', o.status) order by o.created_at)
                          from yasfood.orders o where o.customer_id is null or not exists (select 1 from yasfood.customers c where c.id = o.customer_id)),
  'push_debug', (select json_agg(json_build_object('at', d.created_at, 'step', d.step, 'ok', d.ok, 'info', d.info) order by d.created_at desc)
                 from (select * from yasfood.push_debug order by created_at desc limit 25) d),
  'push_aparelhos', (select json_agg(json_build_object('device', device, 'criado', created_at, 'ultimo_ok', last_ok_at, 'falhas', fail_count)) from yasfood.push_subscriptions),
  'push_chave', (select count(*) from yasfood.push_keys),
  'movimentos', (select json_agg(json_build_object('i', i.name, 'tp', m.type, 'q', m.qty, 'uc', m.unit_cost, 'n', m.note, 'at', m.created_at) order by m.created_at desc)
                 from (select * from yasfood.stock_movements order by created_at desc limit 40) m
                 join yasfood.ingredients i on i.id = m.ingredient_id),
  'agenda_hoje', json_build_object(
    'agora', yasfood.now_br(), 'hoje', yasfood.today_br(), 'dow', extract(dow from yasfood.today_br()),
    'config', (select json_build_object('min_lead_days', min_lead_days, 'is_open', is_open, 'pickup', pickup_enabled) from yasfood.settings where id = 1),
    'dia', (select row_to_json(c) from yasfood.capacity_days c where c.day = yasfood.today_br()),
    'disp', (select json_agg(row_to_json(a)) from yasfood.availability(yasfood.today_br(), yasfood.today_br() + 1) a),
    'janelas_hoje', (select json_agg(row_to_json(w)) from yasfood.available_windows(yasfood.today_br(), 'ambos') w),
    'janelas', (select json_agg(json_build_object('label', label, 'ini', start_time, 'fim', end_time, 'lead', min_lead_minutes, 'dias', weekdays, 'tipo', applies_to, 'ativo', active, 'max', max_orders)) from yasfood.delivery_windows)),
  'foto_biscoito', (select json_agg(json_build_object('p', p.name, 'capa', p.image_url, 'fotos', (select count(*) from yasfood.product_media m where m.product_id = p.id)))
                    from yasfood.products p where p.name ilike '%biscoito%'),
  'pao_batata', (select json_agg(json_build_object('p', p.name, 'preco', p.price, 'min', p.min_qty, 'custo_un', (select pc.cost from yasfood.product_costs pc where pc.product_id = p.id), 'slots_hoje', (select sum(oi.slots) from yasfood.order_items oi join yasfood.orders o on o.id = oi.order_id where oi.product_id = p.id and o.scheduled_date >= yasfood.today_br()), 'ativo', p.active, 'cat', p.category, 'capa', p.image_url, 'fotos', (select count(*) from yasfood.product_media m where m.product_id = p.id)))
                 from yasfood.products p where p.category = 'Pães'),
  'regioes', (select json_agg(json_build_object('n', z.name, 'frete', z.fee, 'ativo', z.active, 'ordem', z.sort_order,
                 'pedidos_30d', (select count(*) from yasfood.orders o where o.zone_id = z.id and o.scheduled_date >= yasfood.today_br() - 30)) order by z.sort_order)
              from yasfood.delivery_zones z),
  'biscoitos_natal', (select json_agg(json_build_object('p', pc.name, 'preco', pc.price, 'custo', pc.cost, 'margem_pct', pc.margin_pct,
                 'fotos', (select count(*) from yasfood.product_media m where m.product_id = pc.product_id)))
              from yasfood.product_costs pc where pc.name ilike 'biscoitos de natal%'),
  'pedidos_pao', (select json_agg(json_build_object('code', o.code, 'st', o.status, 'orig', o.origin, 'dia', o.scheduled_date, 'at', o.created_at,
                 'n', split_part(o.customer_name, ' ', 1), 'itens_total', o.items_total, 'total', o.total, 'estoque', o.stock_consumed,
                 'itens', (select json_agg(json_build_object('p', oi.product_name, 'q', oi.qty, 'pu', oi.unit_price, 'lt', oi.line_total, 's', oi.slots)) from yasfood.order_items oi where oi.order_id = o.id))
                 order by o.created_at desc)
              from yasfood.orders o
              where o.created_at >= now() - interval '10 days'
                and exists (select 1 from yasfood.order_items oi join yasfood.products p on p.id = oi.product_id where oi.order_id = o.id and p.category = 'Pães')),
  -- vendas por dia (só totais, sem cliente): data do pedido e data de entrega, últimos 150 dias
  'vendas_dia', (select json_agg(json_build_object('d', dia, 'n', n, 't', t) order by dia)
                 from (select (o.created_at at time zone 'America/Sao_Paulo')::date as dia, count(*) as n, sum(o.total) as t
                       from yasfood.orders o
                       where o.status <> 'cancelado' and o.created_at >= now() - interval '150 days'
                       group by 1) x),
  'entregas_dia', (select json_agg(json_build_object('d', scheduled_date, 'n', n, 't', t) order by scheduled_date)
                 from (select o.scheduled_date, count(*) as n, sum(o.total) as t
                       from yasfood.orders o
                       where o.status <> 'cancelado' and o.scheduled_date >= current_date - 150
                       group by 1) x),
  -- financeiro "todo o período": só contagens e campos vazios (tela some ao filtrar)
  'fin_tudo', json_build_object(
     'tx', (select json_build_object('n', count(*), 'min', min(occurred_on), 'max', max(occurred_on),
              'tipos', (select json_agg(distinct type) from yasfood.transactions),
              'sem_cat', count(*) filter (where category is null), 'sem_valor', count(*) filter (where amount is null)) from yasfood.transactions),
     'itens', (select json_build_object('n', count(*), 'min', min(scheduled_date), 'max', max(scheduled_date),
              'sem_nome', count(*) filter (where product_name is null), 'sem_qtd', count(*) filter (where qty is null),
              'sem_total', count(*) filter (where line_total is null), 'sem_custo', count(*) filter (where total_cost is null),
              'sem_dia', count(*) filter (where scheduled_date is null)) from yasfood.order_item_costs where status <> 'cancelado'),
     'pedidos', (select json_build_object('n', count(*), 'sem_total', count(*) filter (where total is null),
              'sem_dia', count(*) filter (where scheduled_date is null), 'pag', (select json_agg(distinct payment_status) from yasfood.orders))
              from yasfood.orders where status <> 'cancelado'))
) as diag;
