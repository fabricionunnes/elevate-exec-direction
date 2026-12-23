-- PDF de vendas: cobrança quando o arquivo não chega até o horário combinado (23/12/2026).
alter table public.pdf_vendas_configs
  add column if not exists cobrar_as text,                                   -- HH:MM (Brasília); vazio = não cobra
  add column if not exists cobrar_instancia text not null default 'marceloalmeida',
  add column if not exists cobrado_em date;                                  -- último dia em que a cobrança saiu
