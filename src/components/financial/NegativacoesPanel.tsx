import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ExternalLink, Eye, EyeOff, Loader2, MessageSquare, Pencil, RefreshCw, Scale, Search, Send, ShieldAlert, ShieldOff } from "lucide-react";

// Negativações (Serasa) da conta Asaas, lidas na hora pela função asaas-negativacoes (23/12/2026).
// 30/12/2026, Fabrício: a tela mostra só quem está negativado de fato ou já em atraso (com ou sem negativação
// ligada), e a parcela em atraso tem o botão de negativar aqui mesmo. Negativação ligada em parcela que ainda
// não venceu fica fora da visão padrão (filtro "Ligada, ainda não venceu").
// Botão Ignorar: a linha some de todas as visões e só aparece no filtro "Ignorados".
// 31/12/2026, Fabrício: dois avisos ao cliente. "Vai ser negativado" é a regra da véspera na régua; "foi
// negativado" sai sozinho no dia em que a negativação entra em "Em negativação" e diz o CPF ou CNPJ. Os dois
// textos aparecem e são editados aqui; cada linha mostra o aviso que já saiu e tem o botão de avisar à mão.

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
  parcela_situacao?: string | null;
  chave_ignorar?: string;
  ignorado?: boolean;
  aviso?: { situacao: string; motivo: string | null; em_negativacao_em: string | null; passa_a_valer_em: string | null; enviado_em: string | null } | null;
  aviso_vespera_em?: string | null;
  envios?: Envio[];
}

interface Envio { tipo: "vai" | "foi"; canal: "whatsapp" | "email"; status: string; motivo: string | null; em: string }
interface CanalPrevia { status: string; destino: string | null; motivo: string | null }

interface Mensagens {
  vespera: { ativo: boolean; texto: string; dias: number; hora: number; numero: string | null } | null;
  efetivada: { ativo: boolean; texto: string; numero: string | null; desde: string | null };
  email: string | null;
}

interface Previa {
  linha: Linha;
  ok: boolean;
  status: string;
  motivo: string | null;
  tipo: "vai" | "foi";
  mensagem: string;
  original: string;
  telefone: string | null;
  instancia: string | null;
  email: CanalPrevia | null;
  remetente: string | null;
}

const VARIAVEIS: Record<"vespera" | "efetivada", string[]> = {
  vespera: ["{{nome_cliente}}", "{{descricao}}", "{{valor}}", "{{vencimento}}", "{{multa}}", "{{juros}}", "{{total_atualizado}}", "{{link_pagamento}}"],
  efetivada: ["{{nome_cliente}}", "{{tipo_documento}}", "{{documento}}", "{{descricao}}", "{{valor}}", "{{vencimento}}", "{{link_pagamento}}"],
};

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
  negId: string | null;
  avisoSit: string | null;
  avisoMotivo: string | null;
  passaAValer: string | null;
  avisoEm: string | null;
  vesperaEm: string | null;
  envios: Envio[];
  pagaNoNexus: boolean;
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
const dataHora = (d: string | null | undefined) =>
  d ? new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", " às") : "";
