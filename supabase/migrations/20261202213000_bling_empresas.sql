-- Bling para várias empresas (a Simas continua na bling-sync própria, sem mudança).
-- Colunas novas e opcionais: a linha da Simas fica com tudo nulo.
alter table public.bling_oauth
  add column if not exists client_id text,
  add column if not exists vault_secret text,
  add column if not exists oauth_state text,
  add column if not exists state_expires_at timestamptz,
  add column if not exists config jsonb not null default '{}'::jsonb,
  add column if not exists ultima_execucao timestamptz,
  add column if not exists ultimo_resultado jsonb;

-- Lê do Vault só o segredo do app Bling da empresa pedida.
create or replace function public.bling_credencial(p_company uuid)
returns text language sql stable security definer set search_path = '' as $$
  select s.decrypted_secret
  from public.bling_oauth b
  join vault.decrypted_secrets s on s.name = b.vault_secret
  where b.company_id = p_company and b.vault_secret like 'BLING\_%'
  limit 1
$$;
revoke all on function public.bling_credencial(uuid) from public, anon, authenticated;
grant execute on function public.bling_credencial(uuid) to service_role;

-- A linha de cada empresa (client_id, segredo no Vault e config) é cadastrada no banco, fora do repositório.

-- 7h20, 12h20 e 18h20 de Brasília
select cron.schedule(n, h, $c$select net.http_post(url:='https://xrncvhzxjmddqluxoosu.supabase.co/functions/v1/bling-sync-empresas',headers:='{"Content-Type":"application/json"}'::jsonb,body:='{}'::jsonb,timeout_milliseconds:=150000);$c$)
from (values ('bling-sync-empresas','20 10,15,21 * * *')) x(n,h);

notify pgrst, 'reload schema';
