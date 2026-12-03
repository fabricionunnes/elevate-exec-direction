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

// Dias de segunda a sexta (feriados não são descontados).
const diasUteis = (mes: string, ate = 31) => {
  const [a, m] = mes.split("-").map(Number);
  const fim = Math.min(ate, new Date(a, m, 0).getDate());
  let n = 0;
  for (let d = 1; d <= fim; d++) { const s = new Date(a, m - 1, d).getDay(); if (s && s !== 6) n++; }
  return n;
};

export type MesCalc = { mes: string; leads: number; vendas: number; faturamento: number; meta: number };
export type Passo = { acao: string; prazo: string; feito: boolean };

export function PainelDono({ meses, vendas, meta: metaPadrao, hoje, leadsNecessarios, acoes, hotseat }: {
  meses: MesCalc[]; vendas: Venda[]; meta: number; hoje: string; leadsNecessarios: number; acoes: Passo[]; hotseat: any | null;
}) {
  const mesHoje = hoje.slice(0, 7);
  const [mes, setMes] = useState(mesHoje);
  const m = meses.find((x) => x.mes === mes) ?? { mes, leads: 0, vendas: 0, faturamento: 0, meta: metaPadrao };
  const meta = m.meta;
  const doMes = vendas.filter((v) => v.data.startsWith(mes));
  const falta = Math.max(meta - m.faturamento, 0);
  const total = diasUteis(mes);
  const corridos = mes === mesHoje ? diasUteis(mes, Number(hoje.slice(8))) : mes < mesHoje ? total : 0;
  const restantes = total - corridos;
  const projecao = mes === mesHoje && corridos > 0 ? (m.faturamento / corridos) * total : null;

  const [a, n] = mes.split("-").map(Number);
  const serie = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(a, n - 12 + i, 1);
    const chave = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    return { mes: chave, valor: meses.find((x) => x.mes === chave)?.faturamento ?? 0 };
  });
  const teto = Math.max(meta, ...serie.map((s) => s.valor), 1);

  const anterior = meses.find((x) => x.mes === serie[10].mes);
  const variacao = anterior?.faturamento ? ((m.faturamento - anterior.faturamento) / anterior.faturamento) * 100 : null;
  const doAno = meses.filter((x) => x.mes.startsWith(mes.slice(0, 4)) && x.mes <= mes);
  const acumulado = doAno.reduce((t, x) => t + x.faturamento, 0);
  const batidos = doAno.filter((x) => x.meta > 0 && x.faturamento >= x.meta).length;
  const historico = [...meses].filter((x) => x.faturamento || x.vendas || x.leads).sort((x, y) => y.mes.localeCompare(x.mes));
  const clientes = Object.values(vendas.filter((v) => v.data.startsWith(mes.slice(0, 4))).reduce<Record<string, { nome: string; qtd: number; valor: number }>>((acc, v) => {
    const k = v.cliente.trim().toLowerCase();
    const c = (acc[k] ??= { nome: v.cliente.trim(), qtd: 0, valor: 0 });
    c.qtd++; c.valor += v.valor; return acc;
  }, {})).sort((x, y) => y.valor - x.valor).slice(0, 5);
  const pendentes = acoes.filter((x) => !x.feito && x.prazo).sort((x, y) => x.prazo.localeCompare(y.prazo)).slice(0, 5);

  const porVendedor = Object.entries(doMes.reduce<Record<string, Venda[]>>((acc, v) => {
    (acc[v.vendedor || "Sem vendedor"] ??= []).push(v); return acc;
  }, {})).map(([nome, lista]) => ({ nome, qtd: lista.length, valor: soma(lista) })).sort((x, y) => y.valor - x.valor);

  const cartoes: [string, string, string][] = [
    ["Faturado", inteiro(m.faturamento), meta ? `${pc(m.faturamento, meta)} da meta de ${inteiro(meta)}` : "Defina a meta em Número"],
    ["Falta para a meta", meta ? inteiro(falta) : "-", meta && falta === 0 ? "Meta batida" : restantes > 0 && meta ? `${inteiro(falta / restantes)} por dia útil` : ""],
    ["Projeção do mês", projecao === null ? "-" : inteiro(projecao), projecao !== null && meta ? `${pc(projecao, meta)} da meta no ritmo atual` : mes < mesHoje ? "Mês encerrado" : ""],
    ["Vendas", String(m.vendas), m.vendas ? `Ticket médio ${inteiro(m.faturamento / m.vendas)}` : "Nenhuma venda no mês"],
    ["Leads", m.leads ? String(m.leads) : "-", leadsNecessarios ? `Necessários: ${leadsNecessarios}` : "Lance os leads em Número"],
    ["Conversão", pc(m.vendas, m.leads), m.leads ? "Vendas sobre leads" : "Depende dos leads do mês"],
    ["Contra o mês anterior", variacao === null ? "-" : `${variacao > 0 ? "+" : ""}${variacao.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`, anterior?.faturamento ? `${nomeMes(anterior.mes)}: ${inteiro(anterior.faturamento)}${mes === mesHoje ? " (mês cheio)" : ""}` : "Sem resultado no mês anterior"],
    ["Acumulado do ano", inteiro(acumulado), `${doAno.filter((x) => x.faturamento).length} ${doAno.filter((x) => x.faturamento).length === 1 ? "mês" : "meses"} com resultado`],
    ["Meses com meta batida", String(batidos), `Em ${mes.slice(0, 4)}`],
  ];

  return (
    <>
      <div className="max-w-[200px]">{rotulo("Mês", <Input type="month" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} />)}</div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {cartoes.map(([r, v, d]) => (
          <div key={r} className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-xs text-slate-500">{r}</p>
            <p className="text-2xl font-semibold text-[#082B48] tabular-nums">{v}</p>
            <p className="text-xs text-slate-500">{d}</p>
          </div>
        ))}
      </div>
      {meta > 0 && (
        <div className="h-3 rounded-full bg-slate-200 overflow-hidden" role="img" aria-label={`${pc(m.faturamento, meta)} da meta`}>
          <div className="h-full bg-[#F40505]" style={{ width: `${Math.min((m.faturamento / meta) * 100, 100)}%` }} />
        </div>
      )}
      <Quadro nome="Faturamento dos últimos 12 meses">
        <div className="relative flex items-end gap-1 sm:gap-2 h-44 pt-5">
          {meta > 0 && <div className="absolute left-0 right-0 border-t border-dashed border-[#F40505]" style={{ bottom: `${(meta / teto) * 124 + 20}px` }} />}
          {serie.map((s) => (
            <div key={s.mes} className="flex-1 min-w-0 flex flex-col items-center justify-end gap-1" title={`${nomeMes(s.mes)}: ${inteiro(s.valor)}`}>
              <span className="text-[11px] text-slate-600 tabular-nums">{s.valor ? `${(s.valor / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}k` : "-"}</span>
              <div className="w-full max-w-[48px] bg-[#082B48] rounded-t" style={{ height: `${(s.valor / teto) * 124}px` }} />
              <span className="text-[11px] text-slate-500 h-4">{nomeMes(s.mes)}</span>
            </div>
          ))}
        </div>
        {meta > 0 && <p className="text-xs text-slate-500">Linha tracejada: meta atual.</p>}
      </Quadro>
      <Quadro nome="Ranking de vendedores">
        {porVendedor.length === 0 ? <p className="text-sm text-slate-500">Aparece quando houver venda lançada no mês.</p> : (
          <ul className="space-y-3">
            {porVendedor.map((p) => (
              <li key={p.nome} className="space-y-1">
                <div className="flex justify-between gap-2 text-sm">
                  <span className="truncate">{p.nome} · {p.qtd} {p.qtd === 1 ? "venda" : "vendas"}</span>
                  <span className="font-semibold text-[#082B48] tabular-nums">{inteiro(p.valor)} ({pc(p.valor, soma(doMes))})</span>
                </div>
                <div className="h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-[#082B48]" style={{ width: `${(p.valor / porVendedor[0].valor) * 100}%` }} /></div>
              </li>
            ))}
          </ul>
        )}
      </Quadro>
      <Quadro nome="Histórico mês a mês">
        {historico.length === 0 ? <p className="text-sm text-slate-500">Nenhum mês com resultado ainda.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead><tr className="text-left text-xs text-slate-500">{["Mês", "Faturado", "Meta", "Atingido", "Vendas", "Ticket", "Leads", "Conversão"].map((h) => <th key={h} className="py-1 pr-3 font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {historico.map((x) => (
                  <tr key={x.mes} className="border-t border-slate-100">
                    {[nomeMes(x.mes), inteiro(x.faturamento), x.meta ? inteiro(x.meta) : "-", pc(x.faturamento, x.meta), String(x.vendas), x.vendas ? inteiro(x.faturamento / x.vendas) : "-", x.leads ? String(x.leads) : "-", pc(x.vendas, x.leads)].map((c, i) => <td key={i} className="py-2 pr-3 whitespace-nowrap">{c}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Quadro>
      <div className="grid lg:grid-cols-2 gap-4">
        <Quadro nome={`Maiores clientes de ${mes.slice(0, 4)}`}>
          {clientes.length === 0 ? <p className="text-sm text-slate-500">Sem vendas lançadas no ano.</p> : (
            <ul className="text-sm space-y-2">{clientes.map((c) => <li key={c.nome} className="flex justify-between gap-2"><span className="truncate">{c.nome} · {c.qtd}x</span><span className="font-semibold text-[#082B48]">{inteiro(c.valor)}</span></li>)}</ul>
          )}
        </Quadro>
        <Quadro nome="Últimas vendas">
          {vendas.length === 0 ? <p className="text-sm text-slate-500">Lance a primeira no menu Vendas.</p> : (
            <ul className="text-sm space-y-2">{vendas.slice(0, 5).map((v) => <li key={v.id} className="flex justify-between gap-2"><span className="truncate">{dataBr(v.data)} · {v.cliente}</span><span className="font-semibold text-[#082B48]">{inteiro(v.valor)}</span></li>)}</ul>
          )}
        </Quadro>
        <Quadro nome="Próximas ações">
          {pendentes.length === 0 ? <p className="text-sm text-slate-500">Nenhuma ação com prazo.</p> : (
            <ul className="text-sm space-y-2">{pendentes.map((x, i) => <li key={i} className={x.prazo < hoje ? "text-[#F40505]" : ""}>{dataBr(x.prazo)} · {x.acao}{x.prazo < hoje ? " (atrasada)" : ""}</li>)}</ul>
          )}
        </Quadro>
        <Quadro nome="Último hotseat">
          {!hotseat ? <p className="text-sm text-slate-500">Nenhum hotseat no histórico.</p> : (
            <div className="text-sm space-y-1">
              <p className="text-xs text-slate-500">{dataBr(hotseat.data)}</p>
              {hotseat.problema && <p>{hotseat.problema}</p>}
              {hotseat.orientacao && <p className="text-slate-600">{hotseat.orientacao}</p>}
            </div>
          )}
        </Quadro>
      </div>
    </>
  );
}
