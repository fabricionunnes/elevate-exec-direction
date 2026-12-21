-- Salpicão Completo passa de R$ 70 para R$ 85 (pedido do Fabrício em 21/12).
-- Uma vez só; só mexe se ainda estiver no preço antigo (não sobrescreve ajuste feito no painel).
do $$
begin
  if exists (select 1 from yasfood.seeds_aplicadas where key = 'salpicao_85_v1') then return; end if;
  update yasfood.products set price = 85 where name ilike 'salpic%' and price = 70;
  insert into yasfood.seeds_aplicadas (key) values ('salpicao_85_v1');
end $$;
