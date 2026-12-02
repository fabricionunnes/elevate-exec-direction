-- Custo de IA por modelo certo (Fabrício, 02/12/2026: "pode corrigir o preço do GPT-4o sim").
-- Antes: tudo que não era Haiku/Opus era cobrado como Sonnet, e na OpenAI/Gemini o cache já vem dentro da
-- entrada, então era somado duas vezes. Preços lidos nas páginas oficiais em 02/12/2026.
alter table public.ai_model_prices
  add column if not exists fator_cache_lido numeric not null default 0.10,
  add column if not exists cache_dentro_da_entrada boolean not null default false;

insert into public.ai_model_prices (familia, preco_entrada, preco_saida, fator_cache_lido, cache_dentro_da_entrada, observacao, atualizado_em) values
 ('gpt-4o', 2.50, 10.00, 0.50, true, 'OpenAI, página do modelo em 02/12/2026', now()),
 ('gpt-4o-mini', 0.15, 0.60, 0.50, true, 'OpenAI, página do modelo em 02/12/2026', now()),
 ('gemini-flash', 0.75, 3.75, 0.10, true, 'Gemini 3.8 Flash pago, até 31/12/2026. Em 01/01/2027 vira 1,50 e 7,50. No plano gratuito não há cobrança.', now())
on conflict (familia) do update set preco_entrada = excluded.preco_entrada, preco_saida = excluded.preco_saida,
 fator_cache_lido = excluded.fator_cache_lido, cache_dentro_da_entrada = excluded.cache_dentro_da_entrada,
 observacao = excluded.observacao, atualizado_em = now();

create or replace view public.ai_usage_daily as
with base as (
  select date_trunc('day', l.created_at)::date as dia, l.fn, coalesce(l.model, '?') as modelo,
    l.input_tokens, l.output_tokens, l.cache_read_tokens, l.cache_write_tokens,
    case
      when coalesce(l.model, '') ilike '%haiku%' then 'haiku'
      when coalesce(l.model, '') ilike '%opus%' then 'opus'
      when coalesce(l.model, '') ilike '%gpt-4o-mini%' then 'gpt-4o-mini'
      when coalesce(l.model, '') ilike '%gpt-4o%' then 'gpt-4o'
      when coalesce(l.model, '') ilike '%gemini%' then 'gemini-flash'
      else 'sonnet'
    end as familia
  from public.ai_usage_log l
)
select b.dia, b.fn, b.modelo, count(*) as chamadas,
  sum(b.input_tokens) as entrada, sum(b.output_tokens) as saida,
  sum(b.cache_read_tokens) as cache_lido, sum(b.cache_write_tokens) as cache_escrito,
  round(sum(
      (case when p.cache_dentro_da_entrada then greatest(b.input_tokens - b.cache_read_tokens, 0) else b.input_tokens end)::numeric * p.preco_entrada
      + b.output_tokens::numeric * p.preco_saida
      + b.cache_read_tokens::numeric * p.preco_entrada * p.fator_cache_lido
      + b.cache_write_tokens::numeric * p.preco_entrada * 1.25
    ) / 1000000::numeric, 4) as custo_usd_estimado
from base b join public.ai_model_prices p on p.familia = b.familia
group by b.dia, b.fn, b.modelo;
