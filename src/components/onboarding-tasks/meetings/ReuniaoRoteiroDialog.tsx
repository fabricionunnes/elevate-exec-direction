import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { toast } from "sonner";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { CheckCircle2, ClipboardList, ListChecks, Loader2, Lock, UserX } from "lucide-react";

// Formato novo do Sales Acceleration (30/11/2026): a reunião tem tipo, roteiro na tela e
// formulário obrigatório. Finalizar grava o formulário e cria as tarefas no projeto
// (função reuniao_formulario_finalizar). Só abre para empresa com a chave 'formato_novo' ligada.

interface Condicao {
  campo: string;
  op: string;
  valor?: string;
}

interface Campo {
  key: string;
  label: string;
  tipo: "texto" | "texto_longo" | "numero" | "moeda" | "sim_nao" | "nota" | "lista" | "data" | "escolha";
  obrigatorio?: boolean;
  obrigatorio_se?: Condicao;
  interno?: boolean;
  opcoes?: string[];
  ajuda?: string;
}

interface Bloco {
  minutos: number;
  texto: string;
}

interface TipoReuniao {
  key: string;
  nome: string;
  fase: "implantacao" | "rotina";
  ordem: number;
  duracao_min: number | null;
  participantes: string | null;
  quando: string | null;
  roteiro: Bloco[];
  formulario: Campo[];
}

interface TarefaCriada {
  titulo: string;
  prazo: string;
  quem: string;
}

export interface ReuniaoRoteiroMeeting {
  id: string;
  subject: string;
  meeting_date: string;
  attendees: string | null;
  recording_link: string | null;
}

interface Props {
  meeting: ReuniaoRoteiroMeeting | null;
  projectId: string;
  onClose: () => void;
  onDone: () => void;
}

// mesma regra da função formato_novo_condicao no banco
function condicao(se: Condicao | undefined, resp: Record<string, string>): boolean {
  if (!se) return true;
  const v = (resp[se.campo] ?? "").trim();
  const alvo = se.valor ?? "";
  switch (se.op) {
    case "preenchido":
      return v !== "";
    case "vazio":
      return v === "";
    case "igual":
      return v.toLowerCase() === alvo.toLowerCase();
    case "diferente":
      return v !== "" && v.toLowerCase() !== alvo.toLowerCase();
    case "contem":
      return v.toLowerCase().includes(alvo.toLowerCase());
    default: {
      const n = Number(v.replace(",", "."));
      const a = Number(alvo.replace(",", "."));
      if (v === "" || Number.isNaN(n) || Number.isNaN(a)) return false;
      if (se.op === "menor") return n < a;
      if (se.op === "menor_igual") return n <= a;
      if (se.op === "maior") return n > a;
      if (se.op === "maior_igual") return n >= a;
      return false;
    }
  }
}

const campoObrigatorio = (c: Campo, resp: Record<string, string>) =>
  !!c.obrigatorio || (!!c.obrigatorio_se && condicao(c.obrigatorio_se, resp));

// tabelas e funções novas ainda não estão nos tipos gerados
const db = supabase as any;

