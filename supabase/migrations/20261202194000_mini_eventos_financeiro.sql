-- Venda do mini-evento entra no Contas a Receber já baixada (02/12/2026).
-- Pix cai no Asaas da UNV pelo valor cheio (a taxa é lançada à parte pela conciliação do extrato);
-- cartão cai no Mercado Pago Yas pelo líquido. Nunca credita duas vezes o que o extrato já lançou.
alter table public.miniev_inscricoes
  add column if not exists pago_via text,
  add column if not exists pago_ref text,
  add column if not exists taxa_cents integer not null default 0,
  add column if not exists receivable_id uuid;

create or replace function public.miniev_lancar_financeiro(p_inscricao uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  i miniev_inscricoes%rowtype; e financial_statement_entries%rowtype; v_rec uuid; v_bank uuid; v_bruto bigint; v_liq bigint; v_taxa bigint; v_dia date; v_desc text; v_turma text;
  v_pix boolean; v_creditou boolean := false; v_tx int := 0;
begin
  select * into i from miniev_inscricoes where id = p_inscricao for update;
  if i.id is null or i.status <> 'pago' then return jsonb_build_object('ok', false, 'motivo', 'inscrição não paga'); end if;
  if i.receivable_id is not null then return jsonb_build_object('ok', true, 'ja', true, 'id', i.receivable_id); end if;
  if i.pago_ref is null or i.pago_via not in ('asaas', 'mercadopago_yas') then return jsonb_build_object('ok', false, 'motivo', 'sem forma de pagamento'); end if;

  v_pix := i.pago_via = 'asaas';
  v_bank := case when v_pix then '6e9a3135-5826-4633-adf1-a63ef5b70e96'::uuid else 'a4536364-73ff-4fa2-adea-7bdcbf5b61a2'::uuid end;
  v_bruto := i.valor_cents;
  v_taxa := case when v_pix then 0 else coalesce(i.taxa_cents, 0) end;
  v_liq := v_bruto - v_taxa;
  v_dia := (i.pago_em at time zone 'America/Sao_Paulo')::date;
  select to_char(data_evento, 'DD/MM') into v_turma from miniev_turmas where id = i.turma_id;
  v_desc := 'Ingresso mini-evento ' || coalesce(v_turma, '') || ' · ' || i.nome
    || case when coalesce(i.pessoas, 1) > 1 then ' (' || i.pessoas || ' pessoas)' else '' end;

  if v_pix then
    select * into e from financial_statement_entries
      where provider = 'asaas' and provider_payment_id = i.pago_ref and entry_type = 'PAYMENT_RECEIVED' limit 1 for update;
    if e.id is not null and e.status = 'matched' and e.match_kind is distinct from 'receivable' then
      return jsonb_build_object('ok', false, 'motivo', 'extrato já conciliado com outro título');
    end if;
    if e.id is not null and e.status = 'matched' then v_rec := e.match_id; end if;
  end if;
  -- alguém já criou o recebível à mão pela Conciliação: só vincula
  if v_rec is null then select id into v_rec from financial_receivables where asaas_payment_id = case when v_pix then i.pago_ref else 'mp:' || i.pago_ref end limit 1; end if;

  if v_rec is null then
    insert into financial_receivables (description, amount, due_date, status, paid_date, paid_amount, fee_amount, discount_amount, interest_amount,
      late_fee_amount, payment_method, category_id, custom_receiver_name, asaas_payment_id, is_recurring, notes)
    values (v_desc, v_bruto / 100.0, v_dia, 'paid', v_dia, v_liq / 100.0, v_taxa / 100.0, 0, 0, 0,
      case when v_pix then 'pix' else 'credit_card' end, 'c0a1e5e0-0000-4000-8000-00000000e7e7', i.nome,
      case when v_pix then i.pago_ref else 'mp:' || i.pago_ref end, false,
      'Venda do mini-evento pelo site · ' || case when v_pix then 'Pix (Asaas)' else 'cartão (Mercado Pago Yas)' end || ' · inscrição ' || i.id)
    returning id into v_rec;

    if e.id is not null and e.ledger_posted then
      -- o dinheiro já entrou no saldo pelo extrato: o lançamento só ganha o título
      update financial_bank_transactions set reference_type = 'receivable', reference_id = v_rec, description = 'Recebimento: ' || v_desc
        where reference_type = 'statement_entry' and reference_id = e.id and type = 'credit';
      get diagnostics v_tx = row_count;
    else
      insert into financial_bank_transactions (bank_id, type, amount_cents, fee_cents, discount_cents, interest_cents, description, reference_type, reference_id)
        values (v_bank, 'credit', v_liq, v_taxa, 0, 0, 'Recebimento: ' || v_desc, 'receivable', v_rec);
      perform increment_bank_balance(v_bank, v_liq);
      v_creditou := true;
    end if;
    if e.id is not null then
      update financial_statement_entries set status = 'matched', match_kind = 'receivable', match_id = v_rec, match_confidence = 'exact',
        match_reason = 'venda do mini-evento', ledger_posted = true, updated_at = now() where id = e.id;
    end if;
  end if;

  update miniev_inscricoes set receivable_id = v_rec where id = i.id;
  update crm_lead_payments set receivable_id = v_rec where provider_ref = i.pago_ref and provider = i.pago_via and receivable_id is null;
  return jsonb_build_object('ok', true, 'id', v_rec, 'creditou_saldo', v_creditou, 'reapontados', v_tx);
end $$;
revoke all on function public.miniev_lancar_financeiro(uuid) from public, anon, authenticated;
grant execute on function public.miniev_lancar_financeiro(uuid) to service_role;
