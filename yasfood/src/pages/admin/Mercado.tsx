import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Plus, ShoppingBasket, RotateCcw, Wifi } from "lucide-react";
import { clsx } from "clsx";
import { supabase, friendlyError } from "@/lib/supabase";
import type { IngredientNeed, ShoppingItem } from "@/lib/types";
import { emFalta, fmtQty, suggestion } from "@/pages/admin/Compras";
import { Button, Card, Input, Spinner, Empty, useToast } from "@/components/ui";

type Item = { key: string; nome: string; qtd: string; obs: string; feito: boolean; tipo: "insumo" | "manual"; id: string };

/** Tela pra usar no mercado: lista do que falta, com tick que sincroniza na hora entre os celulares. */
export default function Mercado() {
  const toast = useToast();
  const [needs, setNeeds] = useState<IngredientNeed[] | null>(null);
  const [manuais, setManuais] = useState<ShoppingItem[]>([]);
  const [checks, setChecks] = useState<Set<string>>(new Set());
  const [ao, setAo] = useState(false); // canal de tempo real conectado
  const [nome, setNome] = useState("");

  const load = useCallback(async () => {
    const [n, m, c] = await Promise.all([
      supabase.from("ingredient_needs").select("*").order("name"),
      supabase.from("shopping_items").select("*").order("created_at"),
      supabase.from("market_checks").select("ingredient_id"),
    ]);
    setNeeds((n.data as IngredientNeed[]) ?? []);
    setManuais((m.data as ShoppingItem[]) ?? []);
    setChecks(new Set(((c.data as { ingredient_id: string }[]) ?? []).map((x) => x.ingredient_id)));
  }, []);

  useEffect(() => {
    void load();
    const ch = supabase.channel("mercado-admin");
    for (const table of ["market_checks", "shopping_items", "ingredients", "stock_movements"]) ch.on("postgres_changes", { event: "*", schema: "yasfood", table }, () => void load());
    ch.subscribe((st) => setAo(st === "SUBSCRIBED"));
    const volta = () => { if (document.visibilityState === "visible") void load(); }; // celular voltando da tela bloqueada
    document.addEventListener("visibilitychange", volta);
    return () => { void supabase.removeChannel(ch); document.removeEventListener("visibilitychange", volta); };
  }, [load]);

  const itens = useMemo<Item[]>(() => {
    const auto = emFalta(needs ?? [])
      .map((n) => ({ key: `i:${n.ingredient_id}`, id: n.ingredient_id, tipo: "insumo" as const, nome: n.name, qtd: suggestion(n), obs: [n.supplier, `tem ${fmtQty(Number(n.qty_on_hand), n.unit)}`].filter(Boolean).join(" · "), feito: checks.has(n.ingredient_id) }))
      .sort((a, b) => a.obs.localeCompare(b.obs) || a.nome.localeCompare(b.nome));
    const man = manuais.map((m) => ({ key: `m:${m.id}`, id: m.id, tipo: "manual" as const, nome: m.name, qtd: m.qty_text, obs: m.note, feito: m.done }));
    const todos = [...auto, ...man];
    return [...todos.filter((i) => !i.feito), ...todos.filter((i) => i.feito)];
  }, [needs, manuais, checks]);

  const feitos = itens.filter((i) => i.feito).length;

  const toggle = async (it: Item) => {
    // otimista: marca na hora e o banco confirma (os outros celulares recebem pelo tempo real)
    if (it.tipo === "insumo") {
      setChecks((s) => { const n = new Set(s); if (it.feito) n.delete(it.id); else n.add(it.id); return n; });
      const { error } = it.feito
        ? await supabase.from("market_checks").delete().eq("ingredient_id", it.id)
        : await supabase.from("market_checks").upsert({ ingredient_id: it.id });
      if (error) { toast(friendlyError(error), "err"); void load(); }
    } else {
      setManuais((l) => l.map((m) => (m.id === it.id ? { ...m, done: !it.feito } : m)));
      const { error } = await supabase.from("shopping_items").update({ done: !it.feito }).eq("id", it.id);
      if (error) { toast(friendlyError(error), "err"); void load(); }
    }
  };

  const add = async () => {
    if (!nome.trim()) return;
    const { error } = await supabase.from("shopping_items").insert({ name: nome.trim() });
    if (error) return toast(friendlyError(error), "err");
    setNome(""); void load();
  };

  const terminar = async () => {
    if (!confirm("Terminou as compras? Os ticks são apagados e os itens manuais marcados saem da lista. Os insumos só saem quando você lançar a compra no Estoque.")) return;
    await Promise.all([
      supabase.from("market_checks").delete().not("ingredient_id", "is", null),
      supabase.from("shopping_items").delete().eq("done", true),
    ]);
    void load();
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-2xl font-black text-choco-900"><ShoppingBasket size={24} /> No mercado</h1>
        <span className={clsx("flex items-center gap-1 text-xs", ao ? "text-emerald-700" : "text-choco-400")}><Wifi size={14} /> {ao ? "ao vivo" : "conectando…"}</span>
      </div>

      {needs === null ? <Spinner /> : itens.length === 0 ? (
        <Card><Empty>Nada em falta. Estoque em dia pros próximos pedidos.</Empty></Card>
      ) : (
        <>
          <div>
            <div className="mb-1 flex justify-between text-sm text-choco-600"><span><b className="text-choco-900">{feitos}</b> de {itens.length} no carrinho</span>{feitos === itens.length && <span className="font-bold text-emerald-700">Tudo comprado!</span>}</div>
            <div className="h-2 overflow-hidden rounded-full bg-choco-100"><div className="h-full rounded-full bg-emerald-600 transition-all" style={{ width: `${(feitos / itens.length) * 100}%` }} /></div>
          </div>
          <ul className="space-y-2">
            {itens.map((it) => (
              <li key={it.key}>
                <button onClick={() => toggle(it)} className={clsx("flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left transition active:scale-[.99]", it.feito ? "border-emerald-200 bg-emerald-50/60" : "border-choco-100 bg-white shadow-card")}>
                  <span className={clsx("flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2", it.feito ? "border-emerald-600 bg-emerald-600 text-white" : "border-choco-300 bg-white")}>{it.feito && <Check size={18} strokeWidth={3} />}</span>
                  <span className="min-w-0 flex-1">
                    <span className={clsx("block text-base font-bold", it.feito ? "text-choco-400 line-through" : "text-choco-900")}>{it.nome}</span>
                    {(it.qtd || it.obs) && <span className={clsx("block text-sm", it.feito ? "text-choco-400" : "text-choco-600")}>{[it.qtd, it.obs].filter(Boolean).join(" · ")}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <Card>
        <div className="flex items-end gap-2">
          <div className="flex-1"><Input label="Lembrou de mais alguma coisa?" placeholder="Ex.: forminhas, sacola" value={nome} onChange={(e) => setNome(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} /></div>
          <Button onClick={add}><Plus size={16} /> Pôr na lista</Button>
        </div>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2">
        {feitos > 0 && <Button variant="outline" onClick={terminar}><RotateCcw size={16} /> Terminei as compras</Button>}
        <Link to="/admin/compras" className="text-sm font-medium text-vinho-600 underline">Lançar as compras no estoque</Link>
      </div>
    </div>
  );
}
