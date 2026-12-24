-- Cockpit do Diretor (Fabrício, 24/12/2026), etapa 1: cadastro do produto e modelo de tarefas.
-- Produto interno, R$ 790/mês, oferecido só a quem pede cancelamento por preço.
-- NÃO APLICAR em produção antes do ok do Fabrício.
-- Prazo do contrato e taxa de entrada ainda não foram definidos: não entram aqui.
-- Idempotente: pode rodar de novo sem duplicar.

insert into public.onboarding_services (id, name, slug, description, is_active, list_price, recurrence, tenant_id, sort_order)
values (
  'ce52dd80-ad59-4c48-ba2c-6b8bb933f8a3',
  'Cockpit do Diretor',
  'cockpit-diretor',
  'Painel de acompanhamento comercial no Nexus, preenchido sozinho pelo sistema de vendas do cliente (leitura apenas). Visão do dono e de cada vendedor, metas e avisos automáticos por regra. Sem consultoria, sem reuniões recorrentes e sem IA na entrega. Produto interno: oferecido só a quem pede cancelamento por preço.',
  true,
  790,
  'mensal',
  null,
  0
)
on conflict (id) do nothing;

-- Modelo de tarefas do projeto (tarefas da equipe UNV, não aparecem para o cliente).
-- Ordem: ligar o sistema, conferir 3 dias de números, cadastrar metas, criar acessos, ligar avisos.
insert into public.onboarding_task_templates
  (product_id, title, description, default_days_offset, duration_days, sort_order, responsible_role, priority, phase, phase_order, recurrence, is_internal, checklist)
select v.product_id, v.title, v.description, v.offset_dias, v.duracao, v.ordem, 'consultant', 'high', 'Implantação do Cockpit', 1, null, true, '[]'::jsonb
from (values
  ('cockpit-diretor', 'Ligar o sistema de vendas do cliente',
   'Conectar o Nexus ao sistema de vendas do cliente com acesso só de leitura. Ler apenas valor, data, situação e vendedor de cada venda/orçamento, sem dado do comprador.', 1, null::int, 1),
  ('cockpit-diretor', 'Conferir 3 dias de números contra o sistema do cliente',
   'Durante 3 dias úteis, comparar o que o painel mostra com o relatório do sistema do cliente (vendas, valores e vendedores). Só liberar o painel quando os números baterem.', 2, 3, 2),
  ('cockpit-diretor', 'Cadastrar as metas',
   'Cadastrar a meta do mês da empresa e a meta de cada vendedor, como informadas pelo cliente.', 5, null, 3),
  ('cockpit-diretor', 'Criar os acessos do dono e dos vendedores',
   'Criar o acesso do dono (visão completa) e o acesso individual de cada vendedor (só os próprios números).', 6, null, 4),
  ('cockpit-diretor', 'Ligar os avisos',
   'Ligar os avisos automáticos do painel e confirmar com o dono que estão chegando.', 7, null, 5)
) as v(product_id, title, description, offset_dias, duracao, ordem)
where not exists (
  select 1 from public.onboarding_task_templates t
  where t.product_id = v.product_id and t.title = v.title
);
