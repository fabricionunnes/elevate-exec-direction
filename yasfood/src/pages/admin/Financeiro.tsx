import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Trash2, ChevronLeft, ChevronRight } from "lucide-react";
import { clsx } from "clsx";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from "recharts";
import { format, parseISO, subMonths, startOfMonth, endOfMonth } from "date-fns";
import { ptBR } from "date-fns/locale";
import { supabase, friendlyError } from "@/lib/supabase";
import { brl, dateBR, todayISO } from "@/lib/format";
import type { Transaction } from "@/lib/types";
import { Button, Card, Input, Select, Modal, Stat, Spinner, Empty, useToast } from "@/components/ui";

const CATS_DESPESA = ["Insumos", "Embalagens", "Gás / energia", "Entrega / combustível", "Marketing", "Equipamentos", "Taxas", "Outros"];
const CATS_RECEITA = ["Vendas", "Encomenda especial", "Outros"];
const TUDO = "tudo"; // valor do seletor pra "Todo o período"
const INICIO = "2026-10"; // primeiro mês de operação da loja: antes disso não aparece no gráfico nem no seletor
/** Últimos 6 meses (do mais antigo pro atual), sem os meses antes da loja abrir. */
const ultimosMeses = () => Array.from({ length: 6 }, (_, k) => subMonths(new Date(), 5 - k)).filter((d) => format(d, "yyyy-MM") >= INICIO);

