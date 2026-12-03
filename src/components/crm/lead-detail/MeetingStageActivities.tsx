import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Calendar, Check, ChevronDown, FileText, Loader2, MessageSquare, Phone, Video } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { LeadActivitiesTab } from "./LeadActivitiesTab";

export interface StageActivityItem {
  id: string;
  stage_id: string;
  title: string;
  item_type: string;
}

interface StageInfo { id: string; name: string; color: string | null }

const VISIVEIS = 6;
const emLotes = <T,>(lista: T[], tamanho: number) =>
  Array.from({ length: Math.ceil(lista.length / tamanho) }, (_, i) => lista.slice(i * tamanho, (i + 1) * tamanho));

/** Atividades padrão da etapa de cada lead da lista, com o que já foi concluído (mesmas tabelas da tela do lead). */
export function useStageActivities(leads: { id: string; stage_id: string | null }[]) {
  const [stages, setStages] = useState<Map<string, StageInfo>>(new Map());
  const [items, setItems] = useState<Map<string, StageActivityItem[]>>(new Map());
  const [checks, setChecks] = useState<Set<string>>(new Set()); // "lead|item"
  const [loading, setLoading] = useState(false);

  const chave = [...new Set(leads.map((l) => `${l.id}:${l.stage_id || ""}`))].sort().join(",");

  useEffect(() => {
    let vivo = true;
    const pares = chave ? chave.split(",").map((p) => p.split(":")) : [];
    const leadIds = [...new Set(pares.map((p) => p[0]))];
    const stageIds = [...new Set(pares.map((p) => p[1]).filter(Boolean))];
    if (!leadIds.length || !stageIds.length) {
      setItems(new Map());
      setChecks(new Set());
      return;
    }
    setLoading(true);
    void (async () => {
      try {
        const [st, it] = await Promise.all([
          supabase.from("crm_stages").select("id, name, color").in("id", stageIds),
          supabase.from("crm_stage_checklists").select("id, stage_id, title, item_type")
            .in("stage_id", stageIds).eq("is_active", true).order("sort_order"),
        ]);
        if (st.error) throw st.error;
        if (it.error) throw it.error;

        const feitos = new Set<string>();
        for (const lote of emLotes(leadIds, 50)) {
          for (let de = 0; ; de += 1000) {
            const { data, error } = await supabase
              .from("crm_lead_checklist_checks" as never)
              .select("lead_id, item_id")
              .in("lead_id", lote)
              .order("lead_id").order("item_id")
              .range(de, de + 999);
            if (error) throw error;
            const linhas = (data as unknown as { lead_id: string; item_id: string }[]) || [];
            linhas.forEach((c) => feitos.add(`${c.lead_id}|${c.item_id}`));
            if (linhas.length < 1000) break;
          }
        }
        if (!vivo) return;

        const porEtapa = new Map<string, StageActivityItem[]>();
        for (const i of (it.data || []) as unknown as StageActivityItem[]) {
          porEtapa.set(i.stage_id, [...(porEtapa.get(i.stage_id) || []), i]);
        }
        setStages(new Map(((st.data || []) as StageInfo[]).map((s) => [s.id, s])));
        setItems(porEtapa);
        setChecks(feitos);
      } catch (e) {
        console.error("Erro ao carregar atividades da etapa:", e);
        if (vivo) toast.error("Não consegui carregar as atividades da etapa");
      } finally {
        if (vivo) setLoading(false);
      }
    })();
    return () => { vivo = false; };
  }, [chave]);

  const marcarLocal = useCallback((leadId: string, itemId: string, feito: boolean) => {
    setChecks((prev) => {
      const prox = new Set(prev);
      if (feito) prox.add(`${leadId}|${itemId}`); else prox.delete(`${leadId}|${itemId}`);
      return prox;
    });
  }, []);

  const alternar = useCallback(async (leadId: string, itemId: string, feito: boolean) => {
    marcarLocal(leadId, itemId, feito);
    const tabela = supabase.from("crm_lead_checklist_checks" as never);
    const { error } = feito
      ? await tabela.upsert({ lead_id: leadId, item_id: itemId } as never, { onConflict: "lead_id,item_id", ignoreDuplicates: true } as never)
      : await tabela.delete().eq("lead_id", leadId).eq("item_id", itemId);
    if (error) {
      console.error("Erro ao salvar atividade:", error);
      toast.error("Não consegui salvar a marcação. Tenta de novo.");
      marcarLocal(leadId, itemId, !feito);
    }
  }, [marcarLocal]);

  return { stages, items, checks, loading, alternar, marcarLocal };
}

