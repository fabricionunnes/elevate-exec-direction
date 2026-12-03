-- Rastro do navegador no checkout (cookies do pixel, IP e aparelho), usado no Purchase enviado pelo servidor
alter table public.miniev_inscricoes add column if not exists rastro jsonb;
