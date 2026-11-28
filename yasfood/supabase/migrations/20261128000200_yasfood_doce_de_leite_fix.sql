-- Correção do doce de leite artesanal.
-- As duas migrations anteriores procuravam produto com "doce de leite" em qualquer parte do nome e acharam o
-- "Panetone Doce de leite": o doce de leite não foi criado e a receita de 1/3 de lata caiu no panetone.
-- Aqui: (1) tira essa linha do panetone; (2) cria o "Doce de Leite Artesanal"; (3) a receita usa o insumo onde a
-- Yasmim já lança o Leite Moça ("Doce de leite 395G LT", nota LEITE COND MOCA 395G LT), o que tiver mais estoque;
-- (4) desativa o insumo "Leite condensado Moça" criado antes, que ficou sem uso e sem estoque.
-- Uma vez só (seeds_aplicadas).
do $$
declare v_prod uuid; v_moca uuid; v_novo uuid; v_cat text;
  v_foto text := 'https://yasfood.unvholdings.workers.dev/produtos/doce-de-leite.jpg';
  v_qty numeric := round(395 / 3.0, 1);
begin
  if exists (select 1 from yasfood.seeds_aplicadas where key = 'doce_de_leite_v2') then return; end if;

  select id into v_novo from yasfood.ingredients where name = 'Leite condensado Moça' and unit = 'g' limit 1;

  -- (1) panetone: só a linha que entrou por engano (1/3 de lata)
  delete from yasfood.product_ingredients pi
  using yasfood.products p, yasfood.ingredients i
  where pi.product_id = p.id and pi.ingredient_id = i.id
    and p.name ilike 'panetone%' and pi.qty = v_qty
    and (i.id = v_novo or (i.name = 'Leite condensado' and i.unit = 'g'));

  -- (2) produto
  select coalesce((select name from yasfood.categories where name = 'Doces'),
                  (select name from yasfood.categories order by sort_order, name limit 1)) into v_cat;
  select id into v_prod from yasfood.products where name ilike 'doce de leite artesanal%' order by created_at limit 1;
  if v_prod is null then
    insert into yasfood.products (name, description, price, weight_g, image_url, category, active, sort_order)
    values ('Doce de Leite Artesanal',
            'Doce de leite cremoso feito em casa com Leite Moça, no ponto de colher, apurado devagar. Pote de vidro de 240 g com tampa de tecido.',
            40, 240, v_foto, v_cat, true, 0)
    returning id into v_prod;
    insert into yasfood.product_media (product_id, kind, url, sort_order) values (v_prod, 'image', v_foto, 0);
  end if;

  -- (3) receita: 1 lata de Leite Moça (395 g) rende 3 potes
  select id into v_moca from yasfood.ingredients
  where unit = 'g' and name ilike 'doce de leite 395%'
  order by active desc, qty_on_hand desc nulls last, created_at limit 1;
  if v_moca is null then v_moca := v_novo; end if;
  if v_moca is null then
    insert into yasfood.ingredients (name, unit, cost_per_unit, pack_size, pack_label, supplier)
    values ('Leite condensado Moça', 'g', 0.0253, 395, 'lata', 'Supermercado') returning id into v_moca;
  end if;
  if not exists (select 1 from yasfood.product_ingredients where product_id = v_prod) then
    insert into yasfood.product_ingredients (product_id, ingredient_id, qty) values (v_prod, v_moca, v_qty);
  end if;

  -- (4) insumo criado antes, sem uso
  if v_novo is not null and v_novo <> v_moca
     and not exists (select 1 from yasfood.product_ingredients where ingredient_id = v_novo) then
    update yasfood.ingredients set active = false where id = v_novo and coalesce(qty_on_hand, 0) = 0;
  end if;

  insert into yasfood.seeds_aplicadas (key) values ('doce_de_leite_v2');
end $$;
