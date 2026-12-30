import { Fragment, useEffect, useMemo, useState, lazy, Suspense, type ReactNode } from "react";

// Card 3D das flags do time (three.js) — lazy pra não pesar o bundle do CRM
const CRMTeamFlags3D = lazy(() => import("@/components/crm/CRMTeamFlags3D"));
import { CRMGoalStrategyDialog } from "@/components/crm/CRMGoalStrategyDialog";
import { SearchableSelect } from "@/components/crm/traffic/SearchableSelect";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { CalendarIcon, Upload } from "lucide-react";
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
  PieChart,
  Pie,
  Cell,
  Area,
  AreaChart,
  ComposedChart,
  CartesianGrid,
  Label,
} from "recharts";
import { format, subDays, startOfDay, endOfDay, startOfMonth, endOfMonth, getDaysInMonth, getDate, startOfWeek, endOfWeek, startOfQuarter, endOfQuarter } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Trophy, Target, Phone, TrendingUp, DollarSign, Percent, Users, CalendarDays, Download, Wallet, AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";
import { getRemainingBusinessDaysInMonth } from "@/lib/businessDays";
import { ImportSalesDialog } from "@/components/crm/ImportSalesDialog";
import { TermVisionChart } from "@/components/crm/reports/TermVisionChart";
import { ExportarDialog, type BlocoDashboard, BlocoVG, VG_CSS, VG_NAVY, VG_AZ, VG_AZ_HEX, VG_VERDE, VG_VERMELHO, VG_CINZA } from "@/components/crm/indicators/dashboardShared";
import { CRMMarketingCostsDialog } from "@/components/crm/indicators/CRMMarketingCostsDialog";

interface CloserMetrics {
  id: string;
  name: string;
  callsScheduled: number;
  callsCompleted: number;
  noShow: number;
  salesQty: number;
  revenue: number;
  metaPercent: number;
  conversion: number;
  ticketMedio: number;
}

interface SaleRecord {
  id: string;
  saleDate: string;
  pipeline: string;
  closer: string;
  closerId: string;
  sdr: string;
  company: string;
  product: string;
  revenue: number;
}

interface ForecastRecord {
  id: string;
  day: number;
  closer: string;
  closerId: string;
  client: string;
  status: string;
  product: string;
  value: number;
}

type DateFilterType = "today" | "week" | "lastweek" | "month" | "lastmonth" | "quarter" | "custom";

/** Blocos da antiga aba Comercial, na ordem em que apareciam. A Visão geral distribui cada um. */
export const CHAVES_COMERCIAL = ["ranking", "resultados", "pipelineFuturo", "performance", "investimento", "discador", "entradasFunil", "quandoVende", "flags", "metas", "metaDiaria", "reunioes", "termVision", "graficos", "evolucao", "acumulado", "tabelaClosers", "forecast", "vendasPeriodo"] as const;
export type ChaveComercial = (typeof CHAVES_COMERCIAL)[number];
export type SecoesComercial = Record<ChaveComercial, ReactNode> & {
  carregando: boolean;
  /** filtros que só valem pros blocos de vendas (closer e produto) */
  filtros: ReactNode;
  importar: ReactNode;
  estrategia: ReactNode;
  blocosExport: BlocoDashboard[];
};
const COMERCIAL_CARREGANDO = {
  ...(Object.fromEntries(CHAVES_COMERCIAL.map((k) => [k, null])) as Record<ChaveComercial, ReactNode>),
  carregando: true, filtros: null, importar: null, estrategia: null, blocosExport: [],
} as SecoesComercial;

interface SalesIndicatorsTabProps {
  staffId?: string | null;
  staffRole?: string | null;
  /** Período mandado pela Visão geral: quando vem, o filtro de data daqui some. */
  periodoExterno?: { start: Date; end: Date } | null;
  /** Pessoa escolhida no filtro de equipe da Visão geral. */
  closerExterno?: string | null;
  /** Produto (nome) escolhido no filtro da Visão geral. */
  produtoExterno?: string | null;
  /** Com children, o componente não desenha a própria tela: entrega os blocos pra quem chamou. */
  children?: (secoes: SecoesComercial) => ReactNode;
}

// Busca TODAS as linhas paginando de 1000 em 1000. Sem isso o PostgREST corta
// em 1000 e as métricas (vendas, reuniões, forecast sobre 110k+ leads) truncam em silêncio.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function fetchAllRows<T = any>(buildQuery: () => any): Promise<T[]> {
  const pageSize = 1000;
  let from = 0;
  const all: T[] = [];
  // Trava de segurança: no máximo 50 páginas (50k linhas)
  for (let page = 0; page < 50; page++) {
    const { data, error } = await buildQuery().range(from, from + pageSize - 1);
    if (error || !data || data.length === 0) break;
    all.push(...(data as T[]));
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return all;
}

