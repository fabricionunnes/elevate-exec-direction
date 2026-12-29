-- "No mercado": a Yasmim marca cada insumo em falta enquanto compra; sincroniza em tempo real entre os celulares.
-- O tick dos insumos automáticos fica em market_checks (os itens manuais já usam shopping_items.done).
create table if not exists yasfood.market_checks (
  ingredient_id uuid primary key references yasfood.ingredients(id) on delete cascade,
  checked_at timestamptz not null default now()
);
alter table yasfood.market_checks enable row level security;
drop policy if exists market_checks_admin_all on yasfood.market_checks;
create policy market_checks_admin_all on yasfood.market_checks for all using (yasfood.is_admin()) with check (yasfood.is_admin());
grant select, insert, update, delete on yasfood.market_checks to authenticated;

-- quando a compra é lançada no estoque (entrada), o tick daquele insumo sai sozinho
create or replace function yasfood.market_check_limpa() returns trigger language plpgsql security definer set search_path = yasfood, public as $$
begin
  if new.type = 'entrada' then delete from yasfood.market_checks where ingredient_id = new.ingredient_id; end if;
  return new;
end $$;
drop trigger if exists stock_movements_market_check on yasfood.stock_movements;
create trigger stock_movements_market_check after insert on yasfood.stock_movements
  for each row execute function yasfood.market_check_limpa();

-- tempo real: ticks, itens manuais e mudanças de estoque
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['market_checks', 'shopping_items', 'ingredients', 'stock_movements'] loop
      begin
        execute format('alter publication supabase_realtime add table yasfood.%I', t);
      exception when duplicate_object then null; end;
    end loop;
  end if;
end $$;
