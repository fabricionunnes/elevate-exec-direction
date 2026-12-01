-- 30/11/2026: "UNV Sales Acceleration" caía em receita_crm porque a regra do CRM procura "unv sales".
-- Sales Acceleration e diretor comercial são consultoria: a regra vem antes da do CRM.
create or replace function public.planejamento_fonte_receita(p_descricao text, p_produto text, p_centro text default null::text)
 returns text
 language sql
 immutable
as $function$
  select case
    when p_centro = 'UNV Ads' then 'receita_ads'
    when p_centro = 'UNV Social' then 'receita_social'
    when p_descricao ~* 'mastermind' then 'receita_mastermind'
    when p_descricao ~* 'mans(ã|a)o|imers(ã|a)o|mesa empreendedora|palestra|evento|ingresso' then 'receita_eventos'
    when p_descricao ~* 'unv social|social media' then 'receita_social'
    when p_descricao ~* 'unv ads|tr(á|a)fego' then 'receita_ads'
    when p_descricao ~* 'sales acceleration|diretor comercial|dire(ç|c)(ã|a)o comercial' then 'receita_consultoria'
    when p_descricao ~* 'unv sales|crm|inst(â|a)ncia|cr(é|e)dito|m(ó|o)dulo' then 'receita_crm'
    when p_descricao ~* 'treinamento|in company|curso' then 'receita_treinamento'
    when p_produto = 'UNV Ads' then 'receita_ads'
    when p_produto = 'UNV Social' then 'receita_social'
    when p_produto in ('CRM', 'UNV Control', 'UNV Board', 'Time de IA',
                       'UNV AI Advisor', 'UNV AI Sales System') then 'receita_crm'
    else 'receita_consultoria'
  end
$function$;
