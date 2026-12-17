import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useVisualizarAnexo } from "@/components/anexos/VisualizarAnexo";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Ban, CheckCircle2, ChevronLeft, ChevronRight, Eye, FileText, Link2, Loader2, Paperclip, RefreshCw, Search, Trash2, Undo2 } from "lucide-react";

/**
 * Conferência de notas do mês (Fabrício, 17/12/2026): "quero um menu onde eu possa filtrar todos os
 * recebimentos do mês pra ver quais tem NF emitida e quais não tem poder emitir, e também todos os
 * pagamentos pra anexar a NF".
 *
 * Recebimentos = parcelas de cliente (company_invoices) + recebimentos avulsos (financial_receivables).
 * A nota se liga pela parcela (nfse_records.invoice_id) ou pelo avulso (nfse_records.receivable_id).
 * Pagamentos = contas a pagar (financial_payables); a NF do fornecedor fica em nf_path/nf_name,
 * separada do boleto (attachment_path).
 */

export type InicialNfse = {
  empresaId?: string;
  parcelaId?: string;
  receivableId?: string;
  descricao?: string;
  valor?: number;
  nome?: string;
  documento?: string;
  email?: string;
};

export const BUCKET = "financial-attachments";
export const NOTA_INVALIDA = ["cancelled", "canceled", "error", "failed", "rejected"];
const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

