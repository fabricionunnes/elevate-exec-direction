-- Clientes com mais de um serviço: regra ajustada em 28/12/2026.
-- 1. Serviço só conta com projeto em andamento. Cobrança de projeto encerrado não conta mais.
-- 2. CRM e IA só conta quando o CRM é pago: mensalidade do CRM cobrada (recorrência ativa ou fatura
--    recente com valor). CRM de cortesia não conta, mesmo que o cliente pague instância de WhatsApp
--    ou recarga de créditos.

create or replace function public.cobranca_assinatura_crm(p_desc text)
returns boolean
language sql
immutable
set search_path to 'public'
as $$
  select p_desc is not null
     and p_desc ~* '(unv sales(?!\s+acceleration)|\mcrm\M)'
     and p_desc ~* 'mensalidade|assinatura|plano'
     and p_desc !~* 'inst(â|a)ncia|recarga|cr(é|e)dito|renova(ç|c)(ã|a)o|whatsapp'
$$;

create or replace function public.clientes_servicos_interno()
returns table(company_id uuid, empresa text, servicos text[], projeto_id uuid)
language sql
stable security definer
set search_path to 'public'
as $$
  with h as (select (now() at time zone 'America/Sao_Paulo')::date d),
  emp as (
    select c.id, c.name
      from onboarding_companies c
     where c.status = 'active'
       and not coalesce(c.is_simulator, false)
       and not coalesce(c.oculta, false)
       and c.tenant_id is null
  ),
  linhas as (
    -- projeto em andamento; produto "A + B" conta como dois serviços
    select e.id, servico_linha_produto(parte) linha
      from emp e
      join onboarding_projects p on p.onboarding_company_id = e.id
       and p.status in ('active', 'cancellation_signaled', 'notice_period')
      cross join lateral regexp_split_to_table(coalesce(p.product_name, ''), '\s*\+\s*') parte
    union
    -- CRM pago: mensalidade do CRM em recorrência ativa
    select e.id, 'CRM e IA'
      from emp e
      join company_recurring_charges r on r.company_id = e.id and r.is_active
     where cobranca_assinatura_crm(r.description) and coalesce(r.amount_cents, 0) > 0
    union
    -- CRM pago: mensalidade do CRM em fatura recente
    select e.id, 'CRM e IA'
      from emp e
      join company_invoices i on i.company_id = e.id
      cross join h
     where i.status in ('paid', 'pending', 'overdue')
       and i.due_date between h.d - 45 and h.d + 45
       and cobranca_assinatura_crm(i.description) and coalesce(i.amount_cents, 0) > 0
  )
  select e.id, e.name,
         array_agg(distinct l.linha order by l.linha),
         (select p.id from onboarding_projects p
           where p.onboarding_company_id = e.id
             and p.status in ('active', 'cancellation_signaled', 'notice_period')
           order by p.created_at limit 1)
    from emp e
    join linhas l on l.id = e.id and l.linha is not null
   group by e.id, e.name
$$;
