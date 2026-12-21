-- Extrato sem conta: opção "transferência entre contas minhas".
-- Marca o lançamento do extrato como transferência e lança o outro lado na
-- conta escolhida (uma vez só). O lado da conta do extrato já está no razão.
create or replace function public.statement_entry_transfer(p_entry_id uuid, p_other_bank_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  e record; v_cents bigint; v_saida boolean; v_origem text; v_outro text; v_tx record; v_quando timestamptz; v_n int;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     and not exists (select 1 from onboarding_staff where user_id = auth.uid() and is_active) then
    raise exception 'Só o time UNV concilia lançamentos';
  end if;
  select * into e from financial_statement_entries where id = p_entry_id for update;
  if e.id is null then raise exception 'Lançamento do extrato não encontrado'; end if;
  if e.status = 'matched' then raise exception 'Lançamento já conciliado: desfaça antes de reclassificar'; end if;
  if e.bank_id is null then raise exception 'Lançamento do extrato sem conta bancária'; end if;
  if p_other_bank_id is null or p_other_bank_id = e.bank_id then raise exception 'Escolha a outra conta da transferência'; end if;
  select name into v_origem from financial_banks where id = e.bank_id;
  select name into v_outro from financial_banks where id = p_other_bank_id;
  if v_outro is null then raise exception 'Conta escolhida não encontrada'; end if;
  v_cents := abs(e.amount_cents); v_saida := e.amount_cents < 0;

  -- lado da conta do extrato: já está no razão, só ganha o nome certo
  select * into v_tx from financial_bank_transactions
   where reference_type = 'statement_entry' and reference_id = e.id order by created_at limit 1;
  if v_tx.id is not null then
    update financial_bank_transactions
       set description = case when v_saida then 'Transferência para ' else 'Transferência de ' end || v_outro
     where id = v_tx.id;
    v_quando := v_tx.created_at;
  else
    v_quando := (e.entry_date::text || 'T15:00:00Z')::timestamptz;
    if not e.ledger_posted then
      insert into financial_bank_transactions (bank_id, type, amount_cents, description, reference_type, reference_id, created_at)
      values (e.bank_id, case when v_saida then 'debit' else 'credit' end, v_cents,
              case when v_saida then 'Transferência para ' else 'Transferência de ' end || v_outro, 'statement_entry', e.id, v_quando);
      perform increment_bank_balance(e.bank_id, case when v_saida then -v_cents else v_cents end);
    end if;
  end if;

  -- lado da outra conta, uma vez só
  select count(*) into v_n from financial_bank_transactions
   where reference_type = 'transfer' and reference_id = e.id and bank_id = p_other_bank_id;
  if v_n = 0 then
    insert into financial_bank_transactions (bank_id, type, amount_cents, description, reference_type, reference_id, created_at)
    values (p_other_bank_id, case when v_saida then 'credit' else 'debit' end, v_cents,
            case when v_saida then 'Transferência de ' else 'Transferência para ' end || v_origem, 'transfer', e.id, v_quando);
    perform increment_bank_balance(p_other_bank_id, case when v_saida then v_cents else -v_cents end);
  end if;

  update financial_statement_entries
     set status = 'matched', match_kind = 'transfer', match_id = null, match_confidence = 'manual',
         match_reason = 'transferência entre contas: ' || case when v_saida then v_origem || ' → ' || v_outro else v_outro || ' → ' || v_origem end,
         auto_settled = false, ledger_posted = true, reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now()
   where id = e.id;
  return jsonb_build_object('ok', true, 'outra_conta', v_outro, 'valor_cents', v_cents);
end $function$;

revoke all on function public.statement_entry_transfer(uuid, uuid) from public, anon;
grant execute on function public.statement_entry_transfer(uuid, uuid) to authenticated, service_role;

-- Desfazer a conciliação de uma transferência também tira o lado da outra conta.
CREATE OR REPLACE FUNCTION public.resolve_statement_entry(p_entry_id uuid, p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  e record; v_abs numeric; v_cents bigint; v_type text; v_ref_type text; v_ref_id uuid;
  v_kind text; v_id uuid; v_desc text; v_posted boolean := false; v_exists int; v_t record;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     and not exists (select 1 from onboarding_staff where user_id = auth.uid() and is_active) then
    raise exception 'Só o time UNV concilia lançamentos';
  end if;
  select * into e from financial_statement_entries where id = p_entry_id for update;
  if e.id is null then raise exception 'Lancamento do extrato nao encontrado'; end if;
  if e.status = 'matched' and p_action not in ('ignore','unlink') then raise exception 'Lancamento ja conciliado — desfaca antes de reclassificar'; end if;
  v_cents := abs(e.amount_cents); v_abs := round(v_cents / 100.0, 2);
  v_type := case when e.amount_cents >= 0 then 'credit' else 'debit' end;
  v_desc := coalesce(nullif(trim(p_payload->>'description'),''), e.description, 'Lancamento Asaas');

  if p_action = 'unlink' then
    if e.status <> 'matched' then raise exception 'Lancamento nao esta conciliado'; end if;
    if e.match_kind = 'receivable' then
      update financial_receivables set status='pending', paid_date=null, paid_amount=null, updated_at=now() where id=e.match_id;
    elsif e.match_kind = 'payable' then
      update financial_payables set status='pending', paid_date=null, paid_amount=null, updated_at=now() where id=e.match_id;
    elsif e.match_kind = 'invoice' then
      update company_invoices set status = case when due_date < current_date then 'overdue' else 'pending' end,
        paid_at=null, paid_amount_cents=null, updated_at=now() where id=e.match_id;
    elsif e.match_kind = 'transfer' then
      -- transferência entre contas: tira o lado da outra conta e devolve o saldo dela
      for v_t in select id, bank_id, type, amount_cents from financial_bank_transactions
                  where reference_type = 'transfer' and reference_id = e.id loop
        perform increment_bank_balance(v_t.bank_id, case when v_t.type = 'credit' then -v_t.amount_cents else v_t.amount_cents end);
        delete from financial_bank_transactions where id = v_t.id;
      end loop;
      update financial_bank_transactions
         set description = case when v_type='credit' then 'Recebimento Asaas sem título — ' else 'Pagamento Asaas sem título — ' end || coalesce(e.description,'')
       where reference_type = 'statement_entry' and reference_id = e.id;
    end if;
    -- o dinheiro continua no saldo: só volta a ser "sem título" (um lançamento, o de mesmo valor)
    update financial_bank_transactions set reference_type='statement_entry', reference_id=e.id,
      description = case when v_type='credit' then 'Recebimento Asaas sem título — ' else 'Pagamento Asaas sem título — ' end || coalesce(e.description,'')
    where id = (select id from financial_bank_transactions
                 where reference_type = e.match_kind and reference_id = e.match_id and amount_cents = v_cents and type = v_type
                 order by created_at desc limit 1);
    update financial_statement_entries set status='review', match_kind=null, match_id=null, match_confidence=null,
      match_reason='conciliação desfeita manualmente', auto_settled=false, reviewed_by=auth.uid(), reviewed_at=now(), updated_at=now()
    where id=e.id;
    return jsonb_build_object('ok', true, 'action', 'unlink');
  end if;

  if p_action = 'ignore' then
    update financial_statement_entries set status='ignored', match_kind=null, match_id=null, match_confidence='manual',
      match_reason='ignorado manualmente', reviewed_by=auth.uid(), reviewed_at=now(), updated_at=now() where id=e.id;
    return jsonb_build_object('ok', true, 'action', 'ignore');
  end if;

  if p_action = 'fee' then
    insert into financial_payables (supplier_name, description, amount, due_date, status, paid_date, paid_amount, category_id, notes)
    values ('Asaas', v_desc, v_abs, e.entry_date, 'paid', e.entry_date, v_abs, nullif(p_payload->>'category_id','')::uuid, 'Conciliacao Asaas — taxa')
    returning id into v_id;
    v_kind := 'fee'; v_ref_type := 'payable'; v_ref_id := v_id; v_type := 'debit';
  elsif p_action = 'transfer' then
    v_kind := 'transfer'; v_ref_type := 'statement_entry'; v_ref_id := e.id;
  elsif p_action = 'create_receivable' then
    insert into financial_receivables (company_id, custom_receiver_name, category_id, cost_center_id, description, amount, due_date, status, paid_date, paid_amount, fee_amount, asaas_payment_id, notes)
    values (nullif(p_payload->>'company_id','')::uuid,
            case when nullif(p_payload->>'company_id','') is null then nullif(trim(p_payload->>'party'),'') else null end,
            nullif(p_payload->>'category_id','')::uuid, nullif(p_payload->>'cost_center_id','')::uuid,
            v_desc, coalesce(nullif(p_payload->>'gross','')::numeric, v_abs), e.entry_date, 'paid', e.entry_date, v_abs,
            greatest(coalesce(nullif(p_payload->>'gross','')::numeric, v_abs) - v_abs, 0), e.provider_payment_id, 'Conciliacao Asaas')
    returning id into v_id;
    v_kind := 'receivable'; v_ref_type := 'receivable'; v_ref_id := v_id; v_type := 'credit';
  elsif p_action = 'create_payable' then
    insert into financial_payables (supplier_name, description, amount, due_date, status, paid_date, paid_amount, category_id, notes)
    values (coalesce(nullif(trim(p_payload->>'supplier_name'),''),'Asaas'), v_desc, v_abs, e.entry_date, 'paid', e.entry_date, v_abs, nullif(p_payload->>'category_id','')::uuid, 'Conciliacao Asaas')
    returning id into v_id;
    v_kind := 'payable'; v_ref_type := 'payable'; v_ref_id := v_id; v_type := 'debit';
  elsif p_action = 'link' then
    v_kind := p_payload->>'kind'; v_id := (p_payload->>'id')::uuid;
    if v_kind = 'receivable' then
      update financial_receivables set status='paid', paid_date=e.entry_date, paid_amount=v_abs, asaas_payment_id=coalesce(asaas_payment_id, e.provider_payment_id), updated_at=now() where id=v_id;
    elsif v_kind = 'payable' then
      update financial_payables set status='paid', paid_date=e.entry_date, paid_amount=v_abs, updated_at=now() where id=v_id;
    elsif v_kind = 'invoice' then
      update company_invoices set status='paid', paid_at=(e.entry_date::text||'T12:00:00Z')::timestamptz, paid_amount_cents=v_cents, updated_at=now() where id=v_id;
    else raise exception 'kind invalido'; end if;
    v_ref_type := v_kind; v_ref_id := v_id;
  else
    raise exception 'acao invalida: %', p_action;
  end if;

  -- razao interno: so uma vez por lancamento do extrato, e nunca em duplicidade com o titulo
  if not e.ledger_posted then
    select count(*) into v_exists from financial_bank_transactions
      where reference_type = v_ref_type and reference_id = v_ref_id and type = v_type and v_ref_type <> 'statement_entry';
    if v_exists = 0 then
      insert into financial_bank_transactions (bank_id, type, amount_cents, description, reference_type, reference_id)
      values (e.bank_id, v_type, v_cents, v_desc, v_ref_type, v_ref_id);
      perform increment_bank_balance(e.bank_id, case when v_type='credit' then v_cents else -v_cents end);
    end if;
    v_posted := true;
  elsif v_ref_type <> 'statement_entry' then
    update financial_bank_transactions set reference_type = v_ref_type, reference_id = v_ref_id, description = v_desc
    where reference_type = 'statement_entry' and reference_id = e.id and type = v_type;
  end if;

  update financial_statement_entries set status='matched', match_kind=v_kind, match_id=v_id, match_confidence='manual',
    match_reason='resolvido manualmente ('||p_action||')', auto_settled=false, ledger_posted=true,
    reviewed_by=auth.uid(), reviewed_at=now(), updated_at=now() where id=e.id;
  return jsonb_build_object('ok', true, 'action', p_action, 'kind', v_kind, 'id', v_id, 'ledger_posted', v_posted);
end $function$;
