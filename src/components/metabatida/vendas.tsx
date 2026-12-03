import { useCallback, useEffect, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";

// Vendas lançadas uma a uma e painel do dono. O acesso é travado no banco (RLS).
const db = supabase as any;

export type Venda = { id: string; data: string; cliente: string; vendedor: string; vendedor_id: string | null; valor: number };
export type Vendedor = { id: string; nome: string; ativo: boolean };

const titulo = { fontFamily: "'Bebas Neue', sans-serif" } as const;
const reais = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: Number.isInteger(n) ? 0 : 2, minimumFractionDigits: Number.isInteger(n) ? 0 : 2 });
const inteiro = (n: number) => reais(Math.round(n));
const pc = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : "-");
const dataBr = (d: string) => d.split("-").reverse().join("/");
const nomeMes = (m: string) => `${m.slice(5)}/${m.slice(2, 4)}`;
export const soma = (v: Venda[]) => Math.round(v.reduce((t, x) => t + x.valor, 0) * 100) / 100;

export function useVendas(companyId: string | null, pode: boolean) {
  const [estado, setEstado] = useState<{ id: string; vendas: Venda[]; vendedores: Vendedor[] } | null>(null);
  const carregar = useCallback(async () => {
    if (!companyId || !pode) return;
    const todas: Venda[] = [];
    // A API entrega no máximo 1000 linhas por vez.
    for (let i = 0; ; i += 1000) {
      const { data, error } = await db.from("mb_vendas").select("id, data, cliente, vendedor, vendedor_id, valor").eq("company_id", companyId)
        .order("data", { ascending: false }).order("id").range(i, i + 999);
      if (error) { toast.error("Erro ao carregar as vendas"); return; }
      todas.push(...(data ?? []).map((v: any) => ({ ...v, valor: Number(v.valor) })));
      if ((data ?? []).length < 1000) break;
    }
    const { data: cadastro, error: erroCadastro } = await db.from("mb_vendedores").select("id, nome, ativo").eq("company_id", companyId).order("nome");
    if (erroCadastro) { toast.error("Erro ao carregar os vendedores"); return; }
    setEstado({ id: companyId, vendas: todas, vendedores: cadastro ?? [] });
  }, [companyId, pode]);
  useEffect(() => { carregar(); }, [carregar]);
  // Nunca devolve venda de outra empresa durante a troca.
  const pronto = !!estado && estado.id === companyId;
  return { vendas: pronto ? estado!.vendas : [], vendedores: pronto ? estado!.vendedores : [], pronto, carregar };
}

function Quadro({ nome, children }: { nome: string; children: React.ReactNode }) {
  return (
    <section className="bg-white border border-slate-200 rounded-xl p-4 md:p-5 space-y-3">
      <h2 className="text-xl uppercase text-[#082B48]" style={titulo}>{nome}</h2>
      {children}
    </section>
  );
}

const rotulo = (r: string, filho: React.ReactNode) => (
  <label className="block space-y-1"><span className="text-xs font-medium text-slate-600">{r}</span>{filho}</label>
);