export const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBr = (iso?: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "–");
const norm = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
export const mesAtual = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
export const somaMes = (m: string, n: number) => { const d = new Date(+m.slice(0, 4), +m.slice(5) - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
export const rotuloMes = (m: string) => `${MESES[+m.slice(5) - 1]} ${m.slice(0, 4)}`;
/** dia local (Brasília) de um carimbo com fuso */
export const diaLocal = (ts?: string | null) => {
  if (!ts) return null;
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** PostgREST devolve no máximo 1000 linhas por chamada: busca em páginas. */
export async function buscarTudo(montar: () => any): Promise<any[]> {
  const tudo: any[] = [];
  for (let de = 0; de < 20000; de += 1000) {
    const { data, error } = await montar().range(de, de + 999);
    if (error) throw error;
    tudo.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return tudo;
}
async function buscarPorIds(tabela: string, colunas: string, coluna: string, ids: string[]): Promise<any[]> {
  const tudo: any[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await (supabase as any).from(tabela).select(colunas).in(coluna, ids.slice(i, i + 150));
    if (error) throw error;
    tudo.push(...(data || []));
  }
  return tudo;
}

/** "tudo" = recebido no mês + vence no mês + com nota emitida no mês (só recebimentos) */
export type Criterio = "tudo" | "pago" | "vencimento";
export type Filtro = "todos" | "sem" | "com" | "dispensa";

export interface Recebimento {
  chave: string;
  /** "nota" = nota emitida no mês sem recebimento ligado */
  tipo: "parcela" | "avulso" | "nota";
  id: string;
  empresaId: string | null;
  cliente: string;
  documento: string;
  email: string;
  descricao: string;
  valor: number;
  recebido: number | null;
  vencimento: string | null;
  pagoEm: string | null;
  quitado: boolean;
  /** dia que ordena e aparece na coluna de data */
  dia: string | null;
  nota: any | null;
  sugestao: any | null;
}

interface Pagamento {
  id: string;
  fornecedor: string;
  descricao: string;
  categoria: string;
  valor: number;
  pago: number | null;
  vencimento: string | null;
  pagoEm: string | null;
  quitado: boolean;
  nfPath: string | null;
  nfName: string | null;
  dispensada: boolean;
}

/** Recebimentos de um período (parcelas + avulsos), cada um com a nota ligada. Mesma regra na conferência e no painel. */
export async function carregarRecebimentosPeriodo(ini: string, fim: string, criterio: Criterio): Promise<Recebimento[]> {
  const colsParc = "id, company_id, description, amount_cents, paid_amount_cents, due_date, paid_at, status, installment_number, total_installments";
  const colsAv = "id, company_id, description, amount, paid_amount, due_date, paid_date, status, custom_receiver_name";
  const colsNota = "id, company_id, invoice_id, receivable_id, number, status, amount_cents, tomador_name, tomador_document, tomador_email, service_description, issued_at, created_at, chave_acesso, origem, environment, pdf_url";
  const valida = (n: any) => !NOTA_INVALIDA.includes(String(n.status));
  const parcPagas = () => (supabase as any).from("company_invoices").select(colsParc)
    .gte("paid_at", `${ini}T00:00:00-03:00`).lt("paid_at", `${fim}T00:00:00-03:00`).order("paid_at", { ascending: true });
  const parcVencem = () => (supabase as any).from("company_invoices").select(colsParc)
    .gte("due_date", ini).lt("due_date", fim).not("status", "in", "(cancelled,canceled)").order("due_date", { ascending: true });
  const avPagos = () => (supabase as any).from("financial_receivables").select(colsAv)
    .gte("paid_date", ini).lt("paid_date", fim).order("paid_date", { ascending: true });
  const avVencem = () => (supabase as any).from("financial_receivables").select(colsAv)
    .gte("due_date", ini).lt("due_date", fim).not("status", "in", "(cancelled,canceled)").order("due_date", { ascending: true });
  const semRepetir = (l: any[]) => [...new Map(l.map((x) => [x.id, x])).values()];

  let parcelas: any[];
  let avulsos: any[];
  /** notas emitidas no mês sem recebimento ligado: entram como linha própria em "tudo" */
  let notasSoltasDoMes: any[] = [];
  if (criterio === "pago") {
    parcelas = await buscarTudo(parcPagas);
    avulsos = await buscarTudo(avPagos);
  } else if (criterio === "vencimento") {
    parcelas = await buscarTudo(parcVencem);
    avulsos = await buscarTudo(avVencem);
  } else {
    // Tudo do mês (Fabrício, 17/12/2026: "com NF emitida está errado, trilobit já foi emitida, acevic tbm"):
    // a nota sai antes do pagamento, então a lista não pode depender só do que já foi recebido.
    const [pp, pv, ap, av, nm] = await Promise.all([
      buscarTudo(parcPagas), buscarTudo(parcVencem), buscarTudo(avPagos), buscarTudo(avVencem),
      buscarTudo(() => (supabase as any).from("nfse_records").select(colsNota)
        .gte("created_at", `${somaMes(ini.slice(0, 7), -1)}-01T00:00:00-03:00`).order("created_at", { ascending: true })),
    ]);
    parcelas = semRepetir([...pp, ...pv]);
    avulsos = semRepetir([...ap, ...av]);
    const doMes = nm.filter((n: any) => valida(n) && (diaLocal(n.issued_at || n.created_at) || "").slice(0, 7) === ini.slice(0, 7));
    const faltaParc = [...new Set(doMes.map((n: any) => n.invoice_id).filter((id: any) => id && !parcelas.some((p) => p.id === id)))] as string[];
    const faltaAv = [...new Set(doMes.map((n: any) => n.receivable_id).filter((id: any) => id && !avulsos.some((a) => a.id === id)))] as string[];
    if (faltaParc.length) parcelas.push(...await buscarPorIds("company_invoices", colsParc, "id", faltaParc));
    if (faltaAv.length) avulsos.push(...await buscarPorIds("financial_receivables", colsAv, "id", faltaAv));
    notasSoltasDoMes = doMes.filter((n: any) => !n.invoice_id && !n.receivable_id);
  }

  const idsEmp = [...new Set([...parcelas, ...avulsos].map((x) => x.company_id).filter(Boolean))] as string[];
  const empresas = idsEmp.length ? await buscarPorIds("onboarding_companies", "id, name, cnpj, email", "id", idsEmp) : [];
  const emp = new Map(empresas.map((e: any) => [e.id, e]));

  const notasParc = parcelas.length ? await buscarPorIds("nfse_records", colsNota, "invoice_id", parcelas.map((p) => p.id)) : [];
  const notasAv = avulsos.length ? await buscarPorIds("nfse_records", colsNota, "receivable_id", avulsos.map((a) => a.id)) : [];
  const notaParc = new Map<string, any>(); notasParc.filter(valida).forEach((n) => notaParc.set(n.invoice_id, n));
  const notaAv = new Map<string, any>(); notasAv.filter(valida).forEach((n) => notaAv.set(n.receivable_id, n));

  // notas emitidas sem vínculo: servem de sugestão (mesmo valor e mesmo cliente), pra não emitir em dobro
  const { data: soltas } = await (supabase as any).from("nfse_records").select(colsNota)
    .is("invoice_id", null).is("receivable_id", null).order("created_at", { ascending: false }).limit(300);
  const livres: any[] = (soltas || []).filter(valida);
  const usadas = new Set<string>();
  const sugerir = (r: { empresaId: string | null; cliente: string; valor: number; recebido: number | null }) => {
    const nome = norm(r.cliente);
    const centavos = [Math.round(r.valor * 100), r.recebido != null ? Math.round(r.recebido * 100) : -1];
    const achou = livres.find((n) => {
      if (usadas.has(n.id) || !centavos.includes(Number(n.amount_cents))) return false;
      if (r.empresaId && n.company_id === r.empresaId) return true;
      const t = norm(n.tomador_name);
      return !!nome && !!t && (t === nome || t.startsWith(nome) || nome.startsWith(t));
    });
    if (achou) usadas.add(achou.id);
    return achou || null;
  };

  const linhas: Recebimento[] = [
    ...parcelas.map((p: any): Recebimento => {
      const e: any = emp.get(p.company_id) || {};
      const parc = p.installment_number && p.total_installments ? ` (parcela ${p.installment_number}/${p.total_installments})` : "";
      return {
        chave: `p-${p.id}`, tipo: "parcela", id: p.id, empresaId: p.company_id || null,
        cliente: e.name || "Cliente sem cadastro", documento: e.cnpj || "", email: e.email || "",
        descricao: `${p.description || "Cobrança"}${parc}`,
        valor: (p.amount_cents || 0) / 100,
        recebido: p.paid_amount_cents != null ? p.paid_amount_cents / 100 : null,
        vencimento: p.due_date || null, pagoEm: diaLocal(p.paid_at), quitado: !!p.paid_at, dia: null,
        nota: notaParc.get(p.id) || null, sugestao: null,
      };
    }),
    ...avulsos.map((a: any): Recebimento => {
      const e: any = emp.get(a.company_id) || {};
      return {
        chave: `a-${a.id}`, tipo: "avulso", id: a.id, empresaId: a.company_id || null,
        cliente: a.custom_receiver_name || e.name || "Sem nome", documento: e.cnpj || "", email: e.email || "",
        descricao: a.description || "Recebimento avulso",
        valor: Number(a.amount) || 0,
        recebido: a.paid_amount != null ? Number(a.paid_amount) : null,
        vencimento: a.due_date || null, pagoEm: a.paid_date || null, quitado: !!a.paid_date, dia: null,
        nota: notaAv.get(a.id) || null, sugestao: null,
      };
    }),
    ...notasSoltasDoMes.map((n: any): Recebimento => {
      const dia = diaLocal(n.issued_at || n.created_at);
      return {
        chave: `n-${n.id}`, tipo: "nota", id: n.id, empresaId: n.company_id || null,
        cliente: n.tomador_name || "Sem nome", documento: n.tomador_document || "", email: n.tomador_email || "",
        descricao: n.service_description || "Nota fiscal de serviço",
        valor: (n.amount_cents || 0) / 100, recebido: null,
        vencimento: null, pagoEm: null, quitado: false, dia,
        nota: n, sugestao: null,
      };
    }),
  ];
  linhas.forEach((l) => {
    if (l.tipo !== "nota") l.dia = criterio === "pago" ? l.pagoEm : criterio === "vencimento" ? l.vencimento : (l.pagoEm || l.vencimento);
    if (!l.nota) l.sugestao = sugerir(l);
  });
  return linhas.sort((x, y) => (x.dia || "9999").localeCompare(y.dia || "9999") || x.cliente.localeCompare(y.cliente));
}

export function NfConciliacao({
  visao,
  versao = 0,
  mesInicial,
  filtroInicial,
  criterioInicial,
  onEmitir,
  onVerNota,
}: {
  visao: "recebimentos" | "pagamentos";
  /** muda quando uma nota é emitida fora daqui, pra recarregar */
  versao?: number;
  /** vindo do painel: abre direto no mês e no filtro clicados */
  mesInicial?: string;
  filtroInicial?: Filtro;
  criterioInicial?: Criterio;
  onEmitir: (inicial: InicialNfse) => void;
  onVerNota: (nota: any) => void;
}) {
  const visor = useVisualizarAnexo();
  const [mes, setMes] = useState(() => mesInicial || mesAtual());
  const [criterio, setCriterio] = useState<Criterio>(criterioInicial || (visao === "recebimentos" ? "tudo" : "pago"));
  const [filtro, setFiltro] = useState<Filtro>(filtroInicial || "todos");
  const montado = useRef(false);
  const [busca, setBusca] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [recebimentos, setRecebimentos] = useState<Recebimento[]>([]);
  const [pagamentos, setPagamentos] = useState<Pagamento[]>([]);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [confirmaLote, setConfirmaLote] = useState(false);
  const pedido = useRef(0);
  const arquivo = useRef<HTMLInputElement>(null);
  const alvoUpload = useRef<Pagamento | null>(null);

  const ini = `${mes}-01`;
  const fim = `${somaMes(mes, 1)}-01`;

  const carregarRecebimentos = useCallback(() => carregarRecebimentosPeriodo(ini, fim, criterio), [criterio, ini, fim]);

  const carregarPagamentos = useCallback(async (): Promise<Pagamento[]> => {
    const contas = await buscarTudo(() => {
      const q = (supabase as any).from("financial_payables")
        .select("id, supplier_name, description, amount, paid_amount, due_date, paid_date, status, category_id, nf_path, nf_name, nf_dispensada");
      return criterio === "pago"
        ? q.gte("paid_date", ini).lt("paid_date", fim).order("paid_date", { ascending: true })
        : q.gte("due_date", ini).lt("due_date", fim).not("status", "in", "(cancelled,canceled)").order("due_date", { ascending: true });
    });
    const idsCat = [...new Set(contas.map((c) => c.category_id).filter(Boolean))] as string[];
    const cats = idsCat.length ? await buscarPorIds("financial_categories", "id, name", "id", idsCat) : [];
    const cat = new Map(cats.map((c: any) => [c.id, c.name]));
    return contas.map((c: any): Pagamento => ({
      id: c.id,
      fornecedor: c.supplier_name || "Sem fornecedor",
      descricao: c.description || "",
      categoria: (cat.get(c.category_id) as string) || "",
      valor: Number(c.amount) || 0,
      pago: c.paid_amount != null ? Number(c.paid_amount) : null,
      vencimento: c.due_date || null, pagoEm: c.paid_date || null, quitado: !!c.paid_date,
      nfPath: c.nf_path || null, nfName: c.nf_name || null, dispensada: !!c.nf_dispensada,
    }));
  }, [criterio, ini, fim]);

  const carregar = useCallback(async () => {
    const n = ++pedido.current;
    setCarregando(true);
    setErro(null);
    try {
      if (visao === "recebimentos") {
        const l = await carregarRecebimentos();
        if (n === pedido.current) setRecebimentos(l);
      } else {
        const l = await carregarPagamentos();
        if (n === pedido.current) setPagamentos(l);
      }
    } catch (e: any) {
      console.error("[nf-conciliacao]", e);
      if (n === pedido.current) setErro(e?.message || "Não consegui carregar.");
    } finally {
      if (n === pedido.current) setCarregando(false);
    }
  }, [visao, carregarRecebimentos, carregarPagamentos]);

  useEffect(() => { carregar(); }, [carregar, versao]);
  useEffect(() => {
    if (!montado.current) { montado.current = true; return; }
    setFiltro("todos"); setBusca("");
    setCriterio(visao === "recebimentos" ? "tudo" : "pago");
  }, [visao]);
  useEffect(() => { setConfirmaLote(false); }, [busca, filtro, mes, criterio, visao]);

  // ── recebimentos: vincular nota já emitida ──
  const vincular = async (r: Recebimento) => {
    if (!r.sugestao) return;
    setOcupado(r.chave);
    const campo = r.tipo === "parcela" ? { invoice_id: r.id, company_id: r.empresaId } : { receivable_id: r.id };
    const { data, error } = await (supabase as any).from("nfse_records").update(campo).eq("id", r.sugestao.id).select("id");
    setOcupado(null);
    if (error || !data?.length) { toast.error(error?.message || "Não consegui vincular: sem permissão."); return; }
    toast.success(`NF ${r.sugestao.number || ""} vinculada a este recebimento`);
    carregar();
  };

  // ── pagamentos: NF do fornecedor ──
  const escolherArquivo = (p: Pagamento) => { alvoUpload.current = p; arquivo.current?.click(); };
  const enviarNf = async (file: File) => {
    const p = alvoUpload.current;
    if (!p) return;
    if (file.size > 15 * 1024 * 1024) { toast.error("O arquivo passa de 15 MB"); return; }
    setOcupado(p.id);
    try {
      const limpo = file.name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80);
      const path = `payables/${p.id}/nf-${Date.now()}-${limpo}`;
      const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined });
      if (upErr) throw upErr;
      const { data, error } = await (supabase as any).from("financial_payables")
        .update({ nf_path: path, nf_name: file.name, nf_dispensada: false }).eq("id", p.id).select("id");
      if (error || !data?.length) {
        await supabase.storage.from(BUCKET).remove([path]);
        throw error || new Error("sem permissão pra gravar no lançamento");
      }
      if (p.nfPath) await supabase.storage.from(BUCKET).remove([p.nfPath]);
      setPagamentos((l) => l.map((x) => (x.id === p.id ? { ...x, nfPath: path, nfName: file.name, dispensada: false } : x)));
      toast.success("NF anexada");
    } catch (e: any) {
      toast.error("Não consegui anexar: " + (e?.message || "erro"));
    } finally { setOcupado(null); }
  };
  const removerNf = async (p: Pagamento) => {
    if (!p.nfPath) return;
    setOcupado(p.id);
    const { data, error } = await (supabase as any).from("financial_payables").update({ nf_path: null, nf_name: null }).eq("id", p.id).select("id");
    if (error || !data?.length) { setOcupado(null); toast.error(error?.message || "Não consegui remover: sem permissão."); return; }
    await supabase.storage.from(BUCKET).remove([p.nfPath]);
    setPagamentos((l) => l.map((x) => (x.id === p.id ? { ...x, nfPath: null, nfName: null } : x)));
    setOcupado(null);
    toast.success("NF removida");
  };
  const dispensar = async (p: Pagamento, v: boolean) => {
    setOcupado(p.id);
    const { data, error } = await (supabase as any).from("financial_payables").update({ nf_dispensada: v }).eq("id", p.id).select("id");
    setOcupado(null);
    if (error || !data?.length) { toast.error(error?.message || "Não consegui marcar: sem permissão."); return; }
    setPagamentos((l) => l.map((x) => (x.id === p.id ? { ...x, dispensada: v } : x)));
  };

  // Em lote: o que a busca trouxe e está sem NF vira "não precisa" (taxas do Asaas, folha, imposto).
  const dispensarLote = async (ids: string[]) => {
    setOcupado("lote");
    try {
      for (let i = 0; i < ids.length; i += 150) {
        const { error } = await (supabase as any).from("financial_payables")
          .update({ nf_dispensada: true }).in("id", ids.slice(i, i + 150)).is("nf_path", null);
        if (error) throw error;
      }
      toast.success(`${ids.length} pagamento${ids.length === 1 ? "" : "s"} marcado${ids.length === 1 ? "" : "s"} como "não precisa de NF"`);
    } catch (e: any) {
      toast.error("Não consegui marcar todos: " + (e?.message || "erro"));
    } finally {
      setOcupado(null);
      setConfirmaLote(false);
      carregar();
    }
  };

  // ── resumo e filtro ──
  const ehReceb = visao === "recebimentos";
  const estado = (x: any): Filtro => {
    if (ehReceb) return x.nota ? "com" : "sem";
    return x.nfPath ? "com" : x.dispensada ? "dispensa" : "sem";
  };
  const valorDe = (x: any) => {
    const pago = (ehReceb ? x.recebido : x.pago) as number | null;
    if (criterio === "pago") return pago ?? (x.valor as number);
    if (criterio === "tudo") return x.quitado ? pago ?? (x.valor as number) : (x.valor as number);
    return x.valor as number;
  };
  const base: any[] = ehReceb ? recebimentos : pagamentos;
  const resumo = useMemo(() => {
    const r: Record<Filtro, { n: number; v: number }> = { todos: { n: 0, v: 0 }, sem: { n: 0, v: 0 }, com: { n: 0, v: 0 }, dispensa: { n: 0, v: 0 } };
    for (const x of base) { const e = estado(x), v = valorDe(x); r.todos.n++; r.todos.v += v; r[e].n++; r[e].v += v; }
    return r;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, criterio, ehReceb]);
  const lista = useMemo(() => {
    const b = norm(busca);
    return base.filter((x) => (filtro === "todos" || estado(x) === filtro)
      && (!b || norm(`${x.cliente || x.fornecedor} ${x.descricao} ${x.categoria || ""}`).includes(b)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, filtro, busca, ehReceb]);

  const cartoes: { id: Filtro; nome: string; cor: string }[] = [
    { id: "todos", nome: ehReceb ? "Recebimentos" : "Pagamentos", cor: "" },
    { id: "sem", nome: ehReceb ? "Sem NF emitida" : "Sem NF anexada", cor: "text-[#F40505]" },
    { id: "com", nome: ehReceb ? "Com NF emitida" : "Com NF anexada", cor: "text-emerald-600 dark:text-emerald-400" },
    ...(ehReceb ? [] : [{ id: "dispensa" as Filtro, nome: "Não precisa de NF", cor: "text-muted-foreground" }]),
  ];
  const ehMesAtual = mes >= mesAtual();
  const idsLote = !ehReceb && busca.trim() ? (lista as Pagamento[]).filter((p) => !p.nfPath && !p.dispensada).map((p) => p.id) : [];

  return (
    <div className="space-y-4">
      {visor.janela}
      <input
        ref={arquivo} type="file" className="hidden" accept="application/pdf,image/*,.xml"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) enviarNf(f); }}
      />

      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <div className="flex items-center gap-1 self-start rounded-lg border bg-card p-1">
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setMes(somaMes(mes, -1))} title="Mês anterior">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="min-w-[132px] text-center text-sm font-semibold">{rotuloMes(mes)}</span>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setMes(somaMes(mes, 1))} disabled={ehMesAtual} title="Mês seguinte">
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <SearchableSelect
          value={criterio}
          onValueChange={(v) => setCriterio(v === "vencimento" ? "vencimento" : v === "tudo" && ehReceb ? "tudo" : v === "pago" ? "pago" : criterio)}
          options={[
            ...(ehReceb ? [{ value: "tudo", label: "Tudo do mês" }] : []),
            { value: "pago", label: ehReceb ? "Recebidos no mês" : "Pagos no mês" },
            { value: "vencimento", label: "Com vencimento no mês" },
          ]}
          placeholder="Critério"
          className="h-10 lg:w-[230px]"
        />
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search" name="nf-busca" autoComplete="off" value={busca} onChange={(e) => setBusca(e.target.value)}
            placeholder={ehReceb ? "Buscar cliente ou descrição" : "Buscar fornecedor, descrição ou categoria"} className="h-10 pl-9"
          />
        </div>
        <Button variant="outline" size="sm" className="h-10 self-start" onClick={carregar} disabled={carregando}>
          <RefreshCw className={cn("mr-2 h-4 w-4", carregando && "animate-spin")} />
          Atualizar
        </Button>
      </div>

      <div className={cn("grid gap-2", ehReceb ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-2 lg:grid-cols-4")}>
        {cartoes.map((c) => (
          <button
            key={c.id} type="button" onClick={() => setFiltro(c.id)}
            className={cn(
              "rounded-xl border bg-card px-4 py-3 text-left transition-colors hover:bg-muted/40",
              filtro === c.id && "border-[#082B48] shadow-[inset_0_-3px_0_#F40505] dark:border-white/50",
            )}
          >
            <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">{c.nome}</div>
            <div className={cn("mt-1 text-2xl font-bold leading-none", c.cor)}>{resumo[c.id].n}</div>
            <div className="mt-1 text-xs text-muted-foreground">{brl(resumo[c.id].v)}</div>
          </button>
        ))}
      </div>

      {idsLote.length > 1 && (
        <div className="flex flex-col gap-2 rounded-xl border border-dashed px-4 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between">
          <span className="text-muted-foreground">
            A busca trouxe <b className="text-foreground">{idsLote.length} pagamentos sem NF</b>. Se nenhum deles tem nota (taxa, folha, imposto), marque todos de uma vez.
          </span>
          {confirmaLote ? (
            <span className="flex shrink-0 items-center gap-1.5">
              <span className="text-xs text-muted-foreground">Marcar os {idsLote.length}?</span>
              <Button variant="outline" size="sm" className="h-8" disabled={ocupado === "lote"} onClick={() => setConfirmaLote(false)}>Não</Button>
              <Button size="sm" className="h-8" disabled={ocupado === "lote"} onClick={() => dispensarLote(idsLote)}>
                {ocupado === "lote" && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />} Sim, marcar
              </Button>
            </span>
          ) : (
            <Button variant="outline" size="sm" className="h-8 shrink-0" onClick={() => setConfirmaLote(true)}>
              <Ban className="mr-1 h-3.5 w-3.5" /> Marcar os {idsLote.length} como "não precisa"
            </Button>
          )}
        </div>
      )}

      {erro && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          Não consegui carregar. {erro}
        </div>
      )}

      {carregando && base.length === 0 ? (
        <div className="flex items-center justify-center rounded-xl border py-14 text-sm text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Carregando
        </div>
      ) : !erro && lista.length === 0 ? (
        <div className="rounded-xl border border-dashed px-4 py-12 text-center text-sm text-muted-foreground">
          {base.length === 0
            ? `Nenhum ${ehReceb ? "recebimento" : "pagamento"} ${criterio === "pago" ? (ehReceb ? "recebido" : "pago") : criterio === "tudo" ? "nem nota" : "com vencimento"} em ${rotuloMes(mes)}.`
            : "Nada com esse filtro."}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card">
          <div className="hidden grid-cols-[84px_minmax(0,1.5fr)_minmax(0,1.6fr)_110px_300px] gap-3 border-b px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground lg:grid">
            <span>{criterio === "pago" ? (ehReceb ? "Recebido" : "Pago") : criterio === "tudo" ? "Data" : "Vence"}</span>
            <span>{ehReceb ? "Cliente" : "Fornecedor"}</span>
            <span>Descrição</span>
            <span className="text-right">Valor</span>
            <span className="text-right">Nota fiscal</span>
          </div>
          {ehReceb
            ? (lista as Recebimento[]).map((r) => (
              <div key={r.chave} className="grid grid-cols-1 gap-x-3 gap-y-1.5 border-b px-4 py-3 last:border-b-0 lg:grid-cols-[84px_minmax(0,1.5fr)_minmax(0,1.6fr)_110px_300px] lg:items-center">
                <div className="text-sm tabular-nums text-muted-foreground">
                  {dataBr(r.dia)}
                  {criterio !== "pago" && (
                    <span className={cn("ml-2 text-[11px] lg:ml-0 lg:block", r.tipo === "nota" ? "text-muted-foreground" : r.quitado ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400")}>
                      {r.tipo === "nota" ? "emitida" : r.quitado ? "pago" : "em aberto"}
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">{r.cliente}</div>
                  {r.tipo === "avulso" && <div className="text-[11px] text-muted-foreground">recebimento avulso</div>}
                  {r.tipo === "nota" && <div className="text-[11px] text-muted-foreground">nota sem recebimento ligado</div>}
                </div>
                <div className="min-w-0 truncate text-sm text-muted-foreground" title={r.descricao}>{r.descricao}</div>
                <div className="text-sm font-semibold tabular-nums lg:text-right">
                  {brl(valorDe(r))}
                  {criterio !== "vencimento" && r.quitado && r.recebido != null && Math.abs(r.recebido - r.valor) > 0.005 && (
                    <div className="text-[11px] font-normal text-muted-foreground">cobrado {brl(r.valor)}</div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 lg:justify-end">
                  {r.nota ? (
                    <>
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" /> NF {r.nota.number || "emitida"}
                      </span>
                      <Button variant="ghost" size="sm" className="h-8 px-2" onClick={() => onVerNota(r.nota)}>
                        <Eye className="mr-1 h-3.5 w-3.5" /> Ver
                      </Button>
                    </>
                  ) : (
                    <>
                      {r.sugestao && (
                        <Button
                          variant="outline" size="sm" className="h-8 px-2" disabled={ocupado === r.chave} onClick={() => vincular(r)}
                          title={`A NF ${r.sugestao.number || ""} foi emitida pra ${r.sugestao.tomador_name || "este cliente"} com o mesmo valor e está sem vínculo. Se for desta cobrança, vincule em vez de emitir outra.`}
                        >
                          {ocupado === r.chave ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Link2 className="mr-1 h-3.5 w-3.5" />}
                          Vincular NF {r.sugestao.number || ""}
                        </Button>
                      )}
                      <Button
                        size="sm" className="h-8 px-2.5"
                        onClick={() => onEmitir(r.tipo === "parcela" && r.empresaId
                          ? { empresaId: r.empresaId, parcelaId: r.id }
                          : { receivableId: r.tipo === "avulso" ? r.id : undefined, descricao: r.descricao, valor: r.valor, nome: r.cliente, documento: r.documento, email: r.email })}
                      >
                        <FileText className="mr-1 h-3.5 w-3.5" /> Emitir NF
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ))
            : (lista as Pagamento[]).map((p) => (
              <div key={p.id} className="grid grid-cols-1 gap-x-3 gap-y-1.5 border-b px-4 py-3 last:border-b-0 lg:grid-cols-[84px_minmax(0,1.5fr)_minmax(0,1.6fr)_110px_300px] lg:items-center">
                <div className="text-sm tabular-nums text-muted-foreground">
                  {dataBr(criterio === "pago" ? p.pagoEm : p.vencimento)}
                  {criterio === "vencimento" && (
                    <span className={cn("ml-2 text-[11px] lg:ml-0 lg:block", p.quitado ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400")}>
                      {p.quitado ? "pago" : "em aberto"}
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">{p.fornecedor}</div>
                  {p.categoria && <div className="truncate text-[11px] text-muted-foreground">{p.categoria}</div>}
                </div>
                <div className="min-w-0 truncate text-sm text-muted-foreground" title={p.descricao}>{p.descricao || "–"}</div>
                <div className="text-sm font-semibold tabular-nums lg:text-right">{brl(valorDe(p))}</div>
                <div className="flex flex-wrap items-center gap-1.5 lg:justify-end">
                  {ocupado === p.id && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                  {p.nfPath ? (
                    <>
                      <button
                        type="button" title={`Abrir ${p.nfName || "NF"}`}
                        onClick={() => visor.abrir({ nome: p.nfName || "NF", bucket: BUCKET, path: p.nfPath! })}
                        className="inline-flex max-w-[190px] items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-400"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{p.nfName || "NF anexada"}</span>
                      </button>
                      <Button variant="ghost" size="sm" className="h-8 px-2" disabled={ocupado === p.id} onClick={() => escolherArquivo(p)}>Trocar</Button>
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" disabled={ocupado === p.id} onClick={() => removerNf(p)} title="Remover a NF">
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </>
                  ) : p.dispensada ? (
                    <>
                      <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-1 text-xs font-medium text-muted-foreground">
                        <Ban className="h-3.5 w-3.5" /> Não precisa de NF
                      </span>
                      <Button variant="ghost" size="sm" className="h-8 px-2" disabled={ocupado === p.id} onClick={() => dispensar(p, false)}>
                        <Undo2 className="mr-1 h-3.5 w-3.5" /> Desfazer
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        variant="ghost" size="sm" className="h-8 px-2 text-muted-foreground" disabled={ocupado === p.id} onClick={() => dispensar(p, true)}
                        title="Folha, imposto, tarifa e outros pagamentos que não têm nota"
                      >
                        Não precisa
                      </Button>
                      <Button size="sm" className="h-8 px-2.5" disabled={ocupado === p.id} onClick={() => escolherArquivo(p)}>
                        <Paperclip className="mr-1 h-3.5 w-3.5" /> Anexar NF
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ))}
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        {ehReceb
          ? "Tudo do mês junta o que foi recebido, o que vence e toda nota emitida no mês, mesmo de parcela ainda não paga. Nota cancelada ou com erro não conta como emitida."
          : "A NF fica guardada no lançamento, separada do boleto. PDF, imagem ou XML, até 15 MB."}
      </p>
    </div>
  );
}
