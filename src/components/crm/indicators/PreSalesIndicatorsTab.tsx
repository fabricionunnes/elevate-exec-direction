import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  ResponsiveContainer,
  Tooltip,
  LineChart,
  Line,
  Legend,
  Cell,
} from "recharts";
import { format, startOfMonth, endOfMonth, getDaysInMonth, getDate, differenceInDays } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Phone, Users, Calendar as CalendarIcon, AlertTriangle, CheckCircle, XCircle, TrendingUp, Upload, ChevronDown, Loader2, Check, Filter } from "lucide-react";
import { ImportPreSalesDialog } from "@/components/crm/ImportPreSalesDialog";
import { MeetingDetailCards, MeetingEventDetail } from "@/components/crm/MeetingDetailCards";
import { CRMGoalStrategyDialog } from "@/components/crm/CRMGoalStrategyDialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { toast } from "sonner";
import { trackMeetingEvent, getCurrentStaffId } from "@/components/crm/LeadMeetingActions";
import { DateRange } from "react-day-picker";
import { cn } from "@/lib/utils";
import { BlocoVG, VG_CSS, VG_NAVY, VG_AZ, VG_AZ_HEX, VG_TINTA, VG_VERDE, VG_VERMELHO, VG_CINZA } from "@/components/crm/indicators/dashboardShared";
import { PainelIndicador, clicavel, useDetalhe, usePontoGrafico } from "@/components/crm/indicators/cockpit";

interface SDRMetrics {
  id: string;
  name: string;
  approaches: number;
  connections: number;
  scheduled: number;
  callsScheduled: number;
  cancelled: number;
  rescheduled: number;
  noShow: number;
  qualified: number;
  meetings: number;
  noShowPercent: number;
  semDesfecho: number;
}

interface SaleBySDR {
  id: string;
  pipeline: string;
  client: string;
  service: string;
  sdr: string;
  billing: number;
  revenue: number;
  closer: string;
}

/** Blocos de pré-vendas que a Visão geral distribui. Um número aparece num bloco só. */
export const CHAVES_PREVENDAS = ["resumoPre", "metasProjecao", "abordagem", "detalhamento", "funil3d", "tabelaSdrs", "graficos", "agendadasRealizadas", "vendasGeradas", "tabelaVendas"] as const;
export type ChavePreVendas = (typeof CHAVES_PREVENDAS)[number];
export type SecoesPreVendas = Record<ChavePreVendas, ReactNode> & {
  carregando: boolean;
  /** filtros que só valem pros blocos de pré-vendas (SDRs e funis, seleção múltipla) */
  filtros: ReactNode;
  importar: ReactNode;
  estrategia: ReactNode;
};
const PREVENDAS_CARREGANDO = {
  ...(Object.fromEntries(CHAVES_PREVENDAS.map((k) => [k, null])) as Record<ChavePreVendas, ReactNode>),
  carregando: true, filtros: null, importar: null, estrategia: null,
} as SecoesPreVendas;

interface PreSalesIndicatorsTabProps {
  staffId?: string | null;
  staffRole?: string | null;
  /** Período mandado pela Visão geral: quando vem, o filtro de data daqui some. */
  periodoExterno?: { start: Date; end: Date } | null;
  /** Pessoa escolhida no filtro de equipe da Visão geral. */
  sdrExterno?: string | null;
  /** Funil escolhido no filtro da Visão geral. */
  funilExterno?: string | null;
  /** Leads do período por SDR (id do staff), calculados pela Visão geral. */
  leadsPorSdr?: Record<string, number> | null;
  /** Com children, o componente não desenha a própria tela: entrega os blocos pra quem chamou. */
  children?: (secoes: SecoesPreVendas) => ReactNode;
}

