-- Antecedência mínima por produto (pedido do Fabrício/Yasmim em 13/12):
--   Panetones (inclusive mini e Chocotone) e Sobremesas: 24 horas. Pães: 5 horas.
-- products.lead_hours guarda as horas; a Yasmim ajusta no painel (Cardápio).
-- place_order passa a recusar pedido cujo horário de entrega (começo da janela; sem janela, 8h do dia)
-- fique mais perto que a maior antecedência dos itens. Pedido manual da Yasmim (admin) não trava.
alter table yasfood.products add column if not exists lead_hours int not null default 0;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'products_lead_hours_check') then
    alter table yasfood.products add constraint products_lead_hours_check check (lead_hours >= 0);
  end if;
end $$;

-- valores iniciais, uma vez só (depois disso vale o que a Yasmim puser no painel)
do $$
begin
  if exists (select 1 from yasfood.seeds_aplicadas where key = 'antecedencia_produto_v1') then return; end if;
  update yasfood.products set lead_hours = 24
   where category = 'Sobremesas' or name ilike '%panetone%' or name ilike '%chocotone%';
  update yasfood.products set lead_hours = 5
   where category = 'Pães' and lead_hours = 0;
  insert into yasfood.seeds_aplicadas (key) values ('antecedencia_produto_v1');
end $$;