export const SalesIndicatorsTab = ({ staffId, staffRole, periodoExterno, closerExterno, produtoExterno, children }: SalesIndicatorsTabProps = {}) => {
  const isCloserUser = staffRole === "closer";
  const isAdmin = staffRole === "master" || staffRole === "admin" || staffRole === "head_comercial";
  const [loading, setLoading] = useState(true);
  const [selectedCloserLocal, setSelectedCloser] = useState<string>(isCloserUser && staffId ? staffId : "all");
  const [selectedProductLocal, setSelectedProduct] = useState<string>("all");
  // closer travado no próprio usuário continua travado; fora isso, o filtro da Visão geral manda
  const selectedCloser = !isCloserUser && closerExterno ? closerExterno : selectedCloserLocal;
  const selectedProduct = produtoExterno || selectedProductLocal;
  const [products, setProducts] = useState<{ id: string; name: string }[]>([]);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  
  // Date filter state
  const [dateFilterLocal, setDateFilter] = useState<DateFilterType>("month");
  const [customDateFromLocal, setCustomDateFrom] = useState<Date | undefined>(undefined);
  const [customDateToLocal, setCustomDateTo] = useState<Date | undefined>(undefined);
  // Período da Visão geral entra como "personalizado". Guardado por milissegundo pra a data
  // não ganhar identidade nova a cada render e recarregar tudo em laço.
  const extIni = periodoExterno ? periodoExterno.start.getTime() : null;
  const extFim = periodoExterno ? periodoExterno.end.getTime() : null;
  const dateFilter: DateFilterType = extIni != null ? "custom" : dateFilterLocal;
  const customDateFrom = useMemo(() => (extIni != null ? new Date(extIni) : customDateFromLocal), [extIni, customDateFromLocal]);
  const customDateTo = useMemo(() => (extFim != null ? new Date(extFim) : customDateToLocal), [extFim, customDateToLocal]);
  
  // Raw data state (fetched from DB, unfiltered)
  const [rawSalesData, setRawSalesData] = useState<any[]>([]);
  const [rawMeetingEvents, setRawMeetingEvents] = useState<any[]>([]);
  const [rawCalls, setRawCalls] = useState<any[]>([]);
  const [rawForecastData, setRawForecastData] = useState<any[]>([]);
  const [rawNegotiationData, setRawNegotiationData] = useState<any[]>([]);
  const [rawCloserStaff, setRawCloserStaff] = useState<{ id: string; name: string }[]>([]);
  const [staffRoles, setStaffRoles] = useState<Map<string, string>>(new Map());
  const [staffGoalsMap, setStaffGoalsMap] = useState<Map<string, { meta: number; super: number; hiper: number }>>(new Map());
  const [totalGoals, setTotalGoals] = useState({ meta: 0, super: 0, hiper: 0 });
  const [filterStartDate, setFilterStartDate] = useState<Date>(startOfMonth(new Date()));
  const [filterEndDate, setFilterEndDate] = useState<Date>(endOfMonth(new Date()));
  const [callStats, setCallStats] = useState({ total: 0, discador: 0, avulsa: 0, atendidas: 0 });
  const [leadsByFunnel, setLeadsByFunnel] = useState<{ name: string; count: number }[]>([]);
  const [funnelSort, setFunnelSort] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "entradas", dir: "desc" });
  const [ltByFunnel, setLtByFunnel] = useState<Record<string, { ltSum: number; ltN: number }>>({});
  const [dialerCostBrl, setDialerCostBrl] = useState(0);
  // Reuniões/vendas atribuídas AO DISCADOR (não o CRM todo) — pra CAC e custos por reunião
  const [dialerOutcomes, setDialerOutcomes] = useState({ scheduled: 0, realized: 0, sales: 0 });
  const [callsByCloser, setCallsByCloser] = useState<Record<string, { total: number; atendidas: number }>>({});
  // Investimento total (tráfego Meta + discador + outros custos) pra CAC e custo por reunião/lead.
  // Vem de crm_investment_summary; o gasto do discador é o dialerCostBrl acima.
  const [invest, setInvest] = useState<any>(null);
  const [investTick, setInvestTick] = useState(0);
  const [costsDialogOpen, setCostsDialogOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  // Get date range based on filter
  const getDateRange = () => {
    const now = new Date();
    switch (dateFilter) {
      case "today":
        return { start: startOfDay(now), end: endOfDay(now) };
      case "week":
        return { start: startOfWeek(now, { locale: ptBR }), end: endOfWeek(now, { locale: ptBR }) };
      case "lastweek": {
        const ref = subDays(startOfWeek(now, { locale: ptBR }), 7);
        return { start: startOfWeek(ref, { locale: ptBR }), end: endOfWeek(ref, { locale: ptBR }) };
      }
      case "month":
        return { start: startOfMonth(now), end: endOfMonth(now) };
      case "lastmonth": {
        const ref = subDays(startOfMonth(now), 1);
        return { start: startOfMonth(ref), end: endOfMonth(ref) };
      }
      case "quarter":
        return { start: startOfQuarter(now), end: endOfQuarter(now) };
      case "custom":
        return { 
          start: customDateFrom || startOfMonth(now), 
          end: customDateTo || endOfMonth(now) 
        };
      default:
        return { start: startOfMonth(now), end: endOfMonth(now) };
    }
  };

  // Ligações (discador + avulsa) no período/closer selecionado
  useEffect(() => {
    let active = true;
    (async () => {
      const { start, end } = getDateRange();
      const base = () => {
        let q = supabase.from("crm_calls").select("*", { count: "exact", head: true })
          .is("tenant_id", null) // só ligações da UNV, não dos clientes
          .gte("created_at", start.toISOString()).lte("created_at", end.toISOString());
        if (selectedCloser !== "all") q = q.eq("agent_staff_id", selectedCloser);
        return q;
      };
      const [tot, disc, avul, ans, byAgent] = await Promise.all([
        base(),
        base().not("campaign_id", "is", null),
        base().is("campaign_id", null),
        base().eq("answered_by", "human"),
        supabase.rpc("crm_calls_by_agent", { p_start: start.toISOString(), p_end: end.toISOString() }),
      ]);
      if (!active) return;
      setCallStats({ total: tot.count || 0, discador: disc.count || 0, avulsa: avul.count || 0, atendidas: ans.count || 0 });
      const map: Record<string, { total: number; atendidas: number }> = {};
      ((byAgent.data as any[]) || []).forEach((r) => { map[r.agent_staff_id] = { total: Number(r.total) || 0, atendidas: Number(r.atendidas) || 0 }; });
      setCallsByCloser(map);
      // Custo Twilio, outcomes do discador e entradas por funil são independentes —
      // rodam juntos (o custo consulta a Twilio e é o mais lento; antes segurava os outros).
      const custoTwilio = async () => {
      // Custo do discador (gasto Twilio) no período, em BRL — pra CAC e custo por reunião
      try {
        const days = Math.min(370, Math.max(1, Math.ceil((Date.now() - start.getTime()) / 86400000) + 1));
        const { data: usage } = await supabase.functions.invoke("dialer-usage", { body: { days } });
        if (active && usage) {
          const recs = (usage as any).records || [];
          const sinceStr = start.toISOString().slice(0, 10);
          const untilStr = end.toISOString().slice(0, 10);
          const spend = recs.length
            ? recs.filter((r: any) => r.date >= sinceStr && r.date <= untilStr).reduce((a: number, r: any) => a + (r.spend || 0), 0)
            : ((usage as any).total || 0);
          const rate = (usage as any).brlRate || 0;
          const brl = (usage as any).currency === "USD" ? spend * rate : spend;
          setDialerCostBrl(brl);
        }
      } catch { /* sem custo */ }
      };
      const outcomesDiscador = async () => {
      // Reuniões/vendas atribuídas ao discador no período (agendou/realizada/venda das ligações)
      try {
        const { data: oc } = await (supabase as any).rpc("dialer_outcome_metrics", { p_since: start.toISOString(), p_until: end.toISOString() });
        const r: any = Array.isArray(oc) ? oc[0] : oc;
        if (active && r) setDialerOutcomes({ scheduled: r.meetings_scheduled || 0, realized: r.meetings_realized || 0, sales: r.sales_won || 0 });
        else if (active) setDialerOutcomes({ scheduled: 0, realized: 0, sales: 0 });
      } catch { /* sem outcomes */ }
      };
      const entradasPorFunil = async () => {
      // Entradas de leads por funil no período (leads criados em cada funil).
      // Lead na etapa "Pessoal" (exclude_from_lead_count) sai da soma.
      try {
        const rows = await fetchAllRows<{ pipeline: { name: string } | null; stage: { exclude_from_lead_count: boolean } | null }>(() =>
          supabase.from("crm_leads").select("pipeline:crm_pipelines(name), stage:crm_stages(exclude_from_lead_count)")
            .gte("created_at", start.toISOString()).lte("created_at", end.toISOString())
        );
        if (active) {
          const agg = new Map<string, number>();
          rows.filter(r => !r.stage?.exclude_from_lead_count)
            .forEach(r => { const n = r.pipeline?.name || "(sem funil)"; agg.set(n, (agg.get(n) || 0) + 1); });
          setLeadsByFunnel([...agg.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count));
        }
      } catch { /* sem entradas */ }
      };
      await Promise.all([custoTwilio(), outcomesDiscador(), entradasPorFunil()]);
    })();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateFilter, customDateFrom, customDateTo, selectedCloser]);

  // Investimento (Meta + custos manuais + leads pro rateio) no período/closer
  useEffect(() => {
    let active = true;
    (async () => {
      const { start, end } = getDateRange();
      const { data, error } = await (supabase as any).rpc("crm_investment_summary", {
        p_from: start.toISOString(), p_to: end.toISOString(), p_closer: selectedCloser !== "all" ? selectedCloser : null,
      });
      if (!active) return;
      if (error) console.error("[SalesIndicators] crm_investment_summary:", error.message);
      setInvest(data || null);
    })();
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateFilter, customDateFrom, customDateTo, selectedCloser, investTick]);

  useEffect(() => {
    loadData();
    loadProducts();
  }, [dateFilter, customDateFrom, customDateTo]);

  const loadProducts = async () => {
    // mesmo catálogo do campo "Produto" do card (onboarding_services)
    const { data } = await supabase
      .from("onboarding_services")
      .select("id, name")
      .eq("is_active", true)
      .order("name");

    setProducts(data || []);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const { start: filterStart, end: filterEnd } = getDateRange();
      setFilterStartDate(filterStart);
      setFilterEndDate(filterEnd);
      const filterMonth = filterStart.getMonth() + 1;
      const filterYear = filterStart.getFullYear();

      // Antes eram ~14 consultas em série (cada uma esperando a anterior) e a
      // aba levava vários segundos só de ida-e-volta de rede. Tudo que é
      // independente sai junto; cadeia dependente (etapa → leads, tipo de
      // meta → valores) vira sub-fluxo que roda em paralelo com o resto.
      const [
        staffRes,
        calls,
        meetingEvents,
        salesData,
        ltAgg,
        forecastLeads,
        negotiationLeads,
        goalsRes,
      ] = await Promise.all([
        supabase
          .from("onboarding_staff")
          .select("id, name, role, is_crm_closer")
          .eq("is_active", true),
        // Scheduled calls (paginado — evita corte de 1000)
        fetchAllRows(() =>
          supabase
            .from("crm_scheduled_calls")
            .select(`
              *,
              scheduled_by_staff:onboarding_staff!crm_scheduled_calls_scheduled_by_fkey(id, name),
              assigned_to_staff:onboarding_staff!crm_scheduled_calls_assigned_to_fkey(id, name)
            `)
            .gte("scheduled_at", filterStart.toISOString())
            .lte("scheduled_at", filterEnd.toISOString())
        ),
        // Meeting events (include lead owner for closer attribution) — paginado
        fetchAllRows(() =>
          supabase
            .from("crm_meeting_events")
            .select(`
              *,
              credited_staff:onboarding_staff!crm_meeting_events_credited_staff_id_fkey(id, name),
              lead:crm_leads!crm_meeting_events_lead_id_fkey(id, owner_staff_id, pipeline:crm_pipelines(name))
            `)
            .gte("event_date", filterStart.toISOString())
            .lte("event_date", filterEnd.toISOString())
        ),
        // Sales — paginado
        fetchAllRows(() =>
          supabase
            .from("crm_sales")
            .select(`
              *,
              closer:onboarding_staff!crm_sales_closer_staff_id_fkey(id, name),
              sdr:onboarding_staff!crm_sales_sdr_staff_id_fkey(id, name),
              pipeline:crm_pipelines(id, name),
              product:onboarding_services(id, name),
              lead:crm_leads(id, name, company, created_at)
            `)
            .gte("sale_date", format(filterStart, "yyyy-MM-dd"))
            .lte("sale_date", format(filterEnd, "yyyy-MM-dd"))
        ),
        // Lead time por funil: janela móvel dos ÚLTIMOS 60 DIAS (independente do
        // filtro da tela) — métrica viva, não média de datas eternas. O relógio
        // começa na ENTRADA DO LEAD NO FUNIL (entered_pipeline_at); se faltar,
        // cai pra criação do lead e, em último caso, pro 1º agendamento — assim
        // TODA venda com lead entra na média, nenhuma fica de fora.
        (async () => {
          try {
            const d60 = new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10);
            const { data: sales90 } = await supabase
              .from("crm_sales")
              .select("sale_date, pipeline:crm_pipelines(name), lead:crm_leads(id, created_at, entered_pipeline_at)")
              .gte("sale_date", d60);
            const soldIds = Array.from(new Set((sales90 || []).map((s: any) => s.lead?.id).filter(Boolean)));
            const firstSched: Record<string, string> = {};
            if (soldIds.length) {
              const { data: schedEvs } = await supabase
                .from("crm_meeting_events")
                .select("lead_id, event_date")
                .eq("event_type", "scheduled")
                .in("lead_id", soldIds)
                .order("event_date", { ascending: true });
              (schedEvs || []).forEach((e: any) => { if (!firstSched[e.lead_id]) firstSched[e.lead_id] = e.event_date; });
            }
            const agg: Record<string, { ltSum: number; ltN: number }> = {};
            (sales90 || []).forEach((s: any) => {
              const name = s.pipeline?.name || "(sem funil)";
              const start = s.lead?.entered_pipeline_at
                || s.lead?.created_at
                || (s.lead?.id ? firstSched[s.lead.id] : null);
              if (!start || !s.sale_date) return;
              const dias = (new Date(s.sale_date + "T12:00:00").getTime() - new Date(start).getTime()) / 86400000;
              if (!isFinite(dias)) return;
              const a = agg[name] || { ltSum: 0, ltN: 0 };
              a.ltSum += Math.max(0, dias); a.ltN++;
              agg[name] = a;
            });
            return agg;
          } catch { return {} as Record<string, { ltSum: number; ltN: number }>; }
        })(),
        // Forecast: leads nas etapas "Forecast" de todos os funis
        (async () => {
          const { data: forecastStages } = await supabase
            .from("crm_stages")
            .select("id")
            .ilike("name", "%forecast%");
          if (!forecastStages || forecastStages.length === 0) return [] as any[];
          return fetchAllRows(() =>
            supabase
              .from("crm_leads")
              .select("id, name, company, opportunity_value, owner_staff_id, stage_id")
              .in("stage_id", forecastStages.map(s => s.id))
          );
        })(),
        // "Em Negociação": leads em stages de negociação (antes buscava "%realizada%",
        // que casava com "Reunião realizada" e não com "Em negociação"/"Negociação").
        (async () => {
          const { data: negociacaoStages } = await supabase
            .from("crm_stages")
            .select("id")
            .ilike("name", "%negocia%");
          if (!negociacaoStages || negociacaoStages.length === 0) return [] as any[];
          return fetchAllRows(() =>
            supabase
              .from("crm_leads")
              .select("id, name, company, opportunity_value, owner_staff_id, stage_id")
              .in("stage_id", negociacaoStages.map(s => s.id))
          );
        })(),
        // Metas do mês
        (async () => {
          const goalsMap = new Map<string, { meta: number; super: number; hiper: number }>();
          let totalMeta = 0, totalSuper = 0, totalHiper = 0;
          const { data: goalTypeData } = await supabase
            .from("crm_goal_types")
            .select("id")
            .eq("name", "Vendas")
            .eq("is_active", true)
            .single();
          if (goalTypeData?.id) {
            const { data: goalValues } = await supabase
              .from("crm_goal_values")
              .select("*")
              .eq("goal_type_id", goalTypeData.id)
              .eq("month", filterMonth)
              .eq("year", filterYear);
            if (goalValues && goalValues.length > 0) {
              goalValues.forEach(g => {
                goalsMap.set(g.staff_id, {
                  meta: g.meta_value || 0,
                  super: g.super_meta_value || 0,
                  hiper: g.hiper_meta_value || 0,
                });
              });
              // Head Comercial e staff INATIVO NÃO entram na meta do time:
              // - head: a meta dela JÁ é a soma dos closers (somar de novo = double-count).
              // - inativo: quem saiu/foi desativado não conta no total do mês.
              // Busca o cargo/ativo direto (allActiveStaff não traz inativos, e era por isso
              // que a head inativa escapava e dobrava a meta).
              const goalStaffIds = goalValues.map((g) => g.staff_id);
              const { data: goalStaffRows } = await supabase
                .from("onboarding_staff")
                .select("id, role, is_active")
                .in("id", goalStaffIds);
              const excludeIds = new Set(
                (goalStaffRows || [])
                  .filter((s: any) => String(s.role ?? "").toLowerCase() === "head_comercial" || s.is_active === false)
                  .map((s: any) => s.id),
              );
              const teamGoals = goalValues.filter((g) => !excludeIds.has(g.staff_id));
              totalMeta = teamGoals.reduce((sum, g) => sum + (g.meta_value || 0), 0);
              totalSuper = teamGoals.reduce((sum, g) => sum + (g.super_meta_value || 0), 0);
              totalHiper = teamGoals.reduce((sum, g) => sum + (g.hiper_meta_value || 0), 0);
            }
          }
          return { goalsMap, totalMeta, totalSuper, totalHiper };
        })(),
      ]);

      const allActiveStaff = staffRes.data;

      // head_comercial NÃO entra na base do ranking (não é closer individual). Só aparece
      // se tiver venda/reunião no período, via a expansão abaixo.
      const allowedCloserRoles = new Set(["closer"]);
      const filteredCloserStaff = (allActiveStaff || []).filter(staff => {
        const role = String((staff as any).role ?? "").toLowerCase();
        // Base SEMPRE-visível = closer de verdade (role "closer"). Admin/master/SDR
        // — mesmo com a flag is_crm_closer — NÃO entram só pela flag: aparecem apenas
        // se tiverem venda no período (expansão abaixo). Isso mantém o closer no card
        // mesmo zerado e tira quem não é closer e não vendeu.
        return allowedCloserRoles.has(role);
      });
      // Base list (closers/head_comercial). Será expandido abaixo com qualquer staff
      // que tenha tido agendamento/realização de reunião ou venda no período,
      // mesmo sem o role de closer.
      const baseCloserStaff = filteredCloserStaff.map(s => ({ id: s.id, name: s.name }));
      const allStaffMap = new Map((allActiveStaff || []).map(s => [s.id, { id: s.id, name: s.name }]));
      // Roles que NUNCA devem aparecer no Desempenho dos Closers (são pré-vendas)
      const excludedRolesFromClosers = new Set(["sdr", "social_setter", "bdr"]);
      const staffRoleMap = new Map(
        (allActiveStaff || []).map(s => [s.id, String((s as any).role ?? "").toLowerCase()])
      );
      setStaffRoles(staffRoleMap as Map<string, string>);

      setRawCalls(calls);
      setRawMeetingEvents(meetingEvents);
      setRawSalesData(salesData);
      setLtByFunnel(ltAgg);

      // Expand "closers" list with anyone who has scheduled/realized meetings
      // or sales in the period — even without the "closer" role.
      const expandedCloserMap = new Map(baseCloserStaff.map(s => [s.id, s]));
      (meetingEvents || []).forEach((ev: any) => {
        // Crédito vai para o RESPONSÁVEL do lead (owner), não para quem deu baixa.
        const sid = ev.lead?.owner_staff_id;
        if (!sid || expandedCloserMap.has(sid)) return;
        if (excludedRolesFromClosers.has(staffRoleMap.get(sid) || "")) return;
        const staffInfo = allStaffMap.get(sid);
        if (staffInfo) expandedCloserMap.set(sid, staffInfo);
      });
      (salesData || []).forEach((s: any) => {
        const sid = s.closer_staff_id;
        if (!sid || expandedCloserMap.has(sid)) return;
        // QUEM TEM VENDA APARECE — inclusive SDR (ex: Natalia). Sem exclusão de role
        // aqui: a exclusão de SDR vale só pra expansão por reunião, não por venda.
        const staffInfo = allStaffMap.get(sid) || (s.closer ? { id: sid, name: s.closer.name } : null);
        if (staffInfo) expandedCloserMap.set(sid, staffInfo);
      });
      setRawCloserStaff(Array.from(expandedCloserMap.values()));

      setRawForecastData(forecastLeads);
      setRawNegotiationData(negotiationLeads);
      setStaffGoalsMap(goalsRes.goalsMap);
      setTotalGoals({ meta: goalsRes.totalMeta, super: goalsRes.totalSuper, hiper: goalsRes.totalHiper });

    } catch (error) {
      console.error("Error loading sales indicators:", error);
    } finally {
      setLoading(false);
    }
  };

  // ── Derived / filtered metrics ──
  const computed = useMemo(() => {
    const now = new Date();
    const daysInMonth = getDaysInMonth(filterStartDate);
    const currentDay = getDate(now);
    const isCloserFilter = selectedCloser !== "all";

    // Vendas de EVENTO (Mansão, Palestra, Eventos presenciais) não são venda comercial
    // core e distorcem ticket médio / qtd — ficam fora. Imersão Crescer CONTA: é produto
    // vendido pelo funil (pedido do Fabrício em 31/08 — vendas Welington/Kelysson sumiam).
    const isEventSale = (s: any) => /(?<!mini-)evento|mans[ãa]o|palestra/i.test(s.pipeline?.name || "");
    const commercialRawSales = rawSalesData.filter(s => !isEventSale(s));

    // Filter raw data by selected closer + produto (filtro de produto antes era morto;
    // vendas carregam product_name livre, não product_id — então filtra por nome).
    const productFilter = selectedProduct !== "all";
    const salesData = commercialRawSales.filter(s =>
      (!isCloserFilter || s.closer_staff_id === selectedCloser) &&
      (!productFilter || (s.product?.name || s.product_name) === selectedProduct)
    );

    const uniqueMeetingEvents = (() => {
      const seen = new Set<string>();
      return rawMeetingEvents.filter((event) => {
        // Use credited_staff_id directly - each staff member gets their own event
        const key = `${event.lead_id}-${event.event_type}-${event.credited_staff_id || "unassigned"}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    })();

    // Filter meeting events by credited_staff_id for the selected closer
    const meetingEvents = isCloserFilter
      ? uniqueMeetingEvents.filter(e => e.credited_staff_id === selectedCloser)
      : uniqueMeetingEvents;

    const calls = isCloserFilter
      ? rawCalls.filter(c => c.assigned_to === selectedCloser)
      : rawCalls;

    const forecastData = isCloserFilter
      ? rawForecastData.filter(f => f.owner_staff_id === selectedCloser)
      : rawForecastData;

    const negotiationData = isCloserFilter
      ? rawNegotiationData.filter(f => f.owner_staff_id === selectedCloser)
      : rawNegotiationData;

    // Goals: use closer-specific or total
    let metaReceita: number, superMeta: number, hiperMeta: number;
    if (isCloserFilter) {
      const closerGoal = staffGoalsMap.get(selectedCloser);
      metaReceita = closerGoal?.meta || 0;
      superMeta = closerGoal?.super || 0;
      hiperMeta = closerGoal?.hiper || 0;
    } else {
      metaReceita = totalGoals.meta;
      superMeta = totalGoals.super;
      hiperMeta = totalGoals.hiper;
    }

    // Sales metrics
    const totalRevenue = salesData.reduce((sum, s) => sum + (s.revenue_value || 0), 0);
    const totalSales = salesData.length;
    const ticketMedio = totalSales > 0 ? totalRevenue / totalSales : 0;

    // For totals when not filtering by closer, deduplicate by lead to avoid double-counting
    const uniqueByLeadEvents = (() => {
      if (isCloserFilter) return meetingEvents; // Already filtered by credited_staff_id
      const seen = new Set<string>();
      return meetingEvents.filter((event) => {
        const key = `${event.lead_id}-${event.event_type}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    })();
    const totalScheduled = uniqueByLeadEvents.filter(e => e.event_type === "scheduled").length;
    const totalCompleted = uniqueByLeadEvents.filter(e => e.event_type === "realized").length;
    const totalNoShow = uniqueByLeadEvents.filter(e => e.event_type === "no_show").length;

    const noShowPercent = totalScheduled > 0 ? (totalNoShow / totalScheduled) * 100 : 0;
    const conversion = totalCompleted > 0 ? (totalSales / totalCompleted) * 100 : 0;

    // Projection
    const dailyAvg = currentDay > 0 ? totalRevenue / currentDay : 0;
    const projectedRevenue = dailyAvg * daysInMonth;
    const projectedPercent = metaReceita > 0 ? (projectedRevenue / metaReceita) * 100 : 0;

    // Forecast
    const forecastTotal = forecastData.reduce((sum, f) => sum + (f.opportunity_value || 0), 0);

    // Em Negociação
    const negotiationTotal = negotiationData.reduce((sum, f) => sum + (f.opportunity_value || 0), 0);

    const metrics = {
      metaReceita,
      receita: totalRevenue,
      faltaReceita: Math.max(0, metaReceita - totalRevenue),
      vendas: totalSales,
      ticketMedio,
      qtr: 0,
      conversao: conversion,
      superMeta,
      hiperMeta,
      faltaSuper: Math.max(0, superMeta - totalRevenue),
      faltaHiper: Math.max(0, hiperMeta - totalRevenue),
      forecast: forecastTotal,
      emNegociacao: negotiationTotal,
      projecaoReceita: projectedRevenue,
      projecaoPercent: projectedPercent,
    };

    const callsMetrics = {
      agendadas: totalScheduled,
      realizadas: totalCompleted,
      noShowPercent,
    };

    // Daily goal
    const businessDaysLeft = getRemainingBusinessDaysInMonth(now);
    const remaining = Math.max(0, metaReceita - totalRevenue);
    const dailyTarget = businessDaysLeft > 0 ? remaining / businessDaysLeft : 0;

    const dailyGoal = {
      monthlyTarget: metaReceita,
      achieved: totalRevenue,
      remaining,
      businessDaysLeft,
      dailyTarget,
    };

    // Closer metrics table (sempre mostra todos os closers).
    // Atribuição da reunião: o CLOSER CREDITADO na baixa (quem fez a reunião);
    // se nenhum não-SDR foi creditado, cai pro dono do lead. Atribuir só pelo
    // dono atual inflava quem recebe leads transferidos (Ricardo 17 vs 13 reais —
    // reuniões feitas pelo Fabrício antes da transferência contavam pro Ricardo).
    // Dedup por lead+tipo+minuto (mesma reunião gera linhas pra SDR e closer).
    const preSalesRoles = new Set(["sdr", "social_setter", "bdr"]);
    const eventsByOwner = (() => {
      const groups = new Map<string, { ev: any; attr: string | null }>();
      rawMeetingEvents.forEach((ev: any) => {
        const key = `${ev.lead_id}-${ev.event_type}-${String(ev.event_date || "").slice(0, 16)}`;
        const cred = ev.credited_staff_id as string | null;
        const credCloser = cred && !preSalesRoles.has(staffRoles.get(cred) || "") ? cred : null;
        const g = groups.get(key);
        if (!g) groups.set(key, { ev, attr: credCloser });
        else if (!g.attr && credCloser) g.attr = credCloser;
      });
      const list: any[] = [];
      groups.forEach(({ ev, attr }) => {
        const ownerId = attr || ev.lead?.owner_staff_id;
        if (!ownerId) return;
        list.push({ ...ev, owner_id: ownerId });
      });
      return list;
    })();

    const closerMetrics: CloserMetrics[] = rawCloserStaff.map(closer => {
      const closerSales = commercialRawSales.filter(s => s.closer_staff_id === closer.id && (selectedProduct === "all" || (s.product?.name || s.product_name) === selectedProduct));
      const closerRevenue = closerSales.reduce((sum, s) => sum + (s.revenue_value || 0), 0);
      const closerMeetingEvents = eventsByOwner.filter(e => e.owner_id === closer.id);
      const closerScheduled = closerMeetingEvents.filter(e => e.event_type === "scheduled").length;
      const closerCompleted = closerMeetingEvents.filter(e => e.event_type === "realized").length;
      const closerNoShow = closerMeetingEvents.filter(e => e.event_type === "no_show").length;

      const closerGoal = staffGoalsMap.get(closer.id);
      const closerMeta = closerGoal?.meta || (totalGoals.meta / (rawCloserStaff.length || 1));

      return {
        id: closer.id,
        name: closer.name,
        callsScheduled: closerScheduled,
        callsCompleted: closerCompleted,
        noShow: closerNoShow,
        salesQty: closerSales.length,
        revenue: closerRevenue,
        metaPercent: closerMeta > 0 ? (closerRevenue / closerMeta) * 100 : 0,
        conversion: closerCompleted > 0 ? (closerSales.length / closerCompleted) * 100 : 0,
        ticketMedio: closerSales.length > 0 ? closerRevenue / closerSales.length : 0,
      };
    }).sort((a, b) => b.revenue - a.revenue); // ranking por receita (1º = maior; troféu vai pro topo)

    // Sales records (filtered)
    const salesRecords: SaleRecord[] = salesData.map(s => ({
      id: s.id,
      saleDate: format(new Date(s.sale_date), "dd"),
      pipeline: s.pipeline?.name || "-",
      closer: s.closer?.name || "-",
      closerId: s.closer_staff_id || "",
      sdr: s.sdr?.name || "-",
      company: s.lead?.company || s.lead?.name || "-",
      product: s.product?.name || s.product_name || "-",
      revenue: s.revenue_value || 0,
    }));

    // Forecast records (filtered)
    const forecastRecords: ForecastRecord[] = forecastData.map(f => {
      const closerInfo = rawCloserStaff.find(s => s.id === f.owner_staff_id);
      return {
        id: f.id,
        day: 0,
        closer: closerInfo?.name || "-",
        closerId: f.owner_staff_id || "",
        client: f.name || f.company || "-",
        status: "open",
        product: "-",
        value: f.opportunity_value || 0,
      };
    });

    // Daily revenue accumulation (always per closer for chart)
    const dailyRevenueData: { day: number; [key: string]: number }[] = [];
    const closerNames = closerMetrics.map(c => c.name);
    for (let day = 1; day <= currentDay; day++) {
      const dayData: { day: number; [key: string]: number } = { day };
      closerNames.forEach(name => {
        const closerDayRevenue = commercialRawSales
          .filter(s => {
            const saleDay = getDate(new Date(s.sale_date));
            return saleDay <= day && s.closer?.name === name;
          })
          .reduce((sum, s) => sum + (s.revenue_value || 0), 0);
        dayData[name] = closerDayRevenue;
      });
      dailyRevenueData.push(dayData);
    }

    // Revenue evolution (filtered)
    const revenueByDay: Record<number, number> = {};
    salesData.forEach(s => {
      const saleDay = parseInt(s.sale_date.split('-')[2], 10);
      revenueByDay[saleDay] = (revenueByDay[saleDay] || 0) + (s.revenue_value || 0);
    });

    const revenueEvolution: { day: number; meta: number; receita: number | null; super: number; hiper: number }[] = [];
    let accumulatedRevenue = 0;
    for (let day = 1; day <= daysInMonth; day++) {
      if (day <= currentDay) {
        accumulatedRevenue += (revenueByDay[day] || 0);
      }
      revenueEvolution.push({
        day,
        meta: (metaReceita / daysInMonth) * day,
        receita: day <= currentDay ? accumulatedRevenue : null,
        super: (superMeta / daysInMonth) * day,
        hiper: (hiperMeta / daysInMonth) * day,
      });
    }

    // Product distribution (filtered)
    const productGroups: Record<string, number> = {};
    salesData.forEach(s => {
      const productName = s.product?.name || s.product_name || "Outros";
      productGroups[productName] = (productGroups[productName] || 0) + (s.revenue_value || 0);
    });
    const colors = [...VG_AZ_HEX, "#CC1B1B", "#9CA3AF"];
    const productDistribution = Object.entries(productGroups).map(([name, value], i) => ({
      name,
      value,
      color: colors[i % colors.length],
    }));

    return {
      metrics,
      callsMetrics,
      dailyGoal,
      closerMetrics,
      salesRecords,
      forecastRecords,
      dailyRevenueData,
      revenueEvolution,
      productDistribution,
    };
  }, [selectedCloser, selectedProduct, rawSalesData, rawMeetingEvents, rawCalls, rawForecastData, rawNegotiationData, rawCloserStaff, staffRoles, staffGoalsMap, totalGoals, filterStartDate]);

  // Produtos que realmente aparecem nas vendas do período (o dropdown antes vinha de
  // crm_products e não casava com o product_name livre das vendas).
  const productOptions = useMemo(() => {
    const set = new Set<string>();
    rawSalesData.forEach((s: any) => {
      if (/imers|(?<!mini-)evento|mans[ãa]o|palestra/i.test(s.pipeline?.name || "")) return; // exclui evento
      const name = s.product?.name || s.product_name;
      if (name && String(name).trim()) set.add(String(name).trim());
    });
    return Array.from(set).sort();
  }, [rawSalesData]);

  const { metrics, callsMetrics, dailyGoal, closerMetrics: closers, salesRecords: sales, forecastRecords: forecasts, dailyRevenueData, revenueEvolution, productDistribution } = computed;

  const formatCurrency = (value: number) => {
    if (value >= 1000000) {
      const val = value / 1000000;
      return `R$ ${val % 1 === 0 ? val.toFixed(0) : val.toFixed(1)} mi`;
    }
    if (value >= 1000) {
      const val = value / 1000;
      return `R$ ${val % 1 === 0 ? val.toFixed(0) : val.toFixed(1)} mil`;
    }
    return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
  };

  const formatNumber = (value: number) => {
    return new Intl.NumberFormat("pt-BR").format(value);
  };

  // Tabela por funil: entradas de leads + calls agendadas/realizadas + vendas + ticket
  // (hook — precisa vir ANTES do return condicional de loading)
  const funnelTable = useMemo(() => {
    const rows = new Map<string, { entradas: number; agendadas: number; realizadas: number; vendas: number; faturamento: number; ltSum: number; ltN: number }>();
    const get = (n: string) => {
      if (!rows.has(n)) rows.set(n, { entradas: 0, agendadas: 0, realizadas: 0, vendas: 0, faturamento: 0, ltSum: 0, ltN: 0 });
      return rows.get(n)!;
    };
    leadsByFunnel.forEach(f => { get(f.name).entradas = f.count; });
    // reuniões dedup por lead+tipo+minuto (mesma regra dos cards)
    const seen = new Set<string>();
    rawMeetingEvents.forEach((ev: any) => {
      if (ev.event_type !== "scheduled" && ev.event_type !== "realized") return;
      const k = `${ev.lead_id}|${ev.event_type}|${String(ev.event_date || "").slice(0, 16)}`;
      if (seen.has(k)) return;
      seen.add(k);
      const n = ev.lead?.pipeline?.name || "(sem funil)";
      if (ev.event_type === "scheduled") get(n).agendadas++; else get(n).realizadas++;
    });
    rawSalesData.forEach((s: any) => {
      const n = s.pipeline?.name || "(sem funil)";
      const r = get(n); r.vendas++; r.faturamento += Number(s.billing_value) || 0;
    });
    // lead time vem da janela móvel de 60 dias (ltByFunnel), não do filtro da tela
    return [...rows.entries()]
      .map(([name, r]) => {
        const lt = ltByFunnel[name];
        return { name, ...r, ltSum: lt?.ltSum || 0, ltN: lt?.ltN || 0, ticket: r.vendas > 0 ? r.faturamento / r.vendas : 0, leadtime: lt && lt.ltN > 0 ? lt.ltSum / lt.ltN : -1 };
      })
      .sort((a: any, b: any) => {
        const m = funnelSort.dir === "asc" ? 1 : -1;
        if (funnelSort.key === "name") return a.name.localeCompare(b.name, "pt-BR") * m;
        return ((Number(a[funnelSort.key]) || 0) - (Number(b[funnelSort.key]) || 0)) * m;
      });
  }, [leadsByFunnel, rawMeetingEvents, rawSalesData, funnelSort, ltByFunnel]);

  // Vendas (R$) e reuniões realizadas por dia da semana e por dia do mês
  const timingCharts = useMemo(() => {
    const WD = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
    const wd = WD.map(dia => ({ dia, vendas: 0, reunioes: 0 }));
    const md = Array.from({ length: 31 }, (_, i) => ({ dia: String(i + 1), vendas: 0, reunioes: 0 }));
    const toDate = (v: string) => new Date(String(v).includes("T") ? v : `${v}T12:00:00`);
    rawSalesData.forEach((s: any) => {
      if (!s.sale_date) return;
      const d = toDate(s.sale_date);
      if (isNaN(d.getTime())) return;
      const val = Number(s.billing_value) || 0;
      wd[d.getDay()].vendas += val;
      md[d.getDate() - 1].vendas += val;
    });
    const seen = new Set<string>();
    rawMeetingEvents.forEach((ev: any) => {
      if (ev.event_type !== "realized" || !ev.event_date) return;
      const k = `${ev.lead_id}|${String(ev.event_date).slice(0, 16)}`;
      if (seen.has(k)) return;
      seen.add(k);
      const d = new Date(ev.event_date);
      if (isNaN(d.getTime())) return;
      wd[d.getDay()].reunioes += 1;
      md[d.getDate() - 1].reunioes += 1;
    });
    // Semanas do mês (Sem 1 = dias 1–7, ... Sem 5 = 29+)
    const wk = Array.from({ length: 5 }, (_, i) => ({ dia: `Sem ${i + 1}`, vendas: 0, reunioes: 0 }));
    md.forEach((d, i) => {
      const w = Math.min(4, Math.floor(i / 7));
      wk[w].vendas += d.vendas;
      wk[w].reunioes += d.reunioes;
    });
    return { weekday: [...wd.slice(1), wd[0]], monthday: md, weeks: wk };
  }, [rawSalesData, rawMeetingEvents]);

  // Investimento e CAC. Sem closer filtrado: tudo. Com closer: investimento RATEADO pelos
  // leads do closer. Campanha ligada a funil (crm_meta_campaign_pipelines) rateia pela fração
  // de leads daquele funil que são do closer; campanha sem funil, discador e outros custos
  // rateiam pela fração de leads do closer no total do período.
  const investimento = useMemo(() => {
    // closer filtrado na tela OU recorte feito pelo banco (closer/sdr só o próprio, head a equipe)
    const closerFiltrado = selectedCloser !== "all" || (!!invest?.escopo && invest.escopo.mostrando !== "tudo");
    const leadsTotal = Number(invest?.leads_total) || 0;
    const leadsCloser = Number(invest?.leads_closer) || 0;
    const fracaoGeral = closerFiltrado ? (leadsTotal > 0 ? leadsCloser / leadsTotal : 0) : 1;
    const porFunil = new Map<string, { total: number; closer: number }>();
    (invest?.leads_by_pipeline || []).forEach((r: any) => porFunil.set(String(r.pipeline_id), { total: Number(r.total) || 0, closer: Number(r.closer) || 0 }));
    let meta = 0;
    (invest?.meta_spend_by_pipeline || []).forEach((r: any) => {
      const spend = Number(r.spend) || 0;
      if (!closerFiltrado) { meta += spend; return; }
      if (!r.pipeline_id) { meta += spend * fracaoGeral; return; }
      const f = porFunil.get(String(r.pipeline_id));
      meta += spend * (f && f.total > 0 ? f.closer / f.total : 0);
    });
    const discador = dialerCostBrl * fracaoGeral;
    const outros = (Number(invest?.manual_costs_total) || 0) * fracaoGeral;
    const total = meta + discador + outros;
    const leads = closerFiltrado ? leadsCloser : leadsTotal;
    const div = (n: number) => (total > 0 && n > 0 ? total / n : 0);
    const syncAt = invest?.meta_last_sync ? new Date(invest.meta_last_sync) : null;
    const syncVelho = syncAt ? (Date.now() - syncAt.getTime()) / 86400000 > 2 : false;
    return {
      closerFiltrado, meta, discador, outros, total, leads, fracaoGeral,
      custoAgendada: div(callsMetrics.agendadas), custoRealizada: div(callsMetrics.realizadas),
      cac: div(metrics.vendas), custoLead: div(leads),
      syncAt, syncVelho, ultimoDia: invest?.meta_last_day as string | undefined,
    };
  }, [invest, dialerCostBrl, selectedCloser, callsMetrics, metrics.vendas]);

  // Exportação pra Excel: junta o que já está calculado na tela, sem refazer consultas.
  const blocosExport = useMemo(() => {
    const { start, end } = getDateRange();
    const periodo = `${format(start, "dd/MM/yyyy")} a ${format(end, "dd/MM/yyyy")}`;
    const closerNome = selectedCloser === "all" ? "Todos" : (closers.find(c => c.id === selectedCloser)?.name || selectedCloser);
    return [
      { chave: "resumo", rotulo: "Resumo", linhas: [{
        Periodo: periodo, Closer: closerNome, Produto: selectedProduct === "all" ? "Todos" : selectedProduct,
        Receita: metrics.receita, "Meta do mes": metrics.metaReceita, "Falta pra meta": metrics.faltaReceita, "Super meta": metrics.superMeta, "Hiper meta": metrics.hiperMeta,
        Vendas: metrics.vendas, "Ticket medio": metrics.ticketMedio, "Conversao %": Number(metrics.conversao.toFixed(1)), Forecast: metrics.forecast, "Em negociacao": metrics.emNegociacao,
        Projecao: metrics.projecaoReceita, "Projecao %": Number(metrics.projecaoPercent.toFixed(0)),
        "Reunioes agendadas": callsMetrics.agendadas, "Reunioes realizadas": callsMetrics.realizadas, "No-show %": Number(callsMetrics.noShowPercent.toFixed(1)),
        "Ligacoes total": callStats.total, "Ligacoes discador": callStats.discador, "Ligacoes avulsas": callStats.avulsa, "Ligacoes atendidas": callStats.atendidas,
        "Meta diaria": dailyGoal.dailyTarget, "Dias uteis restantes": dailyGoal.businessDaysLeft,
      }] },
      { chave: "investimento", rotulo: "Investimento e CAC", linhas: [{
        Periodo: periodo, Closer: closerNome, "Investimento total": investimento.total, "Trafego Meta": investimento.meta, Discador: investimento.discador, "Outros custos": investimento.outros,
        "Rateado por leads do closer": investimento.closerFiltrado ? "sim" : "nao", "Leads no periodo": investimento.leads,
        "Reunioes agendadas": callsMetrics.agendadas, "Reunioes realizadas": callsMetrics.realizadas, Vendas: metrics.vendas,
        "Custo por reuniao agendada": investimento.custoAgendada, "Custo por reuniao realizada": investimento.custoRealizada, CAC: investimento.cac, "Custo por lead": investimento.custoLead,
        "Ultimo sync do Meta": investimento.syncAt ? investimento.syncAt.toLocaleString("pt-BR") : "",
      }] },
      { chave: "meta_campanhas", rotulo: "Campanhas Meta", linhas: (invest?.meta_campaigns || []).map((c: any) => ({ Campanha: c.nome, "ID": c.campaign_id, Gasto: Number(c.spend) || 0 })) },
      { chave: "outros_custos", rotulo: "Outros custos", linhas: (invest?.manual_costs || []).map((c: any) => ({ Mes: c.month, Descricao: c.label, "Valor do mes": Number(c.valor_mes) || 0, "Valor rateado no periodo": Number(c.valor_rateado) || 0 })) },
      { chave: "closers", rotulo: "Closers", linhas: closers.map(c => ({ Closer: c.name, "Reunioes agendadas": c.callsScheduled, "Reunioes realizadas": c.callsCompleted, "No-show": c.noShow, Vendas: c.salesQty, Receita: c.revenue, "% Meta": Number(c.metaPercent.toFixed(1)), "Conversao %": Number(c.conversion.toFixed(1)), "Ticket medio": c.ticketMedio, Ligacoes: callsByCloser[c.id]?.total || 0, "Ligacoes atendidas": callsByCloser[c.id]?.atendidas || 0 })) },
      { chave: "vendas", rotulo: "Vendas", linhas: sales.map(s => ({ Dia: s.saleDate, Funil: s.pipeline, Closer: s.closer, SDR: s.sdr, Empresa: s.company, Produto: s.product, Receita: s.revenue })) },
      { chave: "forecast", rotulo: "Forecast", linhas: forecasts.map(f => ({ Closer: f.closer, Cliente: f.client, Produto: f.product, Valor: f.value })) },
      { chave: "funis", rotulo: "Entradas por funil", linhas: funnelTable.map(f => ({ Funil: f.name, Entradas: f.entradas, Agendadas: f.agendadas, Realizadas: f.realizadas, Vendas: f.vendas, Faturamento: f.faturamento, "Ticket medio": f.ticket, "Lead time (dias)": f.leadtime >= 0 ? Number(f.leadtime.toFixed(1)) : "" })) },
      { chave: "evolucao", rotulo: "Evolucao da receita", linhas: revenueEvolution.map(r => ({ Dia: r.day, Meta: r.meta, Receita: r.receita ?? "", "Super meta": r.super, "Hiper meta": r.hiper })) },
      { chave: "produtos", rotulo: "Produtos", linhas: productDistribution.map(p => ({ Produto: p.name, Receita: p.value })) },
      { chave: "dia_semana", rotulo: "Por dia da semana", linhas: timingCharts.weekday.map(d => ({ Dia: d.dia, Vendas: d.vendas, "Reunioes realizadas": d.reunioes })) },
      { chave: "dia_mes", rotulo: "Por dia do mes", linhas: timingCharts.monthday.map(d => ({ Dia: d.dia, Vendas: d.vendas, "Reunioes realizadas": d.reunioes })) },
      { chave: "semanas", rotulo: "Por semana do mes", linhas: timingCharts.weeks.map(d => ({ Semana: d.dia, Vendas: d.vendas, "Reunioes realizadas": d.reunioes })) },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metrics, callsMetrics, dailyGoal, closers, sales, forecasts, funnelTable, revenueEvolution, productDistribution, timingCharts, investimento, invest, callStats, callsByCloser, selectedCloser, selectedProduct, dateFilter, customDateFrom, customDateTo]);

  if (loading && children) return <>{children(COMERCIAL_CARREGANDO)}{null}</>;
  if (loading) {
    return (
      <div className="p-4 md:p-6 space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {Array(8).fill(0).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-80 rounded-2xl" />
      </div>
    );
  }

  const metaPercent = metrics.metaReceita > 0 ? (metrics.receita / metrics.metaReceita) * 100 : 0;
  const superPercent = metrics.superMeta > 0 ? (metrics.receita / metrics.superMeta) * 100 : 0;
  const hiperPercent = metrics.hiperMeta > 0 ? (metrics.receita / metrics.hiperMeta) * 100 : 0;

  const getProgressColor = (pct: number) =>
    pct >= 100 ? "from-emerald-400 to-emerald-600" : pct >= 70 ? "from-amber-400 to-amber-600" : "from-rose-400 to-rose-600";

  // Visual da Visão geral (03/11/2026, Fabrício): navy como cor única de destaque; as seções
  // viram a mesma moldura (BlocoVG) e os cards de número usam o mesmo desenho. As cores por
  // categoria (verde/azul/roxo/âmbar) saíram: vermelho só em alerta, verde só em meta batida.
  const GlowCard = ({ children, className = "" }: { children: React.ReactNode; className?: string; gradient?: string; glowColor?: string }) => (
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
  const corMetric = (color: string | undefined, value: string | number) =>
    color === "#f87171" || color === "#fb923c" ? VG_VERMELHO : color === "#34d399" && String(value).includes("%") ? VG_VERDE : VG_NAVY;
  const Metric = ({ label, value, color }: { tone?: string; label: string; value: string | number; color?: string }) => (
    <div className="rounded-lg border border-border/60 bg-card p-3 min-w-0">
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground truncate">{label}</p>
      <p className="text-lg font-semibold mt-1 tabular-nums" style={{ color: corMetric(color, value) }}>{value}</p>
    </div>
  );

  const cabecalho = (
    <>
      <div>
        <h2 className="text-lg font-bold" style={{ color: VG_NAVY }}>Comercial</h2>
        <p className="text-xs text-muted-foreground">Receita contra a meta, pipeline, custo de aquisição e desempenho dos closers no período.</p>
      </div>

      {/* ── Filtros ── */}
      <div className="flex flex-wrap items-center gap-3">
        <Select value={dateFilter} onValueChange={(v) => setDateFilter(v as DateFilterType)}>
          <SelectTrigger className="w-[130px] h-9 rounded-lg text-xs border-border ">
            <SelectValue placeholder="Período" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="today">Hoje</SelectItem>
            <SelectItem value="week">Esta Semana</SelectItem>
            <SelectItem value="lastweek">Semana Passada</SelectItem>
            <SelectItem value="month">Este Mês</SelectItem>
            <SelectItem value="lastmonth">Mês Passado</SelectItem>
            <SelectItem value="quarter">Trimestre</SelectItem>
            <SelectItem value="custom">Personalizado</SelectItem>
          </SelectContent>
        </Select>

        {!isCloserUser && (
          <Select value={selectedCloser} onValueChange={setSelectedCloser}>
            <SelectTrigger className="w-[160px] h-9 rounded-lg text-xs border-border ">
              <SelectValue placeholder="Closer" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os Closers</SelectItem>
              {closers.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
            </SelectContent>
          </Select>
        )}

        <Select value={selectedProduct} onValueChange={setSelectedProduct}>
          <SelectTrigger className="w-[160px] h-9 rounded-lg text-xs border-border ">
            <SelectValue placeholder="Produto" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os Produtos</SelectItem>
            {productOptions.map(name => <SelectItem key={name} value={name}>{name}</SelectItem>)}
          </SelectContent>
        </Select>

        <div className="ml-auto flex items-center gap-2">
          <CRMGoalStrategyDialog />
          {dateFilter === "custom" ? (
            <div className="flex items-center gap-2">
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" size="sm" className={cn("h-9 w-[120px] justify-start text-left text-xs rounded-lg border-border", !customDateFrom && "text-muted-foreground")}>
                    <CalendarIcon className="mr-1.5 h-3.5 w-3.5" />
                    {customDateFrom ? format(customDateFrom, "dd/MM/yy") : "De"}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0"><Calendar mode="single" selected={customDateFrom} onSelect={setCustomDateFrom} initialFocus locale={ptBR} /></PopoverContent>
              </Popover>
              <span className="text-xs text-muted-foreground">até</span>
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" size="sm" className={cn("h-9 w-[120px] justify-start text-left text-xs rounded-lg border-border", !customDateTo && "text-muted-foreground")}>
                    <CalendarIcon className="mr-1.5 h-3.5 w-3.5" />
                    {customDateTo ? format(customDateTo, "dd/MM/yy") : "Até"}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0"><Calendar mode="single" selected={customDateTo} onSelect={setCustomDateTo} initialFocus locale={ptBR} /></PopoverContent>
              </Popover>
            </div>
          ) : (
            <Badge variant="outline" className="text-xs text-foreground border-border bg-card capitalize">
              {["month", "lastmonth"].includes(dateFilter)
                ? format(getDateRange().start, "MMMM 'de' yyyy", { locale: ptBR })
                : `${format(getDateRange().start, "dd/MM")} - ${format(getDateRange().end, "dd/MM/yyyy")}`}
            </Badge>
          )}
          <Button variant="outline" size="sm" onClick={() => setImportDialogOpen(true)} className="h-9 text-xs rounded-lg border-border bg-card/80">
            <Upload className="h-3.5 w-3.5 mr-1.5" />
            Importar
          </Button>
          <Button variant="outline" size="sm" onClick={() => setExportOpen(true)} className="h-9 text-xs rounded-lg border-border bg-card/80">
            <Download className="h-3.5 w-3.5 mr-1.5" />
            Exportar
          </Button>
        </div>
      </div>
    </>
  );

  const sec_ranking = (
    <>
      {/* ── Ranking dos Closers (Top 3) ── */}
      {closers.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {closers.slice(0, 3).map((closer, index) => (
            <div key={closer.id} className="rounded-lg border border-border/60 bg-card p-4" style={index === 0 ? { borderLeft: `3px solid ${VG_NAVY}` } : undefined}>
              <div className="flex items-center gap-2 mb-3">
                <span className="flex h-6 w-6 items-center justify-center rounded-md text-xs font-semibold shrink-0" style={index === 0 ? { background: "rgba(var(--vg-navy-rgb),.12)", color: VG_NAVY } : { background: "hsl(var(--muted))", color: "hsl(var(--muted-foreground))" }}>{index + 1}</span>
                <p className="text-sm font-medium truncate">{closer.name}</p>
                {index === 0 && <Trophy className="h-3.5 w-3.5 ml-auto shrink-0" style={{ color: VG_NAVY }} />}
              </div>
              <p className="text-2xl font-semibold tracking-tight tabular-nums" style={{ color: VG_NAVY }}>{formatCurrency(closer.revenue)}</p>
              <div className="flex items-center gap-4 mt-2 text-[11px] text-muted-foreground">
                <span>TM <span className="text-foreground font-medium">{formatCurrency(closer.ticketMedio)}</span></span>
                <span>Conv <span className="text-foreground font-medium">{closer.conversion.toFixed(1)}%</span></span>
                <span>Lig <span className="text-foreground font-medium">{callsByCloser[closer.id]?.total || 0}</span></span>
              </div>
            </div>
          ))}
        </div>
      )}

    </>
  );

  const sec_resultados = (
    <>
      {/* ── Resultados (verde) ── */}
      <Section tone={TONE.green} label="Resultados" cols="grid-cols-1 sm:grid-cols-3">
        <div className="rounded-lg border border-border/60 bg-card p-3">
          <p className="text-[10px] text-muted-foreground font-medium uppercase tracking-wide">Receita</p>
          <p className="text-2xl font-semibold mt-1 tabular-nums" style={{ color: TONE.green }}>{formatCurrency(metrics.receita)}</p>
          <div className="h-1.5 bg-muted rounded-full mt-2.5 overflow-hidden"><div className="h-full rounded-full transition-all" style={{ width: `${Math.min(100, metaPercent)}%`, background: TONE.green }} /></div>
          <p className="text-[10px] text-muted-foreground mt-1">{metaPercent.toFixed(0)}% da meta</p>
        </div>
        <Metric tone={TONE.green} label="Meta do mês" value={formatCurrency(metrics.metaReceita)} />
        <Metric tone={TONE.green} label="Faltam" value={formatCurrency(metrics.faltaReceita)} color={metrics.faltaReceita > 0 ? "#fbbf24" : TONE.green} />
      </Section>

    </>
  );

  const sec_pipelineFuturo = (
    <>
      {/* ── Pipeline futuro (azul) ── */}
      <Section tone={TONE.blue} label="Pipeline futuro" cols="grid-cols-2">
        <Metric tone={TONE.blue} label="Forecast" value={formatCurrency(metrics.forecast)} color={TONE.blue} />
        <Metric tone={TONE.blue} label="Em negociação" value={formatCurrency(metrics.emNegociacao)} color={TONE.blue} />
      </Section>

    </>
  );

  const sec_performance = (
    <>
      {/* ── Performance (roxo) ── */}
      <Section tone={TONE.violet} label="Performance" cols="grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
        <Metric tone={TONE.violet} label="% Meta" value={`${metaPercent.toFixed(1)}%`} color={metaPercent >= 100 ? "#34d399" : metaPercent >= 70 ? undefined : "#f87171"} />
        <Metric tone={TONE.violet} label="Conversão" value={`${metrics.conversao.toFixed(1)}%`} />
        <Metric tone={TONE.violet} label="Qtd Vendas" value={metrics.vendas} />
        <Metric tone={TONE.violet} label="Ticket Médio" value={formatCurrency(metrics.ticketMedio)} />
        <Metric tone={TONE.violet} label="Projeção" value={formatCurrency(metrics.projecaoReceita)} />
        <Metric tone={TONE.violet} label="% Projetado" value={`${metrics.projecaoPercent.toFixed(0)}%`} />
      </Section>

    </>
  );

  const sec_investimento = (
    <>
      {/* ── Investimento e CAC (âmbar): tráfego Meta + discador + outros custos sobre o resultado do CRM ── */}
      <div className="rounded-lg border border-border/60 bg-card p-4">
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <span className="text-sm font-semibold" style={{ color: VG_NAVY }}>Investimento e CAC</span>
          <span className="text-[11px] text-muted-foreground">
            {investimento.closerFiltrado ? (invest?.escopo?.mostrando === "equipe" ? "investimento rateado por leads da equipe" : "investimento rateado por leads do closer") : "tráfego Meta + discador + outros custos"}
          </span>
          {investimento.syncVelho && investimento.syncAt && (
            <span className="inline-flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400">
              <AlertTriangle className="h-3 w-3" /> Meta sincronizado pela última vez em {format(investimento.syncAt, "dd/MM HH:mm")}{investimento.ultimoDia ? `, dados até ${format(new Date(`${investimento.ultimoDia}T12:00:00`), "dd/MM")}` : ""}
            </span>
          )}
          <Button variant="outline" size="sm" className="ml-auto h-7 text-xs gap-1" onClick={() => setCostsDialogOpen(true)}>
            <Wallet className="h-3 w-3" /> Outros custos
          </Button>
        </div>
        <div className="grid gap-3 grid-cols-2 sm:grid-cols-4 lg:grid-cols-8">
          <div className="rounded-lg border border-border/60 bg-card p-3"
            title={`Meta: ${formatCurrency(investimento.meta)}\nDiscador: ${formatCurrency(investimento.discador)}\nOutros: ${formatCurrency(investimento.outros)}`}>
            <p className="text-[10px] text-muted-foreground font-medium uppercase tracking-wide">Investimento total</p>
            <p className="text-lg font-semibold mt-1.5 tabular-nums" style={{ color: TONE.amber }}>{formatCurrency(investimento.total)}</p>
            <p className="text-[10px] text-muted-foreground mt-1 tabular-nums">Meta {formatCurrency(investimento.meta)} · Disc. {formatCurrency(investimento.discador)} · Outros {formatCurrency(investimento.outros)}</p>
          </div>
          <Metric tone={TONE.amber} label="Reuniões agendadas" value={callsMetrics.agendadas} color={TONE.blue} />
          <Metric tone={TONE.amber} label="Reuniões realizadas" value={callsMetrics.realizadas} color="#34d399" />
          <Metric tone={TONE.amber} label="Vendas" value={metrics.vendas} />
          <Metric tone={TONE.amber} label="Custo / Reunião Agendada" value={investimento.custoAgendada > 0 ? formatCurrency(investimento.custoAgendada) : "-"} />
          <Metric tone={TONE.amber} label="Custo / Reunião Realizada" value={investimento.custoRealizada > 0 ? formatCurrency(investimento.custoRealizada) : "-"} />
          <Metric tone={TONE.amber} label="CAC" value={investimento.cac > 0 ? formatCurrency(investimento.cac) : "-"} color="#f87171" />
          <Metric tone={TONE.amber} label={`Custo / Lead (${investimento.leads})`} value={investimento.custoLead > 0 ? formatCurrency(investimento.custoLead) : "-"} />
        </div>
      </div>

    </>
  );

  const sec_discador = (
    <>
      {/* ── Discador — reuniões e custos (âmbar) — SÓ do discador, não o total ── */}
      <Section tone={TONE.amber} label="Discador — Reuniões e Custos (só via discador)" cols="grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
        <Metric tone={TONE.amber} label="Ligações (via discador)" value={callStats.discador} />
        <Metric tone={TONE.amber} label="Realizadas (via discador)" value={dialerOutcomes.realized} color="#34d399" />
        <Metric tone={TONE.amber} label="Agendadas (via discador)" value={dialerOutcomes.scheduled} color={TONE.blue} />
        <Metric tone={TONE.amber} label="CAC" value={dialerOutcomes.sales > 0 && dialerCostBrl > 0 ? formatCurrency(dialerCostBrl / dialerOutcomes.sales) : "—"} color="#f87171" />
        <Metric tone={TONE.amber} label="Custo / Reunião Realizada" value={dialerOutcomes.realized > 0 && dialerCostBrl > 0 ? formatCurrency(dialerCostBrl / dialerOutcomes.realized) : "—"} />
        <Metric tone={TONE.amber} label="Custo / Reunião Agendada" value={dialerOutcomes.scheduled > 0 && dialerCostBrl > 0 ? formatCurrency(dialerCostBrl / dialerOutcomes.scheduled) : "—"} />
      </Section>

    </>
  );

  const sec_entradasFunil = (
    <>
      {/* ── Entradas de leads por funil (verde) — tabela ── */}
      {funnelTable.length > 0 && (
        <div className="rounded-lg border border-border/60 bg-card p-4">
          <div className="flex items-center gap-2 mb-3">
            <span className="text-sm font-semibold" style={{ color: VG_NAVY }}>Entradas de Leads por Funil</span>
          </div>
          {/* card compacto: ~6 funis visíveis, resto por rolagem interna; cabeçalho
              congelado com <table> nativa (o wrapper do ui/Table captura o sticky) */}
          <div className="overflow-auto max-h-[300px] rounded-lg">
            <table className="w-full caption-bottom text-sm">
              <thead>
                <tr className="border-b border-border/50">
                  {([
                    { k: "name", label: "Funil", cls: "text-left" },
                    { k: "entradas", label: "Entradas", cls: "text-center" },
                    { k: "agendadas", label: "Calls Agendadas", cls: "text-center" },
                    { k: "realizadas", label: "Calls Realizadas", cls: "text-center" },
                    { k: "vendas", label: "Vendas", cls: "text-center" },
                    { k: "ticket", label: "Ticket Médio", cls: "text-right" },
                    { k: "faturamento", label: "Valor Total", cls: "text-right" },
                    { k: "leadtime", label: "Tempo até Venda (60d)", cls: "text-right" },
                  ] as const).map(c => (
                    <th key={c.k}
                      className={cn(c.cls, "sticky top-0 z-10 bg-card h-10 px-3 align-middle text-xs font-medium text-muted-foreground cursor-pointer select-none whitespace-nowrap hover:text-foreground shadow-[inset_0_-1px_0_hsl(var(--border))]")}
                      onClick={() => setFunnelSort(s => ({ key: c.k, dir: s.key === c.k && s.dir === "desc" ? "asc" : "desc" }))}
                      title="Clique pra ordenar">
                      {c.label}{funnelSort.key === c.k ? (funnelSort.dir === "desc" ? " ↓" : " ↑") : ""}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {funnelTable.map(f => (
                  <tr key={f.name} className="border-b border-border/50 hover:bg-muted/40">
                    <td className="font-medium py-2 px-3">{f.name}</td>
                    <td className="text-center font-semibold py-2 px-3">{f.entradas}</td>
                    <td className="text-center py-2 px-3">{f.agendadas}</td>
                    <td className="text-center py-2 px-3">{f.realizadas}</td>
                    <td className="text-center font-semibold py-2 px-3 text-[color:var(--vg-navy)]">{f.vendas}</td>
                    <td className="text-right py-2 px-3">{f.ticket > 0 ? formatCurrency(f.ticket) : "—"}</td>
                    <td className="text-right font-semibold py-2 px-3">{f.faturamento > 0 ? formatCurrency(f.faturamento) : "—"}</td>
                    <td className="text-right py-2 px-3">{f.leadtime >= 0 ? `${Math.round(f.leadtime)} dia(s)` : "—"}</td>
                  </tr>
                ))}
                {funnelTable.length > 1 && (
                  <tr className="font-semibold bg-muted/30">
                    <td className="py-2 px-3">Total</td>
                    <td className="text-center py-2 px-3">{funnelTable.reduce((s, f) => s + f.entradas, 0)}</td>
                    <td className="text-center py-2 px-3">{funnelTable.reduce((s, f) => s + f.agendadas, 0)}</td>
                    <td className="text-center py-2 px-3">{funnelTable.reduce((s, f) => s + f.realizadas, 0)}</td>
                    <td className="text-center py-2 px-3 text-[color:var(--vg-navy)]">{funnelTable.reduce((s, f) => s + f.vendas, 0)}</td>
                    <td className="text-right py-2 px-3">{(() => { const v = funnelTable.reduce((s, f) => s + f.vendas, 0); const fat = funnelTable.reduce((s, f) => s + f.faturamento, 0); return v > 0 ? formatCurrency(fat / v) : "—"; })()}</td>
                    <td className="text-right py-2 px-3">{formatCurrency(funnelTable.reduce((s, f) => s + f.faturamento, 0))}</td>
                    <td className="text-right py-2 px-3">{(() => { const n = funnelTable.reduce((s, f) => s + f.ltN, 0); const soma = funnelTable.reduce((s, f) => s + f.ltSum, 0); return n > 0 ? `${Math.round(soma / n)} dia(s)` : "—"; })()}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

    </>
  );

  const sec_quandoVende = (
    <>
      {/* ── Quando vende: dia da semana + semana do mês + dia do mês (heatmap) ── */}
      <div className="grid gap-4">
        <div className="rounded-lg border border-border/60 bg-card p-4">
          <div className="flex items-center gap-2 mb-3">
            <span className="text-sm font-semibold" style={{ color: VG_NAVY }}>Quando Vende — Dia da Semana × Semana do Mês</span>
            <span className="ml-auto text-[10px] text-muted-foreground">barra cheia = melhor período</span>
          </div>
          <div className="grid sm:grid-cols-3 gap-4">
            {([
              { key: "vendas" as const, label: "Vendas por dia", short: "vendas", color: VG_AZ[0], fmt: (v: number) => formatCurrency(v), data: timingCharts.weekday },
              { key: "reunioes" as const, label: "Reuniões por dia", short: "reuniões", color: VG_AZ[1], fmt: (v: number) => `${v} reunião(ões)`, data: timingCharts.weekday },
              { key: "vendas" as const, label: "Vendas por semana", short: "vendas", color: VG_AZ[2], fmt: (v: number) => formatCurrency(v), data: timingCharts.weeks },
            ]).map(m => {
              const max = Math.max(...m.data.map(d => d[m.key]), 0);
              const best = m.data.find(d => d[m.key] === max);
              return (
                <div key={m.label}>
                  <div className="text-[11px] font-semibold text-muted-foreground mb-1">{m.label}</div>
                  <ResponsiveContainer width="100%" height={190}>
                    <BarChart data={m.data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                      <XAxis dataKey="dia" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} />
                      <YAxis hide />
                      <Tooltip cursor={{ fill: "hsl(var(--muted))" }}
                        contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: 10, fontSize: 12 }}
                        formatter={(v: number) => [m.fmt(v), m.label]} />
                      <Bar dataKey={m.key} radius={[6, 6, 0, 0]}>
                        {m.data.map((d, i) => (
                          <Cell key={i} fill={m.color} fillOpacity={max > 0 && d[m.key] === max ? 1 : 0.35} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                  <p className="text-center text-[11px] text-muted-foreground mt-1">
                    {max > 0 && best ? <>Melhor: <span className="font-bold" style={{ color: m.color }}>{best.dia}</span> · {m.fmt(max)}</> : `Sem ${m.short} no período`}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
        <div className="rounded-lg border border-border/60 bg-card p-4">
          <div className="flex items-center gap-2 mb-3">
            <span className="text-sm font-semibold" style={{ color: VG_NAVY }}>Dia do Mês — Mapa de Calor</span>
            <span className="ml-auto text-[10px] text-muted-foreground">mais escuro = mais volume</span>
          </div>
          <div className="space-y-3 overflow-x-auto">
            {([
              { key: "vendas" as const, label: "Vendas", rgb: "var(--vg-navy-rgb)", fmt: (v: number) => formatCurrency(v) },
              { key: "reunioes" as const, label: "Reuniões", rgb: "var(--vg-az2-rgb)", fmt: (v: number) => String(v) },
            ]).map(m => {
              const max = Math.max(...timingCharts.monthday.map(d => d[m.key]), 1);
              return (
                <div key={m.key}>
                  <div className="text-[11px] font-semibold text-muted-foreground mb-1">{m.label}</div>
                  <div className="grid gap-[3px]" style={{ gridTemplateColumns: "repeat(31, minmax(0, 1fr))" }}>
                    {timingCharts.monthday.map(d => {
                      const v = d[m.key];
                      const int = v / max;
                      return (
                        <div key={d.dia} title={`Dia ${d.dia}: ${m.fmt(v)}`}
                          className="rounded-[3px] h-9 flex flex-col items-center justify-center cursor-default"
                          style={{ background: v > 0 ? `rgba(${m.rgb}, ${0.18 + 0.72 * int})` : "hsl(var(--muted))" }}>
                          <span className={cn("text-[8px] leading-none", v > 0 && int > 0.45 ? "text-white/80" : "text-muted-foreground")}>{d.dia}</span>
                          {v > 0 && <span className={cn("text-[9px] font-bold leading-tight", int > 0.45 ? "text-white" : "text-foreground")}>{m.key === "vendas" ? `${Math.round(v / 1000)}k` : v}</span>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

    </>
  );

  const sec_flags = (
    <>
      {/* ── Flags do time (3D): performance vs meta dos 3 últimos meses fechados ── */}
      <Suspense fallback={null}>
        <CRMTeamFlags3D />
      </Suspense>

    </>
  );

  const sec_metas = (
    <>
      {/* ── Metas (Meta / Super / Hiper) ── */}
      <GlowCard glowColor="shadow-primary/10">
        <div className="relative p-5 space-y-5">
          <h3 className="text-sm font-semibold">Atingimento de Metas</h3>
          {[
            { label: "Meta", pct: metaPercent, value: metrics.metaReceita, remaining: metrics.faltaReceita, color: VG_AZ[0] },
            { label: "Super Meta", pct: superPercent, value: metrics.superMeta, remaining: metrics.faltaSuper, color: VG_AZ[1] },
            { label: "Hiper Meta", pct: hiperPercent, value: metrics.hiperMeta, remaining: metrics.faltaHiper, color: VG_AZ[2] },
          ].map((goal, idx) => (
            <div key={idx}>
              <div className="flex items-center justify-between text-sm mb-1.5">
                <span className="font-medium">{goal.label} <span className="text-muted-foreground text-xs">({formatCurrency(goal.value)})</span></span>
                <div className="flex items-center gap-3 text-xs">
                  <span className="text-muted-foreground">Falta: {formatCurrency(goal.remaining)}</span>
                  <span className="font-semibold text-foreground tabular-nums">{goal.pct.toFixed(0)}%</span>
                </div>
              </div>
              <div className="h-2 bg-muted rounded-full overflow-hidden">
                <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.min(100, goal.pct)}%`, backgroundColor: goal.color }} />
              </div>
            </div>
          ))}
        </div>
      </GlowCard>

    </>
  );

  const sec_metaDiaria = (
    <>
      {/* ── Meta Diária ── */}
      <div className="rounded-lg border border-border/60 bg-card p-4">
        <div className="flex flex-col lg:flex-row lg:items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-lg bg-muted">
              <CalendarDays className="h-5 w-5 text-foreground" />
            </div>
            <div>
              <h3 className="text-sm font-semibold">Meta Diária</h3>
              <p className="text-xs text-muted-foreground">{dailyGoal.businessDaysLeft} dia{dailyGoal.businessDaysLeft !== 1 ? "s" : ""} úte{dailyGoal.businessDaysLeft !== 1 ? "is" : "il"} restante{dailyGoal.businessDaysLeft !== 1 ? "s" : ""}</p>
            </div>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 flex-1">
            {[
              { label: "Meta do Mês", value: formatCurrency(dailyGoal.monthlyTarget) },
              { label: "Realizado", value: formatCurrency(dailyGoal.achieved) },
              { label: "Falta", value: formatCurrency(dailyGoal.remaining) },
              { label: "Vender/Dia", value: formatCurrency(dailyGoal.dailyTarget) },
            ].map((item, idx) => (
              <div key={idx} className="rounded-md p-3 bg-muted/40 border border-border/50">
                <p className="text-[10px] text-muted-foreground mb-0.5 uppercase tracking-wide">{item.label}</p>
                <p className="font-semibold text-sm text-foreground tabular-nums">{item.value}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="mt-4">
          <div className="flex justify-between text-[11px] text-muted-foreground mb-1.5">
            <span>Progresso mensal</span>
            <span className="font-semibold text-foreground tabular-nums">{dailyGoal.monthlyTarget > 0 ? Math.round((dailyGoal.achieved / dailyGoal.monthlyTarget) * 100) : 0}%</span>
          </div>
          {(() => { const pct = dailyGoal.monthlyTarget > 0 ? (dailyGoal.achieved / dailyGoal.monthlyTarget) * 100 : 0; const c = pct >= 100 ? VG_VERDE : pct >= 70 ? VG_NAVY : VG_VERMELHO; return (
            <div className="h-2 bg-muted rounded-full overflow-hidden">
              <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.min(100, pct)}%`, backgroundColor: c }} />
            </div>
          ); })()}
        </div>
      </div>

    </>
  );

  const sec_reunioes = (
    <>
      {/* ── Reuniões (azul) — TOTAL real (todas as origens) ── */}
      <Section tone={TONE.blue} label="Reuniões (total — todas as origens)" cols="grid-cols-3">
        <Metric tone={TONE.blue} label="Agendadas" value={callsMetrics.agendadas} color={TONE.blue} />
        <Metric tone={TONE.blue} label="Realizadas" value={callsMetrics.realizadas} color="#34d399" />
        <Metric tone={TONE.blue} label="No Show" value={`${callsMetrics.noShowPercent.toFixed(0)}%`} color={callsMetrics.noShowPercent > 30 ? "#f87171" : undefined} />
      </Section>

    </>
  );

  const sec_termVision = (
    <>
      {/* ── Term Vision Chart ── */}
      <TermVisionChart />

    </>
  );

  const sec_graficos = (
    <>
      {/* ── Gráficos ── */}
      <div className="grid md:grid-cols-2 gap-4">
        {/* Receita por Produto */}
        <GlowCard glowColor="shadow-emerald-500/10">
          <div className="p-5">
            <h3 className="text-sm font-semibold flex items-center gap-2 mb-4">
              <div className="p-1.5 rounded-md bg-muted">
                <DollarSign className="h-3.5 w-3.5 text-muted-foreground" />
              </div>
              Receita por Produto
            </h3>
            {productDistribution.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">Sem dados</p>
            ) : (
              <div className="h-[200px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <defs>
                      {productDistribution.map((entry, index) => (
                        <linearGradient key={index} id={`pieGrad${index}`} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={entry.color} stopOpacity={1} />
                          <stop offset="100%" stopColor={entry.color} stopOpacity={0.72} />
                        </linearGradient>
                      ))}
                    </defs>
                    <Pie data={productDistribution} cx="50%" cy="50%" innerRadius={48} outerRadius={74} dataKey="value" paddingAngle={3} cornerRadius={6} strokeWidth={0}>
                      {productDistribution.map((entry, index) => <Cell key={index} fill={`url(#pieGrad${index})`} />)}
                      <Label position="center" content={({ viewBox }) => {
                        const vb = viewBox as { cx?: number; cy?: number };
                        const total = productDistribution.reduce((a, b) => a + (b.value || 0), 0);
                        return (
                          <text x={vb.cx} y={vb.cy} textAnchor="middle" dominantBaseline="central">
                            <tspan x={vb.cx} dy="-0.5em" className="fill-muted-foreground" style={{ fontSize: 10, letterSpacing: "0.05em" }}>TOTAL</tspan>
                            <tspan x={vb.cx} dy="1.5em" className="fill-foreground" style={{ fontSize: 15, fontWeight: 700 }}>{formatCurrency(total)}</tspan>
                          </text>
                        );
                      }} />
                    </Pie>
                    <Tooltip formatter={(value: number) => formatCurrency(value)} contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid hsl(var(--border))", background: "hsl(var(--popover))", color: "hsl(var(--popover-foreground))" }} />
                    <Legend formatter={(value) => <span className="text-xs">{value}</span>} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </GlowCard>

        {/* Projeções Meta */}
        <GlowCard glowColor="shadow-amber-500/10">
          <div className="p-5 space-y-5">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <div className="p-1.5 rounded-md bg-muted">
                <Target className="h-3.5 w-3.5 text-muted-foreground" />
              </div>
              Projeções vs Meta
            </h3>
            {[
              { label: "Meta", pct: metaPercent, from: VG_AZ_HEX[0], to: VG_AZ_HEX[1] },
              { label: "Super Meta", pct: superPercent, from: VG_AZ_HEX[1], to: VG_AZ_HEX[2] },
              { label: "Hiper Meta", pct: hiperPercent, from: VG_AZ_HEX[2], to: VG_AZ_HEX[3] },
            ].map((item, idx) => (
              <div key={idx}>
                <div className="flex justify-between text-xs mb-1.5"><span className="font-medium">{item.label}</span><span className="font-semibold tabular-nums">{item.pct.toFixed(0)}%</span></div>
                <div className="h-3 bg-muted rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-700"
                    style={{
                      width: `${Math.min(100, item.pct)}%`,
                      backgroundImage: `linear-gradient(90deg, ${item.from}, ${item.to})`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </GlowCard>
      </div>

    </>
  );

  const sec_evolucao = (
    <>
      {/* ── Evolução de Receita ── */}
      <GlowCard glowColor="shadow-emerald-500/10">
        <div className="p-5">
          <h3 className="text-sm font-semibold flex items-center gap-2 mb-3">
            <div className="p-1.5 rounded-md bg-muted">
              <TrendingUp className="h-3.5 w-3.5 text-muted-foreground" />
            </div>
            Evolução de Receita
          </h3>
          <div className="flex items-center justify-center gap-5 mb-3 text-[11px] text-muted-foreground flex-wrap">
            <span className="flex items-center gap-1.5"><span className="w-4 h-0.5 rounded inline-block" style={{ background: VG_CINZA }} />Meta</span>
            <span className="flex items-center gap-1.5"><span className="w-4 h-0.5 rounded inline-block" style={{ background: VG_NAVY }} />Receita</span>
            <span className="flex items-center gap-1.5"><span className="w-4 h-0.5 rounded inline-block" style={{ background: VG_AZ[2] }} />Super</span>
            <span className="flex items-center gap-1.5"><span className="w-4 h-0.5 rounded inline-block" style={{ background: VG_AZ[3] }} />Hiper</span>
          </div>
          <div className="h-[280px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={revenueEvolution} margin={{ top: 8, right: 20, left: 10, bottom: 5 }}>
                <defs>
                  <linearGradient id="gradRevenue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={VG_AZ_HEX[1]} stopOpacity={0.35} />
                    <stop offset="60%" stopColor={VG_AZ_HEX[1]} stopOpacity={0.1} />
                    <stop offset="100%" stopColor={VG_AZ_HEX[1]} stopOpacity={0} />
                  </linearGradient>
                  <filter id="glowRevenue" x="-50%" y="-50%" width="200%" height="200%">
                    <feGaussianBlur stdDeviation="3" result="b" />
                    <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
                  </filter>
                </defs>
                <CartesianGrid vertical={false} stroke="currentColor" strokeOpacity={0.08} strokeDasharray="4 4" />
                <XAxis dataKey="day" tick={{ fontSize: 10 }} tickFormatter={(v) => String(v).padStart(2, "0")} interval={0} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10 }} tickFormatter={(v) => v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v)} domain={[0, "auto"]} axisLine={false} tickLine={false} />
                <Tooltip formatter={(value: number | null, name: string) => value === null ? ["-", name] : [formatCurrency(value), name]} labelFormatter={(day) => `Dia ${day}`} contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid hsl(var(--border))", background: "hsl(var(--popover))", color: "hsl(var(--popover-foreground))" }} />
                <Area type="monotone" dataKey="receita" name="Receita" stroke={VG_NAVY} strokeWidth={2.5} strokeLinecap="round" fill="url(#gradRevenue)" dot={false} activeDot={{ r: 5, strokeWidth: 2 }} connectNulls={false} />
                <Line type="monotone" dataKey="meta" name="Meta" stroke={VG_CINZA} strokeWidth={1.5} strokeDasharray="6 4" dot={false} />
                <Line type="monotone" dataKey="super" name="Super Meta" stroke={VG_AZ[2]} strokeWidth={1.5} strokeDasharray="6 3" dot={false} />
                <Line type="monotone" dataKey="hiper" name="Hiper Meta" stroke={VG_AZ[3]} strokeWidth={1.5} strokeDasharray="6 3" dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      </GlowCard>

    </>
  );

  const sec_acumulado = (
    <>
      {/* ── Acumulado por Closer ── */}
      {dailyRevenueData.length > 0 && closers.length > 0 && (
        <GlowCard glowColor="shadow-sky-500/10">
          <div className="p-5">
            <h3 className="text-sm font-semibold flex items-center gap-2 mb-3">
              <div className="p-1.5 rounded-md bg-muted">
                <TrendingUp className="h-3.5 w-3.5 text-muted-foreground" />
              </div>
              Acumulado Diário por Closer
            </h3>
            <div className="h-[240px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={dailyRevenueData}>
                  <CartesianGrid vertical={false} stroke="currentColor" strokeOpacity={0.08} strokeDasharray="4 4" />
                  <XAxis dataKey="day" tick={{ fontSize: 10 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10 }} tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`} axisLine={false} tickLine={false} />
                  <Tooltip formatter={(value: number) => formatCurrency(value)} contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid hsl(var(--border))", background: "hsl(var(--popover))", color: "hsl(var(--popover-foreground))" }} />
                  <Legend />
                  {closers.map((closer, i) => {
                    const c = [...VG_AZ, "#CC1B1B", VG_CINZA][i % 6];
                    return (
                      <Line key={closer.id} type="monotone" dataKey={closer.name} stroke={c} strokeWidth={2.5} strokeLinecap="round" dot={false} activeDot={{ r: 5, strokeWidth: 2 }} />
                    );
                  })}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </GlowCard>
      )}

    </>
  );

  const sec_tabelaClosers = (
    <>
      {/* ── Tabela: Desempenho dos Closers ── */}
      <GlowCard glowColor="shadow-amber-500/10">
        <div className="p-5 pb-0">
          <h3 className="text-sm font-semibold flex items-center gap-2 mb-3">
            <div className="p-1.5 rounded-md bg-muted">
              <Trophy className="h-3.5 w-3.5 text-muted-foreground" />
            </div>
            Desempenho dos Closers
          </h3>
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="text-xs border-border/50">
                <TableHead>Closer</TableHead>
                <TableHead className="text-center">Agend.</TableHead>
                <TableHead className="text-center">Realiz.</TableHead>
                <TableHead className="text-center">No Show</TableHead>
                <TableHead className="text-center">Vendas</TableHead>
                <TableHead className="text-right">Receita</TableHead>
                <TableHead className="text-center">% Meta</TableHead>
                <TableHead className="text-center">Conv.</TableHead>
                <TableHead className="text-right">Ticket</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {closers.map(closer => (
                <TableRow key={closer.id} className="text-sm border-border/50 hover:bg-muted/40">
                  <TableCell className="font-semibold">{closer.name}</TableCell>
                  <TableCell className="text-center">{closer.callsScheduled}</TableCell>
                  <TableCell className="text-center">{closer.callsCompleted}</TableCell>
                  <TableCell className={cn("text-center", closer.noShow > 0 && "font-semibold text-rose-400")}>{closer.noShow}</TableCell>
                  <TableCell className="text-center font-semibold">{closer.salesQty}</TableCell>
                  <TableCell className="text-right font-semibold text-foreground">{formatCurrency(closer.revenue)}</TableCell>
                  <TableCell className="text-center">
                    <Badge className={cn("text-[11px] font-semibold border-0", closer.metaPercent >= 100 ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" : closer.metaPercent >= 70 ? "bg-muted text-foreground" : "bg-rose-500/15 text-rose-700 dark:text-rose-400")}>
                      {closer.metaPercent.toFixed(1)}%
                    </Badge>
                  </TableCell>
                  <TableCell className="text-center">{closer.conversion.toFixed(1)}%</TableCell>
                  <TableCell className="text-right">{formatCurrency(closer.ticketMedio)}</TableCell>
                </TableRow>
              ))}
              {closers.length > 0 && (
                <TableRow className="font-semibold text-sm bg-muted/30 border-border/50">
                  <TableCell>Total</TableCell>
                  <TableCell className="text-center">{closers.reduce((s, c) => s + c.callsScheduled, 0)}</TableCell>
                  <TableCell className="text-center">{closers.reduce((s, c) => s + c.callsCompleted, 0)}</TableCell>
                  <TableCell className="text-center">{closers.reduce((s, c) => s + c.noShow, 0)}</TableCell>
                  <TableCell className="text-center">{closers.reduce((s, c) => s + c.salesQty, 0)}</TableCell>
                  <TableCell className="text-right text-foreground">{formatCurrency(closers.reduce((s, c) => s + c.revenue, 0))}</TableCell>
                  <TableCell className="text-center">{metaPercent.toFixed(1)}%</TableCell>
                  <TableCell className="text-center">{metrics.conversao.toFixed(1)}%</TableCell>
                  <TableCell className="text-right">{formatCurrency(metrics.ticketMedio)}</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </GlowCard>

    </>
  );

  const sec_forecast = (
    <>
      {/* ── Forecast ── */}
      {forecasts.length > 0 && (
        <GlowCard glowColor="shadow-cyan-500/10">
          <div className="p-5 pb-0">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <div className="p-1.5 rounded-md bg-muted">
                  <Target className="h-3.5 w-3.5 text-muted-foreground" />
                </div>
                Forecast
              </h3>
              <Badge className="bg-muted text-foreground border-0 text-xs font-semibold">{formatCurrency(metrics.forecast)}</Badge>
            </div>
          </div>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="text-xs border-border/50">
                  <TableHead>Closer</TableHead>
                  <TableHead>Cliente</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Produto</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {forecasts.map(f => (
                  <TableRow key={f.id} className="text-sm border-border/50 hover:bg-muted/40">
                    <TableCell>{f.closer}</TableCell>
                    <TableCell>{f.client}</TableCell>
                    <TableCell><Badge className="text-[11px] bg-muted text-foreground border-0">{f.status}</Badge></TableCell>
                    <TableCell>{f.product}</TableCell>
                    <TableCell className="text-right font-semibold text-foreground">{formatCurrency(f.value)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </GlowCard>
      )}

    </>
  );

  const sec_vendasPeriodo = (
    <>
      {/* ── Vendas do Período ── */}
      <GlowCard glowColor="shadow-emerald-500/10">
        <div className="p-5 pb-0">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <div className="p-1.5 rounded-md bg-muted">
                <DollarSign className="h-3.5 w-3.5 text-muted-foreground" />
              </div>
              Vendas no Período
            </h3>
            <Badge className="bg-muted text-foreground border-0 text-xs font-semibold">{sales.length} vendas</Badge>
          </div>
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="text-xs border-border/50">
                <TableHead>Dia</TableHead>
                <TableHead>Funil</TableHead>
                <TableHead>Closer</TableHead>
                <TableHead>SDR</TableHead>
                <TableHead>Empresa</TableHead>
                <TableHead>Produto</TableHead>
                <TableHead className="text-right">Receita</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sales.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center text-muted-foreground py-8">Nenhuma venda registrada</TableCell>
                </TableRow>
              ) : (
                sales.map(sale => (
                  <TableRow key={sale.id} className="text-sm border-border/50 hover:bg-muted/40">
                    <TableCell>{sale.saleDate}</TableCell>
                    <TableCell>{sale.pipeline}</TableCell>
                    <TableCell>{sale.closer}</TableCell>
                    <TableCell>{sale.sdr}</TableCell>
                    <TableCell>{sale.company}</TableCell>
                    <TableCell>{sale.product}</TableCell>
                    <TableCell className="text-right font-semibold text-foreground">{formatCurrency(sale.revenue)}</TableCell>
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
    <ImportSalesDialog
      open={importDialogOpen}
      onOpenChange={setImportDialogOpen}
      onSuccess={() => {
        setLoading(true);
        window.location.reload();
      }}
    />
    <ExportarDialog open={exportOpen} onOpenChange={setExportOpen} blocos={blocosExport} nomeArquivo={`vendas-${format(getDateRange().start, "yyyy-MM-dd")}`} />
    <CRMMarketingCostsDialog open={costsDialogOpen} onOpenChange={setCostsDialogOpen} mesInicial={getDateRange().start}
      podeEditar={staffRole === "master" || staffRole === "admin"} onChanged={() => setInvestTick(t => t + 1)} />
    </>
  );

  const secoes: SecoesComercial = {
    carregando: false, ranking: sec_ranking, resultados: sec_resultados, pipelineFuturo: sec_pipelineFuturo, performance: sec_performance, investimento: sec_investimento, discador: sec_discador, entradasFunil: sec_entradasFunil, quandoVende: sec_quandoVende, flags: sec_flags, metas: sec_metas, metaDiaria: sec_metaDiaria, reunioes: sec_reunioes, termVision: sec_termVision, graficos: sec_graficos, evolucao: sec_evolucao, acumulado: sec_acumulado, tabelaClosers: sec_tabelaClosers, forecast: sec_forecast, vendasPeriodo: sec_vendasPeriodo,
    filtros: (
      <>
        {!isCloserUser && !closerExterno && (
          <div className="w-[190px]"><SearchableSelect value={selectedCloser} onChange={setSelectedCloser} options={[{ value: "all", label: "Todos os closers" }, ...closers.map(c => ({ value: c.id, label: c.name }))]} /></div>
        )}
        {!produtoExterno && (
          <div className="w-[190px]"><SearchableSelect value={selectedProduct} onChange={setSelectedProduct} options={[{ value: "all", label: "Todos os produtos (vendas)" }, ...productOptions.map(name => ({ value: name, label: name }))]} /></div>
        )}
      </>
    ),
    importar: (
      <Button variant="outline" size="sm" onClick={() => setImportDialogOpen(true)} className="h-9 text-xs gap-1.5">
        <Upload className="h-3.5 w-3.5" /> Importar vendas
      </Button>
    ),
    estrategia: <CRMGoalStrategyDialog />,
    blocosExport,
  };
  // Dentro da Visão geral (30/12/2026): quem monta a tela é ela; aqui só saem os blocos.
  if (children) return <>{children(secoes)}{dialogos}</>;

  return (
    <>
    <div className="vg-tab p-4 md:p-6 space-y-4 max-w-7xl">
      <style>{VG_CSS}</style>
      {cabecalho}
      {CHAVES_COMERCIAL.map((k) => <Fragment key={k}>{secoes[k]}</Fragment>)}
    </div>
    {dialogos}
    </>
  );
};