const foneBr = (f: string | null | undefined) => {
  const n = String(f || "").replace(/\D/g, "").replace(/^55/, "");
  return n.length >= 10 ? `(${n.slice(0, 2)}) ${n.slice(2, n.length - 4)}-${n.slice(-4)}` : String(f || "");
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
  const [msgs, setMsgs] = useState<Mensagens | null>(null);
  const [editando, setEditando] = useState<{ tipo: "vespera" | "efetivada"; texto: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [previa, setPrevia] = useState<Previa | null>(null);

  const carregarMsgs = useCallback(async () => {
    try {
      const { data, error } = await supabase.functions.invoke("asaas-negativacoes", { body: { action: "mensagens" } });
      if (error) throw error;
      if (data?.ok) setMsgs({ vespera: data.vespera || null, efetivada: data.efetivada, email: data.email || null });
    } catch { /* o bloco dos avisos só não aparece */ }
  }, []);
  useEffect(() => { carregarMsgs(); }, [carregarMsgs]);

  const salvarMsg = async (tipo: "vespera" | "efetivada", mud: { ativo?: boolean; texto?: string }) => {
    setSalvando(true);
    try {
      const { data, error } = await supabase.functions.invoke("asaas-negativacoes", { body: { action: "salvar_mensagens", [tipo]: mud } });
      if (error) throw error;
      if (!data?.ok) throw new Error(data?.error || "Não gravou");
      await carregarMsgs();
      toast.success(mud.texto !== undefined ? "Texto do aviso salvo" : mud.ativo ? "Aviso ligado" : "Aviso desligado");
      return true;
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : "Não consegui gravar");
      return false;
    } finally {
      setSalvando(false);
    }
  };

  // Aviso de negativado à mão: primeiro mostra para quem vai e o texto; só envia depois do sim.
  const abrirPrevia = async (l: Linha) => {
    if (!l.negId) return;
    setAgindo(l.chave);
    try {
      const { data, error } = await supabase.functions.invoke("asaas-negativacoes", { body: { action: "avisar_negativado", id: l.negId, dry_run: true } });
      if (error) throw error;
      if (!data?.mensagem && !data?.ok) { toast.error(data?.motivo || data?.error || "Não dá para avisar essa negativação"); return; }
      setPrevia({ linha: l, ok: !!data.ok, status: data.status, motivo: data.motivo || null, tipo: data.tipo === "vai" ? "vai" : "foi", mensagem: data.mensagem || "", original: data.mensagem || "",
        telefone: data.telefone || null, instancia: data.instancia || null, email: data.email || null, remetente: data.remetente || null });
    } catch (e) {
      toast.error("Não consegui montar o aviso" + (e instanceof Error && e.message ? `: ${e.message}` : ""));
    } finally {
      setAgindo(null);
    }
  };
  const enviarAviso = async () => {
    if (!previa?.linha.negId) return;
    const l = previa.linha;
    const proprio = previa.mensagem.trim() !== previa.original.trim() ? previa.mensagem.trim() : undefined;
    setPrevia(null);
    setAgindo(l.chave);
    try {
      const { data, error } = await supabase.functions.invoke("asaas-negativacoes", { body: { action: "avisar_negativado", id: l.negId, ...(proprio ? { mensagem: proprio } : {}) } });
      if (error) throw error;
      const zap = data?.status === "enviado";
      const mail = data?.email?.status === "enviado";
      if (zap && mail) toast.success(`Aviso enviado para ${l.nome} por WhatsApp e e-mail`);
      else if (zap) toast.success(`Aviso enviado para ${l.nome} por WhatsApp${data?.email?.motivo ? `. E-mail não saiu: ${data.email.motivo}` : ""}`);
      else if (mail) toast.warning(`E-mail enviado para ${l.nome}. WhatsApp não saiu: ${data?.motivo || "sem motivo registrado"}`);
      else toast.error(data?.motivo || data?.error || "O aviso não saiu");
      await carregar();
    } catch (e) {
      toast.error("O aviso não saiu" + (e instanceof Error && e.message ? `: ${e.message}` : ""));
    } finally {
      setAgindo(null);
    }
  };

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
        negId: i.id,
        avisoSit: i.aviso?.situacao || null,
        avisoMotivo: i.aviso?.motivo || null,
        passaAValer: i.aviso?.passa_a_valer_em || null,
        avisoEm: i.aviso?.enviado_em || null,
        vesperaEm: i.aviso_vespera_em || null,
        envios: i.envios || [],
        // negativação viva no Asaas em cima de parcela que o Nexus já deu como paga: alguém precisa olhar
        pagaNoNexus: grupo !== "encerrada" && i.parcela_situacao === "paid",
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
      negId: null,
      avisoSit: null,
      avisoMotivo: null,
      passaAValer: null,
      avisoEm: null,
      vesperaEm: null,
      envios: [],
      pagaNoNexus: false,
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

  // O que já saiu (ou vai sair) de aviso para o cliente daquela linha.
  const avisos = (l: Linha): { texto: string; alerta?: boolean }[] => {
    const out: { texto: string; alerta?: boolean }[] = [];
    if (l.vesperaEm) out.push({ texto: `Aviso de véspera enviado em ${dataHora(l.vesperaEm)}` });
    for (const e of l.envios) {
      const qual = e.tipo === "vai" ? "Aviso de que vai ser negativado" : "Aviso de negativado";
      const canal = e.canal === "email" ? "e-mail" : "WhatsApp";
      if (e.status === "enviado") out.push({ texto: `${qual} enviado por ${canal} em ${dataHora(e.em)}` });
      else out.push({ texto: `${qual} não saiu por ${canal}: ${e.motivo || "motivo não registrado"}`, alerta: true });
    }
    if (l.situacao !== "PROCESSED" || l.envios.some((e) => e.tipo === "foi")) return out;
    if (l.avisoSit === "aguardando") out.push({ texto: "O aviso de negativado sai na próxima hora, em horário comercial." });
    else if (l.avisoSit === "anterior") out.push({ texto: "Já estava negativada antes do aviso automático. Para avisar, use o botão Avisar." });
    else if (l.avisoSit === "desligado") out.push({ texto: `Aviso de negativado não saiu: ${l.avisoMotivo || "motivo não registrado"}`, alerta: true });
    return out;
  };
  // Em negativação: aviso de que foi negativado. No prazo (pedido feito, ainda não enviado ao Serasa): aviso de que vai ser.
  const tipoAviso = (l: Linha): "vai" | "foi" | null => (l.situacao === "PROCESSED" ? "foi" : l.grupo === "prazo" ? "vai" : null);
  const podeAvisar = (l: Linha) => {
    const t = tipoAviso(l);
    return !!t && !!l.negId && !l.ignorado && !l.envios.some((e) => e.tipo === t && e.canal === "whatsapp" && e.status === "enviado");
  };

  const cartaoAviso = (tipo: "vespera" | "efetivada") => {
    const m = tipo === "vespera" ? msgs?.vespera : msgs?.efetivada;
    if (!m) return null;
    const quando = tipo === "vespera"
      ? `Sai sozinho às ${msgs?.vespera?.hora}h no ${msgs?.vespera?.dias}º dia de atraso, um dia antes de o Asaas enviar ao Serasa. Só vai para parcela com a negativação ligada. Para parcela que já passou desse dia, use o botão Avisar na linha: ele mostra o texto antes de enviar.`
      : `Sai sozinho no dia em que a negativação entra em "Em negativação" no Asaas e diz o CPF ou CNPJ negativado. Vai em horário comercial; se a parcela já estiver paga, o aviso não sai.`;
    return (
      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="flex items-center gap-2 font-medium">
                <MessageSquare className="h-4 w-4 shrink-0 text-primary" />
                {tipo === "vespera" ? "1. Vai ser negativado" : "2. Foi negativado"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{quando}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="text-xs text-muted-foreground">{m.ativo ? "Ligado" : "Desligado"}</span>
              <Switch checked={m.ativo} disabled={salvando} onCheckedChange={(v) => salvarMsg(tipo, { ativo: v })} aria-label={tipo === "vespera" ? "Ligar o aviso de que vai ser negativado" : "Ligar o aviso de que foi negativado"} />
            </div>
          </div>
          <div className="max-h-44 overflow-y-auto whitespace-pre-wrap break-words rounded-md border bg-muted/30 p-3 text-xs">{m.texto}</div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 break-words text-xs text-muted-foreground">
              {m.numero ? `Vai pelo WhatsApp ${m.numero}` : "Sem número de WhatsApp definido"}
              {tipo === "efetivada" && msgs?.email ? ` e por e-mail, de ${msgs.email}` : ""}
            </p>
            <Button size="sm" variant="outline" className="gap-1" onClick={() => setEditando({ tipo, texto: m.texto })}>
              <Pencil className="h-3.5 w-3.5" />
              Editar texto
            </Button>
          </div>
        </CardContent>
      </Card>
    );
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

      {msgs && (
        <div className="space-y-2">
          <p className="text-sm font-medium">Avisos ao cliente pelo WhatsApp</p>
          <div className="grid gap-3 lg:grid-cols-2">
            {cartaoAviso("vespera")}
            {cartaoAviso("efetivada")}
          </div>
        </div>
      )}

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
                        {l.pagaNoNexus && <p className="max-w-[320px] text-xs font-medium text-destructive">Atenção: no Nexus esta parcela consta como paga. Confira antes de manter a negativação.</p>}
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
                        {avisos(l).map((a) => (
                          <p key={a.texto} className={`mt-1 max-w-[260px] text-xs ${a.alerta ? "font-medium text-destructive" : "text-muted-foreground"}`}>{a.texto}</p>
                        ))}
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
                          {podeAvisar(l) && (
                            <Button size="sm" variant="outline" className="gap-1" disabled={agindo === l.chave} onClick={() => abrirPrevia(l)}
                              title={tipoAviso(l) === "vai" ? "Mandar ao cliente o aviso de que vai ser negativado. Antes de enviar, mostra o texto e para onde vai." : "Mandar ao cliente o aviso de que foi negativado. Antes de enviar, mostra o texto e para onde vai."}>
                              {agindo === l.chave ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                              Avisar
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

      <AlertDialog open={!!previa} onOpenChange={(aberto) => { if (!aberto) setPrevia(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Avisar {previa?.linha.nome} que {previa?.tipo === "vai" ? "vai ser" : "foi"} negativado?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3 text-sm text-muted-foreground">
                {previa?.telefone
                  ? <p>WhatsApp {previa.instancia || "do Financeiro"} para {foneBr(previa.telefone)}{previa.status === "ja_enviado" ? " (já enviado, não repete)" : ""}.</p>
                  : <p className="font-medium text-destructive">WhatsApp não vai: {previa?.motivo || "sem telefone para enviar"}.</p>}
                {previa?.remetente && (previa.email?.destino
                  ? <p className="break-words">E-mail de {previa.remetente} para {previa.email.destino}{previa.email.status === "ja_enviado" ? " (já enviado, não repete)" : ""}.</p>
                  : <p className="font-medium text-destructive">E-mail não vai: {previa.email?.motivo || "sem e-mail no cadastro"}.</p>)}
                {previa && (
                  <Textarea rows={11} value={previa.mensagem} onChange={(e) => setPrevia((p) => (p ? { ...p, mensagem: e.target.value } : p))} className="text-xs text-foreground" aria-label="Texto do aviso" />
                )}
                <p className="text-xs">Dá para ajustar o texto só para este envio.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            {previa?.ok && <AlertDialogAction disabled={previa.mensagem.trim().length < 20} onClick={enviarAviso}>Enviar aviso</AlertDialogAction>}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!editando} onOpenChange={(aberto) => { if (!aberto) setEditando(null); }}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{editando?.tipo === "vespera" ? "Texto do aviso: vai ser negativado" : "Texto do aviso: foi negativado"}</DialogTitle>
            <DialogDescription>
              O que está entre chaves é trocado pelo dado do cliente na hora do envio.
              {editando?.tipo === "efetivada" ? " {{documento}} é o CPF ou CNPJ negativado e precisa ficar no texto." : ""}
            </DialogDescription>
          </DialogHeader>
          <Textarea rows={13} value={editando?.texto || ""} onChange={(e) => setEditando((p) => (p ? { ...p, texto: e.target.value } : p))} className="text-sm" />
          <div className="flex flex-wrap gap-1.5">
            {editando && VARIAVEIS[editando.tipo].map((v) => (
              <button key={v} type="button" className="rounded border px-1.5 py-0.5 text-xs text-muted-foreground hover:text-foreground"
                title="Colocar no fim do texto" onClick={() => setEditando((p) => (p ? { ...p, texto: `${p.texto}${p.texto.endsWith(" ") || p.texto.endsWith("\n") || !p.texto ? "" : " "}${v}` } : p))}>
                {v}
              </button>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditando(null)}>Voltar</Button>
            <Button disabled={salvando || !editando} onClick={async () => { if (editando && await salvarMsg(editando.tipo, { texto: editando.texto })) setEditando(null); }}>
              {salvando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Salvar texto
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
