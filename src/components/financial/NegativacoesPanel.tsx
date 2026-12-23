import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { toast } from "sonner";
import { ExternalLink, Loader2, RefreshCw, Search, ShieldAlert } from "lucide-react";

// Negativações (Serasa) da conta Asaas, lidas na hora pela função asaas-negativacoes (23/12/2026).
// Só leitura: ativar ou cancelar negativação continua sendo feito no Asaas.

interface Negativacao {
  id: string;
  numero: string | null;
  situacao: string;
  situacao_nome: string;
  tipo: string;
  pedido_em: string | null;
  valor: number;
  valor_liquido: number | null;
  taxa: number | null;
  motivo_negada: string | null;
  cobranca: { id: string | null; vencimento?: string | null; valor?: number | null; situacao?: string | null; link?: string | null; descricao?: string | null };
  cliente: { id: string; nome: string | null; documento: string | null } | null;
  empresa: { id: string; nome: string; status: string | null } | null;
  parcela_id: string | null;
}

const ABERTAS = ["PENDING", "AWAITING_APPROVAL", "PROCESSED", "AWAITING_CANCELLATION"];

const COR: Record<string, string> = {
  PROCESSED: "bg-orange-600 text-white hover:bg-orange-600",
  PENDING: "bg-slate-500 text-white hover:bg-slate-500",
  AWAITING_APPROVAL: "bg-slate-500 text-white hover:bg-slate-500",
  AWAITING_CANCELLATION: "bg-amber-500 text-white hover:bg-amber-500",
  PAID: "bg-emerald-600 text-white hover:bg-emerald-600",
  PARTIALLY_PAID: "bg-emerald-600 text-white hover:bg-emerald-600",
  DENIED: "bg-red-700 text-white hover:bg-red-700",
  CANCELLED: "bg-red-700 text-white hover:bg-red-700",
};

