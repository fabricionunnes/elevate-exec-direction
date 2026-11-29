-- "Pão recheado Frango com requeijão" igual ao pão de batata: R$ 5 a unidade, pedido mínimo 4 (4 = R$ 20).
-- Estava a R$ 20 o pacote (a migration anterior deixou mínimo 1). Receita, se houver, era por pacote de 4 → divide por 4.
-- Pedidos já feitos viram unidades: qtd x 4, preço / 4, mesmo total; a capacidade (slots) é recalculada pelo trigger.
-- Uma vez só (seeds_aplicadas); só mexe no produto se ainda estiver a R$ 20.
do $$
declare v_ids uuid[];
begin
  if exists (select 1 from yasfood.seeds_aplicadas where key = 'pao_frango_por_unidade_v1') then return; end if;

  select coalesce(array_agg(id), '{}') into v_ids
  from yasfood.products
  where name ilike 'pão recheado frango%' and price = 20;

  if cardinality(v_ids) > 0 then
    update yasfood.products set price = 5, min_qty = 4 where id = any(v_ids);
    update yasfood.product_ingredients set qty = round(qty / 4, 3) where product_id = any(v_ids);
    update yasfood.order_items set qty = qty * 4, unit_price = round(unit_price / 4, 2)
    where product_id = any(v_ids) and unit_price = 20;
    update yasfood.order_items set slots = yasfood.item_slots(product_id, qty) where product_id = any(v_ids);
  end if;

  insert into yasfood.seeds_aplicadas (key) values ('pao_frango_por_unidade_v1');
end $$;
