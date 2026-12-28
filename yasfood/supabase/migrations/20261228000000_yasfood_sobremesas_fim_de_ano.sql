-- Sobremesas que a Yasmim cadastrou no painel, ajustadas a pedido do Fabrício (28/12):
--   Pavê de uva verde: R$ 180 (estava R$ 160).
--   Pavê de uva verde e Cheesecake: antecedência de 24h, como as outras sobremesas (estavam sem prazo).
--     O Pavê de doce de leite fica com as 48h que a Yasmim pôs.
--   Descrição e foto só onde estão vazias (não troca o que a Yasmim já escreveu ou subiu).
--   Surpresa de Morango: "Consultar disponibilidade." no começo da descrição.
-- Uma vez só (seeds_aplicadas).
do $$
declare
  v_base text := 'https://yasfood.unvholdings.workers.dev/produtos/';
  r record;
begin
  if exists (select 1 from yasfood.seeds_aplicadas where key = 'sobremesas_fim_de_ano_v1') then return; end if;

  update yasfood.products set price = 180 where name ilike 'pav_ de uva verde%';
  update yasfood.products set lead_hours = 24
   where (name ilike 'pav_ de uva verde%' or name ilike 'cheesecake%') and lead_hours = 0;

  update yasfood.products set description = 'Cheesecake cremosa e inteira, coberta com calda de frutas vermelhas e decorada com morangos e amoras.'
   where name ilike 'cheesecake%' and coalesce(trim(description), '') = '';
  update yasfood.products set description = 'Camadas de biscoito e creme de doce de leite caseiro. Pote redondo.'
   where name ilike 'pav_ de doce de leite%' and coalesce(trim(description), '') = '';

  for r in select * from (values ('pav_ de uva verde%', 'pave-uva-verde.jpg'), ('pav_ de doce de leite%', 'pave-doce-de-leite.jpg')) as t(nome, foto) loop
    update yasfood.products set image_url = v_base || r.foto where name ilike r.nome and coalesce(image_url, '') = '';
    insert into yasfood.product_media (product_id, kind, url, sort_order)
    select p.id, 'image', v_base || r.foto, 0 from yasfood.products p
     where p.name ilike r.nome and p.image_url = v_base || r.foto
       and not exists (select 1 from yasfood.product_media m where m.product_id = p.id);
  end loop;

  update yasfood.products set description = 'Consultar disponibilidade. ' || coalesce(description, '')
   where name ilike 'surpresa de morango%' and coalesce(description, '') not ilike '%consultar disponibilidade%';

  insert into yasfood.seeds_aplicadas (key) values ('sobremesas_fim_de_ano_v1');
end $$;