const brl = (v: number | null | undefined) =>
  (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBr = (d: string | null | undefined) => {
  if (!d) return "";
  const [a, m, dia] = d.slice(0, 10).split("-");
  return dia && m && a ? `${dia}/${m}/${a}` : d;
};
const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function NegativacoesPanel() {
  const [itens, setItens] = useState<Negativacao[]>([]);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [atualizadoEm, setAtualizadoEm] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState("abertas");

  const carregar = useCallback(async (avisar = false) => {
    setLoading(true);
    setErro(null);
    try {
      const { data, error } = await supabase.functions.invoke("asaas-negativacoes", { body: {} });
      if (error) throw error;
      if (!data?.ok) throw new Error(data?.error || "O Asaas não respondeu");
      setItens((data.itens || []) as Negativacao[]);
      setAtualizadoEm(data.atualizado_em || null);
      if (avisar) toast.success("Lista atualizada com o Asaas");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErro(msg);
      if (avisar) toast.error("Não consegui ler as negativações no Asaas");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  const opcoes = useMemo(() => {
    const vistos = new Map<string, string>();
    for (const i of itens) vistos.set(i.situacao, i.situacao_nome);
    return [
      { value: "abertas", label: "Em aberto" },
      { value: "todas", label: "Todas" },
      ...[...vistos.entries()].map(([value, label]) => ({ value, label })),
    ];
  }, [itens]);

  const visiveis = useMemo(() => {
    const q = semAcento(busca.trim());
    return itens
      .filter((i) => (filtro === "todas" ? true : filtro === "abertas" ? ABERTAS.includes(i.situacao) : i.situacao === filtro))
      .filter((i) => {
        if (!q) return true;
        const alvo = semAcento(`${i.cliente?.nome || ""} ${i.empresa?.nome || ""} ${i.cliente?.documento || ""}`);
        return alvo.includes(q);
      })
      .sort((a, b) => (b.cobranca?.vencimento || "").localeCompare(a.cobranca?.vencimento || ""));
  }, [itens, busca, filtro]);

  const abertas = useMemo(() => itens.filter((i) => ABERTAS.includes(i.situacao)), [itens]);
  const emNegativacao = abertas.filter((i) => i.situacao === "PROCESSED");
  const aguardando = abertas.filter((i) => i.situacao !== "PROCESSED");
  const soma = (l: Negativacao[]) => l.reduce((s, i) => s + (Number(i.valor) || 0), 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-semibold">
            <ShieldAlert className="h-5 w-5 text-primary" />
            Negativação
          </h2>
          <p className="text-sm text-muted-foreground">
            Clientes negativados no Serasa pelo Asaas. A lista vem direto do Asaas
            {atualizadoEm ? `, lida às ${new Date(atualizadoEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : ""}.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => carregar(true)} disabled={loading} className="gap-2">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          Atualizar
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card><CardContent className="p-4">
          <p className="text-sm text-muted-foreground">Em negativação</p>
          <p className="text-2xl font-semibold">{emNegativacao.length}</p>
          <p className="text-sm text-muted-foreground">{brl(soma(emNegativacao))}</p>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <p className="text-sm text-muted-foreground">Aguardando o Serasa</p>
          <p className="text-2xl font-semibold">{aguardando.length}</p>
          <p className="text-sm text-muted-foreground">{brl(soma(aguardando))}</p>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <p className="text-sm text-muted-foreground">Total em aberto</p>
          <p className="text-2xl font-semibold">{brl(soma(abertas))}</p>
          <p className="text-sm text-muted-foreground">{abertas.length} {abertas.length === 1 ? "registro" : "registros"}</p>
        </CardContent></Card>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar por cliente, empresa ou documento" className="pl-9" />
        </div>
        <div className="w-full sm:w-64">
          <SearchableSelect value={filtro} onValueChange={(v) => setFiltro(v || "abertas")} options={opcoes} placeholder="Situação" />
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {erro ? (
            <div className="p-6 text-sm">
              <p className="font-medium text-destructive">Não consegui ler as negativações no Asaas.</p>
              <p className="mt-1 text-muted-foreground">{erro}</p>
            </div>
          ) : loading && itens.length === 0 ? (
            <div className="flex items-center justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
          ) : visiveis.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">
              {itens.length === 0 ? "Nenhuma negativação na conta do Asaas." : "Nenhuma negativação com esse filtro."}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Cliente</TableHead>
                    <TableHead>Tipo</TableHead>
                    <TableHead className="text-right">Valor</TableHead>
                    <TableHead>Vencimento</TableHead>
                    <TableHead>Pedido em</TableHead>
                    <TableHead>Situação</TableHead>
                    <TableHead className="w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visiveis.map((i) => (
                    <TableRow key={i.id}>
                      <TableCell>
                        <p className="font-medium">{i.cliente?.nome || i.empresa?.nome || "Cliente não identificado"}</p>
                        {i.empresa?.nome && i.empresa.nome !== i.cliente?.nome && (
                          <p className="text-xs text-muted-foreground">No Nexus: {i.empresa.nome}</p>
                        )}
                        {i.empresa && i.empresa.status && i.empresa.status !== "active" && (
                          <p className="text-xs text-muted-foreground">Cadastro inativo no Nexus</p>
                        )}
                        {!i.empresa && <p className="text-xs text-muted-foreground">Sem cadastro no Nexus com esse documento</p>}
                        {ABERTAS.includes(i.situacao) && !i.parcela_id && (
                          <p className="text-xs font-medium text-destructive">Sem parcela no Nexus</p>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{i.tipo}</TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        <p>{brl(i.valor)}</p>
                        {i.valor_liquido != null && i.valor_liquido !== i.valor && (
                          <p className="text-xs text-muted-foreground">Líquido {brl(i.valor_liquido)}</p>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{dataBr(i.cobranca?.vencimento)}</TableCell>
                      <TableCell className="whitespace-nowrap">{dataBr(i.pedido_em)}</TableCell>
                      <TableCell>
                        <Badge className={COR[i.situacao] || "bg-slate-500 text-white hover:bg-slate-500"}>{i.situacao_nome}</Badge>
                        {i.motivo_negada && <p className="mt-1 max-w-[260px] text-xs text-muted-foreground">{i.motivo_negada}</p>}
                      </TableCell>
                      <TableCell>
                        {i.cobranca?.link && (
                          <a href={i.cobranca.link} target="_blank" rel="noreferrer" title="Abrir a cobrança no Asaas" className="text-muted-foreground hover:text-foreground">
                            <ExternalLink className="h-4 w-4" />
                          </a>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
