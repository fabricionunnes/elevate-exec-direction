-- Doce de leite é feito com Leite Moça (não com leite condensado comum, que tem outro preço).
-- Insumo próprio "Leite condensado Moça": grama, lata de 395 g, custo estimado R$ 8,49 a lata
-- (a Yasmim corrige ao lançar a nota). A receita do doce de leite passa a usar ele: 1/3 de lata por pote.
-- Uma vez só (seeds_aplicadas).
do $$
declare v_moca uuid; v_comum uuid; v_prod uuid;
begin
  if exists (select 1 from yasfood.seeds_aplicadas where key = 'doce_de_leite_moca_v1') then return; end if;

  select id into v_moca from yasfood.ingredients
  where unit = 'g' and (name ilike '%moça%' or name ilike '%moca%')
  order by active desc, created_at limit 1;
  if v_moca is null then
    insert into yasfood.ingredients (name, unit, cost_per_unit, pack_size, pack_label, supplier)
    values ('Leite condensado Moça', 'g', 0.0215, 395, 'lata', 'Supermercado')
    returning id into v_moca;
  end if;

  select id into v_prod from yasfood.products where name ilike 'doce de leite artesanal%' order by created_at limit 1;
  if v_prod is not null then
    select id into v_comum from yasfood.ingredients where name = 'Leite condensado' and unit = 'g' limit 1;
    if v_comum is not null then
      delete from yasfood.product_ingredients where product_id = v_prod and ingredient_id = v_comum;
    end if;
    insert into yasfood.product_ingredients (product_id, ingredient_id, qty)
    values (v_prod, v_moca, round(395 / 3.0, 1))
    on conflict (product_id, ingredient_id) do nothing;

    update yasfood.products
    set description = 'Doce de leite cremoso feito em casa com Leite Moça, no ponto de colher, apurado devagar. Pote de vidro de 240 g com tampa de tecido.'
    where id = v_prod and description like 'Doce de leite cremoso feito em casa, no ponto de colher%';
  end if;

  insert into yasfood.seeds_aplicadas (key) values ('doce_de_leite_moca_v1');
end $$;
