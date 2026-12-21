-- Salpicão Completo passa para R$ 85 (pedido do Fabrício em 21/12; no site estava R$ 80, ajustado no painel antes).
-- Uma vez só (v2: a primeira versão desta migration só trocava se ainda estivesse em R$ 70 e não mexeu).
do $$
begin
  if exists (select 1 from yasfood.seeds_aplicadas where key = 'salpicao_85_v2') then return; end if;
  update yasfood.products set price = 85 where name ilike 'salpic%' and price <> 85;
  insert into yasfood.seeds_aplicadas (key) values ('salpicao_85_v2');
end $$;
