-- whatsapp_instances: a política de tenant liberava TUDO (ler, alterar, excluir, com a chave)
-- pra qualquer login sem tenant, inclusive cliente do portal. Agora:
--   tenant: só as instâncias do próprio tenant;
--   equipe da casa: lê as instâncias da casa; alterar segue com master e admin;
--   cliente: só as do próprio projeto (política que já existia).
drop policy if exists "Tenant staff manage own whatsapp" on public.whatsapp_instances;
create policy "Tenant staff manage own whatsapp" on public.whatsapp_instances
  for all to authenticated
  using (tenant_id is not null and tenant_id = (select public.current_user_tenant_id()))
  with check (tenant_id is not null and tenant_id = (select public.current_user_tenant_id()));

drop policy if exists "Equipe da casa le instancias" on public.whatsapp_instances;
create policy "Equipe da casa le instancias" on public.whatsapp_instances
  for select to authenticated
  using (tenant_id is null and (select public.get_current_staff_id()) is not null);

-- whatsapp_instances: a chave do servidor de WhatsApp (api_key) deixa de ser legível pelo navegador.
-- É a mesma chave para todas as instâncias; com ela dá para ler e enviar por qualquer número.
-- Só o servidor (service_role) lê. Gravar a chave pela tela continua permitido a quem a política deixa.
-- ATENÇÃO: coluna nova nesta tabela precisa de "grant select (coluna)" para aparecer nas telas.
revoke select on public.whatsapp_instances from anon, authenticated;
grant select (
  id, instance_name, display_name, phone_number, status, qr_code, is_default, created_by,
  created_at, updated_at, sector_id, project_id, api_url, tenant_id, provider_type,
  show_in_inbox, failover_instance_id, is_personal, monitorar_conexao
) on public.whatsapp_instances to anon, authenticated;
comment on column public.whatsapp_instances.api_key is
  'Chave do servidor de WhatsApp. Sem leitura para anon/authenticated: só service_role. Coluna nova na tabela precisa de grant select (coluna).';
