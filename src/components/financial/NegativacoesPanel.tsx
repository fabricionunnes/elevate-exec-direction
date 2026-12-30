import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ExternalLink, Eye, EyeOff, Loader2, RefreshCw, Scale, Search, ShieldAlert, ShieldOff } from "lucide-react";

// Negativações (Serasa) da conta Asaas, lidas na hora pela função asaas-negativacoes (23/12/2026).
// 30/12/2026, Fabrício: a tela mostra só quem está negativado de fato ou já em atraso (com ou sem negativação
// ligada), e a parcela em atraso tem o botão de negativar aqui mesmo. Negativação ligada em parcela que ainda
// não venceu fica fora da visão padrão (filtro "Ligada, ainda não venceu").
// Botão Ignorar: a linha some de todas as visões e só aparece no filtro "Ignorados".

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
  chave_ignorar?: string;
  ignorado?: boolean;
}

interface Atrasada {
  parcela_id: string;
  empresa: { id: string; nome: string; status: string | null } | null;
  descricao: string | null;
  vencimento: string;
  valor: number;
  dias_atraso: number;
  tem_cobranca: boolean;
  link: string | null;
  pendencia: { status: string; motivo: string | null } | null;
  chave_ignorar?: string;
  ignorado?: boolean;
}

type Grupo = "negativado" | "prazo" | "sem" | "futura" | "encerrada";

interface Linha {
  chave: string;
  grupo: Grupo;
  nome: string;
  nomeNexus: string | null;
  inativa: boolean;
  semCadastro: boolean;
  semParcela: boolean;
  tipo: string;
  descricao: string | null;
  valor: number;
  liquido: number | null;
  vencimento: string | null;
  pedidoEm: string | null;
  situacao: string;
  situacaoNome: string;
  motivo: string | null;
  link: string | null;
  parcelaId: string | null;
  diasAtraso: number;
  chaveIgnorar: string | null;
  ignorado: boolean;
}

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

const FILTROS = [
  { value: "padrao", label: "Negativados e em atraso" },
  { value: "negativado", label: "Negativados" },
  { value: "prazo", label: "Em atraso, negativação ligada" },
  { value: "sem", label: "Em atraso, sem negativação" },
  { value: "futura", label: "Ligada, ainda não venceu" },
  { value: "encerrada", label: "Encerradas" },
  { value: "todas", label: "Todas" },
  { value: "ignorado", label: "Ignorados" },
];

