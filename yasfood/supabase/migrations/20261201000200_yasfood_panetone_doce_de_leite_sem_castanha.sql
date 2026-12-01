-- Panetone de Doce de Leite não leva castanha em cima: só a calda de doce de leite.
-- Troca as fotos colocadas antes (original e -v2) pela -v3, só onde ainda estiverem elas.
do $$
declare
  v_base text := 'https://yasfood.unvholdings.workers.dev/produtos/';
  v_new text := v_base || 'panetone-doce-de-leite-v3.jpg';
begin
  update yasfood.products set image_url = v_new
  where image_url in (v_base || 'panetone-doce-de-leite.jpg', v_base || 'panetone-doce-de-leite-v2.jpg');
  update yasfood.product_media set url = v_new
  where url in (v_base || 'panetone-doce-de-leite.jpg', v_base || 'panetone-doce-de-leite-v2.jpg');
end $$;
