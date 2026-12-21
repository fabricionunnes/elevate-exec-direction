import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { AlertTriangle, ArrowLeftRight, ChevronDown, ChevronUp, Link2, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";

// Movimento do extrato do banco que entrou ou saiu sem conta a pagar/receber.
// O dinheiro já está no saldo: aqui só se diz o que ele é, vinculando a uma
// conta que já existe ou lançando uma nova (que depois se edita na lista).
export interface EntradaExtrato {
  id: string; entry_date: string; amount_cents: number; kind: string; entry_type: string | null;
  description: string | null; status: string; match_reason: string | null; bank_id: string | null;
}
interface Candidato { id: string; kind: "receivable" | "payable" | "invoice"; description: string | null; amount: number; due_date: string | null; party: string | null }

const COLS = "id, entry_date, amount_cents, kind, entry_type, description, status, match_reason, bank_id";
const brl = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const brlN = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dt = (d: string) => d.split("-").reverse().join("/");
const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

// Nome de quem recebeu (Pix enviado) ou de quem pagou (cobrança recebida),
// tirado do texto do extrato.
export function nomeDoExtrato(desc: string | null): string {
  const d = String(desc || "");
  const fatura = d.match(/fatura nr\.\s*\d+\s+(.+)$/i);
  if (fatura) return fatura[1].trim();
  const para = d.match(/\bpara\s+(.+)$/i);
  if (para) return para[1].trim();
  return "";
}

export async function buscarEntradasDoExtrato(ids: string[]): Promise<EntradaExtrato[]> {
  const out: EntradaExtrato[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const { data } = await (supabase as any).from("financial_statement_entries")
      .select(COLS).in("id", ids.slice(i, i + 150)).eq("status", "review");
    out.push(...(((data as EntradaExtrato[]) || [])));
  }
  return out;
}

export function ClassificarExtratoDialog({ entry, onClose, onDone }: {
  entry: EntradaExtrato | null; onClose: () => void; onDone: () => void;
}) {
  const credito = entry?.kind === "credit";
  const [modo, setModo] = useState<"vincular" | "lancar" | "transferir">("vincular");
  const [carregando, setCarregando] = useState(false);
  const [cands, setCands] = useState<Candidato[]>([]);
  const [busca, setBusca] = useState("");
  const [empresas, setEmpresas] = useState<{ value: string; label: string }[]>([]);
  const [fornecedores, setFornecedores] = useState<{ value: string; label: string }[]>([]);
  const [categorias, setCategorias] = useState<{ id: string; name: string; type: string }[]>([]);
  const [novo, setNovo] = useState({ companyId: "", nome: "", descricao: "", categoriaId: "" });
  const [salvando, setSalvando] = useState(false);
  // Transferência entre contas da própria empresa: não é despesa nem receita
  const [bancos, setBancos] = useState<{ id: string; name: string }[]>([]);
  const [outraConta, setOutraConta] = useState("");

  useEffect(() => {
    if (!entry) return;
    let vivo = true;
    const isCredit = entry.kind === "credit";
    const valor = Math.abs(entry.amount_cents) / 100;
    setBusca(""); setCands([]); setCarregando(true); setOutraConta("");
    setNovo({ companyId: "", nome: nomeDoExtrato(entry.description), descricao: "", categoriaId: "" });
    (async () => {
      const [emp, forn, cat, titulos, faturas, bancosRes] = await Promise.all([
        (supabase as any).from("onboarding_companies").select("id, name").order("name").limit(2000),
        (supabase as any).from("financial_suppliers").select("id, name").eq("is_active", true).order("name").limit(2000),
        (supabase as any).from("financial_categories").select("id, name, type").eq("is_active", true).order("name"),
        (supabase as any).from(isCredit ? "financial_receivables" : "financial_payables")
          .select(isCredit
            ? "id, description, amount, due_date, status, custom_receiver_name, company:onboarding_companies(name)"
            : "id, description, amount, due_date, status, supplier_name")
          .neq("status", "paid").order("due_date", { ascending: false }).limit(400),
        isCredit
          // company_invoices não tem FK pra onboarding_companies: o nome vem da lista de empresas
          ? (supabase as any).from("company_invoices")
              .select("id, company_id, description, amount_cents, due_date, status, custom_receiver_name")
              .in("status", ["pending", "overdue"]).order("due_date", { ascending: true }).limit(600)
          : Promise.resolve({ data: [] }),
        (supabase as any).from("financial_banks").select("id, name").eq("is_active", true).order("name"),
      ]);
      if (!vivo) return;
      setBancos((((bancosRes as any).data as any[]) || []).map((b) => ({ id: b.id as string, name: b.name as string })));
      const listaEmp = ((emp.data as any[]) || []).map((c) => ({ value: c.id as string, label: c.name as string }));
      const listaForn = ((forn.data as any[]) || []).map((f) => ({ value: f.name as string, label: f.name as string }));
      setEmpresas(listaEmp); setFornecedores(listaForn); setCategorias((cat.data as any[]) || []);
      const nomeEmp = new Map(listaEmp.map((c) => [c.value, c.label]));
      const lista: Candidato[] = [
        ...(((faturas as any).data as any[]) || []).map((r) => ({
          id: r.id, kind: "invoice" as const, description: r.description || "Fatura", amount: Number(r.amount_cents || 0) / 100,
          due_date: r.due_date, party: nomeEmp.get(r.company_id) || r.custom_receiver_name || null,
        })),
        ...(((titulos as any).data as any[]) || []).map((r) => ({
          id: r.id, kind: (isCredit ? "receivable" : "payable") as "receivable" | "payable", description: r.description, amount: Number(r.amount || 0),
          due_date: r.due_date, party: isCredit ? (r.custom_receiver_name || r.company?.name || null) : (r.supplier_name || null),
        })),
      ];
      const igual = (c: Candidato) => Math.abs(c.amount - valor) < 0.01;
      lista.sort((a, b) => Number(igual(b)) - Number(igual(a)));
      setCands(lista);
      // Pré-preenche quem é: fornecedor ou cliente já cadastrado com o nome do extrato
      const alvo = semAcento(nomeDoExtrato(entry.description));
      if (alvo) {
        if (isCredit) {
          const achou = listaEmp.find((c) => semAcento(c.label) === alvo);
          if (achou) setNovo((n) => ({ ...n, companyId: achou.value }));
        } else {
          const achou = listaForn.find((f) => semAcento(f.label) === alvo);
          if (achou) setNovo((n) => ({ ...n, nome: achou.value }));
        }
      }
      // Com conta de mesmo valor em aberto, o caminho natural é vincular
      setModo(lista.some(igual) ? "vincular" : "lancar");
      setCarregando(false);
    })();
    return () => { vivo = false; };
  }, [entry]);

  const filtrados = useMemo(() => {
    const q = semAcento(busca);
    if (!q) return cands;
    return cands.filter((c) => semAcento(c.description || "").includes(q) || semAcento(c.party || "").includes(q) || String(c.amount).includes(q));
  }, [cands, busca]);

  const vincular = async (c: Candidato) => {
    if (!entry) return;
    const valor = Math.abs(entry.amount_cents) / 100;
    if (Math.abs(c.amount - valor) >= 0.01 && !window.confirm(
      `A conta é de ${brlN(c.amount)} e o ${credito ? "recebimento" : "pagamento"} foi de ${brl(Math.abs(entry.amount_cents))}. Dar baixa com o valor do extrato mesmo assim?`)) return;
    setSalvando(true);
    const { error } = await (supabase as any).rpc("resolve_statement_entry", {
      p_entry_id: entry.id, p_action: "link",
      p_payload: { kind: c.kind, id: c.id, description: [c.party, c.description].filter(Boolean).join(" · ") || undefined },
    });
    setSalvando(false);
    if (error) { toast.error(error.message || "Não consegui vincular"); return; }
    toast.success(c.kind === "invoice" ? "Fatura baixada e vinculada ao extrato" : "Conta baixada e vinculada ao extrato");
    onDone();
  };

  const lancar = async () => {
    if (!entry) return;
    const nome = novo.nome.trim();
    if (credito && !novo.companyId && !nome) { toast.error("Escolha o cliente ou digite o nome"); return; }
    if (!credito && !nome) { toast.error("Escolha ou digite o fornecedor"); return; }
    if (!novo.descricao.trim()) { toast.error("Diga o que é esse lançamento"); return; }
    setSalvando(true);
    const empresaNome = empresas.find((x) => x.value === novo.companyId)?.label;
    const { error } = await (supabase as any).rpc("resolve_statement_entry", {
      p_entry_id: entry.id,
      p_action: credito ? "create_receivable" : "create_payable",
      p_payload: credito
        ? { company_id: novo.companyId || undefined, party: novo.companyId ? undefined : nome, category_id: novo.categoriaId || undefined,
            description: [empresaNome || nome, novo.descricao.trim()].filter(Boolean).join(" · ") }
        : { supplier_name: nome, category_id: novo.categoriaId || undefined, description: [nome, novo.descricao.trim()].join(" · ") },
    });
    setSalvando(false);
    if (error) { toast.error(error.message || "Não consegui lançar"); return; }
    toast.success(`${credito ? "Conta a receber" : "Conta a pagar"} lançada com data de ${dt(entry.entry_date)}, já baixada. Pra ajustar, edite na lista.`, { duration: 8000 });
    onDone();
  };

  const contaDoExtrato = bancos.find((b) => b.id === entry?.bank_id)?.name || "a conta do extrato";
  const outrasContas = bancos.filter((b) => b.id !== entry?.bank_id).map((b) => ({ value: b.id, label: b.name }));

  const transferir = async () => {
    if (!entry) return;
    if (!outraConta) { toast.error("Escolha a outra conta"); return; }
    setSalvando(true);
    const { error } = await (supabase as any).rpc("statement_entry_transfer", { p_entry_id: entry.id, p_other_bank_id: outraConta });
    setSalvando(false);
    if (error) { toast.error(error.message || "Não consegui registrar a transferência"); return; }
    const nomeOutra = bancos.find((b) => b.id === outraConta)?.name || "a outra conta";
    toast.success(credito
      ? `Transferência registrada: saiu de ${nomeOutra} e entrou em ${contaDoExtrato}.`
      : `Transferência registrada: saiu de ${contaDoExtrato} e entrou em ${nomeOutra}.`, { duration: 8000 });
    onDone();
  };

  const fornecedorCadastrado = fornecedores.some((f) => f.value === novo.nome);

  return (
    <Dialog open={!!entry} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto overflow-x-hidden [&>*]:min-w-0">
        <DialogHeader>
          <DialogTitle>
            {credito ? "Entrada" : "Saída"} de {entry ? brl(Math.abs(entry.amount_cents)) : ""} em {entry ? dt(entry.entry_date) : ""}
          </DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground -mt-2">{entry?.description}</p>
        <p className="text-xs text-muted-foreground">
          O dinheiro já {credito ? "entrou" : "saiu"} e o saldo do banco não muda. Aqui você só diz o que ele é.
        </p>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <button type="button" onClick={() => setModo("vincular")}
            className={`rounded-md border p-2.5 text-left text-sm transition ${modo === "vincular" ? "border-primary bg-primary/5 font-medium" : "hover:border-primary/50"}`}>
            <span className="flex items-center gap-1.5"><Link2 className="h-3.5 w-3.5" /> Vincular a uma conta que já existe</span>
          </button>
          <button type="button" onClick={() => setModo("lancar")}
            className={`rounded-md border p-2.5 text-left text-sm transition ${modo === "lancar" ? "border-primary bg-primary/5 font-medium" : "hover:border-primary/50"}`}>
            <span className="flex items-center gap-1.5"><Plus className="h-3.5 w-3.5" /> Lançar como conta nova</span>
          </button>
          <button type="button" onClick={() => setModo("transferir")}
            className={`rounded-md border p-2.5 text-left text-sm transition ${modo === "transferir" ? "border-primary bg-primary/5 font-medium" : "hover:border-primary/50"}`}>
            <span className="flex items-center gap-1.5"><ArrowLeftRight className="h-3.5 w-3.5" /> Transferência entre contas minhas</span>
          </button>
        </div>

        {carregando ? (
          <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : modo === "vincular" ? (
          <>
            <Input placeholder="Buscar por nome, descrição ou valor..." value={busca} onChange={(e) => setBusca(e.target.value)} />
            <div className="max-h-[360px] overflow-auto space-y-1.5">
              {filtrados.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-6">
                  Nenhuma conta em aberto encontrada. Use "Lançar como conta nova".
                </p>
              ) : filtrados.map((c) => (
                <button key={`${c.kind}-${c.id}`} type="button" disabled={salvando} onClick={() => vincular(c)}
                  className="w-full text-left border rounded-md p-2.5 hover:border-primary hover:bg-primary/5 transition disabled:opacity-50">
                  <div className="flex items-center gap-3">
                    <span className="font-semibold tabular-nums">{brlN(c.amount)}</span>
                    <Badge variant="outline" className="text-[10px] shrink-0">{c.kind === "invoice" ? "Fatura" : c.kind === "receivable" ? "A receber" : "A pagar"}</Badge>
                    <span className="flex-1 min-w-0">
                      <span className="block truncate text-sm font-medium">{c.party || c.description || "(sem nome)"}</span>
                      {c.party && c.description && <span className="block truncate text-xs text-muted-foreground">{c.description}</span>}
                    </span>
                    {c.due_date && <span className="text-xs text-muted-foreground whitespace-nowrap">venc. {dt(c.due_date)}</span>}
                  </div>
                </button>
              ))}
            </div>
          </>
        ) : modo === "transferir" ? (
          <div className="space-y-2 [&>*]:min-w-0 [&_button]:max-w-full">
            <p className="text-sm">
              {credito
                ? <>O dinheiro entrou em <strong>{contaDoExtrato}</strong>. De qual conta sua ele saiu?</>
                : <>O dinheiro saiu de <strong>{contaDoExtrato}</strong>. Em qual conta sua ele entrou?</>}
            </p>
            <SearchableSelect value={outraConta || "none"} onValueChange={(v) => setOutraConta(v === "none" ? "" : v)}
              options={outrasContas} allowNone noneLabel="Escolher a conta" placeholder="Conta" emptyMessage="Nenhuma conta com esse nome" />
            <p className="text-xs text-muted-foreground">
              Não vira despesa nem receita: o valor {credito ? "sai da" : "entra na"} conta escolhida e os dois saldos ficam certos.
              Se a conta não está na lista, cadastre em Bancos. Se foi retirada pra conta pessoal, use "Lançar como conta nova".
            </p>
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <Button variant="ghost" size="sm" onClick={onClose}>Cancelar</Button>
              <Button size="sm" onClick={transferir} disabled={salvando || !outraConta} className="gap-1.5">
                {salvando && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Registrar transferência
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-2 [&>*]:min-w-0 [&_button]:max-w-full">
            {credito ? (
              <>
                <SearchableSelect value={novo.companyId || "none"} onValueChange={(v) => setNovo((n) => ({ ...n, companyId: v === "none" ? "" : v }))}
                  options={empresas} allowNone noneLabel="Cliente sem cadastro (digitar o nome)" placeholder="Cliente" emptyMessage="Nenhum cliente com esse nome" />
                {!novo.companyId && (
                  <Input placeholder="Nome de quem pagou" value={novo.nome} onChange={(ev) => setNovo((n) => ({ ...n, nome: ev.target.value }))} />
                )}
              </>
            ) : (
              <>
                <SearchableSelect value={fornecedorCadastrado ? novo.nome : "none"} onValueChange={(v) => setNovo((n) => ({ ...n, nome: v === "none" ? "" : v }))}
                  options={fornecedores} allowNone noneLabel="Fornecedor sem cadastro (digitar o nome)" placeholder="Fornecedor" emptyMessage="Nenhum fornecedor com esse nome" />
                {!fornecedorCadastrado && (
                  <Input placeholder="Nome de quem recebeu" value={novo.nome} onChange={(ev) => setNovo((n) => ({ ...n, nome: ev.target.value }))} />
                )}
              </>
            )}
            <Input placeholder={credito ? "O que é (ex.: mensalidade de dezembro)" : "O que é (ex.: almoço com cliente, combustível)"}
              value={novo.descricao} onChange={(ev) => setNovo((n) => ({ ...n, descricao: ev.target.value }))} />
            <SearchableSelect value={novo.categoriaId || "none"} onValueChange={(v) => setNovo((n) => ({ ...n, categoriaId: v === "none" ? "" : v }))}
              options={categorias.filter((c) => c.type === (credito ? "income" : "expense")).map((c) => ({ value: c.id, label: c.name }))}
              allowNone noneLabel="Sem categoria" placeholder="Categoria" emptyMessage="Nenhuma categoria" />
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <Button variant="ghost" size="sm" onClick={onClose}>Cancelar</Button>
              <Button size="sm" onClick={lancar} disabled={salvando} className="gap-1.5">
                {salvando && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Lançar em {credito ? "Contas a Receber" : "Contas a Pagar"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// Bloco no topo de Contas a Pagar (saídas) e Contas a Receber (entradas).
export function ExtratoSemContaBlock({ kind, onChanged }: { kind: "debit" | "credit"; onChanged?: () => void }) {
  const [itens, setItens] = useState<EntradaExtrato[]>([]);
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const [atual, setAtual] = useState<EntradaExtrato | null>(null);

  const carregar = useCallback(async () => {
    const { data } = await (supabase as any).from("financial_statement_entries")
      .select(COLS).eq("status", "review").eq("kind", kind)
      .order("entry_date", { ascending: false }).limit(500);
    setItens((data as EntradaExtrato[]) || []);
  }, [kind]);
  useEffect(() => { carregar(); }, [carregar]);

  if (itens.length === 0) return null;

  const saida = kind === "debit";
  const total = itens.reduce((s, e) => s + Math.abs(e.amount_cents), 0);
  const q = semAcento(busca);
  const filtrados = q ? itens.filter((e) => semAcento(e.description || "").includes(q) || dt(e.entry_date).includes(q) || brl(Math.abs(e.amount_cents)).includes(q)) : itens;
  const visiveis = aberto ? filtrados : filtrados.slice(0, 5);

  return (
    <>
      <Card className="border-amber-500/40">
        <CardContent className="pt-5 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0" />
            <div className="flex-1 min-w-[220px]">
              <p className="font-semibold">
                {itens.length} {saida ? (itens.length === 1 ? "saída" : "saídas") : (itens.length === 1 ? "entrada" : "entradas")} do extrato sem conta {saida ? "a pagar" : "a receber"}
                <span className="ml-2 tabular-nums text-amber-600">{brl(total)}</span>
              </p>
              <p className="text-xs text-muted-foreground">
                O dinheiro já {saida ? "saiu do" : "entrou no"} banco. Falta vincular a uma conta ou lançar, pra aparecer nos relatórios.
              </p>
            </div>
            {aberto && itens.length > 8 && (
              <Input placeholder="Buscar..." value={busca} onChange={(e) => setBusca(e.target.value)} className="h-8 w-full sm:w-[220px]" />
            )}
          </div>
          <div className="space-y-1.5">
            {visiveis.map((e) => {
              const nome = nomeDoExtrato(e.description);
              return (
                <div key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border p-2.5">
                  <span className="text-xs text-muted-foreground w-[74px] shrink-0">{dt(e.entry_date)}</span>
                  <div className="flex-1 min-w-[180px]">
                    <p className="text-sm font-medium truncate">{nome || e.description || e.entry_type}</p>
                    {nome && <p className="text-[11px] text-muted-foreground truncate">{e.description}</p>}
                  </div>
                  <div className="flex w-full items-center justify-between gap-3 sm:w-auto">
                    <span className={`font-semibold tabular-nums whitespace-nowrap ${saida ? "text-rose-600" : "text-emerald-600"}`}>
                      {saida ? "−" : "+"}{brl(Math.abs(e.amount_cents))}
                    </span>
                    <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => setAtual(e)}>
                      <Link2 className="h-3.5 w-3.5" />
                      <span className="sm:hidden">Classificar</span>
                      <span className="hidden sm:inline">Vincular ou lançar</span>
                    </Button>
                  </div>
                </div>
              );
            })}
            {aberto && filtrados.length === 0 && <p className="text-sm text-muted-foreground text-center py-3">Nada com esse texto.</p>}
          </div>
          {itens.length > 5 && (
            <Button variant="ghost" size="sm" className="gap-1 text-muted-foreground" onClick={() => { setAberto((v) => !v); setBusca(""); }}>
              {aberto ? <><ChevronUp className="h-4 w-4" /> Mostrar menos</> : <><ChevronDown className="h-4 w-4" /> Mostrar todas ({itens.length})</>}
            </Button>
          )}
        </CardContent>
      </Card>
      <ClassificarExtratoDialog entry={atual} onClose={() => setAtual(null)}
        onDone={() => { setAtual(null); carregar(); onChanged?.(); }} />
    </>
  );
}