const brl = (v: number | null | undefined) =>
  (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBr = (d: string | null | undefined) => {
  if (!d) return "";
  const [a, m, dia] = d.slice(0, 10).split("-");
  return dia && m && a ? `${dia}/${m}/${a}` : d;
};
const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const hojeIso = () => new Date().toLocaleDateString("sv-SE");
const diasEntre = (de: string, ate: string) => Math.round((Date.parse(ate) - Date.parse(de.slice(0, 10))) / 86400000);
const maisDias = (d: string, n: number) => new Date(Date.parse(d.slice(0, 10)) + n * 86400000).toISOString().slice(0, 10);

export function NegativacoesPanel() {
  const [itens, setItens] = useState<Negativacao[]>([]);
  const [atrasadas, setAtrasadas] = useState<Atrasada[]>([]);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [atualizadoEm, setAtualizadoEm] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState("padrao");
  const [confirmar, setConfirmar] = useState<{ linha: Linha; acao: "ligar" | "desligar" } | null>(null);
  const [agindo, setAgindo] = useState<string | null>(null);

  const carregar = useCallback(async (avisar = false) => {
    setLoading(true);
    setErro(null);
    try {
      const { data, error } = await supabase.functions.invoke("asaas-negativacoes", { body: {} });
      if (error) throw error;
      if (!data?.ok) throw new Error(data?.error || "O Asaas não respondeu");
      setItens((data.itens || []) as Negativacao[]);
      setAtrasadas((data.atrasadas || []) as Atrasada[]);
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

  const linhas = useMemo<Linha[]>(() => {
    const hoje = hojeIso();
    const doAsaas: Linha[] = itens.map((i) => {
      const venc = i.cobranca?.vencimento || null;
      const vencida = !!venc && venc.slice(0, 10) < hoje;
      const grupo: Grupo = ["PROCESSED", "AWAITING_CANCELLATION"].includes(i.situacao) ? "negativado"
        : ["PENDING", "AWAITING_APPROVAL"].includes(i.situacao) ? (vencida ? "prazo" : "futura")
        : "encerrada";
      return {
        chave: `n-${i.id}`,
        grupo,
        nome: i.cliente?.nome || i.empresa?.nome || "Cliente não identificado",
        nomeNexus: i.empresa?.nome && i.empresa.nome !== i.cliente?.nome ? i.empresa.nome : null,
        inativa: !!i.empresa && !!i.empresa.status && i.empresa.status !== "active",
        semCadastro: !i.empresa,
        semParcela: grupo !== "encerrada" && !i.parcela_id,
        tipo: i.tipo,
        descricao: i.cobranca?.descricao || null,
        valor: Number(i.valor) || 0,
        liquido: i.valor_liquido,
        vencimento: venc,
        pedidoEm: i.pedido_em,
        situacao: i.situacao,
        situacaoNome: i.situacao_nome,
        motivo: i.motivo_negada,
        link: i.cobranca?.link || null,
        parcelaId: i.parcela_id,
        diasAtraso: vencida && venc ? diasEntre(venc, hoje) : 0,
        chaveIgnorar: i.chave_ignorar || null,
        ignorado: !!i.ignorado,
      };
    });
    const doNexus: Linha[] = atrasadas.map((a) => ({
      chave: `p-${a.parcela_id}`,
      grupo: "sem",
      nome: a.empresa?.nome || "Empresa não identificada",
      nomeNexus: null,
      inativa: !!a.empresa?.status && a.empresa.status !== "active",
      semCadastro: false,
      semParcela: false,
      tipo: "Parcela em atraso",
      descricao: a.descricao,
      valor: Number(a.valor) || 0,
      liquido: null,
      vencimento: a.vencimento,
      pedidoEm: null,
      situacao: a.pendencia ? "PENDENCIA" : "ATRASO",
      situacaoNome: a.pendencia ? "Não foi possível negativar" : "Sem negativação",
      motivo: a.pendencia?.motivo || (!a.tem_cobranca ? "Parcela sem cobrança no Asaas" : null),
      link: a.link,
      parcelaId: a.parcela_id,
      diasAtraso: a.dias_atraso,
      chaveIgnorar: a.chave_ignorar || null,
      ignorado: !!a.ignorado,
    }));
    return [...doAsaas, ...doNexus];
  }, [itens, atrasadas]);

  const visiveis = useMemo(() => {
    const q = semAcento(busca.trim());
    const ordem: Record<Grupo, number> = { negativado: 0, prazo: 1, sem: 2, futura: 3, encerrada: 4 };
    return linhas
      // linha ignorada só aparece no filtro "Ignorados"
      .filter((l) => (filtro === "ignorado" ? l.ignorado : !l.ignorado))
      .filter((l) => (filtro === "todas" || filtro === "ignorado" ? true : filtro === "padrao" ? ["negativado", "prazo", "sem"].includes(l.grupo) : l.grupo === filtro))
      .filter((l) => !q || semAcento(`${l.nome} ${l.nomeNexus || ""} ${l.descricao || ""}`).includes(q))
      .sort((a, b) => ordem[a.grupo] - ordem[b.grupo] || (b.vencimento || "").localeCompare(a.vencimento || ""));
  }, [linhas, busca, filtro]);

  const doGrupo = (g: Grupo) => linhas.filter((l) => l.grupo === g && !l.ignorado);
  const soma = (l: Linha[]) => l.reduce((s, i) => s + i.valor, 0);
  const negativados = doGrupo("negativado");
  const noPrazo = doGrupo("prazo");
  const semNeg = doGrupo("sem");

  const executar = async () => {
    if (!confirmar?.linha.parcelaId) return;
    const { linha, acao } = confirmar;
    setConfirmar(null);
    setAgindo(linha.chave);
    try {
      const { data, error } = await supabase.functions.invoke("asaas-negativacoes", {
        body: { action: acao === "ligar" ? "ativar_parcela" : "desativar_parcela", invoice_id: linha.parcelaId },
      });
      if (error) throw error;
      if (data?.ok) toast.success(acao === "ligar" ? `Negativação ligada para ${linha.nome}` : `Negativação desligada para ${linha.nome}`);
      else toast.error(data?.motivo || "O Asaas não aceitou");
      await carregar();
    } catch (e) {
      toast.error("Erro ao falar com o Asaas" + (e instanceof Error && e.message ? `: ${e.message}` : ""));
    } finally {
      setAgindo(null);
    }
  };

  // Ignorar só esconde a linha da visão padrão; nada muda no Asaas. Volta pelo filtro "Ignorados".
  const ignorar = async (l: Linha, valor: boolean) => {
    if (!l.chaveIgnorar) return;
    setAgindo(l.chave);
    try {
      const { data, error } = await supabase.functions.invoke("asaas-negativacoes", { body: { action: "ignorar", chave: l.chaveIgnorar, ignorar: valor } });
      if (error) throw error;
      if (!data?.ok) throw new Error(data?.error || "Não gravou");
      setItens((prev) => prev.map((i) => (i.chave_ignorar === l.chaveIgnorar ? { ...i, ignorado: valor } : i)));
      setAtrasadas((prev) => prev.map((a) => (a.chave_ignorar === l.chaveIgnorar ? { ...a, ignorado: valor } : a)));
      toast.success(valor ? `${l.nome} ignorado. Para ver de novo, filtre por Ignorados.` : `${l.nome} voltou para a lista`);
    } catch (e) {
      toast.error("Não consegui gravar" + (e instanceof Error && e.message ? `: ${e.message}` : ""));
    } finally {
      setAgindo(null);
    }
  };

  const selo = (l: Linha) => {
    if (l.grupo === "sem") {
      return <Badge variant="outline" className={l.situacao === "PENDENCIA" ? "border-amber-500 text-amber-600" : "border-red-500 text-red-600"}>{l.situacaoNome}</Badge>;
    }
    if (l.grupo === "prazo") return <Badge className="bg-amber-500 text-white hover:bg-amber-500">No prazo de negativação</Badge>;
    if (l.grupo === "futura") return <Badge className="bg-slate-500 text-white hover:bg-slate-500">Ligada, não venceu</Badge>;
    return <Badge className={COR[l.situacao] || "bg-slate-500 text-white hover:bg-slate-500"}>{l.situacaoNome}</Badge>;
  };

  const detalhe = (l: Linha) => {
    if (l.motivo) return l.motivo;
    if (l.grupo === "prazo" && l.vencimento) {
      const envio = maisDias(l.vencimento, 5);
      return envio > hojeIso() ? `Vai ao Serasa em ${dataBr(envio)}` : "Envio ao Serasa em andamento";
    }
    if (l.grupo === "futura" && l.vencimento) return `Só vai ao Serasa se atrasar 5 dias (${dataBr(maisDias(l.vencimento, 5))})`;
    return null;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-semibold">
            <ShieldAlert className="h-5 w-5 text-primary" />
            Negativação
          </h2>
          <p className="text-sm text-muted-foreground">
            Quem está negativado no Serasa e quem está em atraso. As negativações vêm direto do Asaas
            {atualizadoEm ? `, lidas às ${new Date(atualizadoEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : ""}.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => carregar(true)} disabled={loading} className="gap-2">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          Atualizar
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card><CardContent className="p-4">
          <p className="text-sm text-muted-foreground">Negativados</p>
          <p className="text-2xl font-semibold">{negativados.length}</p>
          <p className="text-sm text-muted-foreground">{brl(soma(negativados))}</p>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <p className="text-sm text-muted-foreground">Em atraso, no prazo de negativação</p>
          <p className="text-2xl font-semibold">{noPrazo.length}</p>
          <p className="text-sm text-muted-foreground">{brl(soma(noPrazo))}</p>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <p className="text-sm text-muted-foreground">Em atraso, sem negativação</p>
          <p className="text-2xl font-semibold">{semNeg.length}</p>
          <p className="text-sm text-muted-foreground">{brl(soma(semNeg))}</p>
        </CardContent></Card>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar por cliente, empresa ou parcela" className="pl-9" />
        </div>
        <div className="w-full sm:w-72">
          <SearchableSelect value={filtro} onValueChange={(v) => setFiltro(v || "padrao")} options={FILTROS} placeholder="Situação" />
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {erro ? (
            <div className="p-6 text-sm">
              <p className="font-medium text-destructive">Não consegui ler as negativações no Asaas.</p>
              <p className="mt-1 text-muted-foreground">{erro}</p>
            </div>
          ) : loading && linhas.length === 0 ? (
            <div className="flex items-center justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
          ) : visiveis.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">
              {linhas.length === 0 ? "Ninguém negativado nem em atraso." : "Nada com esse filtro."}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Cliente</TableHead>
                    <TableHead className="text-right">Valor</TableHead>
                    <TableHead>Vencimento</TableHead>
                    <TableHead>Pedido em</TableHead>
                    <TableHead>Situação</TableHead>
                    <TableHead className="text-right">Ação</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visiveis.map((l) => (
                    <TableRow key={l.chave}>
                      <TableCell>
                        <p className="font-medium">{l.nome}</p>
                        {l.descricao && <p className="text-xs text-muted-foreground">{l.descricao}</p>}
                        {l.nomeNexus && <p className="text-xs text-muted-foreground">No Nexus: {l.nomeNexus}</p>}
                        {l.inativa && <p className="text-xs text-muted-foreground">Cadastro inativo no Nexus</p>}
                        {l.semCadastro && <p className="text-xs text-muted-foreground">Sem cadastro no Nexus com esse documento</p>}
                        {l.semParcela && <p className="text-xs font-medium text-destructive">Sem parcela no Nexus</p>}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        <p>{brl(l.valor)}</p>
                        {l.liquido != null && l.liquido !== l.valor && (
                          <p className="text-xs text-muted-foreground">Líquido {brl(l.liquido)}</p>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <p>{dataBr(l.vencimento)}</p>
                        {l.diasAtraso > 0 && l.grupo !== "encerrada" && (
                          <p className="text-xs text-muted-foreground">{l.diasAtraso} {l.diasAtraso === 1 ? "dia" : "dias"} de atraso</p>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{dataBr(l.pedidoEm)}</TableCell>
                      <TableCell>
                        {selo(l)}
                        {detalhe(l) && <p className="mt-1 max-w-[260px] text-xs text-muted-foreground">{detalhe(l)}</p>}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-2">
                          {l.grupo === "sem" && l.parcelaId && !l.ignorado && (
                            <Button size="sm" className="gap-1" disabled={agindo === l.chave} onClick={() => setConfirmar({ linha: l, acao: "ligar" })}>
                              {agindo === l.chave ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Scale className="h-3.5 w-3.5" />}
                              Negativar
                            </Button>
                          )}
                          {(l.grupo === "prazo" || l.grupo === "futura") && l.parcelaId && !l.ignorado && (
                            <Button size="sm" variant="outline" className="gap-1" disabled={agindo === l.chave} onClick={() => setConfirmar({ linha: l, acao: "desligar" })}>
                              {agindo === l.chave ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldOff className="h-3.5 w-3.5" />}
                              Desligar
                            </Button>
                          )}
                          {l.chaveIgnorar && (
                            <Button size="sm" variant="ghost" className="gap-1 text-muted-foreground" disabled={agindo === l.chave}
                              title={l.ignorado ? "Voltar a mostrar na lista" : "Esconder da lista. Para ver de novo, filtre por Ignorados."}
                              onClick={() => ignorar(l, !l.ignorado)}>
                              {l.ignorado ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                              {l.ignorado ? "Mostrar de novo" : "Ignorar"}
                            </Button>
                          )}
                          {l.link && (
                            <a href={l.link} target="_blank" rel="noreferrer" title="Abrir a cobrança no Asaas" className="text-muted-foreground hover:text-foreground">
                              <ExternalLink className="h-4 w-4" />
                            </a>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={!!confirmar} onOpenChange={(aberto) => { if (!aberto) setConfirmar(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmar?.acao === "ligar" ? `Negativar ${confirmar.linha.nome}?` : `Desligar a negativação de ${confirmar?.linha.nome || ""}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmar?.acao === "ligar" ? (
                <>
                  Parcela de {brl(confirmar.linha.valor)} vencida em {dataBr(confirmar.linha.vencimento)}, com {confirmar.linha.diasAtraso} {confirmar.linha.diasAtraso === 1 ? "dia" : "dias"} de atraso.{" "}
                  {confirmar.linha.diasAtraso >= 5
                    ? "Ela já passou dos 5 dias de atraso: o Asaas envia ao Serasa em seguida e cobra a taxa da negativação nesse envio."
                    : `O Asaas envia ao Serasa no 5º dia de atraso (${dataBr(maisDias(confirmar.linha.vencimento || hojeIso(), 5))}) e só então cobra a taxa. Se o cliente pagar antes, nada acontece.`}
                </>
              ) : (
                <>A parcela de {brl(confirmar?.linha.valor)} deixa de ir ao Serasa. Ela continua em aberto e dá para ligar de novo depois.</>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={executar}>{confirmar?.acao === "ligar" ? "Negativar" : "Desligar"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
