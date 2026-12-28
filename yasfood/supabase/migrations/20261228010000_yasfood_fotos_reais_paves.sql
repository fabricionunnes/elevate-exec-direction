-- Fotos reais dos pavês de uva verde e de doce de leite (enviadas pelo Fabrício em 28/12),
-- no lugar das fotos geradas na migration 20261228000000. Só troca se ainda estiver a foto anterior
-- (se a Yasmim subir outra pelo painel, fica a dela). Uma vez só.
do $$
declare
  v_base text := 'https://yasfood.unvholdings.workers.dev/produtos/';
  r record;
begin
  if exists (select 1 from yasfood.seeds_aplicadas where key = 'fotos_reais_paves_v1') then return; end if;
  for r in select * from (values ('pave-uva-verde.jpg', 'pave-uva-verde-real.jpg'),
                                 ('pave-doce-de-leite.jpg', 'pave-doce-de-leite-real.jpg')) as t(antiga, nova) loop
    update yasfood.products set image_url = v_base || r.nova where image_url = v_base || r.antiga;
    update yasfood.product_media set url = v_base || r.nova where url = v_base || r.antiga;
  end loop;
  insert into yasfood.seeds_aplicadas (key) values ('fotos_reais_paves_v1');
end $$;