// Filtro com seleção múltipla (vazio = todos) + busca por nome.
// FICA NO ESCOPO DO MÓDULO de propósito: definido dentro do componente pai,
// ele ganharia identidade nova a cada render e o Radix remontava/fechava o
// popover a cada tecla digitada na busca.
const MultiFilter = ({ label, options, selected, onChange }: { label: string; options: { id: string; name: string }[]; selected: string[]; onChange: (v: string[]) => void }) => {
  const [query, setQuery] = useState("");
  return (
    <Popover onOpenChange={(o) => { if (o) setQuery(""); }}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="h-9 gap-2 rounded-lg text-xs border-border min-w-[160px] justify-between">
          <span className="truncate">
            {selected.length === 0 ? label
              : selected.length === 1 ? (options.find(o => o.id === selected[0])?.name || label)
              : `${selected.length} selecionados`}
          </span>
          <ChevronDown className="h-3 w-3 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-60 p-2" align="start">
        <Input
          autoFocus
          placeholder="Buscar..."
          className="h-8 text-xs mb-1"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button
          className={cn("w-full text-left text-xs px-2 py-1.5 rounded hover:bg-muted", selected.length === 0 && "font-semibold text-primary")}
          onClick={() => onChange([])}
        >
          {label}
        </button>
        <div className="max-h-64 overflow-y-auto mt-1 space-y-0.5">
          {options.filter(o => !query.trim() || o.name.toLowerCase().includes(query.toLowerCase())).map(o => {
            const on = selected.includes(o.id);
            return (
              <button
                key={o.id}
                className={cn("w-full flex items-center gap-2 text-left text-xs px-2 py-1.5 rounded hover:bg-muted", on && "bg-primary/10 text-primary font-medium")}
                onClick={() => onChange(on ? selected.filter(x => x !== o.id) : [...selected, o.id])}
              >
                <span className={cn("h-3.5 w-3.5 rounded border flex items-center justify-center shrink-0", on ? "bg-primary border-primary" : "border-border")}>
                  {on && <Check className="h-2.5 w-2.5 text-primary-foreground" />}
                </span>
                <span className="truncate">{o.name}</span>
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
};

export const PreSalesIndicatorsTab = ({ staffId, staffRole, periodoExterno, sdrExterno, funilExterno, leadsPorSdr, children }: PreSalesIndicatorsTabProps = {}) => {
  const isSDRUser = staffRole === "sdr" || staffRole === "social_setter" || staffRole === "bdr";
  const isAdmin = staffRole === "master" || staffRole === "admin" || staffRole === "head_comercial";
  const [loading, setLoading] = useState(true);
  // Cockpit (31/12/2026): todo cartão e todo ponto de gráfico abre o detalhe; Esc volta
  const detalhe = useDetalhe();
  const pontoGrafico = usePontoGrafico();
  const [sdrs, setSDRs] = useState<SDRMetrics[]>([]);
  const [salesBySDR, setSalesBySDR] = useState<SaleBySDR[]>([]);
  // filtros multi-seleção: array vazio = todos
  const [selectedSDRsLocal, setSelectedSDRs] = useState<string[]>(isSDRUser && staffId ? [staffId] : []);
  const [selectedPipelinesLocal, setSelectedPipelines] = useState<string[]>([]);
  // SDR travado no próprio usuário continua travado; fora isso, o filtro da Visão geral manda
  const selectedSDRs = useMemo(() => (!isSDRUser && sdrExterno ? [sdrExterno] : selectedSDRsLocal), [isSDRUser, sdrExterno, selectedSDRsLocal]);
  const selectedPipelines = useMemo(() => (funilExterno ? [funilExterno] : selectedPipelinesLocal), [funilExterno, selectedPipelinesLocal]);
  const [pipelines, setPipelines] = useState<{ id: string; name: string }[]>([]);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [leadListType, setLeadListType] = useState<"scheduled" | "realized" | "no_show" | "sem_desfecho" | null>(null);
  const [markingKey, setMarkingKey] = useState<string | null>(null);
  const [dateRangeLocal, setDateRange] = useState<DateRange | undefined>({
    from: startOfMonth(new Date()),
    to: endOfMonth(new Date()),
  });
  // Período da Visão geral: guardado por milissegundo pra não recarregar em laço.
  const extIni = periodoExterno ? periodoExterno.start.getTime() : null;
  const extFim = periodoExterno ? periodoExterno.end.getTime() : null;
  const dateRange = useMemo<DateRange | undefined>(
    () => (extIni != null && extFim != null ? { from: new Date(extIni), to: new Date(extFim) } : dateRangeLocal),
    [extIni, extFim, dateRangeLocal],
  );
  const [dateOpen, setDateOpen] = useState(false);

  // Main metrics
  const [metrics, setMetrics] = useState({
    reunioes: 0,
    showUpPercent: 0,
    noShowPercent: 0,
    agendamentos: 0,
    qualificacoes: 0,
    cancelamentos: 0,
    reagendamentos: 0,
    noShow: 0,
    semDesfecho: 0,
    metaPercent: 0,
    metaAgendamentos: 122,
    metaReunioes: 99,
    metaAgendamentosPercent: 0,
    metaReunioesPercent: 0,
    projecao: 0,
    projecaoPercent: 0,
  });

  // Approach metrics
  const [approachMetrics, setApproachMetrics] = useState({
    abordagens: 0,
    conexoes: 0,
    conversaoAbord: 0,
    conversaoAgend: 0,
    conversaoVendas: 0,
    diariaReunioes: 0,
  });

  // Daily meetings by SDR
  const [dailyMeetingsData, setDailyMeetingsData] = useState<{ day: number; [key: string]: number }[]>([]);

  // No show evolution
  const [noShowData, setNoShowData] = useState<{ day: number; noShow: number; avg: number }[]>([]);

  // Calls scheduled vs completed
  const [callsVsCompletedData, setCallsVsCompletedData] = useState<{ day: number; agendamentos: number; reunioes: number; cancelamentos: number; reagendamentos: number }[]>([]);

  // Sales summary
  const [salesSummary, setSalesSummary] = useState({
    faturamento: 0,
    receita: 0,
    quantidade: 0,
  });

  // Meeting event details for cards
  const [meetingEventDetails, setMeetingEventDetails] = useState<MeetingEventDetail[]>([]);
  // Leads que ENTRARAM no período (pra card de Destaques; filtro SDR/funil é client-side)
  const [periodLeads, setPeriodLeads] = useState<{ id: string; pipeline_id: string | null; stage_id: string | null; sdr_staff_id: string | null; scheduled_by_staff_id: string | null }[]>([]);
  const [sdrGoalMetas, setSdrGoalMetas] = useState<Record<string, { agend: number; reunioes: number }>>({});

  useEffect(() => {
    loadPipelines();
  }, []);

  // Load data when date range is complete (both from and to selected)
  useEffect(() => {
    if (dateRange?.from && dateRange?.to) {
      loadData();
    }
  }, [dateRange?.from?.getTime(), dateRange?.to?.getTime()]);

  const loadPipelines = async () => {
    const { data } = await supabase
      .from("crm_pipelines")
      .select("id, name")
      .eq("is_active", true)
      .order("name");
    
    setPipelines(data || []);
  };

  const loadData = async () => {
    if (!dateRange?.from || !dateRange?.to) return;
    
    setLoading(true);
    try {
      const periodStart = dateRange.from;
      const periodEnd = dateRange.to;
      const totalDaysInPeriod = differenceInDays(periodEnd, periodStart) + 1;
      const now = new Date();
      const daysElapsed = Math.min(differenceInDays(now, periodStart) + 1, totalDaysInPeriod);

      // Load SDR staff (only actual SDR roles with CRM access)
      // First get staff with CRM permission
      const { data: crmPermissions } = await supabase
        .from("staff_menu_permissions")
        .select("staff_id")
        .eq("menu_key", "crm");
      
      const crmStaffIds = new Set((crmPermissions || []).map(p => p.staff_id));
      
      // Load SDR staff:
      // - must be active
      // - must have CRM access
      // - must be a real pre-sales role (SDR / Social Setter / BDR)
      // Defensive filtering in JS guarantees admin/master never appear even if they have CRM permission.
      const { data: allActiveStaff } = await supabase
        .from("onboarding_staff")
        .select("id, name, role")
        .eq("is_active", true);

      const allowedPreSalesRoles = new Set(["sdr", "social_setter", "bdr"]);
      const sdrStaff = (allActiveStaff || []).filter((s) => {
        const role = String((s as any).role ?? "").toLowerCase();
        return crmStaffIds.has(s.id) && allowedPreSalesRoles.has(role);
      });

      // Load daily activities
      const { data: dailyActivities } = await supabase
        .from("crm_daily_activities")
        .select("*")
        .gte("activity_date", format(periodStart, "yyyy-MM-dd"))
        .lte("activity_date", format(periodEnd, "yyyy-MM-dd"));

      // Load scheduled calls
      const { data: calls } = await supabase
        .from("crm_scheduled_calls")
        .select(`
          *,
          scheduled_by_staff:onboarding_staff!crm_scheduled_calls_scheduled_by_fkey(id, name),
          assigned_to_staff:onboarding_staff!crm_scheduled_calls_assigned_to_fkey(id, name)
        `)
        .gte("scheduled_at", periodStart.toISOString())
        .lte("scheduled_at", periodEnd.toISOString());

      // Load meeting events from card buttons
      const { data: meetingEvents } = await supabase
        .from("crm_meeting_events")
        .select(`
          *,
          credited_staff:onboarding_staff!crm_meeting_events_credited_staff_id_fkey(id, name),
          lead:crm_leads!crm_meeting_events_lead_id_fkey(id, name, company)
        `)
        .gte("event_date", periodStart.toISOString())
        .lte("event_date", periodEnd.toISOString());

      // Leads criados no período (entradas) — SÓ funis marcados como entrada
      // real (counts_lead_inflow); importados ficam fora. Leads na etapa
      // "Pessoal" (exclude_from_lead_count) saem da soma.
      const [{ data: inflowPipes }, { data: exStages }] = await Promise.all([
        supabase.from("crm_pipelines").select("id").eq("counts_lead_inflow", true),
        supabase.from("crm_stages").select("id").eq("exclude_from_lead_count", true),
      ]);
      const inflowIds = (inflowPipes || []).map((p: any) => p.id);
      const exStageIds = new Set((exStages || []).map((s: any) => s.id));
      let leadsInPeriod: any[] = [];
      if (inflowIds.length) {
        const { data } = await supabase
          .from("crm_leads")
          .select("id, pipeline_id, stage_id, sdr_staff_id, scheduled_by_staff_id")
          .in("pipeline_id", inflowIds)
          .gte("created_at", periodStart.toISOString())
          .lte("created_at", periodEnd.toISOString())
          .limit(20000);
        leadsInPeriod = (data || []).filter((l: any) => !l.stage_id || !exStageIds.has(l.stage_id));
      }
      setPeriodLeads(leadsInPeriod);

      // Load real meeting activities to compute completed meetings per SDR
      const { data: meetingActivities } = await supabase
        .from("crm_activities")
        .select("id, lead_id, status, scheduled_at")
        .eq("type", "meeting")
        .gte("scheduled_at", periodStart.toISOString())
        .lte("scheduled_at", periodEnd.toISOString());

      const relatedLeadIds = Array.from(
        new Set(
          [...(meetingEvents || []), ...(meetingActivities || [])]
            .map((item) => item.lead_id)
            .filter(Boolean)
        )
      );

      const { data: relatedLeads } = relatedLeadIds.length
        ? await supabase
            .from("crm_leads")
            .select("id, sdr_staff_id, scheduled_by_staff_id")
            .in("id", relatedLeadIds)
        : { data: [] as any[] };

      const leadAttributionMap = new Map(
        (relatedLeads || []).map((lead) => [
          lead.id,
          lead.sdr_staff_id || lead.scheduled_by_staff_id || null,
        ])
      );

      // Attribution: use credited_staff_id directly (events are now created with proper SDR/closer credit)
      // Fallback to lead-based attribution for legacy events
      const attributedMeetingEvents = (meetingEvents || []).map((event) => ({
        ...event,
        attributed_sdr_id: leadAttributionMap.get(event.lead_id) || event.credited_staff_id || null,
      }));

      const attributedMeetingActivities = (meetingActivities || []).map((activity) => ({
        ...activity,
        attributed_sdr_id: leadAttributionMap.get(activity.lead_id) || null,
      }));

      // Deduplicate by lead + event_type + credited_staff_id to keep separate SDR/closer events
      const uniqueAttributedMeetingEvents = (() => {
        const seen = new Set<string>();
        return attributedMeetingEvents.filter((event) => {
          const key = `${event.lead_id}-${event.event_type}-${event.credited_staff_id || "unassigned"}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      })();

      // Load sales
      const { data: salesData } = await supabase
        .from("crm_sales")
        .select(`
          *,
          closer:onboarding_staff!crm_sales_closer_staff_id_fkey(id, name),
          sdr:onboarding_staff!crm_sales_sdr_staff_id_fkey(id, name),
          pipeline:crm_pipelines(id, name),
          product:onboarding_services(id, name),
          lead:crm_leads(id, name, company)
        `)
        .gte("sale_date", format(periodStart, "yyyy-MM-dd"))
        .lte("sale_date", format(periodEnd, "yyyy-MM-dd"));

      // Load targets
      const { data: targets } = await supabase
        .from("crm_sales_targets")
        .select("*")
        .eq("month", now.getMonth() + 1)
        .eq("year", now.getFullYear())
        .in("target_type", ["calls", "meetings"]);

      // Calculate approach totals
      const totalApproaches = (dailyActivities || []).reduce((sum, a) => sum + (a.approaches || 0), 0);
      const totalConnections = (dailyActivities || []).reduce((sum, a) => sum + (a.connections || 0), 0);
      const totalQualifications = (dailyActivities || []).reduce((sum, a) => sum + (a.qualifications || 0), 0);

      // Call-management metrics remain on scheduled_calls; meeting KPIs are canonical from meeting events
      const totalCancelled = (meetingActivities || []).filter((a: any) => a.status === "cancelled" || a.status === "canceled").length;
      const totalRescheduled = (meetingActivities || []).filter((a: any) => a.status === "rescheduled").length;

      // Reunião ÚNICA = mesmo lead + mesmo tipo + mesmo horário (ao minuto).
      // Um mesmo agendamento gera várias linhas de evento (crédito p/ SDR, closer,
      // dono...) — contar linhas cruas inflava (36 vs 18 reais). Já deduplicar só por
      // lead+tipo era agressivo demais: colapsava 2 reuniões distintas do mesmo lead
      // em dias diferentes (era o "17 + 3 = 18"). Incluir o horário resolve os dois.
      const meetingKey = (event: any) =>
        `${event.lead_id}-${event.event_type}-${event.event_date ? new Date(event.event_date).toISOString().slice(0, 16) : "nd"}`;
      const uniqueByLead = (() => {
        const seen = new Set<string>();
        return uniqueAttributedMeetingEvents.filter((event) => {
          const key = meetingKey(event);
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      })();
      const meetingEventsScheduled = uniqueByLead.filter(e => e.event_type === "scheduled").length;
      const meetingEventsRealized = uniqueByLead.filter(e => e.event_type === "realized").length;
      const meetingEventsNoShow = uniqueByLead.filter(e => e.event_type === "no_show").length;

      // Reuniões agendadas SEM DESFECHO: lead foi agendado mas nunca virou realizada/no-show/fora do ICP
      const leadEventTypes = new Map<string, Set<string>>();
      uniqueAttributedMeetingEvents.forEach((e: any) => {
        if (!e.lead_id) return;
        if (!leadEventTypes.has(e.lead_id)) leadEventTypes.set(e.lead_id, new Set());
        leadEventTypes.get(e.lead_id)!.add(e.event_type);
      });
      let meetingEventsSemDesfecho = 0;
      leadEventTypes.forEach((types) => {
        if (types.has("scheduled") && !types.has("realized") && !types.has("no_show") && !types.has("out_of_icp")) {
          meetingEventsSemDesfecho++;
        }
      });

      // Os cards do "Detalhamento" usam a MESMA lista única do KPI — sem repetidos
      // e batendo com os números de cima.
      const eventDetails: MeetingEventDetail[] = uniqueByLead
        .filter(e => ["scheduled", "realized", "no_show", "out_of_icp"].includes(e.event_type))
        .map(e => ({
          id: e.id,
          lead_id: e.lead_id,
          lead_name: e.lead?.name || "Lead",
          lead_company: e.lead?.company || undefined,
          event_type: e.event_type,
          event_date: e.event_date,
          credited_staff_name: e.credited_staff?.name || undefined,
          attributed_sdr_id: e.attributed_sdr_id || undefined,
        }));
      setMeetingEventDetails(eventDetails);

      const totalScheduled = meetingEventsScheduled;
      const totalCompleted = meetingEventsRealized;
      const totalNoShow = meetingEventsNoShow;

      const showUpPercent = totalScheduled > 0 ? ((totalCompleted / totalScheduled) * 100) : 0;
      const noShowPercent = totalScheduled > 0 ? ((totalNoShow / totalScheduled) * 100) : 0;

      // Metas: fonte da verdade = sistema de Metas (crm_goal_values, tela Definir
      // Metas), por SDR. crm_sales_targets é legado (fallback); NUNCA usar os
      // defaults 122/99 — inventavam meta que não existe.
      const gy = periodStart.getFullYear();
      const gm = periodStart.getMonth() + 1;
      const { data: goalTypesSdr } = await supabase
        .from("crm_goal_types")
        .select("id, name")
        .eq("category", "sdr")
        .eq("is_active", true);
      // Semântica UNV: a meta cadastrada pro SDR (tipo "Agendamentos", a mesma das
      // faixas de remuneração) é cobrada em REUNIÕES REALIZADAS — é a meta de
      // reuniões. Meta de agendamentos separada só existe se criarem um tipo próprio
      // (ex: "Agendamentos marcados"); hoje mostra "—".
      const meetTypeIds = (goalTypesSdr || []).filter(t => /agendam|reuni/i.test(t.name)).map(t => t.id);
      const agendTypeIds: string[] = [];
      const allTypeIds = [...agendTypeIds, ...meetTypeIds];
      const { data: sdrGoals } = allTypeIds.length
        ? await supabase
            .from("crm_goal_values")
            .select("staff_id, goal_type_id, meta_value")
            .in("goal_type_id", allTypeIds)
            .eq("month", gm)
            .eq("year", gy)
        : { data: [] as any[] };
      const goalMetaMap: Record<string, { agend: number; reunioes: number }> = {};
      (sdrGoals || []).forEach((g: any) => {
        const r = goalMetaMap[g.staff_id] || { agend: 0, reunioes: 0 };
        if (agendTypeIds.includes(g.goal_type_id)) r.agend += Number(g.meta_value) || 0;
        if (meetTypeIds.includes(g.goal_type_id)) r.reunioes += Number(g.meta_value) || 0;
        goalMetaMap[g.staff_id] = r;
      });
      setSdrGoalMetas(goalMetaMap);
      const sumGoal = (f: "agend" | "reunioes") =>
        (sdrStaff || []).reduce((s, sd) => s + (goalMetaMap[sd.id]?.[f] || 0), 0);
      const callsTarget = targets?.find(t => t.target_type === "calls");
      const meetingsTarget = targets?.find(t => t.target_type === "meetings");
      const metaAgendamentos = sumGoal("agend") || callsTarget?.target_value || 0;
      const metaReunioes = sumGoal("reunioes") || meetingsTarget?.target_value || 0;

      // Calculate projections
      const dailyAvgMeetings = daysElapsed > 0 ? totalCompleted / daysElapsed : 0;
      const projectedMeetings = dailyAvgMeetings * totalDaysInPeriod;

      // Conversion rates
      const conversaoAbord = totalApproaches > 0 ? (totalConnections / totalApproaches) * 100 : 0;
      const conversaoAgend = totalConnections > 0 ? (totalScheduled / totalConnections) * 100 : 0;
      const totalSales = salesData?.length || 0;
      const conversaoVendas = totalCompleted > 0 ? (totalSales / totalCompleted) * 100 : 0;

      setMetrics({
        reunioes: totalCompleted,
        showUpPercent,
        noShowPercent,
        agendamentos: totalScheduled,
        qualificacoes: totalQualifications,
        cancelamentos: totalCancelled,
        reagendamentos: totalRescheduled,
        noShow: totalNoShow,
        semDesfecho: meetingEventsSemDesfecho,
        metaPercent: metaReunioes > 0 ? (totalCompleted / metaReunioes) * 100 : 0,
        metaAgendamentos,
        metaReunioes,
        metaAgendamentosPercent: metaAgendamentos > 0 ? (totalScheduled / metaAgendamentos) * 100 : 0,
        metaReunioesPercent: metaReunioes > 0 ? (totalCompleted / metaReunioes) * 100 : 0,
        projecao: projectedMeetings,
        projecaoPercent: metaReunioes > 0 ? (projectedMeetings / metaReunioes) * 100 : 0,
      });

      setApproachMetrics({
        abordagens: totalApproaches,
        conexoes: totalConnections,
        conversaoAbord,
        conversaoAgend,
        conversaoVendas,
        diariaReunioes: dailyAvgMeetings,
      });

      // Calculate SDR metrics from canonical meeting events
      const sdrMetricsList: SDRMetrics[] = (sdrStaff || []).map(sdr => {
        const sdrActivities = (dailyActivities || []).filter(a => a.staff_id === sdr.id);
        // cancelamento/reagendamento por SDR: agenda do lead atribuído a ele
        const sdrCalls = attributedMeetingActivities.filter((a: any) => a.attributed_sdr_id === sdr.id);
        // Deduplica as reuniões deste SDR pela mesma chave (lead+tipo+horário),
        // pra ele nunca contar a mesma reunião duas vezes.
        // Atribuição = SDR do lead (attributed_sdr_id), a MESMA régua do card de
        // Detalhamento — senão o topo mostra 20 e a lista 22.
        const sdrMeetingEvents = (() => {
          const seen = new Set<string>();
          return uniqueAttributedMeetingEvents.filter(e => {
            if (e.attributed_sdr_id !== sdr.id) return false;
            const k = meetingKey(e);
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
          });
        })();
        const sdrEventsScheduled = sdrMeetingEvents.filter(e => e.event_type === "scheduled").length;
        const sdrEventsRealized = sdrMeetingEvents.filter(e => e.event_type === "realized").length;
        const sdrEventsNoShow = sdrMeetingEvents.filter(e => e.event_type === "no_show").length;

        // Agendadas sem desfecho deste SDR
        const sdrLeadEventTypes = new Map<string, Set<string>>();
        sdrMeetingEvents.forEach((e: any) => {
          if (!e.lead_id) return;
          if (!sdrLeadEventTypes.has(e.lead_id)) sdrLeadEventTypes.set(e.lead_id, new Set());
          sdrLeadEventTypes.get(e.lead_id)!.add(e.event_type);
        });
        let sdrSemDesfecho = 0;
        sdrLeadEventTypes.forEach((types) => {
          if (types.has("scheduled") && !types.has("realized") && !types.has("no_show") && !types.has("out_of_icp")) {
            sdrSemDesfecho++;
          }
        });

        const approaches = sdrActivities.reduce((sum, a) => sum + (a.approaches || 0), 0);
        const connections = sdrActivities.reduce((sum, a) => sum + (a.connections || 0), 0);
        const scheduled = sdrActivities.reduce((sum, a) => sum + (a.scheduled || 0), 0);
        const qualified = sdrActivities.reduce((sum, a) => sum + (a.qualifications || 0), 0);
        const cancelled = sdrCalls.filter((c: any) => c.status === "cancelled" || c.status === "canceled").length;
        const rescheduled = sdrCalls.filter(c => c.status === "rescheduled").length;
        const callsScheduled = sdrEventsScheduled;
        const noShow = sdrEventsNoShow;
        const meetings = sdrEventsRealized;
        const noShowPct = callsScheduled > 0 ? (noShow / callsScheduled) * 100 : 0;

        return {
          id: sdr.id,
          name: sdr.name,
          approaches,
          connections,
          scheduled,
          callsScheduled,
          cancelled,
          rescheduled,
          noShow,
          qualified,
          meetings,
          noShowPercent: noShowPct,
          semDesfecho: sdrSemDesfecho,
        };
      });
      setSDRs(sdrMetricsList);

      // Calculate daily meetings by SDR
      const dailyMeetings: { day: number; [key: string]: number }[] = [];
      for (let day = 1; day <= totalDaysInPeriod; day++) {
        const dayData: { day: number; [key: string]: number } = { day };
        sdrMetricsList.forEach(sdr => {
          const dayMeetings = attributedMeetingActivities.filter(activity => {
            const callDate = new Date(activity.scheduled_at);
            const dayOfPeriod = differenceInDays(callDate, periodStart) + 1;
            return dayOfPeriod === day && activity.attributed_sdr_id === sdr.id && activity.status === "completed";
          }).length;
          dayData[sdr.name] = dayMeetings;
        });
        dailyMeetings.push(dayData);
      }
      setDailyMeetingsData(dailyMeetings);

      // Evolução do No Show e Agendadas x Realizadas saem dos EVENTOS de reunião
      // (mesma fonte dos números de cima). Antes liam crm_scheduled_calls, que
      // não é mais alimentada — por isso os dois gráficos viviam zerados.
      const eventDay = (e: { event_date?: string | null }) =>
        e.event_date ? differenceInDays(new Date(e.event_date), periodStart) + 1 : -1;
      const eventsByDay = new Map<number, { scheduled: number; realized: number; noShow: number }>();
      uniqueByLead.forEach((e: any) => {
        const d = eventDay(e);
        if (d < 1 || d > totalDaysInPeriod) return;
        if (!eventsByDay.has(d)) eventsByDay.set(d, { scheduled: 0, realized: 0, noShow: 0 });
        const slot = eventsByDay.get(d)!;
        if (e.event_type === "scheduled") slot.scheduled++;
        else if (e.event_type === "realized") slot.realized++;
        else if (e.event_type === "no_show") slot.noShow++;
      });

      // cancelamento/reagendamento vêm da agenda (crm_activities do tipo reunião)
      const activityDay = (a: { scheduled_at?: string | null }) =>
        a.scheduled_at ? differenceInDays(new Date(a.scheduled_at), periodStart) + 1 : -1;
      const cancelByDay = new Map<number, number>();
      const reschedByDay = new Map<number, number>();
      (meetingActivities || []).forEach((a: any) => {
        const d = activityDay(a);
        if (d < 1 || d > totalDaysInPeriod) return;
        if (a.status === "cancelled" || a.status === "canceled") cancelByDay.set(d, (cancelByDay.get(d) || 0) + 1);
        if (a.status === "rescheduled") reschedByDay.set(d, (reschedByDay.get(d) || 0) + 1);
      });

      const noShowEvolution: { day: number; noShow: number; avg: number }[] = [];
      let cumulativeNoShow = 0;
      let cumulativeTotal = 0;
      for (let day = 1; day <= totalDaysInPeriod; day++) {
        const slot = eventsByDay.get(day) || { scheduled: 0, realized: 0, noShow: 0 };
        // base do dia = reuniões que tiveram desfecho (realizada ou no-show)
        const dayTotal = slot.realized + slot.noShow;
        cumulativeNoShow += slot.noShow;
        cumulativeTotal += dayTotal;
        noShowEvolution.push({
          day,
          noShow: dayTotal > 0 ? (slot.noShow / dayTotal) * 100 : 0,
          avg: cumulativeTotal > 0 ? (cumulativeNoShow / cumulativeTotal) * 100 : 0,
        });
      }
      setNoShowData(noShowEvolution);

      // Calculate calls vs completed by day
      const callsComparison: { day: number; agendamentos: number; reunioes: number; cancelamentos: number; reagendamentos: number }[] = [];
      for (let day = 1; day <= totalDaysInPeriod; day++) {
        const slot = eventsByDay.get(day) || { scheduled: 0, realized: 0, noShow: 0 };
        callsComparison.push({
          day,
          agendamentos: slot.scheduled,
          reunioes: slot.realized,
          cancelamentos: cancelByDay.get(day) || 0,
          reagendamentos: reschedByDay.get(day) || 0,
        });
      }
      setCallsVsCompletedData(callsComparison);

      // Sales summary
      const totalFaturamento = (salesData || []).reduce((sum, s) => sum + (s.billing_value || 0), 0);
      const totalReceita = (salesData || []).reduce((sum, s) => sum + (s.revenue_value || 0), 0);
      setSalesSummary({
        faturamento: totalFaturamento,
        receita: totalReceita,
        quantidade: totalSales,
      });

      // Sales by SDR
      const salesBySdr: SaleBySDR[] = (salesData || []).map(s => ({
        id: s.id,
        pipeline: s.pipeline?.name || "-",
        client: s.lead?.company || s.lead?.name || "-",
        service: s.product?.name || s.product_name || "-",
        sdr: s.sdr?.name || "-",
        billing: s.billing_value || 0,
        revenue: s.revenue_value || 0,
        closer: s.closer?.name || "-",
      }));
      setSalesBySDR(salesBySdr);

    } catch (error) {
      console.error("Error loading presales indicators:", error);
    } finally {
      setLoading(false);
    }
  };

  const formatCurrency = (value: number) => {
    if (value >= 1000000) return `R$ ${(value / 1000000).toFixed(1)} mi`;
    if (value >= 1000) return `R$ ${(value / 1000).toFixed(0)} mil`;
    return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
  };

  const formatNumber = (value: number, decimals = 0) => {
    return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: decimals }).format(value);
  };

  if (loading && children) return <>{children(PREVENDAS_CARREGANDO)}{null}</>;
  if (loading) {
    return (
      <div className="p-4 md:p-6 space-y-6">
        <div className="grid grid-cols-3 gap-4">
          {Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {Array(8).fill(0).map((_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}
        </div>
        <Skeleton className="h-80 rounded-2xl" />
      </div>
    );
  }

  const getNoShowColor = (pct: number) =>
    pct <= 10 ? "text-emerald-700 dark:text-emerald-400" : pct <= 20 ? "text-foreground" : "text-rose-700 dark:text-rose-400";

  const getNoShowBg = (pct: number) =>
    pct <= 10 ? "bg-emerald-500/15" : pct <= 20 ? "bg-muted" : "bg-rose-500/15";

  // Filter by SDR if selected
  const filteredSdrs = selectedSDRs.length ? sdrs.filter(s => selectedSDRs.includes(s.id)) : sdrs;
  const filteredSales = selectedSDRs.length ? salesBySDR.filter(s => {
    const names = new Set(sdrs.filter(sd => selectedSDRs.includes(sd.id)).map(sd => sd.name));
    return names.has(s.sdr);
  }) : selectedPipelines.length ? salesBySDR.filter(s => {
    const names = new Set(pipelines.filter(p => selectedPipelines.includes(p.id)).map(p => p.name));
    return names.has(s.pipeline);
  }) : salesBySDR;

  const visibleMetrics = (() => {
    // Sem SDR específico selecionado, usa os TOTAIS GLOBAIS (reais). Somar por-SDR
    // aqui perdia as reuniões creditadas a quem não é SDR (closer/dono) — dava 18
    // no topo enquanto o card de Realizadas mostrava as 21 reais.
    if (selectedSDRs.length === 0) {
      return { ...metrics };
    }
    const agendamentos = filteredSdrs.reduce((sum, sdr) => sum + sdr.callsScheduled, 0);
    const reunioes = filteredSdrs.reduce((sum, sdr) => sum + sdr.meetings, 0);
    const noShow = filteredSdrs.reduce((sum, sdr) => sum + sdr.noShow, 0);
    const qualificacoes = filteredSdrs.reduce((sum, sdr) => sum + sdr.qualified, 0);
    const cancelamentos = filteredSdrs.reduce((sum, sdr) => sum + sdr.cancelled, 0);
    const reagendamentos = filteredSdrs.reduce((sum, sdr) => sum + sdr.rescheduled, 0);
    const semDesfecho = filteredSdrs.reduce((sum, sdr) => sum + (sdr.semDesfecho || 0), 0);
    const showUpPercent = agendamentos > 0 ? (reunioes / agendamentos) * 100 : 0;
    const noShowPercent = agendamentos > 0 ? (noShow / agendamentos) * 100 : 0;

    // Metas dos SDRs selecionados (do sistema de Metas) — soma quando tem mais de um
    const sdrMeta = selectedSDRs.reduce((acc, id) => {
      const m = sdrGoalMetas[id] || { agend: 0, reunioes: 0 };
      return { agend: acc.agend + m.agend, reunioes: acc.reunioes + m.reunioes };
    }, { agend: 0, reunioes: 0 });
    return {
      ...metrics,
      agendamentos,
      reunioes,
      noShow,
      semDesfecho,
      qualificacoes,
      cancelamentos,
      reagendamentos,
      showUpPercent,
      noShowPercent,
      metaAgendamentos: sdrMeta.agend,
      metaReunioes: sdrMeta.reunioes,
      metaPercent: sdrMeta.reunioes > 0 ? (reunioes / sdrMeta.reunioes) * 100 : 0,
      metaAgendamentosPercent: sdrMeta.agend > 0 ? (agendamentos / sdrMeta.agend) * 100 : 0,
      metaReunioesPercent: sdrMeta.reunioes > 0 ? (reunioes / sdrMeta.reunioes) * 100 : 0,
      projecaoPercent: sdrMeta.reunioes > 0 ? (metrics.projecao / sdrMeta.reunioes) * 100 : 0,
    };
  })();

  // Entradas de leads no período, respeitando filtro de SDR e funil
  const leadsCount = periodLeads.filter(l =>
    (selectedPipelines.length === 0 || (l.pipeline_id && selectedPipelines.includes(l.pipeline_id))) &&
    (selectedSDRs.length === 0 ||
      (l.sdr_staff_id && selectedSDRs.includes(l.sdr_staff_id)) ||
      (!l.sdr_staff_id && l.scheduled_by_staff_id && selectedSDRs.includes(l.scheduled_by_staff_id)))
  ).length;

  // Leads agendados SEM DESFECHO (agendados que nunca viraram realizada/no-show/fora do ICP)
  const semDesfechoLeads = (() => {
    const source = selectedSDRs.length
      ? meetingEventDetails.filter(e => e.attributed_sdr_id && selectedSDRs.includes(e.attributed_sdr_id))
      : meetingEventDetails;
    const byLead = new Map<string, { lead_id: string; lead_name: string; lead_company?: string; types: Set<string>; scheduledDate?: string }>();
    source.forEach((e) => {
      if (!e.lead_id) return;
      let r = byLead.get(e.lead_id);
      if (!r) {
        r = { lead_id: e.lead_id, lead_name: e.lead_name, lead_company: e.lead_company, types: new Set<string>() };
        byLead.set(e.lead_id, r);
      }
      r.types.add(e.event_type);
      if (e.event_type === "scheduled") r.scheduledDate = e.event_date;
    });
    return Array.from(byLead.values())
      .filter(r => r.types.has("scheduled") && !r.types.has("realized") && !r.types.has("no_show") && !r.types.has("out_of_icp"))
      .sort((a, b) => (a.scheduledDate || "").localeCompare(b.scheduledDate || ""));
  })();

  // Leads por trás de cada card (agendadas/realizadas/no-show)
  const leadsForType = (type: "scheduled" | "realized" | "no_show" | "sem_desfecho") => {
    if (type === "sem_desfecho") return semDesfechoLeads;
    const source = selectedSDRs.length
      ? meetingEventDetails.filter(e => e.attributed_sdr_id && selectedSDRs.includes(e.attributed_sdr_id))
      : meetingEventDetails;
    const byLead = new Map<string, { lead_id: string; lead_name: string; lead_company?: string; types: Set<string>; scheduledDate?: string }>();
    source.forEach((e) => {
      if (!e.lead_id || e.event_type !== type) return;
      if (!byLead.has(e.lead_id)) {
        byLead.set(e.lead_id, { lead_id: e.lead_id, lead_name: e.lead_name, lead_company: e.lead_company, types: new Set([type]), scheduledDate: e.event_date });
      }
    });
    return Array.from(byLead.values());
  };
  const LEAD_LIST_TITLE: Record<string, string> = {
    scheduled: "Reuniões agendadas",
    realized: "Reuniões realizadas",
    no_show: "No-shows",
    sem_desfecho: "Reuniões agendadas sem desfecho",
  };
  const dialogLeads = leadListType ? leadsForType(leadListType) : [];

  const handleMarkOutcome = async (leadId: string, eventType: "realized" | "no_show" | "out_of_icp") => {
    setMarkingKey(`${leadId}:${eventType}`);
    try {
      const staffId = await getCurrentStaffId();
      if (!staffId) {
        toast.error("Não foi possível identificar seu usuário no sistema.");
        return;
      }
      const { data: lead } = await supabase
        .from("crm_leads")
        .select("pipeline_id, stage_id, owner_staff_id")
        .eq("id", leadId)
        .single();
      if (!lead?.pipeline_id || !lead?.stage_id) {
        toast.error("Lead sem pipeline/etapa — não dá pra marcar por aqui.");
        return;
      }
      const ok = await trackMeetingEvent(
        leadId,
        lead.pipeline_id,
        lead.stage_id,
        eventType,
        lead.owner_staff_id || staffId,
        staffId
      );
      if (!ok) {
        toast.error("Não foi possível marcar (talvez já esteja marcado).");
        return;
      }
      toast.success(
        eventType === "realized" ? "Reunião marcada como realizada."
          : eventType === "no_show" ? "Reunião marcada como no-show."
          : "Lead marcado como fora do ICP."
      );
      await loadData();
    } catch (err: any) {
      console.error("Erro ao marcar desfecho:", err);
      toast.error(err?.message || "Erro ao marcar desfecho.");
    } finally {
      setMarkingKey(null);
    }
  };

  // Visual da Visão geral (03/11/2026, Fabrício): navy como cor única de destaque; as seções
  // viram a mesma moldura (BlocoVG) e os cards de número usam o mesmo desenho. As cores por
  // categoria (verde/azul/roxo/âmbar) saíram: vermelho só em alerta, verde só em meta batida.
  const GlowCard = ({ children, className = "" }: { children: React.ReactNode; className?: string; glowColor?: string }) => (
    <div className={cn("relative rounded-lg border border-border/60 bg-card overflow-hidden", className)}>
      {children}
    </div>
  );
  const TONE = { green: VG_NAVY, blue: VG_NAVY, violet: VG_NAVY, amber: VG_NAVY };
  const Section = ({ label, children, cols, sub }: { tone?: string; label: string; children: React.ReactNode; cols?: string; sub?: string }) => (
    <BlocoVG titulo={label} sub={sub}>
      <div className={cn("grid gap-2", cols || "grid-cols-2 sm:grid-cols-3")}>{children}</div>
    </BlocoVG>
  );
  const corMetric = (color: string | undefined, label: string, value: string | number) =>
    color === "#f87171" || color === "#fb923c" ? VG_VERMELHO : color === "#34d399" && /meta|projet/i.test(label) && String(value).includes("%") ? VG_VERDE : VG_TINTA;
  const Metric = ({ label, value, color, big, onClick }: { tone?: string; label: string; value: string | number; color?: string; big?: boolean; onClick?: () => void }) => (
    <div
      className="rounded-lg border border-border/60 bg-card p-3 min-w-0"
      {...clicavel(onClick || (() => detalhe.abrir({ titulo: label, conteudo: <PainelIndicador valor={value} /> })))}
    >
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground truncate">{label}{onClick ? " ›" : ""}</p>
      <p className={cn("font-semibold mt-1 tabular-nums", big ? "text-2xl" : "text-lg")} style={{ color: corMetric(color, label, value) }}>{value}</p>
    </div>
  );

  const cabecalho = (
    <>
      <div>
        <h2 className="text-lg font-bold" style={{ color: VG_TINTA }}>Pré vendas</h2>
        <p className="text-xs text-muted-foreground">Leads, agendamentos, reuniões e desempenho dos SDRs no período.</p>
      </div>

      {/* ── Filtros ── */}
      <div className="flex flex-wrap items-center gap-3">
        <Popover open={dateOpen} onOpenChange={setDateOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="h-9 gap-2 rounded-lg text-xs border-border ">
              <CalendarIcon className="h-3.5 w-3.5" />
              {dateRange?.from ? (
                dateRange.to ? (
                  <>{format(dateRange.from, "dd/MM", { locale: ptBR })} - {format(dateRange.to, "dd/MM", { locale: ptBR })}</>
                ) : format(dateRange.from, "dd/MM/yy", { locale: ptBR })
              ) : "Período"}
              <ChevronDown className="h-3 w-3" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            <Calendar mode="range" selected={dateRange} onSelect={setDateRange} locale={ptBR} numberOfMonths={2} className="pointer-events-auto" />
          </PopoverContent>
        </Popover>
        
        {!isSDRUser && (
          <MultiFilter label="Todos os SDRs" options={sdrs} selected={selectedSDRs} onChange={setSelectedSDRs} />
        )}

        <MultiFilter label="Todos os Funis" options={pipelines} selected={selectedPipelines} onChange={setSelectedPipelines} />

        <div className="ml-auto flex items-center gap-2">
          <CRMGoalStrategyDialog />
          <Button variant="outline" size="sm" onClick={() => setImportDialogOpen(true)} className="h-9 text-xs rounded-lg border-border bg-card/80">
            <Upload className="h-3.5 w-3.5 mr-1.5" />
            Importar
          </Button>
          {dateRange?.from && dateRange?.to && (
            <Badge className="text-xs bg-muted text-foreground border-border">
              {format(dateRange.from, "dd/MM", { locale: ptBR })} - {format(dateRange.to, "dd/MM/yyyy", { locale: ptBR })}
            </Badge>
          )}
        </div>
      </div>
    </>
  );

  const sec_detalhamento = (
    <>
      {/* ── Detalhamento de Reuniões ── */}
      <details className="group rounded-lg border border-border/60 bg-card">
        <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold flex items-center justify-between gap-2">
          <span>Lista das reuniões: agendadas, realizadas, no-show e fora do ICP</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>
        <div className="px-4 pb-4">
        <MeetingDetailCards events={selectedSDRs.length ? meetingEventDetails.filter(e => e.attributed_sdr_id && selectedSDRs.includes(e.attributed_sdr_id)) : meetingEventDetails} />
        </div>
      </details>

    </>
  );

  const sec_funil3d = (
    <>
      {/* ── Funil de Conversão 3D: Leads → Agendamentos → Realizadas → Vendas ── */}
      <div className="rounded-lg border border-border/60 bg-card p-4">
        <div className="flex items-center gap-2 text-sm font-semibold mb-2" style={{ color: VG_TINTA }}>
          <Filter className="h-4 w-4" /> Funil de conversão
        </div>
        {(() => {
          const steps = [
            { label: "Leads", value: leadsCount },
            { label: "Agendamentos", value: visibleMetrics.agendamentos },
            { label: "Realizadas", value: visibleMetrics.reunioes },
            { label: "Vendas", value: filteredSales.length },
          ];
          // Cone 3D estilo infográfico (mesmo desenho do Quadro de Gestão à Vista)
          const PAL = [
            { main: "#FFD0A8", light: "#FFE4CC", dark: "#E8A878" },
            { main: "#FF7A7A", light: "#FFC799", dark: "#D98744" },
            { main: "#FF4D4D", light: "#FF7A7A", dark: "#B30404" },
            { main: "#D90404", light: "#F40505", dark: "#8F0303" },
          ];
          const n = steps.length;
          const sliceH = 44, gap = 10, cx = 118, top = 36;
          const H = top + n * (sliceH + gap) + 26;
          const W = 560;
          const rAt = (i: number) => 112 - (86 * i) / n;
          return (
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ maxHeight: 340 }}>
              <defs>
                {PAL.map((c, i) => (
                  <linearGradient key={i} id={`psf${i}`} x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor={c.dark} />
                    <stop offset="45%" stopColor={c.light} />
                    <stop offset="100%" stopColor={c.dark} />
                  </linearGradient>
                ))}
              </defs>
              {steps.map((s, i) => {
                const c = PAL[i];
                const y = top + i * (sliceH + gap);
                const yb = y + sliceH;
                const rt = rAt(i), rb = rAt(i + 1);
                const ryt = rt * 0.26, ryb = rb * 0.26;
                const conv = i > 0 && steps[i - 1].value > 0 ? (s.value / steps[i - 1].value) * 100 : null;
                const barY = y + sliceH / 2 - 15;
                return (
                  <g key={i}>
                    <rect x={cx} y={barY} width={W - cx - 12} height={30} rx={3} fill={c.main} />
                    <text x={cx + 128} y={barY + 20} fontSize={15} fontWeight={700} fill="#fff">{s.label}</text>
                    <text x={W - 22} y={barY + 20} fontSize={15} fontWeight={800} fill="#fff" textAnchor="end">{s.value.toLocaleString("pt-BR")}</text>
                    {conv != null && (
                      <text x={W - 22} y={barY + 42} fontSize={10} fill="currentColor" opacity={0.55} textAnchor="end">↓ {conv.toFixed(0)}% de conversão</text>
                    )}
                    <path d={`M ${cx - rt} ${y} L ${cx - rb} ${yb} A ${rb} ${ryb} 0 0 0 ${cx + rb} ${yb} L ${cx + rt} ${y} A ${rt} ${ryt} 0 0 1 ${cx - rt} ${y} Z`} fill={`url(#psf${i})`} />
                    <ellipse cx={cx} cy={y} rx={rt} ry={ryt} fill={c.light} />
                    <ellipse cx={cx} cy={y} rx={rt * 0.45} ry={ryt * 0.45} fill={c.main} opacity={0.35} />
                  </g>
                );
              })}
            </svg>
          );
        })()}
        <p className="text-[11px] text-muted-foreground mt-1">Leads dos funis de entrada real no período · conversão etapa a etapa até a venda.</p>
      </div>

    </>
  );

  // Um bloco só pras reuniões da pré-venda (30/12/2026): Destaques e Atividades repetiam
  // agendamentos, reuniões e no-show; "Leads" e "% da Meta" já aparecem em outro lugar da tela.
  // No-show sobre as reuniões com desfecho (realizadas + no-show): a mesma conta dos Pontos de atenção.
  const noShowDesfecho = visibleMetrics.reunioes + visibleMetrics.noShow > 0 ? (visibleMetrics.noShow / (visibleMetrics.reunioes + visibleMetrics.noShow)) * 100 : 0;
  const sec_resumoPre = (
    <>
      <Section label="Reuniões e atividades" sub="Show up sobre as agendadas, no-show sobre as que tiveram desfecho. Os números com seta abrem a lista de leads." cols="grid-cols-2 sm:grid-cols-4 lg:grid-cols-8">
        <Metric tone={TONE.amber} label="Agendamentos" value={visibleMetrics.agendamentos} color={TONE.amber} onClick={leadsForType("scheduled").length > 0 ? () => setLeadListType("scheduled") : undefined} />
        <Metric tone={TONE.amber} label="Reuniões" value={visibleMetrics.reunioes} onClick={leadsForType("realized").length > 0 ? () => setLeadListType("realized") : undefined} />
        <Metric label="Show Up" value={`${visibleMetrics.showUpPercent.toFixed(0)}%`} />
        <Metric label="No Show" value={`${visibleMetrics.noShow} (${noShowDesfecho.toFixed(0)}%)`} color={noShowDesfecho > 30 ? "#f87171" : undefined} onClick={leadsForType("no_show").length > 0 ? () => setLeadListType("no_show") : undefined} />
        <Metric tone={TONE.amber} label="Sem Desfecho" value={visibleMetrics.semDesfecho} color={visibleMetrics.semDesfecho > 0 ? "#fb923c" : undefined} onClick={semDesfechoLeads.length > 0 ? () => setLeadListType("sem_desfecho") : undefined} />
        <Metric tone={TONE.amber} label="Qualificações" value={visibleMetrics.qualificacoes} />
        <Metric tone={TONE.amber} label="Cancelamentos" value={visibleMetrics.cancelamentos} />
        <Metric tone={TONE.amber} label="Reagendamentos" value={visibleMetrics.reagendamentos} />
      </Section>
    </>
  );

  const sec_metasProjecao = (
    <>
      {/* ── Metas & Projeção (verde) ── */}
      <Section tone={TONE.green} label="Metas & Projeção" cols="grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
        <Metric tone={TONE.green} label="Meta Agend." value={visibleMetrics.metaAgendamentos > 0 ? visibleMetrics.metaAgendamentos : "—"} />
        <Metric tone={TONE.green} label="Meta Reuniões" value={visibleMetrics.metaReunioes > 0 ? visibleMetrics.metaReunioes : "—"} />
        <Metric tone={TONE.green} label="% Meta Agend." value={visibleMetrics.metaAgendamentos > 0 ? `${visibleMetrics.metaAgendamentosPercent.toFixed(0)}%` : "—"} color={visibleMetrics.metaAgendamentosPercent >= 100 ? "#34d399" : "#fbbf24"} />
        <Metric tone={TONE.green} label="% Meta Reuniões" value={visibleMetrics.metaReunioes > 0 ? `${visibleMetrics.metaReunioesPercent.toFixed(0)}%` : "—"} color={visibleMetrics.metaReunioesPercent >= 100 ? "#34d399" : "#fbbf24"} />
        <Metric tone={TONE.green} label="Projeção" value={formatNumber(metrics.projecao, 0)} color={TONE.green} />
        <Metric tone={TONE.green} label="% Projetado" value={visibleMetrics.metaReunioes > 0 ? `${visibleMetrics.projecaoPercent.toFixed(0)}%` : "—"} color={visibleMetrics.projecaoPercent >= 100 ? "#34d399" : "#fbbf24"} />
      </Section>

    </>
  );

  const sec_abordagem = (
    <>
      {/* ── Funil de Abordagem (roxo) ── */}
      <Section tone={TONE.violet} label="Funil de Abordagem" cols="grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
        <Metric tone={TONE.violet} label="Abordagens" value={formatNumber(approachMetrics.abordagens)} color={TONE.violet} />
        <Metric tone={TONE.violet} label="Conexões" value={formatNumber(approachMetrics.conexoes)} />
        <Metric tone={TONE.violet} label="% Conv. Abord." value={`${approachMetrics.conversaoAbord.toFixed(1)}%`} />
        <Metric tone={TONE.violet} label="% Conv. Agend." value={`${approachMetrics.conversaoAgend.toFixed(1)}%`} />
        <Metric tone={TONE.violet} label="% Conv. Vendas" value={`${approachMetrics.conversaoVendas.toFixed(1)}%`} color="#34d399" />
        <Metric tone={TONE.violet} label="Diária Reuniões" value={approachMetrics.diariaReunioes.toFixed(1)} />
      </Section>

    </>
  );

  const sec_tabelaSdrs = (
    <>
      {/* ── Tabela SDRs ── */}
      <GlowCard glowColor="shadow-violet-500/10">
        <div className="p-5 pb-0">
          <h3 className="text-sm font-semibold flex items-center gap-2 mb-3">
            <div className="p-1.5 rounded-md bg-muted">
              <Users className="h-3.5 w-3.5 text-muted-foreground" />
            </div>
            Desempenho dos SDRs
          </h3>
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="text-xs border-border/50">
                <TableHead>SDR</TableHead>
                {leadsPorSdr && <TableHead className="text-center">Leads</TableHead>}
                <TableHead className="text-center">Abord.</TableHead>
                <TableHead className="text-center">Conexões</TableHead>
                <TableHead className="text-center">Agend.</TableHead>
                <TableHead className="text-center">Cancel.</TableHead>
                <TableHead className="text-center">Reag.</TableHead>
                <TableHead className="text-center">No Show</TableHead>
                <TableHead className="text-center">Qualif.</TableHead>
                <TableHead className="text-center">Reuniões</TableHead>
                <TableHead className="text-center">% NS</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredSdrs.map(sdr => (
                <TableRow key={sdr.id} className="text-sm border-border/50 hover:bg-muted/40">
                  <TableCell className="font-semibold">{sdr.name}</TableCell>
                  {leadsPorSdr && <TableCell className="text-center">{leadsPorSdr[sdr.id] ?? "-"}</TableCell>}
                  <TableCell className="text-center">{formatNumber(sdr.approaches)}</TableCell>
                  <TableCell className="text-center">{sdr.connections}</TableCell>
                  <TableCell className="text-center">{sdr.callsScheduled}</TableCell>
                  <TableCell className="text-center">{sdr.cancelled}</TableCell>
                  <TableCell className="text-center">{sdr.rescheduled}</TableCell>
                  <TableCell className="text-center font-semibold text-rose-400">{sdr.noShow}</TableCell>
                  <TableCell className="text-center">{sdr.qualified}</TableCell>
                  <TableCell className="text-center font-semibold text-[color:var(--vg-navy)]">{sdr.meetings}</TableCell>
                  <TableCell className="text-center">
                    <Badge className={cn("text-[11px] font-semibold border-0", getNoShowBg(sdr.noShowPercent), getNoShowColor(sdr.noShowPercent))}>
                      {sdr.noShowPercent.toFixed(1)}%
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
              {filteredSdrs.length > 1 && (
                <TableRow className="font-semibold text-sm bg-muted/30 border-border/50">
                  <TableCell>Total</TableCell>
                  {leadsPorSdr && <TableCell className="text-center">{filteredSdrs.reduce((s, c) => s + (leadsPorSdr[c.id] || 0), 0)}</TableCell>}
                  <TableCell className="text-center">{formatNumber(filteredSdrs.reduce((s, c) => s + c.approaches, 0))}</TableCell>
                  <TableCell className="text-center">{filteredSdrs.reduce((s, c) => s + c.connections, 0)}</TableCell>
                  <TableCell className="text-center">{filteredSdrs.reduce((s, c) => s + c.callsScheduled, 0)}</TableCell>
                  <TableCell className="text-center">{filteredSdrs.reduce((s, c) => s + c.cancelled, 0)}</TableCell>
                  <TableCell className="text-center">{filteredSdrs.reduce((s, c) => s + c.rescheduled, 0)}</TableCell>
                  <TableCell className="text-center">{filteredSdrs.reduce((s, c) => s + c.noShow, 0)}</TableCell>
                  <TableCell className="text-center">{filteredSdrs.reduce((s, c) => s + c.qualified, 0)}</TableCell>
                  <TableCell className="text-center">{filteredSdrs.reduce((s, c) => s + c.meetings, 0)}</TableCell>
                  <TableCell className="text-center">{metrics.noShowPercent.toFixed(1)}%</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </GlowCard>

    </>
  );

  const sec_graficos = (
    <>
      {/* ── Gráficos ── */}
      <div className="grid md:grid-cols-2 gap-4">
        {/* Reuniões por Dia */}
        <GlowCard glowColor="shadow-emerald-500/10">
          <div className="p-5">
            <h3 className="text-sm font-semibold flex items-center gap-2 mb-3">
              <div className="p-1.5 rounded-md bg-muted">
                <TrendingUp className="h-3.5 w-3.5 text-muted-foreground" />
              </div>
              Reuniões por Dia
            </h3>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart onClick={pontoGrafico} style={{ cursor: "pointer" }} data={dailyMeetingsData}>
                  <XAxis dataKey="day" tick={{ fontSize: 10 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid hsl(var(--border))", background: "hsl(var(--popover))", color: "hsl(var(--popover-foreground))" }} />
                  <Legend />
                  {sdrs.map((sdr, i) => (
                    <Bar key={sdr.id} dataKey={sdr.name} fill={[...VG_AZ, "#CC1B1B", VG_CINZA][i % 6]} stackId="a" radius={[4, 4, 0, 0]} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </GlowCard>

        {/* No Show */}
        <GlowCard glowColor="shadow-rose-500/10">
          <div className="p-5">
            <h3 className="text-sm font-semibold flex items-center gap-2 mb-3">
              <div className="p-1.5 rounded-md bg-muted">
                <AlertTriangle className="h-3.5 w-3.5 text-muted-foreground" />
              </div>
              Evolução No Show
            </h3>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart onClick={pontoGrafico} style={{ cursor: "pointer" }} data={noShowData}>
                  <XAxis dataKey="day" tick={{ fontSize: 10 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10 }} domain={[0, 50]} axisLine={false} tickLine={false} />
                  <Tooltip formatter={(value: number) => `${value.toFixed(1)}%`} contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid hsl(var(--border))", background: "hsl(var(--popover))", color: "hsl(var(--popover-foreground))" }} />
                  <Legend />
                  <Line type="monotone" dataKey="noShow" name="No Show %" stroke={VG_VERMELHO} strokeWidth={2} dot={{ r: 2, fill: VG_VERMELHO }} />
                  <Line type="monotone" dataKey="avg" name="Média" stroke={VG_CINZA} strokeDasharray="5 5" dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </GlowCard>
      </div>

    </>
  );

  const sec_agendadasRealizadas = (
    <>
      {/* Agendadas vs Realizadas */}
      <GlowCard glowColor="shadow-sky-500/10">
        <div className="p-5">
          <h3 className="text-sm font-semibold flex items-center gap-2 mb-3">
            <div className="p-1.5 rounded-md bg-muted">
              <Phone className="h-3.5 w-3.5 text-muted-foreground" />
            </div>
            Agendadas vs Realizadas
          </h3>
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart onClick={pontoGrafico} style={{ cursor: "pointer" }} data={callsVsCompletedData}>
                <XAxis dataKey="day" tick={{ fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid hsl(var(--border))", background: "hsl(var(--popover))", color: "hsl(var(--popover-foreground))" }} />
                <Legend />
                <Line type="monotone" dataKey="agendamentos" name="Agendamentos" stroke={VG_AZ[0]} strokeWidth={2.5} dot={false} />
                <Line type="monotone" dataKey="reunioes" name="Reuniões" stroke={VG_AZ[1]} strokeWidth={2.5} dot={false} />
                <Line type="monotone" dataKey="cancelamentos" name="Cancelamentos" stroke={VG_CINZA} strokeWidth={1.5} strokeDasharray="3 3" dot={false} />
                <Line type="monotone" dataKey="reagendamentos" name="Reagendamentos" stroke={VG_AZ[3]} strokeWidth={1.5} strokeDasharray="3 3" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </GlowCard>

    </>
  );

  const sec_vendasGeradas = (
    <>
      {/* ── Vendas Geradas (verde) ── */}
      <div className="space-y-2.5">
        <Section tone={TONE.green} label="Vendas Geradas" cols="grid-cols-3">
          <Metric tone={TONE.green} label="Faturamento" value={formatCurrency(salesSummary.faturamento)} color={TONE.green} />
          <Metric tone={TONE.green} label="Faturamento" value={formatCurrency(salesSummary.receita)} color={TONE.green} />
          <Metric tone={TONE.green} label="Quantidade" value={salesSummary.quantidade} />
        </Section>
      </div>

    </>
  );

  const sec_tabelaVendas = (
    <>
      {/* ── Tabela de Vendas ── */}
      <GlowCard glowColor="shadow-amber-500/10">
        <div className="p-5 pb-0">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <div className="p-1.5 rounded-md bg-muted">
                <Users className="h-3.5 w-3.5 text-muted-foreground" />
              </div>
              Vendas por SDR
            </h3>
            <Badge className="bg-muted text-foreground border-0 text-xs font-semibold">{filteredSales.length} vendas</Badge>
          </div>
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="text-xs border-border/50">
                <TableHead>Funil</TableHead>
                <TableHead>Cliente</TableHead>
                <TableHead>Serviço</TableHead>
                <TableHead>SDR</TableHead>
                <TableHead className="text-right">Faturamento</TableHead>
                <TableHead className="text-right">Faturamento</TableHead>
                <TableHead>Closer</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredSales.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center text-muted-foreground py-8">Nenhuma venda registrada</TableCell>
                </TableRow>
              ) : (
                filteredSales.map(sale => (
                  <TableRow key={sale.id} className="text-sm border-border/50 hover:bg-muted/40">
                    <TableCell>{sale.pipeline}</TableCell>
                    <TableCell>{sale.client}</TableCell>
                    <TableCell>{sale.service}</TableCell>
                    <TableCell>{sale.sdr}</TableCell>
                    <TableCell className="text-right">{formatCurrency(sale.billing)}</TableCell>
                    <TableCell className="text-right font-semibold text-foreground">{formatCurrency(sale.revenue)}</TableCell>
                    <TableCell>{sale.closer}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </GlowCard>

    </>
  );

  const dialogos = (
    <>
      <ImportPreSalesDialog
        open={importDialogOpen}
        onOpenChange={setImportDialogOpen}
        onSuccess={() => window.location.reload()}
      />

      <Dialog open={leadListType !== null} onOpenChange={(o) => { if (!o) setLeadListType(null); }}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto overflow-x-hidden">
          <DialogHeader>
            <DialogTitle>{leadListType ? LEAD_LIST_TITLE[leadListType] : ""}</DialogTitle>
            <DialogDescription>
              {leadListType === "sem_desfecho"
                ? "Foram agendadas mas ninguém marcou o resultado. Marque cada uma pra contar certo no mês, ou abra o negócio."
                : "Clique em \"Abrir negócio\" pra tratar o lead. Abre em nova aba."}
            </DialogDescription>
          </DialogHeader>
          {dialogLeads.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">Nenhum lead aqui.</p>
          ) : (
            <div className="space-y-2 min-w-0">
              {dialogLeads.map((l) => (
                <div key={l.lead_id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border p-3 min-w-0">
                  <div className="flex-1 min-w-[160px]">
                    <p className="text-sm font-medium truncate">{l.lead_name}</p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {l.lead_company ? `${l.lead_company} · ` : ""}
                      {l.scheduledDate ? format(new Date(l.scheduledDate), "dd/MM/yy") : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 ml-auto">
                    {leadListType === "sem_desfecho" && (
                      <>
                        <Button
                          variant="outline" size="sm"
                          className="h-8 gap-1 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50"
                          disabled={!!markingKey}
                          onClick={() => handleMarkOutcome(l.lead_id, "realized")}
                        >
                          {markingKey === `${l.lead_id}:realized` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle className="h-3.5 w-3.5" />}
                          Realizada
                        </Button>
                        <Button
                          variant="outline" size="sm"
                          className="h-8 gap-1 text-red-600 hover:text-red-700 hover:bg-red-50"
                          disabled={!!markingKey}
                          onClick={() => handleMarkOutcome(l.lead_id, "no_show")}
                        >
                          {markingKey === `${l.lead_id}:no_show` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <XCircle className="h-3.5 w-3.5" />}
                          No-show
                        </Button>
                        <Button
                          variant="ghost" size="sm"
                          className="h-8 gap-1 text-amber-600 hover:text-amber-700 hover:bg-amber-50"
                          disabled={!!markingKey}
                          onClick={() => handleMarkOutcome(l.lead_id, "out_of_icp")}
                          title="Fora do ICP"
                        >
                          {markingKey === `${l.lead_id}:out_of_icp` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                        </Button>
                      </>
                    )}
                    <Button asChild variant="outline" size="sm" className="h-8">
                      <a href={`#/crm/leads/${l.lead_id}`} target="_blank" rel="noreferrer">Abrir negócio</a>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );

  const secoes: SecoesPreVendas = {
    carregando: false, resumoPre: sec_resumoPre, metasProjecao: sec_metasProjecao, abordagem: sec_abordagem, detalhamento: sec_detalhamento, funil3d: sec_funil3d, tabelaSdrs: sec_tabelaSdrs, graficos: sec_graficos, agendadasRealizadas: sec_agendadasRealizadas, vendasGeradas: sec_vendasGeradas, tabelaVendas: sec_tabelaVendas,
    filtros: (
      <>
        {!isSDRUser && !sdrExterno && <MultiFilter label="Todos os SDRs" options={sdrs} selected={selectedSDRs} onChange={setSelectedSDRs} />}
        {!funilExterno && <MultiFilter label="Todos os Funis" options={pipelines} selected={selectedPipelines} onChange={setSelectedPipelines} />}
      </>
    ),
    importar: (
      <Button variant="outline" size="sm" onClick={() => setImportDialogOpen(true)} className="h-9 text-xs gap-1.5">
        <Upload className="h-3.5 w-3.5" /> Importar pré-vendas
      </Button>
    ),
    estrategia: <CRMGoalStrategyDialog />,
  };
  // Dentro da Visão geral (30/12/2026): quem monta a tela é ela; aqui só saem os blocos.
  if (children) return <>{children(secoes)}{dialogos}</>;

  return (
    <div className="vg-tab p-4 md:p-6 space-y-4 max-w-7xl">
      <style>{VG_CSS}</style>
      {cabecalho}
      {CHAVES_PREVENDAS.map((k) => <Fragment key={k}>{secoes[k]}</Fragment>)}
      {dialogos}
    </div>
  );
};