create or replace function yasfood.place_order(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = yasfood, public
as $$
declare
  v_settings yasfood.settings%rowtype;
  v_cap yasfood.capacity_days%rowtype;
  v_phone text;
  v_name text;
  v_fulfillment text;
  v_zone yasfood.delivery_zones%rowtype;
  v_fee numeric(10,2) := 0;
  v_date date;
  v_items jsonb;
  v_item jsonb;
  v_product yasfood.products%rowtype;
  v_qty int;
  v_total_qty int := 0;
  v_items_total numeric(10,2) := 0;
  v_booked int;
  v_customer_id uuid;
  v_order_id uuid;
  v_code text;
  v_token uuid;
  v_payment text;
  v_admin boolean := yasfood.is_admin();   -- pedido manual da Yasmim: regras de prazo/limite não travam
  v_window record;
  v_window_id uuid;
  v_window_label text;
  v_lead int := 0;            -- maior antecedência (horas) entre os itens do carrinho
  v_lead_nome text;
  v_inicio time;
begin
  select * into v_settings from yasfood.settings where id = 1;
  if not v_settings.is_open and not v_admin then
    raise exception 'LOJA_FECHADA: %', v_settings.closed_message;
  end if;

  v_name := trim(coalesce(p->>'name', ''));
  v_phone := yasfood.normalize_phone(p->>'phone');
  if length(v_name) < 2 then raise exception 'DADOS: informe seu nome'; end if;
  if length(v_phone) < 10 then raise exception 'DADOS: informe um telefone válido com DDD'; end if;

  v_fulfillment := p->>'fulfillment';
  if v_fulfillment not in ('entrega','retirada') then raise exception 'DADOS: escolha entrega ou retirada'; end if;
  if v_fulfillment = 'retirada' and not v_settings.pickup_enabled then raise exception 'DADOS: retirada indisponível no momento'; end if;

  if v_fulfillment = 'entrega' then
    select * into v_zone from yasfood.delivery_zones where id = nullif(p->>'zone_id','')::uuid and active;
    if not found then raise exception 'ENTREGA: não entregamos nesse endereço'; end if;
    v_fee := v_zone.fee;
    if length(trim(coalesce(p->>'address',''))) < 3 then raise exception 'DADOS: informe o endereço (bloco/apto)'; end if;
  end if;

  v_payment := p->>'payment_method';
  if v_payment not in ('pix','dinheiro','cartao') then raise exception 'DADOS: escolha a forma de pagamento'; end if;

  v_date := nullif(p->>'scheduled_date','')::date;
  if v_date is null then raise exception 'DATA: escolha a data da encomenda'; end if;
  if v_date < yasfood.today_br() + v_settings.min_lead_days and not v_admin then
    raise exception 'DATA: pedidos precisam de pelo menos % dia(s) de antecedência', v_settings.min_lead_days;
  end if;
  if v_date < yasfood.today_br() then raise exception 'DATA: a data já passou'; end if;

  -- trava a linha do dia para evitar overbooking em pedidos simultâneos
  select * into v_cap from yasfood.capacity_days where day = v_date for update;
  if not found and v_admin then
    insert into yasfood.capacity_days (day, max_units, is_open) values (v_date, v_settings.default_daily_capacity, true)
    returning * into v_cap;
  end if;
  if not found or (not v_cap.is_open and not v_admin) then raise exception 'DATA: não estamos produzindo nesse dia'; end if;

  -- janela de horário (obrigatória quando existe janela cadastrada pro dia)
  v_window_id := nullif(p->>'window_id','')::uuid;
  if v_window_id is not null then
    select * into v_window from yasfood.available_windows(v_date, v_fulfillment) aw where aw.id = v_window_id;
    if not found then raise exception 'HORARIO: esse horário não está disponível nesse dia'; end if;
    if not v_window.bookable and not v_admin then
      raise exception 'HORARIO: o prazo pra pedir nesse horário já passou (até % antes). Escolha outro horário.',
        case when v_window.min_lead_minutes >= 60 then (v_window.min_lead_minutes/60)::text || 'h' else v_window.min_lead_minutes::text || ' min' end;
    end if;
    v_window_label := to_char(v_window.start_time, 'HH24:MI') || '–' || to_char(v_window.end_time, 'HH24:MI');
  elsif not v_admin and exists (select 1 from yasfood.available_windows(v_date, v_fulfillment)) then
    raise exception 'HORARIO: escolha um horário de %', case when v_fulfillment = 'entrega' then 'entrega' else 'retirada' end;
  end if;

  v_items := p->'items';
  if v_items is null or jsonb_array_length(v_items) = 0 then raise exception 'ITENS: seu carrinho está vazio'; end if;

  for v_item in select * from jsonb_array_elements(v_items) loop
    v_qty := (v_item->>'qty')::int;
    if v_qty is null or v_qty <= 0 then raise exception 'ITENS: quantidade inválida'; end if;
    select * into v_product from yasfood.products where id = (v_item->>'product_id')::uuid and active;
    if not found then raise exception 'ITENS: produto indisponível'; end if;
    if v_qty < v_product.min_qty and not v_admin then
      raise exception 'ITENS: o pedido mínimo de "%" é % unidades', trim(v_product.name), v_product.min_qty;
    end if;
    if coalesce(v_product.lead_hours, 0) > v_lead then
      v_lead := v_product.lead_hours; v_lead_nome := trim(v_product.name);
    end if;
    v_total_qty := v_total_qty + yasfood.item_slots(v_product.id, v_qty);
    v_items_total := v_items_total + v_product.price * v_qty;
  end loop;

  -- antecedência por produto: conta até o começo do horário escolhido (sem horário: 8h do dia)
  if v_lead > 0 and not v_admin then
    v_inicio := time '08:00';
    if v_window_id is not null then v_inicio := v_window.start_time; end if;
    if (v_date + v_inicio) - make_interval(hours => v_lead) < yasfood.now_br() then
      raise exception 'PRAZO: "%" precisa ser encomendado com pelo menos % horas de antecedência. Escolha um horário mais pra frente.', v_lead_nome, v_lead;
    end if;
  end if;

  select coalesce(sum(coalesce(oi.slots, oi.qty)), 0) into v_booked
  from yasfood.orders o join yasfood.order_items oi on oi.order_id = o.id
  where o.scheduled_date = v_date and o.status <> 'cancelado';

  if v_booked + v_total_qty > v_cap.max_units and not v_admin then
    raise exception 'CAPACIDADE: só temos % vaga(s) disponíveis para esse dia', greatest(v_cap.max_units - v_booked, 0);
  end if;

  -- cliente: cria ou atualiza pelo telefone
  insert into yasfood.customers (name, phone, zone_id, address, reference, kind)
  values (v_name, v_phone, case when v_fulfillment = 'entrega' then v_zone.id else null end,
          coalesce(p->>'address',''), coalesce(p->>'reference',''), 'cliente')
  on conflict (phone) do update
    set name = excluded.name,
        kind = 'cliente',
        zone_id = coalesce(excluded.zone_id, yasfood.customers.zone_id),
        address = case when excluded.address <> '' then excluded.address else yasfood.customers.address end,
        reference = case when excluded.reference <> '' then excluded.reference else yasfood.customers.reference end
  returning id into v_customer_id;

  insert into yasfood.orders (customer_id, customer_name, customer_phone, fulfillment, zone_id, zone_name, address, reference,
                             delivery_fee, scheduled_date, items_total, total, payment_method, change_for, notes, window_id, window_label)
  values (v_customer_id, v_name, v_phone, v_fulfillment,
          case when v_fulfillment = 'entrega' then v_zone.id else null end,
          case when v_fulfillment = 'entrega' then v_zone.name else null end,
          coalesce(p->>'address',''), coalesce(p->>'reference',''),
          v_fee, v_date, v_items_total, v_items_total + v_fee, v_payment,
          nullif(p->>'change_for','')::numeric, coalesce(p->>'notes',''), v_window_id, v_window_label)
  returning id, code, tracking_token into v_order_id, v_code, v_token;

  for v_item in select * from jsonb_array_elements(v_items) loop
    select * into v_product from yasfood.products where id = (v_item->>'product_id')::uuid;
    insert into yasfood.order_items (order_id, product_id, product_name, unit_price, qty, line_total)
    values (v_order_id, v_product.id, v_product.name, v_product.price, (v_item->>'qty')::int, v_product.price * (v_item->>'qty')::int);
  end loop;

  insert into yasfood.order_events (order_id, status, note) values (v_order_id, 'recebido', 'Pedido recebido. Aguardando confirmação.');

  return jsonb_build_object('order_id', v_order_id, 'code', v_code, 'tracking_token', v_token, 'total', v_items_total + v_fee);
end $$;
grant execute on function yasfood.place_order(jsonb) to anon, authenticated;
