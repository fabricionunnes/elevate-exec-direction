-- Lançamento com o ano digitado errado (122026-12-28) derrubava a tela Financeiro em "Todo o período".
-- Corrige pra 2026 mantendo dia e mês, e passa a recusar datas fora de 2020–2100.
update yasfood.transactions
   set occurred_on = make_date(2026, extract(month from occurred_on)::int, extract(day from occurred_on)::int)
 where occurred_on > date '2100-12-31';
update yasfood.transactions
   set occurred_on = make_date(2026, extract(month from occurred_on)::int, extract(day from occurred_on)::int)
 where occurred_on < date '2020-01-01';
alter table yasfood.transactions drop constraint if exists transactions_occurred_on_faixa;
alter table yasfood.transactions add constraint transactions_occurred_on_faixa
  check (occurred_on between date '2020-01-01' and date '2100-12-31');
