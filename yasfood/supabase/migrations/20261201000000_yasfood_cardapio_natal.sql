-- Cardápio de Natal 2026 (pedido do Fabrício/Yasmim em 01/12):
--   Sobremesas sofisticadas no pote redondo, R$ 160: Bombom de Uva Verde, Surpresa de Morango, Nozes Trufadas, Pavê de Maracujá.
--   Mini panetones: com gotas R$ 20, trufado de chocolate R$ 25, trufado de doce de leite R$ 25
--     (mesma categoria e mesmo pedido mínimo do "Mini panetone frutas" que a Yasmim já cadastrou).
--   Salpicão Completo R$ 70 (categoria Salgados).
--   Fotos para os panetones que estão sem foto (Panetone Doce de leite, Panetone de frutas, Mini panetone frutas).
-- Não recria produto que já existir com o mesmo nome; só põe foto onde está vazio. Uma vez só (seeds_aplicadas).
do $$
declare
  r record; v_prod uuid; v_mini_cat text; v_mini_min int;
  v_base text := 'https://yasfood.unvholdings.workers.dev/produtos/';
begin
  if exists (select 1 from yasfood.seeds_aplicadas where key = 'cardapio_natal_2026_v1') then return; end if;

  if not exists (select 1 from yasfood.categories where name = 'Salgados') then
    insert into yasfood.categories (name, sort_order, active)
    values ('Salgados', coalesce((select max(sort_order) from yasfood.categories), 0) + 1, true);
  end if;

  select category, greatest(coalesce(min_qty, 1), 1) into v_mini_cat, v_mini_min
  from yasfood.products where name ilike 'mini panetone%frutas%' order by created_at limit 1;
  v_mini_cat := coalesce(v_mini_cat, 'Bolos');
  v_mini_min := coalesce(v_mini_min, 1);

  for r in select * from (values
    ('Bombom de Uva Verde', 'Camadas de creme e uvas verdes, cobertas com ganache de chocolate e raspas de chocolate. Pote redondo.', 160::numeric, 'Sobremesas', 'sobremesa-uva-verde.jpg', 10, 1),
    ('Surpresa de Morango', 'Creme branco com morangos frescos, cobertura de chocolate e granulado, decorada com morangos por cima. Pote redondo.', 160, 'Sobremesas', 'sobremesa-surpresa-morango.jpg', 11, 1),
    ('Nozes Trufadas', 'Creme trufado com nozes, coberto de chocolate e finalizado com nozes inteiras por cima. Pote redondo.', 160, 'Sobremesas', 'sobremesa-nozes-trufadas.jpg', 12, 1),
    ('Pavê de Maracujá', 'Pavê com biscoito de chocolate e creme de maracujá com a polpa na massa, finalizado com ganache e granulado de chocolate. Pote redondo.', 160, 'Sobremesas', 'sobremesa-pave-maracuja.jpg', 13, 1),
    ('Mini panetone com gotas', 'Mini panetone individual com gotas de chocolate.', 20, v_mini_cat, 'mini-panetones.jpg', 50, v_mini_min),
    ('Mini panetone trufado de chocolate', 'Mini panetone individual com recheio trufado de chocolate.', 25, v_mini_cat, 'mini-panetones.jpg', 51, v_mini_min),
    ('Mini panetone trufado de doce de leite', 'Mini panetone individual com recheio trufado de doce de leite.', 25, v_mini_cat, 'mini-panetones.jpg', 52, v_mini_min),
    ('Salpicão Completo', 'Salpicão de frango completo e cremoso, perfeito para a ceia de Natal.', 70, 'Salgados', 'salpicao.jpg', 0, 1)
  ) as t(nome, descr, preco, cat, foto, ordem, minimo) loop
    select id into v_prod from yasfood.products where name ilike r.nome order by created_at limit 1;
    if v_prod is null then
      insert into yasfood.products (name, description, price, weight_g, image_url, category, active, sort_order, min_qty)
      values (r.nome, r.descr, r.preco, null, v_base || r.foto, r.cat, true, r.ordem, r.minimo)
      returning id into v_prod;
      insert into yasfood.product_media (product_id, kind, url, sort_order) values (v_prod, 'image', v_base || r.foto, 0);
    end if;
  end loop;

  -- foto só onde está vazio (não troca foto que a Yasmim colocou)
  for r in select * from (values
    ('panetone doce de leite%', 'panetone-doce-de-leite.jpg'),
    ('panetone de frutas%', 'panetone-frutas.jpg'),
    ('mini panetone frutas%', 'mini-panetones.jpg')
  ) as t(nome, foto) loop
    for v_prod in select id from yasfood.products where name ilike r.nome and coalesce(image_url, '') = '' loop
      update yasfood.products set image_url = v_base || r.foto where id = v_prod;
      if not exists (select 1 from yasfood.product_media where product_id = v_prod) then
        insert into yasfood.product_media (product_id, kind, url, sort_order) values (v_prod, 'image', v_base || r.foto, 0);
      end if;
    end loop;
  end loop;

  insert into yasfood.seeds_aplicadas (key) values ('cardapio_natal_2026_v1');
end $$;
