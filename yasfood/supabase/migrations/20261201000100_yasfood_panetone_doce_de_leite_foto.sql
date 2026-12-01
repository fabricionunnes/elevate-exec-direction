-- Panetone de Doce de Leite é trufado e parecido com o Chocotone, com calda de doce de leite por cima.
-- Troca a foto colocada em 20261201000000 (panetone de massa marmorizada) pela nova (-v2), só onde ainda estiver a antiga.
do $$
declare
  v_old text := 'https://yasfood.unvholdings.workers.dev/produtos/panetone-doce-de-leite.jpg';
  v_new text := 'https://yasfood.unvholdings.workers.dev/produtos/panetone-doce-de-leite-v2.jpg';
begin
  update yasfood.products set image_url = v_new where image_url = v_old;
  update yasfood.product_media set url = v_new where url = v_old;
end $$;
