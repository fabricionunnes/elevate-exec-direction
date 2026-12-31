-- Negativação: aviso também por e-mail e registro de todo envio (31/12/2026).
-- Fabrício: "quero que avise por email tbm", pela caixa dele conectada no Nexus (o endereço fica só no banco,
-- em aviso_email_remetente), e o botão Avisar também para quem ainda está no prazo de negativação.
-- Uma linha por tentativa de envio: tipo "vai" (vai ser negativado) ou "foi" (foi negativado), canal WhatsApp
-- ou e-mail. Só a função asaas-negativacoes lê e grava.
alter table public.asaas_negativacao_config
  add column if not exists aviso_email_ativo boolean not null default true,
  add column if not exists aviso_email_remetente text;

create table if not exists public.asaas_negativacao_envios (
  id uuid primary key default gen_random_uuid(),
  dunning_id text not null,
  tipo text not null check (tipo in ('vai', 'foi')),
  canal text not null check (canal in ('whatsapp', 'email')),
  destino text,
  status text not null check (status in ('enviado', 'falhou', 'sem_destino')),
  motivo text,
  mensagem text,
  origem text,
  criado_em timestamptz not null default now()
);
create index if not exists asaas_negativacao_envios_dunning_idx on public.asaas_negativacao_envios (dunning_id, tipo, canal);
alter table public.asaas_negativacao_envios enable row level security;
revoke all on public.asaas_negativacao_envios from anon, authenticated;
grant all on public.asaas_negativacao_envios to service_role;

-- os avisos mandados antes desta tabela existir entram no registro
insert into public.asaas_negativacao_envios (dunning_id, tipo, canal, destino, status, motivo, mensagem, origem, criado_em)
select a.dunning_id, 'foi', 'whatsapp', a.telefone, a.status, a.motivo, a.mensagem, a.origem, coalesce(a.enviado_em, a.atualizado_em)
from public.asaas_negativacao_avisos a
where a.status in ('enviado', 'falhou')
  and not exists (select 1 from public.asaas_negativacao_envios e where e.dunning_id = a.dunning_id and e.tipo = 'foi' and e.canal = 'whatsapp');
