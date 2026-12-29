-- Capa dos Reels (Fabrício, 29/12/2026: "postar com a capa").
-- cover_url: link público (https) de uma imagem JPEG. Quando preenchido, o Reel é criado com essa capa
-- (parâmetro cover_url da API do Instagram). Vazio, nada muda: a capa continua sendo o primeiro quadro.
alter table public.social_content_cards add column if not exists cover_url text;