const IconeTipo = ({ tipo }: { tipo: string }) => {
  switch (tipo) {
    case "call": return <Phone className="h-3.5 w-3.5 text-green-600 shrink-0" />;
    case "whatsapp": return <MessageSquare className="h-3.5 w-3.5 text-emerald-600 shrink-0" />;
    case "meeting": return <Calendar className="h-3.5 w-3.5 text-purple-600 shrink-0" />;
    case "reunion": return <Video className="h-3.5 w-3.5 text-blue-600 shrink-0" />;
    default: return <FileText className="h-3.5 w-3.5 text-muted-foreground shrink-0" />;
  }
};

interface ListaProps {
  leadId: string;
  stage?: StageInfo;
  items: StageActivityItem[];
  checks: Set<string>;
  loading: boolean;
  abertaPorPadrao: boolean;
  onToggle: (leadId: string, itemId: string, feito: boolean) => void;
  onOpen: (leadId: string, itemId: string | null) => void;
}

export const MeetingStageActivities = ({ leadId, stage, items, checks, loading, abertaPorPadrao, onToggle, onOpen }: ListaProps) => {
  const [aberta, setAberta] = useState<boolean | null>(null);
  const [todas, setTodas] = useState(false);
  const mostrar = aberta ?? abertaPorPadrao;
  const feitas = items.filter((i) => checks.has(`${leadId}|${i.id}`)).length;

  // As pendentes do momento em que a lista carregou. Quem for concluída agora
  // continua na tela riscada, pra dar pra desfazer.
  const idsItens = items.map((i) => i.id).join(",");
  const iniciais = useMemo(() => {
    if (loading) return new Set<string>();
    const pend = items.filter((i) => !checks.has(`${leadId}|${i.id}`));
    return new Set(pend.slice(0, VISIVEIS).map((i) => i.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsItens, loading, leadId]);
  const visiveis = todas ? items : items.filter((i) => iniciais.has(i.id));

  return (
    <div className="border-t px-4 sm:px-6 py-2.5">
      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => setAberta(!mostrar)}
          aria-expanded={mostrar}
          className="flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground min-w-0"
        >
          <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 transition-transform", !mostrar && "-rotate-90")} />
          <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: stage?.color || "#94a3b8" }} />
          <span className="truncate">Etapa: <span className="font-medium text-foreground">{stage?.name || (loading ? "carregando" : "sem etapa")}</span></span>
          {items.length > 0 && <span className="shrink-0">{feitas}/{items.length} concluídas</span>}
        </button>
        <Button variant="ghost" size="sm" className="h-7 text-xs ml-auto" onClick={() => onOpen(leadId, null)}>
          Abrir atividades
        </Button>
      </div>

      {mostrar && (
        loading && !items.length ? (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground my-2" />
        ) : !items.length ? (
          <p className="text-xs text-muted-foreground py-1.5">Nenhuma atividade configurada para esta etapa.</p>
        ) : (
          <>
            {!visiveis.length && <p className="text-xs text-muted-foreground py-1.5">Todas as atividades da etapa estão concluídas.</p>}
            <ul className="grid sm:grid-cols-2 gap-x-6 mt-1">
              {visiveis.map((i) => {
                const feito = checks.has(`${leadId}|${i.id}`);
                return (
                  <li key={i.id} className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={feito}
                      aria-label={`${feito ? "Desmarcar" : "Concluir"}: ${i.title}`}
                      onClick={() => onToggle(leadId, i.id, !feito)}
                      className="p-1.5 -ml-1.5 shrink-0 group"
                    >
                      <span className={cn(
                        "w-[18px] h-[18px] rounded-full border-2 flex items-center justify-center transition-colors",
                        feito ? "bg-primary border-primary" : "border-muted-foreground/40 group-hover:border-primary"
                      )}>
                        {feito && <Check className="h-2.5 w-2.5 text-primary-foreground" strokeWidth={4} />}
                      </span>
                    </button>
                    <button
                      type="button"
                      title={i.title}
                      onClick={() => onOpen(leadId, i.id)}
                      className={cn("flex items-center gap-2 min-w-0 py-1.5 text-left text-sm hover:underline", feito && "line-through text-muted-foreground")}
                    >
                      <IconeTipo tipo={i.item_type} />
                      <span className="truncate">{i.title}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {items.length > iniciais.size && (
              <Button variant="link" size="sm" className="h-7 px-0 text-xs" onClick={() => setTodas(!todas)}>
                {todas ? "Ver menos" : `Ver todas (${items.length})`}
              </Button>
            )}
          </>
        )
      )}
    </div>
  );
};

interface DialogProps {
  leadId: string | null;
  itemId: string | null;
  onClose: () => void;
  onChecklistChange: (leadId: string, itemId: string, feito: boolean) => void;
  onRefresh: () => void;
}

/** A mesma tela de atividades do lead, aberta por cima da lista de reuniões. */
export const LeadActivitiesDialog = ({ leadId, itemId, onClose, onChecklistChange, onRefresh }: DialogProps) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [dados, setDados] = useState<{ lead: any; stages: any[]; activities: any[] } | null>(null);

  const carregar = useCallback(async () => {
    if (!leadId) return;
    try {
      const { data: lead, error } = await supabase
        .from("crm_leads")
        .select("id, name, email, phone, company, stage_id, pipeline_id, owner_staff_id, owner:onboarding_staff!crm_leads_owner_staff_id_fkey(name)")
        .eq("id", leadId)
        .single();
      if (error) throw error;
      const l = lead as any; // eslint-disable-line @typescript-eslint/no-explicit-any
      const [st, at] = await Promise.all([
        l.pipeline_id
          ? supabase.from("crm_stages").select("*").eq("pipeline_id", l.pipeline_id).order("sort_order")
          : Promise.resolve({ data: [], error: null }),
        supabase.from("crm_activities")
          .select("*, responsible:onboarding_staff!crm_activities_responsible_staff_id_fkey(name)")
          .eq("lead_id", leadId).order("scheduled_at", { ascending: true }),
      ]);
      if (st.error) throw st.error;
      if (at.error) throw at.error;
      setDados({ lead: l, stages: st.data || [], activities: at.data || [] });
    } catch (e) {
      console.error("Erro ao abrir atividades do lead:", e);
      toast.error("Não consegui abrir as atividades do lead");
      onClose();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadId]);

  useEffect(() => { setDados(null); void carregar(); }, [carregar]);

  const concluirTarefa = async (id: string) => {
    const { error } = await supabase.from("crm_activities")
      .update({ status: "completed", completed_at: new Date().toISOString() }).eq("id", id);
    if (error) { toast.error("Erro ao concluir atividade"); return; }
    toast.success("Atividade concluída");
    void carregar();
    onRefresh();
  };

  const pronto = dados && dados.lead.id === leadId ? dados : null;
  const etapa = pronto?.stages.find((s) => s.id === pronto.lead.stage_id);

  return (
    <Dialog open={!!leadId} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-5xl w-[95vw] h-[85vh] p-0 gap-0 flex flex-col overflow-hidden" aria-describedby={undefined}>
        <DialogHeader className="px-5 py-3.5 border-b pr-12">
          <DialogTitle className="text-base">
            {pronto ? pronto.lead.name : "Atividades do lead"}
            {etapa && <span className="block text-xs font-normal text-muted-foreground mt-1">Etapa: {etapa.name}</span>}
          </DialogTitle>
        </DialogHeader>
        <div className="flex-1 min-h-0">
          {pronto ? (
            <LeadActivitiesTab
              key={pronto.lead.id}
              hideStageBar
              initialItemId={itemId}
              onChecklistChange={(id, feito) => onChecklistChange(pronto.lead.id, id, feito)}
              leadId={pronto.lead.id}
              leadName={pronto.lead.name}
              leadEmail={pronto.lead.email || undefined}
              leadPhone={pronto.lead.phone || undefined}
              leadCompany={pronto.lead.company || undefined}
              stages={pronto.stages}
              currentStageId={pronto.lead.stage_id}
              ownerId={pronto.lead.owner_staff_id}
              ownerName={pronto.lead.owner?.name}
              activities={pronto.activities}
              onActivityComplete={concluirTarefa}
              onStageChange={() => undefined}
              onRefresh={() => { void carregar(); onRefresh(); }}
            />
          ) : (
            <div className="h-full flex items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
