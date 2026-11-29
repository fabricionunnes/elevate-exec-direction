-- Embalagem do doce de leite artesanal (valores da Yasmim):
--   pote de vidro: R$ 2,95 cada;
--   tecido xadrez: peça de 1 m x 1,5 m (1,5 m²) por R$ 16,99, usa um quadrado de 10 x 10 cm (0,01 m²) por pote;
--   juta: rolo de 20 m por R$ 15,70, usa 15 cm (0,15 m) por pote.
-- O sistema só tem g/kg/ml/l/un, então tecido é contado em m² e juta em metro (unidade "un").
-- Uma vez só (seeds_aplicadas); não duplica insumo nem linha de receita.
create or replace function pg_temp.insumo(p_like text, p_nome text, p_custo numeric, p_pack numeric, p_label text)
returns uuid language plpgsql as $$
declare v uuid;
begin
  select id into v from yasfood.ingredients where name ilike p_like and unit = 'un'
  order by active desc, created_at limit 1;
  if v is null then
    insert into yasfood.ingredients (name, unit, cost_per_unit, pack_size, pack_label)
    values (p_nome, 'un', p_custo, p_pack, p_label) returning id into v;
  end if;
  return v;
end $$;

do $$
declare v_prod uuid;
begin
  if exists (select 1 from yasfood.seeds_aplicadas where key = 'doce_de_leite_embalagem_v1') then return; end if;

  select id into v_prod from yasfood.products where name ilike 'doce de leite artesanal%' order by created_at limit 1;
  if v_prod is not null then
    insert into yasfood.product_ingredients (product_id, ingredient_id, qty) values
      (v_prod, pg_temp.insumo('pote de vidro%', 'Pote de vidro 240 g', 2.95, 1, 'unidade'), 1),
      (v_prod, pg_temp.insumo('tecido xadrez%', 'Tecido xadrez (m²)', round(16.99 / 1.5, 4), 1.5, 'peça 1 m x 1,5 m'), 0.01),
      (v_prod, pg_temp.insumo('juta%', 'Juta (metro)', round(15.70 / 20, 4), 20, 'rolo 20 m'), 0.15)
    on conflict (product_id, ingredient_id) do nothing;
  end if;

  insert into yasfood.seeds_aplicadas (key) values ('doce_de_leite_embalagem_v1');
end $$;
