-- Doce de leite artesanal, pote de vidro de 240 g, R$ 40, categoria Doces, com a foto real da Yasmim.
-- Receita da Yasmim: 1 lata de leite condensado (395 g) rende 3 potes de 240 g, então cada pote leva 1/3 da lata.
-- Insumo que não existe entra com custo estimado; ela corrige ao lançar a nota.
-- Uma vez só (seeds_aplicadas); não mexe em produto ou receita que ela já tiver montado no painel.
create or replace function pg_temp.insumo(p_like text, p_nome text, p_unit text, p_custo numeric)
returns uuid language plpgsql as $$
declare v uuid;
begin
  select id into v from yasfood.ingredients
  where name ilike p_like and unit = p_unit
  order by active desc, created_at limit 1;
  if v is null then
    insert into yasfood.ingredients (name, unit, cost_per_unit) values (p_nome, p_unit, p_custo) returning id into v;
  end if;
  return v;
end $$;

do $$
declare v_prod uuid; v_cat text;
  v_foto text := 'https://yasfood.unvholdings.workers.dev/produtos/doce-de-leite.jpg';
begin
  if exists (select 1 from yasfood.seeds_aplicadas where key = 'doce_de_leite_v1') then return; end if;

  select coalesce((select name from yasfood.categories where name = 'Doces'),
                  (select name from yasfood.categories order by sort_order, name limit 1)) into v_cat;

  select id into v_prod from yasfood.products where name ilike 'doce de leite artesanal%' order by created_at limit 1;
  if v_prod is null then
    insert into yasfood.products (name, description, price, weight_g, image_url, category, active, sort_order)
    values ('Doce de Leite Artesanal',
            'Doce de leite cremoso feito em casa, no ponto de colher, apurado devagar. Pote de vidro de 240 g com tampa de tecido.',
            40, 240, v_foto, v_cat, true, 0)
    returning id into v_prod;
    insert into yasfood.product_media (product_id, kind, url, sort_order) values (v_prod, 'image', v_foto, 0);
  end if;

  if not exists (select 1 from yasfood.product_ingredients where product_id = v_prod) then
    insert into yasfood.product_ingredients (product_id, ingredient_id, qty)
    values (v_prod, pg_temp.insumo('leite condensado%', 'Leite condensado', 'g', 0.014), round(395 / 3.0, 1));
  end if;

  insert into yasfood.seeds_aplicadas (key) values ('doce_de_leite_v1');
end $$;
