import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Flame, Loader2, RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";

// Conversas do cliente no Airys, só leitura. Atualiza sozinho enquanto a tela está aberta.

interface Lead { nivel: "quente" | "morno" | "frio"; nota: number; motivo: string; proximo_passo: string }
interface Conversa {
  id: number; nome: string; telefone: string | null; vendedora: string | null; nao_lidas: number;
  encerrada: boolean; ultima_atividade: number; esperando_desde: number | null; pode_responder: boolean | null;
  previa: string; lead: Lead | null;
}
interface Mensagem {
  id: number; texto: string; de: "cliente" | "empresa" | "sistema"; interna: boolean; em: number;
  autor: string | null; anexos: { tipo: string; url: string }[];
}

const quando = (seg: number) =>
  new Date(seg * 1000).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

async function chamar(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke("airys-conversas", { body });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data;
}

const semAcento = (t: string, minusculo = true) => {
  const limpo = t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  return minusculo ? limpo.toLowerCase() : limpo;
};

export function ProjectAirysPanel({ companyId }: { companyId: string }) {
  const [conversas, setConversas] = useState<Conversa[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [semChave, setSemChave] = useState<string | null>(null);
  const [temMais, setTemMais] = useState(false);
  const [pendentes, setPendentes] = useState(0);
  const [analisando, setAnalisando] = useState(false);
  const [filtro, setFiltro] = useState<"todas" | "quentes" | "esperando">("todas");
  const [vendedora, setVendedora] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [aberta, setAberta] = useState<number | null>(null);
  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const fim = useRef<HTMLDivElement>(null);

  const carregar = useCallback(async () => {
    try {
      const d = await chamar({ action: "listar", company_id: companyId });
      if (d.sem_chave) { setSemChave(d.secret_name); return; }
      setSemChave(null);
      setConversas(d.conversas);
      setTemMais(d.tem_mais);
      setPendentes(d.pendentes);
      setErro(null);
    } catch (e: any) {
      setErro(e.message || "Não foi possível ler o Airys");
    } finally {
      setCarregando(false);
    }
  }, [companyId]);

  useEffect(() => {
    carregar();
    const t = setInterval(() => { if (!document.hidden) carregar(); }, 30000);
    return () => clearInterval(t);
  }, [carregar]);

  useEffect(() => {
    if (!aberta) return;
    let vivo = true;
    setMensagens([]);
    const ler = async () => {
      try {
        const d = await chamar({ action: "mensagens", company_id: companyId, conversation_id: aberta });
        if (vivo) setMensagens(d.mensagens || []);
      } catch (e: any) {
        if (vivo) setErro(e.message);
      }
    };
    ler();
    const t = setInterval(() => { if (!document.hidden) ler(); }, 10000);
    return () => { vivo = false; clearInterval(t); };
  }, [aberta, companyId]);

  const ultimaId = mensagens[mensagens.length - 1]?.id;
  useEffect(() => { fim.current?.scrollIntoView({ block: "nearest" }); }, [ultimaId]);

  const analisar = async () => {
    setAnalisando(true);
    try {
      // Vai em lotes; para se um lote não avançar
      for (let i = 0; i < 20; i++) {
        const d = await chamar({ action: "analisar", company_id: companyId });
        setPendentes(d.restantes);
        await carregar();
        if (!d.restantes || !d.feitas) {
          if (d.falhas) toast.error(`${d.falhas} conversa(s) não puderam ser analisadas`);
          break;
        }
      }
    } catch (e: any) {
      toast.error(e.message || "Não foi possível analisar");
    } finally {
      setAnalisando(false);
    }
  };

  // O Airys pode ter a mesma pessoa cadastrada com e sem acento (Évelin / Evelin).
  const vendedoras = useMemo(() => {
    const porChave = new Map<string, string>();
    for (const c of conversas) {
      if (!c.vendedora) continue;
      const chave = semAcento(c.vendedora);
      const atual = porChave.get(chave);
      // fica com a grafia acentuada
      if (!atual || (atual === semAcento(atual, false) && c.vendedora !== semAcento(c.vendedora, false))) porChave.set(chave, c.vendedora);
    }
    return [...porChave.values()];
  }, [conversas]);

  const lista = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return conversas
      .filter((c) => !vendedora || semAcento(c.vendedora || "") === semAcento(vendedora))
      .filter((c) => !termo || c.nome.toLowerCase().includes(termo) || (c.telefone || "").includes(termo))
      .filter((c) => filtro === "todas" || (filtro === "quentes" ? c.lead?.nivel === "quente" : !!c.esperando_desde))
      .sort((a, b) => filtro === "quentes"
        ? (b.lead?.nota ?? 0) - (a.lead?.nota ?? 0)
        : b.ultima_atividade - a.ultima_atividade);
  }, [conversas, vendedora, busca, filtro]);

  const atual = conversas.find((c) => c.id === aberta) || null;

  if (carregando) return <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;

  if (semChave) {
    return (
      <Card className="p-6 space-y-2">
        <h3 className="font-semibold">Falta a chave de acesso do Airys</h3>
        <p className="text-sm text-muted-foreground">
          Assim que a chave for guardada no cofre do banco com o nome <code>{semChave}</code>, as conversas aparecem aqui.
        </p>
      </Card>
    );
  }

  const chip = (ativo: boolean) =>
    `rounded-full border px-3 py-1 text-xs font-medium ${ativo ? "bg-primary text-primary-foreground border-primary" : "text-muted-foreground hover:bg-muted"}`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button className={chip(filtro === "todas")} onClick={() => setFiltro("todas")}>Todas ({conversas.length})</button>
        <button className={chip(filtro === "quentes")} onClick={() => setFiltro("quentes")}>
          <Flame className="mr-1 inline h-3 w-3" />Leads quentes ({conversas.filter((c) => c.lead?.nivel === "quente").length})
        </button>
        <button className={chip(filtro === "esperando")} onClick={() => setFiltro("esperando")}>
          Sem resposta ({conversas.filter((c) => c.esperando_desde).length})
        </button>
        {vendedoras.map((v) => (
          <button key={v} className={chip(vendedora === v)} onClick={() => setVendedora(vendedora === v ? null : v)}>{v}</button>
        ))}
        <div className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={carregar}><RefreshCw className="mr-1 h-3.5 w-3.5" />Atualizar</Button>
          <Button size="sm" onClick={analisar} disabled={analisando || !pendentes}>
            {analisando ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Flame className="mr-1 h-3.5 w-3.5" />}
            {pendentes ? `Analisar ${pendentes} conversa(s)` : "Análise em dia"}
          </Button>
        </div>
      </div>

      {erro && <p className="text-sm text-destructive">{erro}</p>}
      {temMais && <p className="text-xs text-muted-foreground">Mostrando as 400 conversas mais recentes.</p>}

      <div className="grid gap-3 md:grid-cols-[340px_1fr]">
        <Card className="flex h-[65vh] flex-col overflow-hidden">
          <div className="relative border-b p-2">
            <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cliente ou telefone"
              className="h-9 pl-8" autoComplete="off" name="busca-conversa-airys" />
          </div>
          <div className="flex-1 overflow-y-auto">
            {lista.length === 0 && (
              <p className="p-4 text-sm text-muted-foreground">
                {filtro === "quentes" && pendentes ? "Clique em Analisar para a IA apontar os leads quentes." : "Nenhuma conversa neste filtro."}
              </p>
            )}
            {lista.map((c) => (
              <button key={c.id} onClick={() => setAberta(c.id)}
                className={`w-full border-b p-3 text-left hover:bg-muted/60 ${aberta === c.id ? "bg-muted" : ""}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-semibold">{c.nome}</span>
                  <span className="shrink-0 text-[10px] text-muted-foreground">{quando(c.ultima_atividade)}</span>
                </div>
                <p className="truncate text-xs text-muted-foreground">{c.previa}</p>
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  {c.lead?.nivel === "quente" && <Badge className="text-[10px]">Quente {c.lead.nota}</Badge>}
                  {c.lead?.nivel === "morno" && <Badge variant="secondary" className="text-[10px]">Morno {c.lead.nota}</Badge>}
                  {c.esperando_desde && <Badge variant="outline" className="text-[10px]">Esperando desde {quando(c.esperando_desde)}</Badge>}
                  {c.encerrada && <Badge variant="outline" className="text-[10px]">Encerrada</Badge>}
                  {c.vendedora && <span className="text-[10px] text-muted-foreground">{c.vendedora}</span>}
                </div>
              </button>
            ))}
          </div>
        </Card>

        <Card className="flex h-[65vh] flex-col overflow-hidden">
          {!atual ? (
            <p className="m-auto text-sm text-muted-foreground">Escolha uma conversa</p>
          ) : (
            <>
              <div className="border-b p-3">
                <p className="text-sm font-semibold">{atual.nome}</p>
                <p className="text-xs text-muted-foreground">
                  {[atual.telefone, atual.vendedora, atual.pode_responder === false ? "janela de 24h fechada" : null].filter(Boolean).join(" · ")}
                </p>
                {atual.lead && (
                  <p className="mt-1 text-xs"><strong>{atual.lead.motivo}</strong> Próximo passo: {atual.lead.proximo_passo}</p>
                )}
              </div>
              <div className="flex-1 space-y-2 overflow-y-auto p-3">
                {mensagens.map((m) => m.de === "sistema" ? (
                  <p key={m.id} className="text-center text-[10px] text-muted-foreground">{m.texto}</p>
                ) : (
                  <div key={m.id} className={`flex ${m.de === "empresa" ? "justify-end" : "justify-start"}`}>
                    <div className={`max-w-[80%] rounded-lg px-3 py-2 text-sm ${m.interna ? "border border-dashed" : m.de === "empresa" ? "bg-primary/10" : "bg-muted"}`}>
                      {m.interna && <p className="text-[10px] font-semibold text-muted-foreground">Nota interna</p>}
                      <p className="whitespace-pre-wrap break-words">{m.texto}</p>
                      {m.anexos.map((a) => (
                        <a key={a.url} href={a.url} target="_blank" rel="noreferrer" className="block text-xs underline">
                          Abrir anexo ({a.tipo})
                        </a>
                      ))}
                      <p className="mt-0.5 text-[10px] text-muted-foreground">
                        {m.de === "empresa" && m.autor ? `${m.autor} · ` : ""}{quando(m.em)}
                      </p>
                    </div>
                  </div>
                ))}
                <div ref={fim} />
              </div>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