export function ReuniaoRoteiroDialog({ meeting, projectId, onClose, onDone }: Props) {
  const [tipos, setTipos] = useState<TipoReuniao[]>([]);
  const [tipoKey, setTipoKey] = useState("");
  const [respostas, setRespostas] = useState<Record<string, string>>({});
  const [blocos, setBlocos] = useState<number[]>([]);
  const [observacoes, setObservacoes] = useState("");
  const [participantes, setParticipantes] = useState("");
  const [gravacao, setGravacao] = useState("");
  const [noShow, setNoShow] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState<"" | "rascunho" | "finalizar">("");
  const [criadas, setCriadas] = useState<TarefaCriada[] | null>(null);

  useEffect(() => {
    if (!meeting) return;
    let vivo = true;
    setCarregando(true);
    setCriadas(null);
    setNoShow(false);
    setRespostas({});
    setBlocos([]);
    setObservacoes("");
    setTipoKey("");
    setParticipantes(meeting.attendees || "");
    setGravacao(meeting.recording_link || "");
    (async () => {
      try {
        const [{ data: listaTipos, error: e1 }, { data: salvo, error: e2 }] = await Promise.all([
          db.from("reuniao_tipos").select("key, nome, fase, ordem, duracao_min, participantes, quando, roteiro, formulario").eq("ativo", true).order("ordem"),
          db.from("reuniao_formularios").select("tipo_key, respostas, blocos_cumpridos, observacoes").eq("meeting_id", meeting.id).maybeSingle(),
        ]);
        if (e1) throw e1;
        if (e2) throw e2;
        if (!vivo) return;
        setTipos((listaTipos || []) as TipoReuniao[]);
        if (salvo) {
          setTipoKey(salvo.tipo_key || "");
          setRespostas((salvo.respostas || {}) as Record<string, string>);
          setBlocos(Array.isArray(salvo.blocos_cumpridos) ? (salvo.blocos_cumpridos as number[]) : []);
          setObservacoes(salvo.observacoes || "");
        }
      } catch (err) {
        console.error("Erro ao carregar o roteiro da reunião:", err);
        toast.error("Não foi possível carregar o roteiro da reunião");
      } finally {
        if (vivo) setCarregando(false);
      }
    })();
    return () => {
      vivo = false;
    };
  }, [meeting?.id]);

  const tipo = useMemo(() => tipos.find((t) => t.key === tipoKey) || null, [tipos, tipoKey]);

  const faltando = useMemo(() => {
    if (!tipo) return [] as Campo[];
    return tipo.formulario.filter((c) => campoObrigatorio(c, respostas) && !(respostas[c.key] ?? "").trim());
  }, [tipo, respostas]);

  const totalObrigatorios = useMemo(
    () => (tipo ? tipo.formulario.filter((c) => campoObrigatorio(c, respostas)).length : 0),
    [tipo, respostas],
  );

  const setResposta = (key: string, valor: string) => setRespostas((r) => ({ ...r, [key]: valor }));

  const alternarBloco = (i: number) =>
    setBlocos((b) => (b.includes(i) ? b.filter((x) => x !== i) : [...b, i].sort((a, z) => a - z)));

  const salvarRascunho = async () => {
    if (!meeting || !tipo) return;
    setSalvando("rascunho");
    try {
      const { error } = await db.rpc("reuniao_formulario_salvar", {
        p_meeting_id: meeting.id,
        p_tipo: tipo.key,
        p_respostas: respostas,
        p_blocos: blocos,
        p_observacoes: observacoes,
      });
      if (error) throw error;
      toast.success("Rascunho salvo");
    } catch (err: any) {
      console.error("Erro ao salvar rascunho:", err);
      toast.error(err?.message || "Erro ao salvar o rascunho");
    } finally {
      setSalvando("");
    }
  };

  const finalizar = async () => {
    if (!meeting || !tipo) return;
    if (!noShow && faltando.length > 0) {
      toast.error(`Faltam ${faltando.length} campos obrigatórios`);
      return;
    }
    setSalvando("finalizar");
    try {
      const { data, error } = await db.rpc("reuniao_formulario_finalizar", {
        p_meeting_id: meeting.id,
        p_tipo: tipo.key,
        p_respostas: respostas,
        p_blocos: blocos,
        p_observacoes: observacoes,
        p_participantes: participantes,
        p_gravacao: gravacao,
        p_no_show: noShow,
      });
      if (error) throw error;
      if (!noShow) {
        import("@/utils/triggerCSATSend").then(({ triggerCSATAfterFinalization }) => {
          triggerCSATAfterFinalization(meeting.id, projectId);
        });
      }
      setCriadas(((data as any)?.tarefas || []) as TarefaCriada[]);
      toast.success(noShow ? "Reunião marcada como No Show" : "Reunião finalizada");
      onDone();
    } catch (err: any) {
      console.error("Erro ao finalizar a reunião:", err);
      toast.error(err?.message || "Erro ao finalizar a reunião");
    } finally {
      setSalvando("");
    }
  };

  const renderCampo = (c: Campo) => {
    const valor = respostas[c.key] ?? "";
    const obrig = campoObrigatorio(c, respostas);
    const vazio = obrig && !valor.trim();
    return (
      <div key={c.key} className="space-y-1.5">
        <Label className="flex flex-wrap items-center gap-2 text-sm">
          <span>
            {c.label}
            {obrig && <span className="text-destructive"> *</span>}
          </span>
          {c.interno && (
            <Badge variant="outline" className="gap-1 px-1.5 py-0 text-[10px] font-normal">
              <Lock className="h-3 w-3" />
              só a equipe vê
            </Badge>
          )}
        </Label>
        {c.ajuda && <p className="text-xs text-muted-foreground">{c.ajuda}</p>}

        {c.tipo === "texto" && (
          <Input value={valor} onChange={(e) => setResposta(c.key, e.target.value)} className={vazio ? "border-destructive/40" : ""} />
        )}
        {c.tipo === "texto_longo" && (
          <Textarea rows={3} value={valor} onChange={(e) => setResposta(c.key, e.target.value)} className={vazio ? "border-destructive/40" : ""} />
        )}
        {c.tipo === "lista" && (
          <Textarea
            rows={3}
            placeholder="Um item por linha"
            value={valor}
            onChange={(e) => setResposta(c.key, e.target.value)}
            className={vazio ? "border-destructive/40" : ""}
          />
        )}
        {(c.tipo === "numero" || c.tipo === "moeda") && (
          <div className="flex items-center gap-2">
            {c.tipo === "moeda" && <span className="text-sm text-muted-foreground">R$</span>}
            <Input
              type="number"
              inputMode="decimal"
              min={0}
              step={c.tipo === "moeda" ? "0.01" : "1"}
              value={valor}
              onChange={(e) => setResposta(c.key, e.target.value)}
              className={`max-w-[220px] ${vazio ? "border-destructive/40" : ""}`}
            />
          </div>
        )}
        {c.tipo === "data" && (
          <Input
            type="date"
            value={valor}
            onChange={(e) => setResposta(c.key, e.target.value)}
            className={`max-w-[220px] ${vazio ? "border-destructive/40" : ""}`}
          />
        )}
        {c.tipo === "sim_nao" && (
          <div className="flex gap-2">
            {[
              { v: "sim", l: "Sim" },
              { v: "nao", l: "Não" },
            ].map((o) => (
              <Button key={o.v} type="button" size="sm" variant={valor === o.v ? "default" : "outline"} onClick={() => setResposta(c.key, valor === o.v ? "" : o.v)}>
                {o.l}
              </Button>
            ))}
          </div>
        )}
        {c.tipo === "escolha" && (
          <div className="flex flex-wrap gap-2">
            {(c.opcoes || []).map((o) => (
              <Button key={o} type="button" size="sm" variant={valor === o ? "default" : "outline"} onClick={() => setResposta(c.key, valor === o ? "" : o)}>
                {o}
              </Button>
            ))}
          </div>
        )}
        {c.tipo === "nota" && (
          <div className="flex flex-wrap gap-1">
            {Array.from({ length: 11 }, (_, n) => String(n)).map((n) => (
              <Button
                key={n}
                type="button"
                size="sm"
                variant={valor === n ? "default" : "outline"}
                className="h-8 w-9 px-0"
                onClick={() => setResposta(c.key, valor === n ? "" : n)}
              >
                {n}
              </Button>
            ))}
          </div>
        )}
      </div>
    );
  };

  const opcoesTipo = tipos.map((t) => ({
    value: t.key,
    label: t.nome,
    hint: t.fase === "implantacao" ? "implantação" : "rotina",
  }));

  return (
    <Dialog open={!!meeting} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex h-[92vh] max-h-[92vh] flex-col overflow-hidden sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ClipboardList className="h-5 w-5 text-primary" />
            Roteiro e formulário da reunião
          </DialogTitle>
        </DialogHeader>

        {meeting && criadas && (
          <div className="flex-1 space-y-4 overflow-y-auto pr-1">
            <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
              <span>
                Reunião finalizada. {criadas.length === 1 ? "1 tarefa criada" : `${criadas.length} tarefas criadas`} no projeto.
              </span>
            </div>
            <div className="space-y-2">
              {criadas.map((t, i) => (
                <div key={i} className="flex items-start justify-between gap-3 rounded-md border p-2.5 text-sm">
                  <span>{t.titulo}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    até {t.prazo ? format(new Date(`${t.prazo}T12:00:00`), "dd/MM", { locale: ptBR }) : "sem prazo"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {meeting && !criadas && (
          <div className="flex-1 space-y-5 overflow-y-auto pr-1">
            <div className="rounded-lg bg-muted/50 p-3">
              <p className="font-medium">{meeting.subject}</p>
              <p className="text-sm text-muted-foreground">
                {format(new Date(meeting.meeting_date), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}
              </p>
            </div>

            {carregando ? (
              <div className="flex items-center justify-center py-10 text-muted-foreground">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Carregando
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <Label>Tipo da reunião *</Label>
                  <SearchableSelect
                    value={tipoKey}
                    onValueChange={(v) => {
                      setTipoKey(v);
                      setBlocos([]);
                    }}
                    options={opcoesTipo}
                    placeholder="Escolha o tipo"
                    emptyMessage="Nenhum tipo encontrado."
                    className="w-full"
                  />
                  {tipo && (
                    <p className="text-xs text-muted-foreground">
                      {[tipo.quando, tipo.duracao_min ? `${tipo.duracao_min} minutos` : null, tipo.participantes].filter(Boolean).join(" · ")}
                    </p>
                  )}
                </div>

                {tipo && (
                  <>
                    <div className="flex items-center space-x-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
                      <Checkbox id="roteiroNoShow" checked={noShow} onCheckedChange={(c) => setNoShow(c === true)} />
                      <div className="flex-1">
                        <Label htmlFor="roteiroNoShow" className="flex cursor-pointer items-center gap-2 font-medium text-destructive">
                          <UserX className="h-4 w-4" />
                          Cliente não compareceu (No Show)
                        </Label>
                        <p className="mt-1 text-xs text-muted-foreground">Finaliza sem formulário e cria a tarefa de remarcar em até 48 horas.</p>
                      </div>
                    </div>

                    {!noShow && (
                      <>
                        <section className="space-y-2">
                          <h3 className="flex items-center gap-2 text-sm font-semibold">
                            <ListChecks className="h-4 w-4" />
                            Roteiro
                            <span className="text-xs font-normal text-muted-foreground">
                              {blocos.length} de {tipo.roteiro.length} blocos cumpridos
                            </span>
                          </h3>
                          <div className="space-y-1.5">
                            {tipo.roteiro.map((b, i) => (
                              <label
                                key={i}
                                className={`flex cursor-pointer items-start gap-3 rounded-md border p-2.5 text-sm ${blocos.includes(i) ? "bg-muted/60" : ""}`}
                              >
                                <Checkbox checked={blocos.includes(i)} onCheckedChange={() => alternarBloco(i)} className="mt-0.5" />
                                <Badge variant="secondary" className="shrink-0 px-1.5 py-0 text-[11px]">
                                  {b.minutos} min
                                </Badge>
                                <span className={blocos.includes(i) ? "text-muted-foreground line-through" : ""}>{b.texto}</span>
                              </label>
                            ))}
                          </div>
                        </section>

                        <section className="space-y-4">
                          <h3 className="flex items-center gap-2 text-sm font-semibold">
                            <ClipboardList className="h-4 w-4" />
                            Formulário
                            <span className={`text-xs font-normal ${faltando.length ? "text-destructive" : "text-emerald-600"}`}>
                              {totalObrigatorios - faltando.length} de {totalObrigatorios} obrigatórios preenchidos
                            </span>
                          </h3>
                          {tipo.formulario.map(renderCampo)}
                        </section>

                        <section className="space-y-3">
                          <div className="space-y-1.5">
                            <Label>Participantes</Label>
                            <Input value={participantes} onChange={(e) => setParticipantes(e.target.value)} placeholder="Nomes dos participantes" />
                          </div>
                          <div className="space-y-1.5">
                            <Label>Link da gravação</Label>
                            <Input value={gravacao} onChange={(e) => setGravacao(e.target.value)} placeholder="https://drive.google.com/file/..." />
                          </div>
                        </section>
                      </>
                    )}

                    <div className="space-y-1.5">
                      <Label>Observações</Label>
                      <Textarea rows={2} value={observacoes} onChange={(e) => setObservacoes(e.target.value)} placeholder="Entra nas anotações da reunião, que o cliente vê." />
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-2">
          {criadas ? (
            <Button onClick={onClose}>Fechar</Button>
          ) : (
            <>
              <Button variant="outline" onClick={onClose} disabled={!!salvando}>
                Cancelar
              </Button>
              <Button variant="secondary" onClick={salvarRascunho} disabled={!tipo || !!salvando || noShow}>
                {salvando === "rascunho" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Salvar rascunho
              </Button>
              <Button onClick={finalizar} disabled={!tipo || !!salvando || (!noShow && faltando.length > 0)}>
                {salvando === "finalizar" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                {noShow ? "Marcar No Show" : faltando.length > 0 ? `Faltam ${faltando.length} campos` : "Finalizar reunião"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