function Cadastro({ companyId, vendedores, carregar }: { companyId: string; vendedores: Vendedor[]; carregar: () => Promise<void> }) {
  const [nome, setNome] = useState("");
  const [editando, setEditando] = useState<{ id: string; nome: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const limpo = (v: string) => v.trim().replace(/\s+/g, " ");
  // Compara sem acento e sem maiúscula: "José" e "jose" são a mesma pessoa.
  const chave = (v: string) => limpo(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  const gravar = async (valor: string, id?: string) => {
    const novo = limpo(valor);
    if (!novo) { toast.error("Escreva o nome"); return false; }
    if (vendedores.some((v) => v.id !== id && chave(v.nome) === chave(novo))) { toast.error("Esse vendedor já está cadastrado"); return false; }
    setSalvando(true);
    const { error } = id
      ? await db.from("mb_vendedores").update({ nome: novo }).eq("id", id).eq("company_id", companyId)
      : await db.from("mb_vendedores").insert({ company_id: companyId, nome: novo });
    setSalvando(false);
    if (error) { toast.error(error.code === "23505" ? "Esse vendedor já está cadastrado" : "Não salvou. Tente de novo."); return false; }
    await carregar();
    return true;
  };

  const ativar = async (v: Vendedor) => {
    const { error } = await db.from("mb_vendedores").update({ ativo: !v.ativo }).eq("id", v.id).eq("company_id", companyId);
    if (error) { toast.error("Não salvou. Tente de novo."); return; }
    await carregar();
  };

  return (
    <Quadro nome="Vendedores">
      <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (await gravar(nome)) setNome(""); }}>
        <Input value={nome} placeholder="Nome do vendedor" aria-label="Nome do vendedor" onChange={(e) => setNome(e.target.value)} />
        <Button type="submit" variant="outline" disabled={salvando}>Cadastrar</Button>
      </form>
      {vendedores.length === 0 ? <p className="text-sm text-slate-500">Cadastre quem vende antes de lançar a primeira venda.</p> : (
        <ul className="divide-y divide-slate-100">
          {vendedores.map((v) => (
            <li key={v.id} className="flex items-center gap-2 py-2 text-sm">
              {editando?.id === v.id ? (
                <form className="flex flex-1 gap-2" onSubmit={async (e) => { e.preventDefault(); if (await gravar(editando.nome, v.id)) setEditando(null); }}>
                  <Input autoFocus value={editando.nome} aria-label="Corrigir nome" onChange={(e) => setEditando({ id: v.id, nome: e.target.value })} />
                  <Button type="submit" size="sm" disabled={salvando}>Salvar</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setEditando(null)}>Cancelar</Button>
                </form>
              ) : (
                <>
                  <span className={`flex-1 min-w-0 truncate ${v.ativo ? "" : "text-slate-400"}`}>{v.nome}{v.ativo ? "" : " (inativo)"}</span>
                  <Button variant="ghost" size="icon" aria-label="Corrigir nome" onClick={() => setEditando({ id: v.id, nome: v.nome })}><Pencil className="h-4 w-4 text-slate-400" /></Button>
                  <Button variant="ghost" size="sm" onClick={() => ativar(v)}>{v.ativo ? "Inativar" : "Reativar"}</Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </Quadro>
  );
}

export function LancarVendas({ companyId, vendas, vendedores: cadastro, pronto, carregar, hoje, lerValor }: {
  vendedores: Vendedor[]; companyId: string; vendas: Venda[]; pronto: boolean; carregar: () => Promise<void>; hoje: string; lerValor: (v: string) => number;
}) {
  const vazio = { data: hoje, cliente: "", vendedor_id: "", valor: "" };
  const [f, setF] = useState(vazio);
  const [mes, setMes] = useState(hoje.slice(0, 7));
  const [salvando, setSalvando] = useState(false);
  const [editando, setEditando] = useState<string | null>(null);
  const [tudo, setTudo] = useState(false);
  const [busca, setBusca] = useState("");
  const [quem, setQuem] = useState("");
  const [limite, setLimite] = useState(100);
  const lista = vendas.filter((v) => (tudo || v.data.startsWith(mes)) && (!quem || v.vendedor === quem) && v.cliente.toLowerCase().includes(busca.trim().toLowerCase()));
  const vendedores = cadastro.map((v) => v.nome);
  const escolhas = cadastro.filter((v) => v.ativo || v.id === f.vendedor_id).map((v) => ({ value: v.id, label: v.nome }));

  const adicionar = async (e: React.FormEvent) => {
    e.preventDefault();
    const valor = lerValor(f.valor);
    if (!f.data || !f.cliente.trim() || !f.vendedor_id || !(valor > 0)) { toast.error("Preencha data, valor, cliente e vendedor"); return; }
    if (f.data > hoje) { toast.error("A data da venda não pode ser no futuro"); return; }
    setSalvando(true);
    const linha = { data: f.data, cliente: f.cliente.trim(), vendedor_id: f.vendedor_id, valor };
    const { error } = editando
      ? await db.from("mb_vendas").update(linha).eq("id", editando).eq("company_id", companyId)
      : await db.from("mb_vendas").insert({ company_id: companyId, ...linha });
    setSalvando(false);
    if (error) { toast.error("Não salvou. Tente de novo."); return; }
    toast.success(editando ? "Venda corrigida" : "Venda lançada");
    setEditando(null);
    setMes(f.data.slice(0, 7));
    setF(editando ? vazio : { ...vazio, data: f.data, vendedor_id: f.vendedor_id });
    await carregar();
  };

  const apagar = async (v: Venda) => {
    if (!window.confirm(`Apagar a venda de ${reais(v.valor)} para ${v.cliente}?`)) return;
    const { error } = await db.from("mb_vendas").delete().eq("id", v.id);
    if (error) { toast.error("Não apagou. Tente de novo."); return; }
    if (editando === v.id) { setEditando(null); setF(vazio); }
    await carregar();
  };

  return (
    <>
      <Quadro nome={editando ? "Corrigir venda" : "Nova venda"}>
        <form onSubmit={adicionar} className="grid sm:grid-cols-2 gap-3">
          {rotulo("Data", <Input type="date" max={hoje} value={f.data} onChange={(e) => setF({ ...f, data: e.target.value })} />)}
          {rotulo("Valor (R$)", <Input inputMode="decimal" value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} />)}
          {rotulo("Cliente", <Input value={f.cliente} onChange={(e) => setF({ ...f, cliente: e.target.value })} />)}
          {rotulo("Vendedor", <SearchableSelect value={f.vendedor_id} onValueChange={(v: string) => setF((x) => ({ ...x, vendedor_id: v }))} options={escolhas} placeholder={escolhas.length ? "Escolha o vendedor" : "Cadastre um vendedor abaixo"} />)}
          <div className="sm:col-span-2 flex gap-2">
            <Button type="submit" disabled={salvando || !pronto} className="bg-[#F40505] hover:bg-[#c90404] text-white">{salvando ? "Salvando..." : editando ? "Salvar correção" : "Lançar venda"}</Button>
            {editando && <Button type="button" variant="outline" onClick={() => { setEditando(null); setF(vazio); }}>Cancelar</Button>}
          </div>
        </form>
      </Quadro>
      <Cadastro companyId={companyId} vendedores={cadastro} carregar={carregar} />
      <Quadro nome="Histórico de vendas">
        <div className="grid sm:grid-cols-4 gap-3 items-end">
          {rotulo("Mês", <Input type="month" value={mes} disabled={tudo} onChange={(e) => e.target.value && setMes(e.target.value)} />)}
          {rotulo("Cliente", <Input value={busca} placeholder="Buscar" onChange={(e) => setBusca(e.target.value)} />)}
          {rotulo("Vendedor", <SearchableSelect value={quem || "todos"} onValueChange={(v: string) => setQuem(v === "todos" ? "" : v)} options={[{ value: "todos", label: "Todos" }, ...vendedores.map((n) => ({ value: n, label: n }))]} />)}
          <Button type="button" variant="outline" onClick={() => setTudo(!tudo)}>{tudo ? "Ver por mês" : "Ver tudo"}</Button>
        </div>
        <p className="text-sm font-semibold text-[#082B48]">{lista.length} {lista.length === 1 ? "venda" : "vendas"} · {reais(soma(lista))}</p>
        {!pronto ? <p className="text-sm text-slate-500">Carregando...</p> : lista.length === 0 ? <p className="text-sm text-slate-500">Nenhuma venda encontrada.</p> : (
          <ul className="divide-y divide-slate-100">
            {lista.slice(0, limite).map((v) => (
              <li key={v.id} className="flex items-center gap-2 py-2 text-sm">
                <span className="flex-1 min-w-0">
                  <span className="block truncate">{v.cliente}</span>
                  <span className="block text-xs text-slate-500 tabular-nums truncate">{dataBr(v.data)}{v.vendedor ? ` · ${v.vendedor}` : ""}</span>
                </span>
                <span className="font-semibold text-[#082B48] tabular-nums">{reais(v.valor)}</span>
                <Button variant="ghost" size="icon" aria-label="Corrigir venda" onClick={() => { setEditando(v.id); setF({ data: v.data, cliente: v.cliente, vendedor_id: v.vendedor_id ?? "", valor: v.valor.toLocaleString("pt-BR", { useGrouping: false }) }); window.scrollTo({ top: 0, behavior: "smooth" }); }}><Pencil className="h-4 w-4 text-slate-400" /></Button>
                <Button variant="ghost" size="icon" aria-label="Apagar venda" onClick={() => apagar(v)}><Trash2 className="h-4 w-4 text-slate-400" /></Button>
              </li>
            ))}
          </ul>
        )}
        {lista.length > limite && <Button variant="outline" size="sm" onClick={() => setLimite(limite + 100)}>Mostrar mais</Button>}
      </Quadro>
    </>
  );
}