export default function Financeiro() {
  const toast = useToast();
  const [tx, setTx] = useState<Transaction[] | null>(null);
  const [topProducts, setTopProducts] = useState<{ name: string; qty: number; total: number; cost: number }[]>([]);
  const [monthOrders, setMonthOrders] = useState<{ total: number; payment_status: string; status: string }[]>([]);
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const [novo, setNovo] = useState<Partial<Transaction> | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const tudo = month === TUDO;
    const from = format(subMonths(new Date(), 5), "yyyy-MM-01");
    const monthEnd = tudo ? "" : format(endOfMonth(parseISO(`${month}-01`)), "yyyy-MM-dd");
    let tq = supabase.from("transactions").select("*");
    if (!tudo) tq = tq.gte("occurred_on", from);
    let iq = supabase.from("order_item_costs").select("*").neq("status", "cancelado");
    if (!tudo) iq = iq.gte("scheduled_date", `${month}-01`).lte("scheduled_date", monthEnd);
    let oq = supabase.from("orders").select("total, payment_status, status").neq("status", "cancelado");
    if (!tudo) oq = oq.gte("scheduled_date", `${month}-01`).lte("scheduled_date", monthEnd);
    const [t, i, o] = await Promise.all([tq.order("occurred_on", { ascending: false }), iq, oq]);
    setTx((t.data as Transaction[]) ?? []);
    setMonthOrders((o.data as { total: number; payment_status: string; status: string }[]) ?? []);
    const agg = new Map<string, { name: string; qty: number; total: number; cost: number }>();
    for (const row of ((i.data as { product_name: string; qty: number; line_total: number; total_cost: number }[]) ?? [])) {
      const cur = agg.get(row.product_name) ?? { name: row.product_name, qty: 0, total: 0, cost: 0 };
      cur.qty += row.qty; cur.total += Number(row.line_total); cur.cost += Number(row.total_cost);
      agg.set(row.product_name, cur);
    }
    setTopProducts([...agg.values()].sort((a, b) => b.total - a.total));
  }, [month]);
  useEffect(() => { void load(); }, [load]);

  const tudo = month === TUDO;
  const noPeriodo = tudo ? "no período" : "no mês";
  const monthTx = useMemo(() => (tx ?? []).filter((t) => month === TUDO || t.occurred_on.startsWith(month)), [tx, month]);
  // lista do mês em páginas de 10
  const PER_PAGE = 10;
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [month]);
  const pages = Math.max(1, Math.ceil(monthTx.length / PER_PAGE));
  const curPage = Math.min(page, pages - 1);
  const pageTx = monthTx.slice(curPage * PER_PAGE, curPage * PER_PAGE + PER_PAGE);
  const receitaBruta = monthOrders.reduce((a, o) => a + Number(o.total), 0);                 // todos os pedidos do mês, menos cancelados
  const recebido = monthOrders.filter((o) => o.payment_status === "pago").reduce((a, o) => a + Number(o.total), 0);
  const aReceber = receitaBruta - recebido;
  const despesa = monthTx.filter((t) => t.type === "despesa").reduce((a, t) => a + Number(t.amount), 0);
  const comprasInsumos = monthTx.filter((t) => t.type === "despesa" && t.category === "Insumos").reduce((a, t) => a + Number(t.amount), 0);
  const outrasDespesas = despesa - comprasInsumos;
  const cmv = topProducts.reduce((a, p) => a + p.cost, 0);          // custo das receitas dos bolos vendidos
  const lucroBruto = receitaBruta - cmv;
  const lucro = receitaBruta - cmv - outrasDespesas;                 // insumos já entram pelo custo da receita
  const receita = receitaBruta;

  const chart = useMemo(() => {
    const months = ultimosMeses().map((d) => ({ key: format(d, "yyyy-MM"), label: format(d, "MMM", { locale: ptBR }), receita: 0, despesa: 0 }));
    for (const t of tx ?? []) {
      const m = months.find((x) => t.occurred_on.startsWith(x.key));
      if (m && (t.type === "receita" || t.type === "despesa")) m[t.type] += Number(t.amount);
    }
    return months;
  }, [tx]);

  const byCat = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of monthTx.filter((t) => t.type === "despesa")) m.set(t.category, (m.get(t.category) ?? 0) + Number(t.amount));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [monthTx]);

  const save = async () => {
    if (!novo?.amount) return toast("Informe o valor.", "err");
    const dia = novo.occurred_on ?? todayISO();
    if (!/^20\d\d-\d\d-\d\d$/.test(dia)) return toast("Confira a data: o ano precisa ter 4 dígitos (ex.: 2026).", "err");
    setBusy(true);
    const { error } = await supabase.from("transactions").insert({ type: novo.type ?? "despesa", category: novo.category ?? "Outros", amount: Number(novo.amount), occurred_on: dia, description: novo.description ?? "", payment_method: novo.payment_method ?? null });
    setBusy(false);
    if (error) return toast(friendlyError(error), "err");
    setNovo(null);
    void load();
  };

  const remove = async (t: Transaction) => {
    if (t.order_id) return toast("Receita de pedido: desmarque o pagamento no pedido.", "err");
    if (!confirm("Excluir lançamento?")) return;
    await supabase.from("transactions").delete().eq("id", t.id);
    void load();
  };

  const monthOptions = ultimosMeses().reverse().map((d) => { const l = format(startOfMonth(d), "MMMM yyyy", { locale: ptBR }); return { v: format(d, "yyyy-MM"), l: l.charAt(0).toUpperCase() + l.slice(1) }; });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-black text-choco-900">Financeiro</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={month} onChange={(e) => setMonth(e.target.value)} className="!h-10"><option value={TUDO}>Todo o período</option>{monthOptions.map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}</Select>
          <Button onClick={() => setNovo({ type: "despesa", category: "Insumos", occurred_on: todayISO() })}><Plus size={16} /> Lançar</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="Receita bruta (vendas)" value={brl(receitaBruta)} tone="good" sub={`${monthOrders.length} pedido(s) · ${topProducts.reduce((a, p) => a + p.qty, 0)} item(ns) · sem os cancelados`} />
        <Stat label="Recebido" value={brl(recebido)} tone="good" sub={`${monthOrders.filter((o) => o.payment_status === "pago").length} pedido(s) pagos`} />
        <Stat label="A receber" value={brl(aReceber)} tone={aReceber > 0 ? "accent" : "default"} sub={`${monthOrders.filter((o) => o.payment_status !== "pago").length} pedido(s) sem pagamento`} />
        <Stat label="Custo dos bolos (receitas)" value={brl(cmv)} tone="bad" sub="insumos usados em cada item vendido" />
        <Stat label="Lucro bruto" value={brl(lucroBruto)} tone={lucroBruto >= 0 ? "good" : "bad"} sub={receita ? `receita bruta − custo · margem ${Math.round((lucroBruto / receita) * 100)}%` : ""} />
        <Stat label={tudo ? "Lucro do período" : "Lucro do mês"} value={brl(lucro)} tone={lucro >= 0 ? "good" : "bad"} sub={receita ? `− outras despesas ${brl(outrasDespesas)} · ${Math.round((lucro / receita) * 100)}%` : "receita bruta − custo − outras despesas"} />
        <Stat label="Compras de insumos" value={brl(comprasInsumos)} sub="caixa que saiu (vira estoque)" />
        <Stat label="Outras despesas" value={brl(outrasDespesas)} tone="bad" sub="embalagem, gás, entrega…" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Receitas e despesas por mês" className="lg:col-span-2">
          <div className="h-56">
            <ResponsiveContainer>
              <BarChart data={chart} barGap={4}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f3e7d8" />
                <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `R$${v}`} width={60} />
                <Tooltip formatter={(v: number) => brl(v)} />
                <Legend />
                <Bar dataKey="receita" name="Receita" fill="#b3173c" radius={[6, 6, 0, 0]} />
                <Bar dataKey="despesa" name="Despesas" fill="#d4a97c" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Mais vendidos">
          {topProducts.length === 0 ? <Empty>Sem vendas {noPeriodo}.</Empty> : (
            <ul className="space-y-1 text-sm">{topProducts.map((p) => <li key={p.name} className="flex justify-between gap-2"><span>{p.qty}x {p.name}</span><span className="text-right"><b>{brl(p.total)}</b><span className="block text-xs text-choco-500">custo {brl(p.cost)} · lucro {brl(p.total - p.cost)}</span></span></li>)}</ul>
          )}
          {byCat.length > 0 && (
            <>
              <h4 className="mb-1 mt-4 text-xs font-bold uppercase text-choco-500">Despesas por categoria</h4>
              <ul className="space-y-1 text-sm">{byCat.map(([c, v]) => <li key={c} className="flex justify-between"><span>{c}</span><b>{brl(v)}</b></li>)}</ul>
            </>
          )}
        </Card>
      </div>

      <Card title={tudo ? "Lançamentos de todo o período" : "Lançamentos do mês"}>
        {tx === null ? <Spinner /> : monthTx.length === 0 ? <Empty>Nada lançado {tudo ? "ainda" : "neste mês"}. Receitas entram sozinhas quando você marca o pedido como pago.</Empty> : (
          <ul className="divide-y divide-choco-100 text-sm">
            {pageTx.map((t) => (
              <li key={t.id} className="flex items-center gap-3 py-2">
                <span className="w-20 text-choco-500">{dateBR(t.occurred_on)}</span>
                <span className="flex-1"><b>{t.category}</b>{t.description && <span className="text-choco-600"> · {t.description}</span>}{t.payment_method && <span className="text-xs text-choco-400"> · {t.payment_method}</span>}</span>
                <span className={clsx("font-bold", t.type === "receita" ? "text-emerald-700" : "text-red-700")}>{t.type === "receita" ? "+" : "-"}{brl(t.amount)}</span>
                <button className="p-1 text-choco-300 hover:text-red-600" onClick={() => remove(t)}><Trash2 size={14} /></button>
              </li>
            ))}
          </ul>
        )}
        {monthTx.length > PER_PAGE && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-choco-100 pt-3 text-sm">
            <Button size="sm" variant="outline" disabled={curPage === 0} onClick={() => setPage(curPage - 1)}><ChevronLeft size={16} /> Anterior</Button>
            <span className="text-choco-600">Página <b>{curPage + 1}</b> de {pages}<span className="hidden sm:inline"> · {monthTx.length} lançamentos</span></span>
            <Button size="sm" variant="outline" disabled={curPage >= pages - 1} onClick={() => setPage(curPage + 1)}>Próxima <ChevronRight size={16} /></Button>
          </div>
        )}
      </Card>

      {novo && (
        <Modal open onClose={() => setNovo(null)} title="Novo lançamento">
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <Select label="Tipo" value={novo.type} onChange={(e) => setNovo({ ...novo, type: e.target.value as Transaction["type"], category: e.target.value === "receita" ? "Vendas" : "Insumos" })}><option value="despesa">Despesa</option><option value="receita">Receita</option></Select>
              <Select label="Categoria" value={novo.category} onChange={(e) => setNovo({ ...novo, category: e.target.value })}>{(novo.type === "receita" ? CATS_RECEITA : CATS_DESPESA).map((c) => <option key={c}>{c}</option>)}</Select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input label="Valor (R$)" type="number" step="0.01" value={novo.amount ?? ""} onChange={(e) => setNovo({ ...novo, amount: Number(e.target.value) })} autoFocus />
              <Input label="Data" type="date" min="2020-01-01" max="2099-12-31" value={novo.occurred_on} onChange={(e) => setNovo({ ...novo, occurred_on: e.target.value })} />
            </div>
            <Input label="Descrição" value={novo.description ?? ""} onChange={(e) => setNovo({ ...novo, description: e.target.value })} placeholder="Ex.: 5kg farinha + 30 ovos" />
            <Select label="Forma de pagamento" value={novo.payment_method ?? ""} onChange={(e) => setNovo({ ...novo, payment_method: e.target.value || null })}><option value="">—</option><option value="pix">Pix</option><option value="dinheiro">Dinheiro</option><option value="cartao">Cartão</option></Select>
            <Button className="w-full" loading={busy} onClick={save}>Salvar</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
