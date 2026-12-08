-- 08/12/2026: lista do Atendimento ordena por última mensagem; sem este índice o banco montava as ~19 mil
-- conversas com todos os joins e só depois ordenava (≈430 ms por página). Só cria índice, não muda dado.
create index concurrently if not exists idx_crm_wa_conv_lista
  on public.crm_whatsapp_conversations (last_message_at desc nulls last, id)
  where pessoal = false;
