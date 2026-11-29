-- "Pão recheado Frango com requeijão" foi cadastrado a R$ 20 (preço do pacote com 4) com pedido mínimo 4,
-- o que obrigava o cliente a levar 4 pacotes (R$ 80). Vendido por pacote: mínimo 1.
-- Recalcula a capacidade (slots) dos pedidos desse produto: 1 pacote = 1 vaga, como os outros pães por pacote.
-- Uma vez só (seeds_aplicadas); só mexe se ainda estiver com o cadastro errado (R$ 20 e mínimo 4).
do $$
declare r record;
begin
  if exists (select 1 from yasfood.seeds_aplicadas where key = 'pao_frango_pacote_v1') then return; end if;

  for r in select id from yasfood.products where name ilike 'pão recheado frango%' and price = 20 and min_qty = 4 loop
    update yasfood.products set min_qty = 1 where id = r.id;
    update yasfood.order_items set slots = yasfood.item_slots(product_id, qty) where product_id = r.id;
  end loop;

  insert into yasfood.seeds_aplicadas (key) values ('pao_frango_pacote_v1');
end $$;
