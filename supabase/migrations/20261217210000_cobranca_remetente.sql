-- Quem assina a primeira cobrança de um cliente novo (Fabrício, 17/12/2026). Trocar o valor muda a apresentação sem publicar a função.
insert into whatsapp_default_config (setting_key, setting_value)
select 'cobranca_remetente', 'a Fernanda, do financeiro da UNV, a Universidade Nacional de Vendas'
where not exists (select 1 from whatsapp_default_config where setting_key='cobranca_remetente');
