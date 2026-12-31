import { useState, useEffect, useMemo } from "react";
import { getTotalBusinessDaysInMonth, getBusinessDayNumber } from "@/lib/businessDays";
import { useNavigate } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { 
  CheckCircle2, 
  AlertTriangle, 
  Building2,
  Package,
  XCircle, 
  CalendarX,
  TrendingUp,
  ListTodo,
  TrendingDown,
  Clock,
  Target,
  Zap,
  RotateCcw,
  Star,
  UserCheck,
  UserX,
  Percent,
  FileWarning,
  DollarSign,
  Calendar,
  HeartPulse,
  SmilePlus,
  ClipboardCheck
} from "lucide-react";
import { format, isBefore, startOfDay, isWithinInterval, eachDayOfInterval, parseISO, eachMonthOfInterval, startOfMonth, endOfMonth, startOfYear, endOfYear, differenceInMonths } from "date-fns";
import { ptBR } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { getPublicBaseUrl } from "@/lib/publicDomain";
import CadastroHealthPanel from "@/components/onboarding-tasks/CadastroHealthPanel";
import { CompanyInstallmentsPanel } from "@/components/onboarding-tasks/CompanyInstallmentsPanel";
import { CreditCard } from "lucide-react";
import { toast } from "sonner";
import { Copy, ExternalLink } from "lucide-react";
import { 
  PieChart, 
  Pie, 
  Cell, 
  ResponsiveContainer, 
  AreaChart,
  Area,
  CartesianGrid,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
  ReferenceDot
} from "recharts";
import { TasksListDialog } from "./TasksListDialog";
import { DashboardAgenda } from "./DashboardAgenda";
import { HealthScoreHistoryDialog } from "./health-score/HealthScoreHistoryDialog";
import { ehRecorrente } from "@/lib/contrato";
import { FestaoIndicadores } from "@/components/natal/FestaoIndicadores";
import { MultiServicoCard } from "./MultiServicoCard";
import { ehNatalTela } from "@/components/natal/natal";
import { CK, COCKPIT_CSS, DetalheProvider, Linhas, Nota, Tiles, useDetalhe, type LinhaPainel } from "@/components/crm/indicators/cockpit";

// Meta de churn mensal usada como referência visual no dashboard
const CHURN_TARGET_PERCENT = 5;

// Formata valores em reais no padrão brasileiro compacto: R$ 3,23 mi / R$ 414,5 mil / R$ 980
const formatBRLCompact = (value: number): string => {
  if (value >= 1_000_000) {
    return `R$ ${(value / 1_000_000).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi`;
  }
  if (value >= 1_000) {
    return `R$ ${(value / 1_000).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil`;
  }
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
};

interface Task {
  id: string;
  title?: string;
  status: string;
  due_date: string | null;
  project_id: string;
  completed_at: string | null;
  responsible_staff_id?: string | null;
}

interface Project {
  id: string;
  product_id: string;
  product_name: string;
  status: string;
  created_at: string;
  updated_at: string;
  consultant_id: string | null;
  reactivated_at?: string | null;
  current_nps?: number | null;
  onboarding_company_id?: string | null;
  // Some records use company_id instead of onboarding_company_id
  company_id?: string | null;
  churn_date?: string | null;
  churn_reason?: string | null;
}

interface Company {
  id: string;
  name: string;
  status: string;
  contract_end_date: string | null;
  contract_start_date: string | null;
  contract_value: number | null;
  status_changed_at?: string | null;
  created_at: string;
  payment_method?: string | null;
  renewal_plan_type?: string | null;
  consultant_id?: string | null;
  cs_id?: string | null;
  is_simulator?: boolean;
  renewal_status?: string | null;
  goal_not_required?: boolean | null;
}

interface OverdueCompanyData {
  company_id: string;
  name: string;
  maxDaysLate: number;
  totalAmountCents: number;
}

interface DashboardMetricsProps {
  companies: Company[];
  projects: Project[];
  allProjects?: Project[]; // All projects including closed/completed for churn metrics
  onFilterChange: (filter: { type: string; value: string } | null) => void;
  activeMetricFilter: { type: string; value: string } | null;
  dateRange: { start: Date; end: Date };
  onDateRangeChange: (range: { start: Date; end: Date }) => void;
  overdueTasks: Task[];
  todayTasks: Task[];
  allTasks?: Task[];
  onDataRefresh?: () => void;
  currentStaffUserId?: string | null;
  selectedConsultantStaffId?: string | null;
  onNpsDetailChange?: (isShowingDetail: boolean) => void;
  onActiveTabChange?: (tab: string) => void;
  /** Aba escolhida no menu lateral da página (31/12/2026). Sem isso, as abas mandam sozinhas. */
  aba?: string;
  /** Com menu lateral na página, a faixa de abas some no computador. */
  menuExterno?: boolean;
  staffRole?: string | null;
  // New props to eliminate duplicate queries
  externalNpsResponses?: { id: string; project_id: string; score: number; feedback: string | null; what_can_improve: string | null; would_recommend_why: string | null; respondent_name: string | null; respondent_email: string | null; created_at: string }[];
  externalCompanyKpis?: { id: string; company_id: string; kpi_type: string; periodicity: string; target_value: number; is_main_goal?: boolean }[];
  externalKpiEntries?: { company_id: string; kpi_id: string; value: number; entry_date: string }[];
  externalContractRenewals?: { company_id: string; renewal_date: string }[];
  externalHealthScores?: { project_id: string; total_score: number; risk_level: string | null }[];
  consultants?: { id: string; name: string; role: string; user_id?: string }[];
}

const DashboardMetricsInterno = ({ 
  companies, 
  projects,
  allProjects: externalAllProjects,
  onFilterChange, 
  activeMetricFilter,
  dateRange,
  overdueTasks,
  todayTasks,
  allTasks: externalTasks,
  onDataRefresh,
  currentStaffUserId,
  selectedConsultantStaffId,
  onNpsDetailChange,
  onActiveTabChange,
  aba,
  menuExterno,
  staffRole,
  // New external data props to eliminate duplicate queries
  externalNpsResponses,
  externalCompanyKpis,
  externalKpiEntries,
  externalContractRenewals,
  externalHealthScores,
  consultants
}: DashboardMetricsProps) => {
  const navigate = useNavigate();
  const [internalTasks, setInternalTasks] = useState<Task[]>([]);
  const [internalNpsResponses, setInternalNpsResponses] = useState<{ id: string; project_id: string; score: number; feedback: string | null; what_can_improve: string | null; would_recommend_why: string | null; respondent_name: string | null; respondent_email: string | null; created_at: string }[]>([]);
  const [internalKpiEntries, setInternalKpiEntries] = useState<{ company_id: string; kpi_id: string; value: number; entry_date: string }[]>([]);
  const [internalCompanyKpis, setInternalCompanyKpis] = useState<{ id: string; company_id: string; kpi_type: string; periodicity: string; target_value: number; is_main_goal?: boolean }[]>([]);
  const [internalContractRenewals, setInternalContractRenewals] = useState<{ company_id: string; renewal_date: string }[]>([]);
  const [internalHealthScores, setInternalHealthScores] = useState<{ project_id: string; total_score: number; risk_level: string | null }[]>([]);
  const [monthlyTargets, setMonthlyTargets] = useState<{ kpi_id: string; company_id: string; target_value: number; month_year: string; unit_id: string | null; team_id: string | null; salesperson_id: string | null }[]>([]);
  const [loading, setLoading] = useState(true);
  const [recalculatingHealth, setRecalculatingHealth] = useState(false);
  const [npsDetailType, setNpsDetailType] = useState<"promoters" | "detractors" | "neutrals" | "all" | "not_responded" | null>(null);
  const [abaAtiva, setAbaAtiva] = useState("empresas");
  const [mostrarGraficos, setMostrarGraficos] = useState<boolean>(() => {
    try { return localStorage.getItem("nexus_home_graficos") === "1"; } catch { return false; }
  });
  const alternarGraficos = () => setMostrarGraficos((v) => {
    try { localStorage.setItem("nexus_home_graficos", v ? "0" : "1"); } catch { /* sem armazenamento: vale só nesta visita */ }
    return !v;
  });
  const [npsDetailPage, setNpsDetailPage] = useState(1);
  const [npsNotRespondedPage, setNpsNotRespondedPage] = useState(1);
  const npsNotRespondedPerPage = 10;
  const [showCompaniesWithoutTasks, setShowCompaniesWithoutTasks] = useState(false);
  const [showNotRenewedCompanies, setShowNotRenewedCompanies] = useState(false);
  const [showCompletedCompanies, setShowCompletedCompanies] = useState(false);
  const [overdueCompaniesData, setOverdueCompaniesData] = useState<OverdueCompanyData[]>([]);
  const [showOverdueCompanies, setShowOverdueCompanies] = useState(false);
  // quantas empresas pagam comissão por resultado pra UNV (chip de filtro)
  const [commissionCount, setCommissionCount] = useState(0);
  useEffect(() => {
    (supabase as any).from("company_commission_rules")
      .select("company_id", { count: "exact", head: true }).eq("is_active", true)
      .then(({ count }: any) => setCommissionCount(count || 0));
  }, []);
  // quantas empresas têm KPI alimentado automaticamente por CRM (chip "CRM Integrado")
  const [integratedCount, setIntegratedCount] = useState(0);
  useEffect(() => {
    (supabase as any).from("company_kpi_integrations").select("company_id")
      .then(({ data }: any) => setIntegratedCount(new Set((data || []).map((r: any) => r.company_id)).size));
  }, []);
  const npsPerPage = 10;

  // CSAT state
  const [csatResponses, setCsatResponses] = useState<{ id: string; score: number; feedback: string | null; respondent_name: string | null; responded_at: string | null; project_id: string | null; meeting_id: string | null }[]>([]);
  const [csatDetailType, setCsatDetailType] = useState<"all" | "satisfied" | "neutral" | "unsatisfied" | null>(null);
  const [csatDetailPage, setCsatDetailPage] = useState(1);
  const csatPerPage = 10;

  // Use external data if provided, otherwise use internal state
  const allTasks = externalTasks || internalTasks;
  const npsResponses = externalNpsResponses || internalNpsResponses;
  const companyKpis = externalCompanyKpis || internalCompanyKpis;
  const kpiEntries = externalKpiEntries || internalKpiEntries;
  const contractRenewals = externalContractRenewals || internalContractRenewals;
  const healthScores = externalHealthScores || internalHealthScores;
  
  // Use allProjects (with closed/completed) for churn metrics, fallback to projects
  const allProjectsForChurn = externalAllProjects || projects;

  // Only fetch data internally if external data is not provided
  const needsInternalFetch = !externalNpsResponses || !externalCompanyKpis || !externalKpiEntries || !externalContractRenewals || !externalHealthScores;

  useEffect(() => {
    if (needsInternalFetch) {
      fetchData();
    } else {
      setLoading(false);
      fetchOverdueCompanies();
      // Fetch CSAT separately since it has no external prop
      supabase.from("csat_responses").select("id, score, feedback, respondent_name, responded_at, project_id, meeting_id").order("responded_at", { ascending: false }).then(({ data }) => {
        if (data) setCsatResponses(data);
      });
    }
  }, [needsInternalFetch]);

  // Fetch monthly targets whenever dateRange changes
  useEffect(() => {
    const periodMonth = dateRange.start.getMonth() + 1;
    const periodYear = dateRange.start.getFullYear();
    const monthYear = `${periodYear}-${String(periodMonth).padStart(2, '0')}`;
    supabase
      .from("kpi_monthly_targets")
      .select("kpi_id, company_id, target_value, month_year, unit_id, team_id, salesperson_id")
      .eq("month_year", monthYear)
      .then(({ data }) => {
        if (data) setMonthlyTargets(data);
      });
  }, [dateRange]);

  // Refetch overdue companies when companies list or role changes
  useEffect(() => {
    if (companies.length > 0) {
      fetchOverdueCompanies();
    }
  }, [companies, staffRole, currentStaffUserId]);

  const fetchData = async () => {
    try {
      // Only fetch tasks if not provided externally
      if (!externalTasks) {
        const pageSize = 1000;
        let from = 0;
        let allTasksData: Task[] = [];

        while (true) {
          const { data, error } = await supabase
            .from("onboarding_tasks")
            .select("id, title, status, due_date, project_id, completed_at, responsible_staff_id")
            .neq("status", "inactive")
            .range(from, from + pageSize - 1);

          if (error) throw error;
          const batch = data || [];
          allTasksData = allTasksData.concat(batch);
          if (batch.length < pageSize) break;
          from += pageSize;
        }
        setInternalTasks(allTasksData);
      }

      // Only fetch data that wasn't provided externally - run all needed fetches in parallel
      const [npsResult, kpisResult, entriesResult, renewalsResult, healthResult, csatResult] = await Promise.all([
        !externalNpsResponses 
          ? supabase.from("onboarding_nps_responses").select("id, project_id, score, feedback, what_can_improve, would_recommend_why, respondent_name, respondent_email, created_at").order("created_at", { ascending: false })
          : Promise.resolve({ data: null, error: null }),
        !externalCompanyKpis
          ? supabase.from("company_kpis").select("id, company_id, kpi_type, periodicity, target_value, is_main_goal").eq("is_active", true)
          : Promise.resolve({ data: null, error: null }),
        !externalKpiEntries
          ? supabase.from("kpi_entries").select("company_id, kpi_id, value, entry_date")
          : Promise.resolve({ data: null, error: null }),
        !externalContractRenewals
          ? supabase.from("onboarding_contract_renewals").select("company_id, renewal_date")
          : Promise.resolve({ data: null, error: null }),
        !externalHealthScores
          ? supabase.from("client_health_scores").select("project_id, total_score, risk_level")
          : Promise.resolve({ data: null, error: null }),
        supabase.from("csat_responses").select("id, score, feedback, respondent_name, responded_at, project_id, meeting_id").order("responded_at", { ascending: false }),
      ]);

      if (!externalNpsResponses && npsResult.data) {
        if (npsResult.error) throw npsResult.error;
        setInternalNpsResponses(npsResult.data);
      }
      if (!externalCompanyKpis && kpisResult.data) {
        if (kpisResult.error) throw kpisResult.error;
        setInternalCompanyKpis(kpisResult.data);
      }
      if (!externalKpiEntries && entriesResult.data) {
        if (entriesResult.error) throw entriesResult.error;
        setInternalKpiEntries(entriesResult.data);
      }
      if (!externalContractRenewals && renewalsResult.data) {
        if (renewalsResult.error) throw renewalsResult.error;
        setInternalContractRenewals((renewalsResult.data as any));
      }
      if (!externalHealthScores && healthResult.data) {
        if (healthResult.error) throw healthResult.error;
        setInternalHealthScores(healthResult.data);
      }
      if (csatResult.data) {
        setCsatResponses(csatResult.data);
      }

      // Fetch overdue invoices
      await fetchOverdueCompanies();
    } catch (error) {
      console.error("Error fetching data:", error);
    } finally {
      setLoading(false);
    }
  };

  const fetchOverdueCompanies = async () => {
    try {
      const todayStr = format(new Date(), "yyyy-MM-dd");
      const { data: overdueInvoices, error } = await supabase
        .from("company_invoices")
        .select("company_id, due_date, amount_cents")
        .eq("status", "pending")
        .lt("due_date", todayStr);

      if (error) throw error;
      if (!overdueInvoices || overdueInvoices.length === 0) {
        setOverdueCompaniesData([]);
        return;
      }

      // Group by company_id
      const grouped = new Map<string, { maxDaysLate: number; totalAmountCents: number }>();
      const today = startOfDay(new Date());
      overdueInvoices.forEach(inv => {
        const dueDate = new Date(inv.due_date + "T12:00:00");
        const daysLate = Math.floor((today.getTime() - dueDate.getTime()) / (1000 * 60 * 60 * 24));
        const existing = grouped.get(inv.company_id) || { maxDaysLate: 0, totalAmountCents: 0 };
        existing.maxDaysLate = Math.max(existing.maxDaysLate, daysLate);
        existing.totalAmountCents += inv.amount_cents || 0;
        grouped.set(inv.company_id, existing);
      });

      // Cross with companies list and apply role filter
      const isMasterOrAdmin = staffRole === "master" || staffRole === "admin";
      const result: OverdueCompanyData[] = [];
      grouped.forEach((data, companyId) => {
        const company = companies.find(c => c.id === companyId);
        if (!company) return;
        // For consultants, filter to only their companies
        if (!isMasterOrAdmin && currentStaffUserId) {
          if (company.consultant_id !== currentStaffUserId && company.cs_id !== currentStaffUserId) return;
        }
        result.push({
          company_id: companyId,
          name: company.name,
          maxDaysLate: data.maxDaysLate,
          totalAmountCents: data.totalAmountCents,
        });
      });

      // Sort by days late descending
      result.sort((a, b) => b.maxDaysLate - a.maxDaysLate);
      setOverdueCompaniesData(result);
    } catch (error) {
      console.error("Error fetching overdue companies:", error);
    }
  };

  const fetchHealthScores = async () => {
    const { data, error } = await supabase
      .from("client_health_scores")
      .select("project_id, total_score, risk_level");

    if (error) {
      console.error("Error fetching health scores:", error);
      return;
    }

    setInternalHealthScores(data || []);
  };

  const recalculateAllHealthScores = async () => {
    setRecalculatingHealth(true);
    try {
      const { error } = await supabase.functions.invoke('calculate-all-health-scores');
      if (error) throw error;
      
      // Refresh health scores after recalculation
      await fetchHealthScores();
      
      // Also refresh the parent if callback exists
      onDataRefresh?.();
    } catch (error) {
      console.error("Error recalculating health scores:", error);
    } finally {
      setRecalculatingHealth(false);
    }
  };

  // OPTIMIZATION: Removed duplicate health scores fetch - data is now passed via externalHealthScores prop

  // Project IDs for filtering
  const filteredProjectIds = useMemo(() => new Set(projects.map(p => p.id)), [projects]);
  const filteredTasks = useMemo(() => {
    return allTasks.filter(t => filteredProjectIds.has(t.project_id));
  }, [allTasks, filteredProjectIds]);

  const taskMetrics = useMemo(() => {
    const today = format(new Date(), "yyyy-MM-dd");
    const todayTasksCount = todayTasks.length;
    const overdueTasksCount = overdueTasks.length;
    const todayCompletedTasks = filteredTasks.filter(t => {
      if (t.status !== "completed" || !t.completed_at) return false;
      return format(parseISO(t.completed_at), "yyyy-MM-dd") === today;
    });
    const completedTasks = filteredTasks.filter(t => t.status === "completed");
    const pendingTasks = filteredTasks.filter(t => t.status === "pending");
    const inProgressTasks = filteredTasks.filter(t => t.status === "in_progress");
    
    return { 
      todayTasks: todayTasksCount, 
      todayCompleted: todayCompletedTasks.length, 
      todayCompletedIds: todayCompletedTasks.map(t => t.id),
      overdueTasks: overdueTasksCount, 
      totalPending: pendingTasks.length, 
      pendingIds: pendingTasks.map(t => t.id),
      totalInProgress: inProgressTasks.length, 
      inProgressIds: inProgressTasks.map(t => t.id),
      totalCompleted: completedTasks.length, 
      completedIds: completedTasks.map(t => t.id),
      totalTasks: filteredTasks.length,
      pendingTasks: pendingTasks,
      inProgressTasks: inProgressTasks
    };
  }, [filteredTasks, overdueTasks, todayTasks]);

  const completedByDayData = useMemo(() => {
    const days = eachDayOfInterval({ start: dateRange.start, end: dateRange.end });
    return days.map(day => {
      const dayStr = format(day, "yyyy-MM-dd");
      const completedCount = filteredTasks.filter(t => {
        if (!t.completed_at) return false;
        return format(parseISO(t.completed_at), "yyyy-MM-dd") === dayStr;
      }).length;
      return { date: format(day, "dd/MM", { locale: ptBR }), fullDate: format(day, "dd 'de' MMM", { locale: ptBR }), concluídas: completedCount };
    });
  }, [filteredTasks, dateRange]);

  const getProjectCompanyId = (p: Project) => p.onboarding_company_id ?? p.company_id ?? null;
  const getProjectClosedDate = (p: Project) => {
    const churnDateStr = p.churn_date || p.updated_at;
    const dateOnly = churnDateStr.substring(0, 10);
    return new Date(dateOnly + "T12:00:00");
  };

  // Get IDs of simulator companies to exclude their projects from metrics
  const simulatorCompanyIds = useMemo(
    () => new Set(companies.filter(c => c.is_simulator).map(c => c.id)),
    [companies]
  );

  // Get IDs of inactive/closed companies to exclude from most metrics
  const inactiveCompanyIds = useMemo(
    () => new Set(companies.filter(c => c.status === "inactive" || c.status === "closed").map(c => c.id)),
    [companies]
  );

  // Filter projects to exclude those belonging to simulator companies AND inactive/closed companies
  // BUT keep projects with cancellation_signaled/notice_period status even if company is inactive
  const nonSimulatorProjects = useMemo(
    () => projects.filter(p => {
      const companyId = getProjectCompanyId(p);
      if (!companyId) return true;
      // Always exclude simulators
      if (simulatorCompanyIds.has(companyId)) return false;
      // Keep cancellation/notice projects even from inactive companies
      if (p.status === "cancellation_signaled" || p.status === "notice_period") return true;
      // Exclude inactive/closed companies for other statuses
      return !inactiveCompanyIds.has(companyId);
    }),
    [projects, simulatorCompanyIds, inactiveCompanyIds]
  );

  // Filter allProjectsForChurn to exclude simulator companies AND apply consultant filter
  const nonSimulatorAllProjects = useMemo(
    () => allProjectsForChurn.filter(p => {
      const companyId = getProjectCompanyId(p);
      // Exclude simulators
      if (companyId && simulatorCompanyIds.has(companyId)) return false;
      // Apply consultant filter if selected
      if (selectedConsultantStaffId && p.consultant_id !== selectedConsultantStaffId) return false;
      return true;
    }),
    [allProjectsForChurn, simulatorCompanyIds, selectedConsultantStaffId]
  );

  const projectMetrics = useMemo(() => {
    // Active projects - only from active companies (nonSimulatorProjects already excludes inactive/closed companies)
    const activeProjects = nonSimulatorProjects.filter(p => p.status === "active").length;
    const cancellationSignaled = nonSimulatorProjects.filter(p => p.status === "cancellation_signaled").length;
    const noticePeriod = nonSimulatorProjects.filter(p => p.status === "notice_period").length;
    // Closed projects count uses nonSimulatorAllProjects to include all closed projects (for churn/encerradas metrics)
    const closedProjects = nonSimulatorAllProjects.filter(p => p.status === "closed").length;
    const reactivatedInPeriod = nonSimulatorProjects.filter(p => {
      if (!p.reactivated_at) return false;
      return isWithinInterval(new Date(p.reactivated_at), { start: dateRange.start, end: dateRange.end });
    }).length;
    return { activeProjects, cancellationSignaled, noticePeriod, closedProjects, churnSignaled: cancellationSignaled + noticePeriod, reactivatedInPeriod };
  }, [nonSimulatorProjects, nonSimulatorAllProjects, dateRange]);

  const filteredCompanyIds = useMemo(
    () => new Set(nonSimulatorProjects.map(getProjectCompanyId).filter(Boolean) as string[]),
    [nonSimulatorProjects]
  );
  // Filter out simulator companies from metrics calculations
  const filteredCompanies = useMemo(() => companies.filter(c => filteredCompanyIds.has(c.id) && c.status !== "inactive" && c.status !== "closed" && !c.is_simulator), [companies, filteredCompanyIds]);

  // Calculate companies without pending tasks
  const companiesWithoutPendingTasks = useMemo(() => {
    // Get all pending/in_progress tasks per project
    const pendingTasksByProject = new Map<string, number>();
    [...taskMetrics.pendingTasks, ...taskMetrics.inProgressTasks, ...overdueTasks].forEach(task => {
      const count = pendingTasksByProject.get(task.project_id) || 0;
      pendingTasksByProject.set(task.project_id, count + 1);
    });

    // Get company IDs from projects that have NO pending tasks
    const companyIdsWithoutTasks = new Set<string>();
    
    projects.forEach(project => {
      if (project.status !== "active") return;
      const hasPendingTasks = (pendingTasksByProject.get(project.id) || 0) > 0;
      if (!hasPendingTasks) {
        const companyId = getProjectCompanyId(project);
        if (companyId) {
          companyIdsWithoutTasks.add(companyId);
        }
      }
    });

    // Filter only active companies that have no pending tasks
    return filteredCompanies.filter(c => 
      c.status === "active" && companyIdsWithoutTasks.has(c.id)
    );
  }, [projects, taskMetrics.pendingTasks, taskMetrics.inProgressTasks, overdueTasks, filteredCompanies]);

  const companyMetrics = useMemo(() => {
    const today = startOfDay(new Date());

    // "Ativas" is based on company status (portfolio), not on having an active project.
    const activeCompanies = filteredCompanies.filter(c => c.status === "active").length;

    // Empresas ativas sem consultor atribuído
    const activeWithoutConsultant = filteredCompanies.filter(c => 
      c.status === "active" && !c.consultant_id
    ).length;

    // Excluir: empresas com pagamento recorrente (monthly) e empresas inativas/encerradas
    const activeNonRecurringCompanies = filteredCompanies.filter(c => 
      c.payment_method !== "monthly" && 
      c.status !== "inactive" && 
      c.status !== "closed"
    );
    const contractsEndingInPeriod = activeNonRecurringCompanies.filter(c => c.contract_end_date && isWithinInterval(new Date(c.contract_end_date), { start: dateRange.start, end: dateRange.end })).length;
    const expiredContracts = activeNonRecurringCompanies.filter(c => c.contract_end_date && isBefore(new Date(c.contract_end_date), today)).length;
    return { activeCompanies, contractsEndingInPeriod, expiredContracts, activeWithoutConsultant };
  }, [filteredCompanies, dateRange]);

  // Variação de empresas ativas vs fim do período anterior (aproximação via status_changed_at)
  const activeCompaniesDelta = useMemo(() => {
    const prevEnd = new Date(dateRange.start.getTime() - 1);
    const parseDateOnly = (s: string) => new Date(s.substring(0, 10) + "T12:00:00");
    const activeAtPrevEnd = filteredCompanies.filter(c => {
      const startedStr = c.contract_start_date || c.created_at;
      if (!startedStr || parseDateOnly(startedStr) > prevEnd) return false;
      if (c.status === "active") return true;
      return c.status_changed_at ? parseDateOnly(c.status_changed_at) > prevEnd : false;
    }).length;
    return companyMetrics.activeCompanies - activeAtPrevEnd;
  }, [filteredCompanies, dateRange, companyMetrics.activeCompanies]);

  const renewalMetrics = useMemo(() => {
    const start = dateRange.start;
    const end = dateRange.end;

    // Get all company IDs from filtered companies
    const filteredCompanyIdSet = new Set(filteredCompanies.map(c => c.id));

    // Count all renewals that happened in the period for filtered companies
    const renewalsInPeriod = contractRenewals.filter(r => {
      if (!filteredCompanyIdSet.has(r.company_id)) return false;
      const d = new Date(r.renewal_date.substring(0, 10) + "T12:00:00");
      return isWithinInterval(d, { start, end });
    });

    const renewedCompanyIds = new Set(renewalsInPeriod.map(r => r.company_id));

    const renewalsCount = renewalsInPeriod.length;
    const renewedClientsCount = renewedCompanyIds.size;

    // For percentage, use ALL companies (including inactive/closed) whose contracts end in the period
    // This gives the real renewal rate: e.g. 9 contracts ending, 2 renewed = 22%
    // We use `companies` (not filteredCompanies) because inactive/closed companies are still eligible
    const companiesWithContractEndingInPeriod = companies.filter(c => {
      if (c.is_simulator) return false;
      if (ehRecorrente(c)) return false;
      if (!c.contract_end_date) return false;
      const endDate = new Date(c.contract_end_date);
      return isWithinInterval(endDate, { start, end });
    });
    // Also count renewed companies whose contract ended in the period (they may already be active with new contract)
    const eligibleCompanyIds = new Set([
      ...companiesWithContractEndingInPeriod.map(c => c.id),
      ...renewalsInPeriod.map(r => r.company_id)
    ]);
    const eligibleCount = eligibleCompanyIds.size;
    const renewedPercent = eligibleCount > 0 ? Math.round((renewedClientsCount / eligibleCount) * 100) : 0;


    // Not renewed (auto) = company had project closed/completed in period + no renewal in period
    // This captures real non-renewals even when renewal_status is not manually updated.
    // BUT: if the project has a churn_reason, it's a real cancellation → count as churn, NOT as "não renovada"
    const closedProjectsInPeriod = nonSimulatorAllProjects
      .filter(p => p.status === "closed" && isWithinInterval(getProjectClosedDate(p), { start, end }));

    const closedCompanyIdsInPeriod = new Set(
      closedProjectsInPeriod
        .map(getProjectCompanyId)
        .filter(Boolean) as string[]
    );

    // Companies whose ALL closed projects in the period have a churn_reason are real cancellations, not non-renewals
    const companiesWithChurnReason = new Set(
      closedProjectsInPeriod
        .filter(p => p.churn_reason)
        .map(getProjectCompanyId)
        .filter(Boolean) as string[]
    );
    // Only consider as "not renewed" if the company has at least one closed project WITHOUT churn_reason
    const companiesWithoutChurnReason = new Set(
      closedProjectsInPeriod
        .filter(p => !p.churn_reason)
        .map(getProjectCompanyId)
        .filter(Boolean) as string[]
    );

    const notRenewedCompanies = companies.filter(c => {
      if (c.is_simulator) return false;
      if (ehRecorrente(c)) return false;

      const explicitlyNotRenewed = c.renewal_status === "nao_renovado";
      // Auto not-renewed: closed in period, no renewal, AND has at least one project without churn_reason
      // If ALL closed projects have churn_reason, it's a cancellation, not a non-renewal
      const isInClosedSet = closedCompanyIdsInPeriod.has(c.id);
      const hasOnlyChurnReasons = companiesWithChurnReason.has(c.id) && !companiesWithoutChurnReason.has(c.id);
      const autoNotRenewed = isInClosedSet && !renewedCompanyIds.has(c.id) && !hasOnlyChurnReasons;

      return explicitlyNotRenewed || autoNotRenewed;
    });

    return { 
      renewalsCount, 
      renewedClientsCount, 
      renewedPercent, 
      eligibleCount,
      notRenewedCompanies,
      notRenewedCount: notRenewedCompanies.length
    };
  }, [contractRenewals, dateRange, filteredCompanies, companies]);

  // Build a set of company IDs that are "não renovadas" to exclude from churn/encerradas
  // Uses the same auto-detected list from renewalMetrics
  const notRenewedCompanyIds = useMemo(
    () => new Set(renewalMetrics.notRenewedCompanies.map((c: Company) => c.id)),
    [renewalMetrics.notRenewedCompanies]
  );

  const churnMetrics = useMemo(() => {
    const getClosedDate = (p: Project) => {
      const churnDateStr = p.churn_date || p.updated_at;
      const dateOnly = churnDateStr.substring(0, 10);
      return new Date(dateOnly + "T12:00:00");
    };

    // Count unique companies with closed projects in the period, excluding 'nao_renovado'
    const closedCompanyIds = new Set(
      nonSimulatorAllProjects
        .filter(p => {
          if (p.status !== "closed") return false;
          if (!isWithinInterval(getClosedDate(p), { start: dateRange.start, end: dateRange.end })) return false;
          const companyId = getProjectCompanyId(p);
          if (companyId && notRenewedCompanyIds.has(companyId)) return false;
          return true;
        })
        .map(getProjectCompanyId)
        .filter(Boolean) as string[]
    );
    const closedCompaniesInPeriod = closedCompanyIds.size;

    // Count closed projects for display
    const closedInPeriod = nonSimulatorAllProjects.filter(p => {
      if (p.status !== "closed") return false;
      if (!isWithinInterval(getClosedDate(p), { start: dateRange.start, end: dateRange.end })) return false;
      const companyId = getProjectCompanyId(p);
      if (companyId && notRenewedCompanyIds.has(companyId)) return false;
      return true;
    }).length;

    const signaledInPeriod = nonSimulatorAllProjects.filter(
      p => (p.status === "cancellation_signaled" || p.status === "notice_period") && isWithinInterval(new Date(p.updated_at), { start: dateRange.start, end: dateRange.end })
    ).length;

    // Churn rate uses unique COMPANIES, not project count
    const activeCompanies = projectMetrics.activeProjects; // already company-based from card
    const totalActiveStart = activeCompanies + closedCompaniesInPeriod;
    const churnRate = totalActiveStart > 0 ? Math.round((closedCompaniesInPeriod / totalActiveStart) * 100) : 0;

    return { closedInPeriod, signaledInPeriod, churnRate, closedCompaniesInPeriod };
  }, [nonSimulatorAllProjects, dateRange, projectMetrics, notRenewedCompanyIds]);

  // Completed projects metrics - separate from churn
  const completedMetrics = useMemo(() => {
    const getCompletedDate = (p: Project) => {
      const dateStr = p.churn_date || p.updated_at;
      const dateOnly = dateStr.substring(0, 10);
      return new Date(dateOnly + "T12:00:00");
    };

    const completedInPeriod = nonSimulatorAllProjects.filter(p => {
      if (p.status !== "completed") return false;
      return isWithinInterval(getCompletedDate(p), { start: dateRange.start, end: dateRange.end });
    });

    const completedCompanyIds = new Set(
      completedInPeriod
        .map(getProjectCompanyId)
        .filter(Boolean) as string[]
    );

    const completedCompanies = companies.filter(c => completedCompanyIds.has(c.id));

    return {
      count: completedCompanyIds.size,
      companies: completedCompanies,
    };
  }, [nonSimulatorAllProjects, dateRange, companies]);

  const monthlyChurnData = useMemo(() => {
    const currentYear = dateRange.start.getFullYear();
    const today = new Date();
    const months = eachMonthOfInterval({ start: startOfYear(new Date(currentYear, 0, 1)), end: endOfYear(new Date(currentYear, 0, 1)) })
      // Meses futuros não têm dado — só esticam o gráfico
      .filter(monthDate => startOfMonth(monthDate) <= today);
    return months.map(monthDate => {
      const monthStart = startOfMonth(monthDate);
      const monthEnd = endOfMonth(monthDate);
      // Usa churn_date como referência para determinar o mês do churn
      const closedInMonth = nonSimulatorAllProjects.filter(p => {
        if (p.status !== "closed") return false;
        // Prioriza churn_date, depois updated_at como fallback
        const churnDateStr = p.churn_date || p.updated_at;
        // Extrai apenas a parte da data (YYYY-MM-DD) para evitar problemas de timezone
        const dateOnly = churnDateStr.substring(0, 10);
        const churnDate = new Date(dateOnly + "T12:00:00");
        return isWithinInterval(churnDate, { start: monthStart, end: monthEnd });
      }).length;
      const activeAtMonthStart = nonSimulatorAllProjects.filter(p => {
        if (new Date(p.created_at) > monthEnd) return false;
        if (p.status === "closed") {
          // Usa churn_date como referência
          const churnDateStr = p.churn_date || p.updated_at;
          const dateOnly = churnDateStr.substring(0, 10);
          const churnDate = new Date(dateOnly + "T12:00:00");
          return churnDate >= monthStart;
        }
        return true;
      }).length;
      const churnRate = activeAtMonthStart > 0 ? Math.round((closedInMonth / activeAtMonthStart) * 100 * 10) / 10 : 0;
      return { month: format(monthDate, "MMM", { locale: ptBR }), churn: churnRate };
    });
  }, [nonSimulatorAllProjects, dateRange]);

  const ltvMetrics = useMemo(() => {
    const today = new Date();

    const parseDateOnlySafe = (value: string | null): Date | null => {
      if (!value) return null;
      const dateOnly = value.substring(0, 10);
      const d = new Date(dateOnly + "T12:00:00");
      return isNaN(d.getTime()) ? null : d;
    };

    // Tempo médio: calcular tempo real de permanência por empresa
    const companiesWithContractStart = filteredCompanies
      .map(c => ({ company: c, start: parseDateOnlySafe(c.contract_start_date) }))
      .filter(x => x.start);

    const lifetimes = companiesWithContractStart
      .map(({ company, start }) => {
        const end = (company.status === "closed" || company.status === "inactive")
          ? parseDateOnlySafe(company.status_changed_at) || today
          : today;

        const lifetimeMonths = Math.max(0, differenceInMonths(end, start as Date));
        return lifetimeMonths;
      })
      // Evita que datas claramente erradas distorçam o dashboard
      .filter(m => m >= 0 && m <= 180);

    const averageLifetimeMonths = lifetimes.length > 0
      ? Math.round((lifetimes.reduce((sum, m) => sum + m, 0) / lifetimes.length) * 10) / 10
      : 0;

    // Ticket médio mensal: normaliza contratos por ciclo de pagamento
    const getPaymentCycle = (pm: string): string => {
      const p = pm?.toLowerCase() || "";
      if (p === "monthly" || p === "mensal" || p === "recorrente") return "monthly";
      if (p === "quarterly" || p === "trimestral") return "quarterly";
      if (p === "semiannual" || p === "semestral") return "semiannual";
      if (p === "annual" || p === "anual" || p === "card" || p === "cartao" || p === "cartão" || p === "boleto" || p === "pix") return "annual";
      if (p.includes("vista") || p.includes("unico") || p.includes("único")) return "one_time";
      return "unknown";
    };
    const toMonthly = (value: number, cycle: string): number => {
      switch (cycle) {
        case "monthly": return value;
        case "quarterly": return value / 3;
        case "semiannual": return value / 6;
        case "annual": return value / 12;
        default: return 0;
      }
    };
    const validForTicket = filteredCompanies
      .filter(c => c.contract_value && c.contract_value > 0)
      .map(c => {
        const cycle = getPaymentCycle(c.payment_method);
        if (cycle === "one_time" || cycle === "unknown") return null;
        return toMonthly(c.contract_value!, cycle);
      })
      .filter((v): v is number => v !== null);
    const totalMRR = validForTicket.reduce((sum, v) => sum + v, 0);
    const averageMonthlyTicket = validForTicket.length > 0
      ? Math.round(totalMRR / validForTicket.length)
      : 0;

    // LTV = Ticket Médio Mensal × Tempo Médio de Permanência (em meses)
    const ltv = Math.round(averageMonthlyTicket * averageLifetimeMonths);

    return { averageLifetimeMonths, ltv, averageMonthlyTicket };
  }, [filteredCompanies]);

  const npsMetrics = useMemo(() => {
    const filteredProjectIds = new Set(nonSimulatorProjects.map(p => p.id));
    const totalFilteredProjects = filteredProjectIds.size;
    
    // Filter NPS responses: only active projects
    const allFilteredResponses = npsResponses.filter(r => filteredProjectIds.has(r.project_id));
    
    // For the average, use only last 2 months responses
    const twoMonthsAgo = new Date();
    twoMonthsAgo.setMonth(twoMonthsAgo.getMonth() - 2);
    const recentResponses = allFilteredResponses.filter(r => new Date(r.created_at) >= twoMonthsAgo);
    
    const projectsWithResponse = new Set(allFilteredResponses.map(r => r.project_id));
    const respondedCount = projectsWithResponse.size;
    const notRespondedCount = totalFilteredProjects - respondedCount;
    const responseRate = totalFilteredProjects > 0 ? Math.round((respondedCount / totalFilteredProjects) * 100) : 0;
    
    if (allFilteredResponses.length === 0) return { averageNps: null, promoters: 0, detractors: 0, neutrals: 0, totalResponses: 0, respondedCount: 0, notRespondedCount: totalFilteredProjects, responseRate: 0, totalProjects: totalFilteredProjects };
    
    // Average uses only recent (last 2 months) responses for accuracy
    const averageNps = recentResponses.length > 0
      ? Math.round((recentResponses.reduce((sum, r) => sum + r.score, 0) / recentResponses.length) * 10) / 10
      : null;
    const promoters = allFilteredResponses.filter(r => r.score >= 9).length;
    const detractors = allFilteredResponses.filter(r => r.score <= 6).length;
    const neutrals = allFilteredResponses.filter(r => r.score >= 7 && r.score <= 8).length;
    // List of projects without NPS responses
    const notRespondedProjects = nonSimulatorProjects.filter(p => !projectsWithResponse.has(p.id));
    
    return { averageNps, promoters, detractors, neutrals, totalResponses: allFilteredResponses.length, respondedCount, notRespondedCount, responseRate, totalProjects: totalFilteredProjects, notRespondedProjects };
  }, [nonSimulatorProjects, npsResponses]);

  const healthMetrics = useMemo(() => {
    // Exclude only truly closed/completed projects from health average
    // Keep active + cancellation_signaled + notice_period (they're still "in progress")
    const relevantProjectIds = new Set(
      nonSimulatorProjects
        .filter(p => !["closed", "completed"].includes(p.status))
        .map(p => p.id)
    );
    const filteredScores = healthScores.filter(h => relevantProjectIds.has(h.project_id));
    
    if (filteredScores.length === 0) {
      return { averageScore: null, critical: 0, warning: 0, healthy: 0, excellent: 0, totalWithScore: 0 };
    }
    
    const averageScore = Math.round(filteredScores.reduce((sum, h) => sum + h.total_score, 0) / filteredScores.length);
    const critical = filteredScores.filter(h => h.risk_level === "critical").length;
    const warning = filteredScores.filter(h => h.risk_level === "warning" || h.risk_level === "high").length;
    const healthy = filteredScores.filter(h => h.risk_level === "healthy" || h.risk_level === "medium").length;
    const excellent = filteredScores.filter(h => h.risk_level === "excellent" || h.risk_level === "low").length;
    
    return { averageScore, critical, warning, healthy, excellent, totalWithScore: filteredScores.length };
  }, [nonSimulatorProjects, healthScores]);

  const goalsMetrics = useMemo(() => {
    const periodMonth = dateRange.start.getMonth() + 1;
    const periodYear = dateRange.start.getFullYear();
    const today = new Date();
    const isCurrentMonth = today.getMonth() + 1 === periodMonth && today.getFullYear() === periodYear;
    const daysInMonth = new Date(periodYear, periodMonth, 0).getDate();

    // Use business days for projection (D-1 logic)
    const totalBizDays = getTotalBusinessDaysInMonth(periodYear, periodMonth - 1);
    const elapsedBizDays = isCurrentMonth
      ? getBusinessDayNumber(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1))
      : totalBizDays;
    const timeElapsedPercent = totalBizDays > 0 ? elapsedBizDays / totalBizDays : 0;

    // Use all active companies (filteredCompanies already excludes inactive/closed)
    const filteredCompanyIds = new Set(filteredCompanies.map(c => c.id));

    // Filter entries for the period
    const monthStart = `${periodYear}-${String(periodMonth).padStart(2, '0')}-01`;
    const monthEnd = `${periodYear}-${String(periodMonth).padStart(2, '0')}-${daysInMonth}`;
    const monthYear = `${periodYear}-${String(periodMonth).padStart(2, '0')}`;
    
    // Calculate metrics per company
    const companyMetricsMap = new Map<string, { target: number; realized: number; projectionPercent: number; hasEntries: boolean }>();

    filteredCompanyIds.forEach(companyId => {
      if (!companyId) return;

      // Get KPIs for this company
      // Priority: Main Goal KPIs first, then fallback to monetary KPIs
      const allCompanyKpis = companyKpis.filter(k => k.company_id === companyId);
      
      // Check if company has any Main Goal KPIs
      const mainGoalKpis = allCompanyKpis.filter(k => k.is_main_goal === true);
      
      // Use Main Goal KPIs if available, otherwise use all monetary KPIs
      const companyKpisList = mainGoalKpis.length > 0 
        ? mainGoalKpis 
        : allCompanyKpis.filter(k => k.kpi_type === "monetary");
      
      if (companyKpisList.length === 0) return;

      // Calculate monthly target - resolve company-level from kpi_monthly_targets
      let totalMonthlyTarget = 0;
      companyKpisList.forEach(kpi => {
        // 1. Company-level target (no unit/team/salesperson)
        const companyLevel = monthlyTargets.find(
          mt => mt.kpi_id === kpi.id && mt.company_id === companyId && mt.month_year === monthYear &&
               mt.unit_id === null && mt.team_id === null && mt.salesperson_id === null
        );
        if (companyLevel) {
          totalMonthlyTarget += companyLevel.target_value;
          return;
        }
        // 2. Sum unit-level targets
        const unitTargets = monthlyTargets.filter(
          mt => mt.kpi_id === kpi.id && mt.company_id === companyId && mt.month_year === monthYear &&
               mt.unit_id !== null && mt.team_id === null && mt.salesperson_id === null
        );
        if (unitTargets.length > 0) {
          totalMonthlyTarget += unitTargets.reduce((sum, t) => sum + t.target_value, 0);
          return;
        }
        // 3. Fallback to kpi.target_value
        if (kpi.periodicity === "daily") {
          totalMonthlyTarget += kpi.target_value * daysInMonth;
        } else if (kpi.periodicity === "weekly") {
          totalMonthlyTarget += kpi.target_value * Math.ceil(daysInMonth / 7);
        } else {
          totalMonthlyTarget += kpi.target_value;
        }
      });

      // Get entries for this company in the period (only for the selected KPIs)
      const companyEntries = kpiEntries.filter(e => 
        e.company_id === companyId &&
        companyKpisList.some(k => k.id === e.kpi_id)
      );

      const totalRealized = companyEntries.reduce((sum, e) => sum + e.value, 0);
      const hasEntries = companyEntries.length > 0;
      
      // Calculate projection using business days
      const projectionPercent = timeElapsedPercent > 0 && totalMonthlyTarget > 0 
        ? Math.round(((totalRealized / totalMonthlyTarget) / timeElapsedPercent) * 100) 
        : 0;

      companyMetricsMap.set(companyId, { 
        target: totalMonthlyTarget, 
        realized: totalRealized, 
        projectionPercent,
        hasEntries
      });
    });

    // Calculate aggregated metrics
    const companiesWithGoals = Array.from(companyMetricsMap.entries()).filter(([_, m]) => m.target > 0);
    
    // Empresas com meta configurada MAS sem lançamentos no mês
    const companiesWithGoalsNoEntries = companiesWithGoals.filter(([_, m]) => !m.hasEntries);
    const noEntriesCount = companiesWithGoalsNoEntries.length;
    
    // Empresas com meta E com lançamentos (só estas contam nas projeções)
    const companiesWithEntries = companiesWithGoals.filter(([_, m]) => m.hasEntries);

    // A empresa "tem meta" se existir KPI com target_value > 0 OU meta lançada
    // em Metas Mensais (kpi_monthly_targets) para o período — qualquer nível
    const companiesWithAnyKpiIds = new Set(
      companyKpis
        .filter(k => filteredCompanyIds.has(k.company_id) && k.target_value > 0)
        .map(k => k.company_id)
    );
    monthlyTargets
      .filter(t => t.company_id && filteredCompanyIds.has(t.company_id) && t.target_value > 0)
      .forEach(t => companiesWithAnyKpiIds.add(t.company_id));

    // Empresas marcadas como "meta não necessária" não contam como sem meta
    // (mesma regra da lista de empresas)
    const goalNotRequiredIds = new Set(
      filteredCompanies.filter(c => c.goal_not_required).map(c => c.id)
    );
    const noGoalCount = Array.from(filteredCompanyIds).filter(
      id => id && !companiesWithAnyKpiIds.has(id) && !goalNotRequiredIds.has(id)
    ).length;
    
    // Projeções são calculadas APENAS para empresas com lançamentos
    const meetingGoal = companiesWithEntries.filter(([_, m]) => m.projectionPercent >= 100).length;
    const above70 = companiesWithEntries.filter(([_, m]) => m.projectionPercent >= 70 && m.projectionPercent < 100).length;
    const between50And70 = companiesWithEntries.filter(([_, m]) => m.projectionPercent >= 50 && m.projectionPercent < 70).length;
    const below50 = companiesWithEntries.filter(([_, m]) => m.projectionPercent < 50).length;
    
    // Total with goals = companies that have ANY KPI configured
    const totalWithGoals = Array.from(filteredCompanyIds).filter(id => id && companiesWithAnyKpiIds.has(id)).length;
    // Total com lançamentos no mês
    const totalWithEntries = companiesWithEntries.length;
    const goalRate = totalWithEntries > 0 ? Math.round((meetingGoal / totalWithEntries) * 100) : 0;

    const porEmpresa = companiesWithEntries.map(([id, m]) => ({ id, ...m }));
    const semLancamento = companiesWithGoalsNoEntries.map(([id, m]) => ({ id, ...m }));
    return { totalWithGoals, totalWithEntries, meetingGoal, above70, between50And70, below50, noGoalCount, noEntriesCount, goalRate, porEmpresa, semLancamento };
  }, [projects, companyKpis, kpiEntries, dateRange, filteredCompanies, monthlyTargets]);

  // ---------------------------------------------------------------- painéis dos cartões do topo
  const { abrir, fecharTudo } = useDetalhe();
  const nomeEmpresa = useMemo(() => new Map(companies.map((c) => [c.id, c.name])), [companies]);
  const nomeStaff = useMemo(() => new Map((consultants || []).map((c) => [c.id, c.name])), [consultants]);
  const dataCurta = (d?: string | null) => (d ? format(parseISO(String(d).slice(0, 10)), "dd/MM/yyyy") : null);
  const irProjeto = (projectId?: string | null) => { if (!projectId) return; fecharTudo(); navigate(`/onboarding-tasks/${projectId}`); };
  const projetoDaEmpresa = (companyId: string) =>
    nonSimulatorProjects.find((p) => getProjectCompanyId(p) === companyId && p.status === "active") ||
    nonSimulatorProjects.find((p) => getProjectCompanyId(p) === companyId);
  const linhaProjeto = (p: Project, extra?: string | null): LinhaPainel => {
    const empresa = nomeEmpresa.get(getProjectCompanyId(p) || "") || "Sem empresa";
    const consultor = p.consultant_id ? nomeStaff.get(p.consultant_id) : null;
    return {
      chave: p.id,
      titulo: empresa,
      sub: [p.product_name, consultor ? `consultor ${consultor}` : "sem consultor", extra].filter(Boolean).join(" · "),
      onClick: () => irProjeto(p.id),
    };
  };

  const abrirAtivas = () => {
    const lista = filteredCompanies.filter((c) => c.status === "active").sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    abrir({
      titulo: "Empresas ativas",
      sub: `${lista.length} na carteira`,
      conteudo: (
        <Linhas
          vazio="Nenhuma empresa ativa."
          itens={lista.map((c) => {
            const proj = projetoDaEmpresa(c.id);
            const consultor = c.consultant_id ? nomeStaff.get(c.consultant_id) : null;
            const fim = dataCurta(c.contract_end_date);
            return {
              chave: c.id,
              titulo: c.name,
              sub: [consultor ? `consultor ${consultor}` : "sem consultor", ehRecorrente(c) ? "recorrente" : null, fim ? `contrato até ${fim}` : null].filter(Boolean).join(" · "),
              onClick: proj ? () => irProjeto(proj.id) : undefined,
            };
          })}
        />
      ),
    });
  };

  const abrirProjetos = () => {
    const lista = nonSimulatorProjects.filter((p) => p.status === "active")
      .sort((a, b) => (nomeEmpresa.get(getProjectCompanyId(a) || "") || "").localeCompare(nomeEmpresa.get(getProjectCompanyId(b) || "") || "", "pt-BR"));
    abrir({
      titulo: "Projetos ativos",
      sub: `${lista.length} em andamento`,
      conteudo: <Linhas vazio="Nenhum projeto ativo." itens={lista.map((p) => linhaProjeto(p))} />,
    });
  };

  const abrirPedidosCancelamento = () => {
    const lista = nonSimulatorProjects.filter((p) => p.status === "cancellation_signaled" || p.status === "notice_period");
    abrir({
      titulo: "Solicitaram cancelamento",
      sub: lista.length ? `${lista.length} para agir e reverter` : "nenhum pedido em aberto",
      conteudo: (
        <Linhas
          vazio="Nenhum pedido de cancelamento em aberto."
          itens={lista.map((p) => ({
            ...linhaProjeto(p, p.churn_reason ? `motivo: ${p.churn_reason}` : null),
            valor: <span style={{ color: CK.ambar }}>{p.status === "notice_period" ? "em aviso" : "sinalizou"}</span>,
          }))}
        />
      ),
    });
  };

  const abrirNps = () => {
    const idsProjetos = new Set(nonSimulatorProjects.map((p) => p.id));
    const projetoPorId = new Map(nonSimulatorProjects.map((p) => [p.id, p]));
    const corte = new Date();
    corte.setMonth(corte.getMonth() - 2);
    const recentes = npsResponses
      .filter((r) => idsProjetos.has(r.project_id) && new Date(r.created_at) >= corte)
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    const corNota = (n: number) => (n >= 9 ? CK.verde : n >= 7 ? CK.ambar : CK.rosa);
    abrir({
      titulo: "NPS dos últimos 2 meses",
      sub: "as respostas que formam a média do cartão",
      conteudo: (
        <>
          <Tiles
            itens={[
              { rotulo: "Média", valor: npsMetrics.averageNps ?? "—" },
              { rotulo: "Promotores (9 e 10)", valor: recentes.filter((r) => r.score >= 9).length, cor: CK.verde },
              { rotulo: "Neutros (7 e 8)", valor: recentes.filter((r) => r.score >= 7 && r.score <= 8).length, cor: CK.ambar },
              { rotulo: "Detratores (0 a 6)", valor: recentes.filter((r) => r.score <= 6).length, cor: CK.rosa },
            ]}
          />
          <Linhas
            vazio="Nenhuma resposta de NPS nos últimos 2 meses."
            itens={recentes.map((r) => {
              const p = projetoPorId.get(r.project_id);
              const empresa = p ? nomeEmpresa.get(getProjectCompanyId(p) || "") : null;
              return {
                chave: r.id,
                titulo: empresa || r.respondent_name || "Sem empresa",
                sub: [dataCurta(r.created_at), r.respondent_name, r.feedback || r.what_can_improve].filter(Boolean).join(" · "),
                valor: <span style={{ color: corNota(r.score) }}>{r.score}</span>,
                onClick: () => irProjeto(r.project_id),
              };
            })}
          />
        </>
      ),
    });
  };

  const abrirTarefas = (tipo: "overdue" | "today" | "status", ids: string[], titulo: string, situacao?: "completed" | "pending" | "in_progress") => {
    abrir({
      titulo,
      sub: "marque o círculo para concluir · clique na tarefa para abrir no projeto",
      conteudo: (
        <TasksListDialog emPainel open onOpenChange={() => fecharTudo()} type={tipo} taskIds={ids} status={situacao} projectIds={projects.map((p) => p.id)} />
      ),
    });
  };

  const abrirSaude = () => {
    const projetoPorId = new Map(nonSimulatorProjects.filter((p) => !["closed", "completed"].includes(p.status)).map((p) => [p.id, p]));
    const notas = healthScores.filter((h) => projetoPorId.has(h.project_id)).sort((a, b) => a.total_score - b.total_score);
    const corNota = (n: number) => (n >= 80 ? CK.verde : n >= 60 ? CK.ambar : n >= 40 ? "#FB923C" : CK.rosa);
    const faixa = (n: number) => (n >= 80 ? "saudável" : n >= 60 ? "ponto de atenção" : n >= 40 ? "em risco" : "crítica");
    abrir({
      titulo: "Saúde da carteira",
      sub: `média ${healthMetrics.averageScore ?? "—"} em ${notas.length} projeto(s) com nota · da pior para a melhor`,
      conteudo: (
        <>
          <Tiles
            itens={[
              { rotulo: "Crítica (abaixo de 40)", valor: notas.filter((h) => h.total_score < 40).length, cor: CK.rosa },
              { rotulo: "Em risco (40 a 59)", valor: notas.filter((h) => h.total_score >= 40 && h.total_score < 60).length, cor: "#FB923C" },
              { rotulo: "Atenção (60 a 79)", valor: notas.filter((h) => h.total_score >= 60 && h.total_score < 80).length, cor: CK.ambar },
              { rotulo: "Saudável (80 ou mais)", valor: notas.filter((h) => h.total_score >= 80).length, cor: CK.verde },
            ]}
          />
          <button
            type="button"
            className="vg-chip"
            onClick={() => abrir({
              titulo: "Histórico e análise da saúde",
              sub: "o que mais pesou na nota, leitura da IA e detalhe por empresa",
              conteudo: <HealthScoreHistoryDialog emPainel open onOpenChange={() => fecharTudo()} projectIds={projects.map((p) => p.id)} />,
            })}
          >
            Ver histórico e análise ›
          </button>
          <Linhas
            vazio="Nenhum projeto com nota de saúde ainda."
            itens={notas.map((h) => {
              const p = projetoPorId.get(h.project_id)!;
              return {
                ...linhaProjeto(p, faixa(h.total_score)),
                valor: <span style={{ color: corNota(h.total_score) }}>{Math.round(h.total_score)}</span>,
              };
            })}
          />
        </>
      ),
    });
  };

  const abrirMeta = () => {
    const numero = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
    const corProj = (p: number) => (p >= 100 ? CK.verde : p >= 70 ? CK.azul : p >= 50 ? CK.ambar : CK.rosa);
    const linha = (m: { id: string; target: number; realized: number; projectionPercent: number }, comProjecao: boolean): LinhaPainel => {
      const proj = projetoDaEmpresa(m.id);
      return {
        chave: m.id,
        titulo: nomeEmpresa.get(m.id) || "Sem nome",
        sub: `realizado ${numero(m.realized)} de ${numero(m.target)}`,
        valor: comProjecao ? <span style={{ color: corProj(m.projectionPercent) }}>{m.projectionPercent}%</span> : undefined,
        onClick: proj ? () => irProjeto(proj.id) : undefined,
      };
    };
    const comLancamento = [...goalsMetrics.porEmpresa].sort((a, b) => b.projectionPercent - a.projectionPercent);
    abrir({
      titulo: "Empresas na meta",
      sub: `${goalsMetrics.meetingGoal} de ${goalsMetrics.totalWithEntries} com lançamento no mês projetam bater a meta`,
      conteudo: (
        <>
          <Tiles
            itens={[
              { rotulo: "Na meta (100% ou mais)", valor: goalsMetrics.meetingGoal, cor: CK.verde },
              { rotulo: "De 70% a 99%", valor: goalsMetrics.above70, cor: CK.azul },
              { rotulo: "De 50% a 69%", valor: goalsMetrics.between50And70, cor: CK.ambar },
              { rotulo: "Abaixo de 50%", valor: goalsMetrics.below50, cor: CK.rosa },
            ]}
          />
          <Linhas vazio="Nenhuma empresa com lançamento no mês." itens={comLancamento.map((m) => linha(m, true))} />
          {goalsMetrics.semLancamento.length > 0 && (
            <>
              <p className="vg-rotulo pt-2">Com meta, sem lançamento no mês ({goalsMetrics.semLancamento.length})</p>
              <Linhas itens={goalsMetrics.semLancamento.map((m) => linha(m, false))} />
            </>
          )}
          <Nota>
            A porcentagem é a projeção do mês: o realizado sobre a meta, ajustado pelos dias úteis que já passaram. Só entram na conta as empresas com meta e com lançamento no mês.
            {goalsMetrics.noGoalCount > 0 ? ` ${goalsMetrics.noGoalCount} empresa(s) ainda sem meta cadastrada.` : ""}
          </Nota>
        </>
      ),
    });
  };

  const trocarAba = (value: string) => {
    setAbaAtiva(value);
    onActiveTabChange?.(value);
    if (value === "nps") {
      setNpsDetailType("all");
      setNpsDetailPage(1);
    } else {
      setNpsDetailType(null);
    }
    if (value === "csat") {
      setCsatDetailType("all");
      setCsatDetailPage(1);
    } else {
      setCsatDetailType(null);
    }
  };
  // o menu lateral da página escolhe a aba por aqui
  useEffect(() => {
    if (aba && aba !== abaAtiva && ["empresas", "agenda", "tarefas", "metas", "cadastro", "parcelas", "nps", "csat"].includes(aba)) trocarAba(aba);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aba]);

  const handleCardClick = (filterType: string, filterValue: string) => {
    if (activeMetricFilter?.type === filterType && activeMetricFilter?.value === filterValue) {
      onFilterChange(null);
    } else {
      onFilterChange({ type: filterType, value: filterValue });
    }
  };

  const isCardActive = (type: string, value: string) => activeMetricFilter?.type === type && activeMetricFilter?.value === value;

  const handleNpsCardClick = (type: "promoters" | "detractors" | "neutrals" | "not_responded") => {
    if (type === "not_responded") {
      const newValue = npsDetailType === "not_responded" ? null : "not_responded";
      setNpsDetailType(newValue);
      setNpsNotRespondedPage(1);
    } else {
      const newValue = npsDetailType === type ? "all" : type;
      setNpsDetailType(newValue);
      setNpsDetailPage(1);
    }
  };

  const getNpsLink = (projectId: string) => {
    return `${getPublicBaseUrl()}/#/nps?project=${projectId}`;
  };

  const copyNpsLink = (projectId: string) => {
    navigator.clipboard.writeText(getNpsLink(projectId));
    toast.success("Link NPS copiado!");
  };

  const getFilteredNpsResponses = (type: "promoters" | "detractors" | "neutrals" | "all" | null) => {
    const filteredProjectIds = new Set(projects.map(p => p.id));
    const responses = npsResponses.filter(r => filteredProjectIds.has(r.project_id));
    if (!type || type === "all") return responses;
    switch (type) {
      case "promoters":
        return responses.filter(r => r.score >= 9);
      case "detractors":
        return responses.filter(r => r.score <= 6);
      case "neutrals":
        return responses.filter(r => r.score >= 7 && r.score <= 8);
      default:
        return responses;
    }
  };

  const getCompanyName = (projectId: string) => {
    const project = projects.find(p => p.id === projectId);
    const companyId = project ? getProjectCompanyId(project) : null;
    if (!companyId) return "Empresa não encontrada";
    const company = companies.find(c => c.id === companyId);
    return company?.name || "Empresa não encontrada";
  };

  const getProjectName = (projectId: string) => {
    const project = projects.find(p => p.id === projectId);
    return project?.product_name || "Projeto";
  };

  const taskStatusData = [
    { name: "Concluídas", value: taskMetrics.totalCompleted, color: "#22c55e" },
    { name: "Em Progresso", value: taskMetrics.totalInProgress, color: "#3b82f6" },
    { name: "Pendentes", value: taskMetrics.totalPending, color: "#f59e0b" },
    { name: "Atrasadas", value: taskMetrics.overdueTasks, color: "#ef4444" },
  ].filter(d => d.value > 0);

  if (loading) {
    return (
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        {[...Array(4)].map((_, i) => (
          <Card key={i} className="animate-pulse">
            <CardContent className="pt-4">
              <div className="h-8 bg-muted rounded mb-2" />
              <div className="h-4 bg-muted rounded w-2/3" />
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-5 lg:space-y-3 mb-4 sm:mb-6 lg:mb-4">
      {/* Summary Row - Always Visible - Mobile Optimized */}
      {/* Celular (31/12/2026): os 8 indicadores em 2 fileiras de 4, sem o ícone, em vez de 5 cartões grandes
          com um sobrando sozinho e 3 escondidos (NPS, Saúde e Meta só apareciam no computador). */}
      <div className="relative grid grid-cols-4 lg:grid-cols-8 gap-1.5 sm:gap-2.5">
        {/* Natal 2026: festão nos indicadores até 25/12 */}
        {ehNatalTela() && <FestaoIndicadores />}
        <Card className="cursor-pointer transition-all hover:shadow-md hover:-translate-y-0.5" onClick={abrirAtivas}>
          <CardContent className="p-2 sm:p-3.5 lg:px-3 lg:py-2">
            <div className="flex items-start justify-between gap-1">
              <p className="text-[10px] sm:text-[11px] font-medium text-muted-foreground truncate">Ativas</p>
              <div className="hidden sm:flex lg:hidden h-6 w-6 sm:h-7 sm:w-7 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                <Zap className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-primary" />
              </div>
            </div>
            <p className="text-xl sm:text-2xl lg:text-xl lg:mt-0.5 font-bold tracking-tight leading-none">{companyMetrics.activeCompanies}</p>
            {activeCompaniesDelta !== 0 ? (
              <p className={cn("flex items-center gap-0.5 text-[9px] sm:text-[10px] font-medium leading-tight mt-1 lg:hidden", activeCompaniesDelta > 0 ? "text-emerald-500" : "text-red-500")}>
                {activeCompaniesDelta > 0 ? <TrendingUp className="h-2.5 w-2.5" /> : <TrendingDown className="h-2.5 w-2.5" />}
                {activeCompaniesDelta > 0 ? "+" : ""}{activeCompaniesDelta} vs mês ant.
              </p>
            ) : (
              <p className="text-[9px] sm:text-[10px] text-muted-foreground leading-tight mt-1 lg:hidden">estável vs mês ant.</p>
            )}
          </CardContent>
        </Card>

        <Card
          className="cursor-pointer transition-all hover:shadow-md hover:-translate-y-0.5"
          onClick={abrirProjetos}
        >
          <CardContent className="p-2 sm:p-3.5 lg:px-3 lg:py-2">
            <div className="flex items-start justify-between gap-1">
              <p className="text-[10px] sm:text-[11px] font-medium text-muted-foreground truncate">Projetos</p>
              <div className="hidden sm:flex lg:hidden h-6 w-6 sm:h-7 sm:w-7 rounded-lg bg-indigo-500/10 flex items-center justify-center shrink-0">
                <Package className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-indigo-500" />
              </div>
            </div>
            <p className="text-xl sm:text-2xl lg:text-xl lg:mt-0.5 font-bold tracking-tight leading-none">{projectMetrics.activeProjects}</p>
            <p className="text-[9px] sm:text-[10px] text-muted-foreground leading-tight mt-1 lg:hidden">ativos no período</p>
          </CardContent>
        </Card>

        <Card className={cn("cursor-pointer transition-all hover:shadow-md hover:-translate-y-0.5", projectMetrics.churnSignaled > 0 && "border-amber-500/40")} onClick={abrirPedidosCancelamento}>
          <CardContent className="p-2 sm:p-3.5 lg:px-3 lg:py-2">
            <div className="flex items-start justify-between gap-1">
              <p className="text-[10px] sm:text-[11px] font-medium text-muted-foreground truncate">Solicitou Canc.</p>
              <div className={cn("hidden sm:flex lg:hidden h-6 w-6 sm:h-7 sm:w-7 rounded-lg flex items-center justify-center shrink-0", projectMetrics.churnSignaled > 0 ? "bg-amber-500/10" : "bg-muted")}>
                <XCircle className={cn("h-3 w-3 sm:h-3.5 sm:w-3.5", projectMetrics.churnSignaled > 0 ? "text-amber-500" : "text-muted-foreground")} />
              </div>
            </div>
            <p className={cn("text-xl sm:text-2xl lg:text-xl lg:mt-0.5 font-bold tracking-tight leading-none", projectMetrics.churnSignaled > 0 && "text-amber-500")}>{projectMetrics.churnSignaled}</p>
            <p className="text-[9px] sm:text-[10px] text-muted-foreground leading-tight mt-1 lg:hidden">{projectMetrics.churnSignaled > 0 ? "agir para reverter" : "nenhum pedido"}</p>
          </CardContent>
        </Card>

        <Card className="cursor-pointer transition-all hover:shadow-md hover:-translate-y-0.5" onClick={() => abrirTarefas("today", todayTasks.map(t => t.id), "Tarefas de hoje")}>
          <CardContent className="p-2 sm:p-3.5 lg:px-3 lg:py-2">
            <div className="flex items-start justify-between gap-1">
              <p className="text-[10px] sm:text-[11px] font-medium text-muted-foreground truncate">Hoje</p>
              <div className="hidden sm:flex lg:hidden h-6 w-6 sm:h-7 sm:w-7 rounded-lg bg-blue-500/10 flex items-center justify-center shrink-0">
                <ListTodo className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-blue-500" />
              </div>
            </div>
            <p className="text-xl sm:text-2xl lg:text-xl lg:mt-0.5 font-bold tracking-tight leading-none">{taskMetrics.todayTasks}</p>
            <p className="text-[9px] sm:text-[10px] text-muted-foreground leading-tight mt-1 lg:hidden">tarefas do dia</p>
          </CardContent>
        </Card>

        <Card className={cn("cursor-pointer transition-all hover:shadow-md hover:-translate-y-0.5", taskMetrics.overdueTasks > 0 && "border-red-500/40")} onClick={() => abrirTarefas("overdue", overdueTasks.map(t => t.id), "Tarefas atrasadas")}>
          <CardContent className="p-2 sm:p-3.5 lg:px-3 lg:py-2">
            <div className="flex items-start justify-between gap-1">
              <p className="text-[10px] sm:text-[11px] font-medium text-muted-foreground truncate">Atrasadas</p>
              <div className={cn("hidden sm:flex lg:hidden h-6 w-6 sm:h-7 sm:w-7 rounded-lg flex items-center justify-center shrink-0", taskMetrics.overdueTasks > 0 ? "bg-red-500/10" : "bg-muted")}>
                <AlertTriangle className={cn("h-3 w-3 sm:h-3.5 sm:w-3.5", taskMetrics.overdueTasks > 0 ? "text-red-500" : "text-muted-foreground")} />
              </div>
            </div>
            <p className={cn("text-xl sm:text-2xl lg:text-xl lg:mt-0.5 font-bold tracking-tight leading-none", taskMetrics.overdueTasks > 0 && "text-red-500")}>{taskMetrics.overdueTasks}</p>
            <p className="text-[9px] sm:text-[10px] text-muted-foreground leading-tight mt-1 lg:hidden">{taskMetrics.overdueTasks > 0 ? "exigem atenção" : "tudo em dia"}</p>
          </CardContent>
        </Card>

        <Card className="cursor-pointer transition-all hover:shadow-md hover:-translate-y-0.5" onClick={abrirNps}>
          <CardContent className="p-2 sm:p-3.5 lg:px-3 lg:py-2">
            <div className="flex items-start justify-between gap-1">
              <p className="text-[10px] sm:text-[11px] font-medium text-muted-foreground truncate">NPS</p>
              <div className={cn("hidden sm:flex lg:hidden h-6 w-6 sm:h-7 sm:w-7 rounded-lg flex items-center justify-center shrink-0", npsMetrics.averageNps === null ? "bg-muted" : npsMetrics.averageNps >= 9 ? "bg-green-500/10" : npsMetrics.averageNps >= 7 ? "bg-yellow-500/10" : "bg-red-500/10")}>
                <Star className={cn("h-3 w-3 sm:h-3.5 sm:w-3.5", npsMetrics.averageNps === null ? "text-muted-foreground" : npsMetrics.averageNps >= 9 ? "text-green-500" : npsMetrics.averageNps >= 7 ? "text-yellow-500" : "text-red-500")} />
              </div>
            </div>
            <p className={cn("text-xl sm:text-2xl lg:text-xl lg:mt-0.5 font-bold tracking-tight leading-none", npsMetrics.averageNps === null ? "text-muted-foreground" : npsMetrics.averageNps >= 9 ? "text-green-500" : npsMetrics.averageNps >= 7 ? "text-yellow-500" : "text-red-500")}>
              {npsMetrics.averageNps ?? "—"}
            </p>
            <p className="text-[9px] sm:text-[10px] text-muted-foreground leading-tight mt-1 lg:hidden">últimos 2 meses</p>
          </CardContent>
        </Card>

        <Card
          className="cursor-pointer transition-all hover:shadow-md hover:-translate-y-0.5 group relative"
          onClick={(e) => {
            if ((e.target as HTMLElement).closest('button')) return;
            abrirSaude();
          }}
        >
          <CardContent className="p-2 sm:p-3.5 lg:px-3 lg:py-2">
            <div className="flex items-start justify-between gap-1">
              <p className="text-[10px] sm:text-[11px] font-medium text-muted-foreground truncate">Saúde</p>
              <div className={cn("hidden sm:flex lg:hidden h-6 w-6 sm:h-7 sm:w-7 rounded-lg flex items-center justify-center shrink-0",
                healthMetrics.averageScore === null ? "bg-muted" :
                healthMetrics.averageScore >= 80 ? "bg-green-500/10" :
                healthMetrics.averageScore >= 60 ? "bg-yellow-500/10" :
                healthMetrics.averageScore >= 40 ? "bg-orange-500/10" : "bg-red-500/10")}>
                <HeartPulse className={cn("h-3 w-3 sm:h-3.5 sm:w-3.5",
                  healthMetrics.averageScore === null ? "text-muted-foreground" :
                  healthMetrics.averageScore >= 80 ? "text-green-500" :
                  healthMetrics.averageScore >= 60 ? "text-yellow-500" :
                  healthMetrics.averageScore >= 40 ? "text-orange-500" : "text-red-500")} />
              </div>
            </div>
            <p className={cn("text-xl sm:text-2xl lg:text-xl lg:mt-0.5 font-bold tracking-tight leading-none",
              healthMetrics.averageScore === null ? "text-muted-foreground" :
              healthMetrics.averageScore >= 80 ? "text-green-500" :
              healthMetrics.averageScore >= 60 ? "text-yellow-500" :
              healthMetrics.averageScore >= 40 ? "text-orange-500" : "text-red-500")}>
              {healthMetrics.averageScore ?? "—"}
            </p>
            <p className="text-[9px] sm:text-[10px] text-muted-foreground leading-tight mt-1 lg:hidden">
              {healthMetrics.averageScore === null ? "sem dados" :
               healthMetrics.averageScore >= 80 ? "carteira saudável" :
               healthMetrics.averageScore >= 60 ? "ponto de atenção" :
               healthMetrics.averageScore >= 40 ? "carteira em risco" : "carteira crítica"}
            </p>
            <button
              onClick={(e) => {
                e.stopPropagation();
                recalculateAllHealthScores();
              }}
              disabled={recalculatingHealth}
              className="absolute bottom-1 right-1 p-1 rounded-full bg-muted hover:bg-muted-foreground/20 opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-50"
              title="Recalcular saúde de todos os projetos"
            >
              <RotateCcw className={cn("h-3 w-3 text-muted-foreground", recalculatingHealth && "animate-spin")} />
            </button>
          </CardContent>
        </Card>

        <Card className="cursor-pointer transition-all hover:shadow-md hover:-translate-y-0.5" onClick={abrirMeta}>
          <CardContent className="p-2 sm:p-3.5 lg:px-3 lg:py-2">
            <div className="flex items-start justify-between gap-1">
              <p className="text-[10px] sm:text-[11px] font-medium text-muted-foreground truncate">Meta</p>
              <div className="hidden sm:flex lg:hidden h-6 w-6 sm:h-7 sm:w-7 rounded-lg bg-teal-500/10 flex items-center justify-center shrink-0">
                <Target className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-teal-500" />
              </div>
            </div>
            <p className={cn("text-xl sm:text-2xl lg:text-xl lg:mt-0.5 font-bold tracking-tight leading-none", goalsMetrics.goalRate >= 70 ? "text-teal-500" : goalsMetrics.goalRate >= 40 ? "text-amber-500" : "text-red-500")}>
              {goalsMetrics.goalRate}%
            </p>
            <p className="text-[9px] sm:text-[10px] text-muted-foreground leading-tight mt-1 lg:hidden">empresas na meta</p>
          </CardContent>
        </Card>
      </div>

      {/* Tabbed Details - Mobile Optimized */}
      <Tabs value={abaAtiva} className="w-full" onValueChange={trocarAba}>
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-3">
        {/* Celular (31/12/2026): 2 fileiras de 4 com o nome inteiro, no lugar de 8 abas espremidas com sigla ("Emp", "Ag", "Tar"). */}
        <TabsList className={cn("w-full lg:flex-1 grid grid-cols-4 sm:grid-cols-8 h-auto sm:h-9 gap-1 sm:gap-0", menuExterno && "xl:hidden")}>
          <TabsTrigger value="empresas" className="text-[11px] sm:text-xs gap-1 px-1 sm:px-2 py-1.5 sm:py-1"><Building2 className="h-3 w-3" />Empresas</TabsTrigger>
          <TabsTrigger value="agenda" className="text-[11px] sm:text-xs gap-1 px-1 sm:px-2 py-1.5 sm:py-1"><Calendar className="h-3 w-3" />Agenda</TabsTrigger>
          <TabsTrigger value="tarefas" className="text-[11px] sm:text-xs gap-1 px-1 sm:px-2 py-1.5 sm:py-1"><ListTodo className="h-3 w-3" />Tarefas</TabsTrigger>
          <TabsTrigger value="metas" className="text-[11px] sm:text-xs gap-1 px-1 sm:px-2 py-1.5 sm:py-1"><Target className="h-3 w-3" />Metas</TabsTrigger>
          <TabsTrigger value="cadastro" className="text-[11px] sm:text-xs gap-1 px-1 sm:px-2 py-1.5 sm:py-1"><ClipboardCheck className="h-3 w-3" />Cadastro</TabsTrigger>
          <TabsTrigger value="parcelas" className="text-[11px] sm:text-xs gap-1 px-1 sm:px-2 py-1.5 sm:py-1"><CreditCard className="h-3 w-3" />Parcelas</TabsTrigger>
          <TabsTrigger value="nps" className="text-[11px] sm:text-xs gap-1 px-1 sm:px-2 py-1.5 sm:py-1"><Star className="h-3 w-3" />NPS</TabsTrigger>
          <TabsTrigger value="csat" className="text-[11px] sm:text-xs gap-1 px-1 sm:px-2 py-1.5 sm:py-1"><SmilePlus className="h-3 w-3" />CSAT</TabsTrigger>
        </TabsList>
        {/* Tela inicial compacta (30/11/2026): LTV e churn viram uma linha ao lado das abas; os dois
            gráficos grandes abrem em "ver gráficos". No celular os gráficos seguem sempre abertos. */}
        {abaAtiva === "empresas" && (
          <div className="hidden lg:flex items-center gap-3 shrink-0 whitespace-nowrap text-xs text-muted-foreground">
            <span title="Tempo médio de permanência"><span className="font-semibold text-indigo-500">{ltvMetrics.averageLifetimeMonths}</span> meses</span>
            {staffRole === "master" && (
              <>
                <span title="Ticket médio mensal">Ticket <span className="font-semibold text-blue-500">{ltvMetrics.averageMonthlyTicket > 0 ? formatBRLCompact(ltvMetrics.averageMonthlyTicket) : "—"}</span></span>
                <span title="LTV médio">LTV <span className="font-semibold text-emerald-500">{ltvMetrics.ltv > 0 ? formatBRLCompact(ltvMetrics.ltv) : "—"}</span></span>
              </>
            )}
            {monthlyChurnData.length > 0 && (
              <span title={`Churn do mês · meta ${CHURN_TARGET_PERCENT}%`}>
                Churn <span className={cn("font-semibold", monthlyChurnData[monthlyChurnData.length - 1].churn > CHURN_TARGET_PERCENT ? "text-red-500" : "text-emerald-500")}>{monthlyChurnData[monthlyChurnData.length - 1].churn}%</span>
              </span>
            )}
            <button type="button" onClick={alternarGraficos} className="text-primary hover:underline font-medium">
              {mostrarGraficos ? "ocultar gráficos" : "ver gráficos"}
            </button>
          </div>
        )}
        </div>

        <TabsContent value="empresas" className="mt-2 sm:mt-3 space-y-2 sm:space-y-3">
          {(() => {
            // Chips de detalhe data-driven: valor zero não ocupa espaço na tela
            const detailChips = [
              { key: "total", label: "Total", display: String(filteredCompanies.length), valueClass: "", chip: "bg-card border-border", ring: "ring-primary", active: isCardActive("status", "all"), onClick: () => handleCardClick("status", "all"), show: true },
              { key: "no_consultant", label: "Sem Consultor", display: String(companyMetrics.activeWithoutConsultant), valueClass: "text-amber-500", chip: "bg-amber-500/10 border-amber-500/30", ring: "ring-amber-500", active: isCardActive("company", "no_consultant"), onClick: () => handleCardClick("company", "no_consultant"), show: companyMetrics.activeWithoutConsultant > 0 },
              { key: "notice", label: "Aviso", display: String(projectMetrics.noticePeriod), valueClass: "text-orange-500", chip: "bg-orange-500/10 border-orange-500/30", ring: "ring-orange-500", active: isCardActive("status", "notice_period"), onClick: () => handleCardClick("status", "notice_period"), show: projectMetrics.noticePeriod > 0 },
              { key: "closed", label: "Encerradas", display: String(churnMetrics.closedCompaniesInPeriod), valueClass: "text-red-600", chip: "bg-red-600/10 border-red-600/30", ring: "ring-red-600", active: isCardActive("status", "closed"), onClick: () => handleCardClick("status", "closed"), show: churnMetrics.closedCompaniesInPeriod > 0 },
              { key: "ending", label: "Vencendo", display: String(companyMetrics.contractsEndingInPeriod), valueClass: "text-purple-500", chip: "bg-purple-500/10 border-purple-500/30", ring: "ring-purple-500", active: isCardActive("contracts", "ending"), onClick: () => handleCardClick("contracts", "ending"), show: companyMetrics.contractsEndingInPeriod > 0 },
              { key: "expired", label: "Vencidos", display: String(companyMetrics.expiredContracts), valueClass: "text-rose-500", chip: "bg-rose-500/10 border-rose-500/30", ring: "ring-rose-500", active: isCardActive("contracts", "expired"), onClick: () => handleCardClick("contracts", "expired"), show: companyMetrics.expiredContracts > 0 },
              { key: "renewed", label: `Renovados (${renewalMetrics.renewedClientsCount}/${renewalMetrics.eligibleCount})`, display: `${renewalMetrics.renewedPercent}%`, valueClass: "text-emerald-500", chip: "bg-emerald-500/10 border-emerald-500/30", ring: "ring-emerald-500", active: isCardActive("contracts", "renewed"), onClick: () => handleCardClick("contracts", "renewed"), show: renewalMetrics.eligibleCount > 0 },
              { key: "not_renewed", label: "Não Renovadas", display: String(renewalMetrics.notRenewedCount), valueClass: "text-red-400", chip: "bg-red-400/10 border-red-400/30", ring: "ring-red-400", active: showNotRenewedCompanies, onClick: () => setShowNotRenewedCompanies(!showNotRenewedCompanies), show: renewalMetrics.notRenewedCount > 0 },
              { key: "completed", label: "Concluídos", display: String(completedMetrics.count), valueClass: "text-blue-400", chip: "bg-blue-400/10 border-blue-400/30", ring: "ring-blue-400", active: showCompletedCompanies, onClick: () => setShowCompletedCompanies(!showCompletedCompanies), show: completedMetrics.count > 0 },
              { key: "reactivated", label: "Revertidos", display: String(projectMetrics.reactivatedInPeriod), valueClass: "text-cyan-500", chip: "bg-cyan-500/10 border-cyan-500/30", ring: "ring-cyan-500", active: isCardActive("status", "reactivated"), onClick: () => handleCardClick("status", "reactivated"), show: projectMetrics.reactivatedInPeriod > 0 },
              { key: "churn", label: `Churn · meta ${CHURN_TARGET_PERCENT}%`, display: `${churnMetrics.churnRate}%`, valueClass: churnMetrics.churnRate > CHURN_TARGET_PERCENT ? "text-red-500" : "text-emerald-500", chip: churnMetrics.churnRate > CHURN_TARGET_PERCENT ? "bg-red-500/10 border-red-500/30" : "bg-emerald-500/10 border-emerald-500/30", ring: "", active: false, onClick: undefined as (() => void) | undefined, show: true },
              { key: "commission", label: "Comissão UNV", display: String(commissionCount), valueClass: "text-yellow-600", chip: "bg-yellow-500/10 border-yellow-500/30", ring: "ring-yellow-500", active: isCardActive("company", "commission"), onClick: () => handleCardClick("company", "commission"), show: commissionCount > 0 },
              { key: "integrated", label: "CRM Integrado", display: String(integratedCount), valueClass: "text-sky-600", chip: "bg-sky-500/10 border-sky-500/30", ring: "ring-sky-500", active: isCardActive("company", "integrated"), onClick: () => handleCardClick("company", "integrated"), show: integratedCount > 0 },
              { key: "overdue_inv", label: "Inadimplentes", display: String(overdueCompaniesData.length), valueClass: "text-orange-600", chip: "bg-orange-600/10 border-orange-600/30", ring: "ring-orange-600", active: showOverdueCompanies, onClick: () => setShowOverdueCompanies(!showOverdueCompanies), show: overdueCompaniesData.length > 0 },
            ].filter(c => c.show);
            return (
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 lg:gap-1.5">
                {detailChips.map(c => (
                  <button
                    key={c.key}
                    type="button"
                    onClick={c.onClick}
                    disabled={!c.onClick}
                    className={cn(
                      "flex items-baseline gap-1.5 rounded-full border px-3 py-1.5 lg:px-2.5 lg:py-1 transition-all",
                      c.chip,
                      c.onClick && "cursor-pointer hover:-translate-y-0.5 hover:shadow-sm",
                      !c.onClick && "cursor-default",
                      c.active && c.ring && `ring-2 ${c.ring}`
                    )}
                  >
                    <span className={cn("text-xs sm:text-sm lg:text-xs font-bold tracking-tight", c.valueClass)}>{c.display}</span>
                    <span className="text-[10px] sm:text-xs lg:text-[11px] text-muted-foreground whitespace-nowrap">{c.label}</span>
                  </button>
                ))}
              </div>
            );
          })()}

          {/* Venda cruzada: quantos clientes têm mais de um serviço (24/12/2026). Só master e admin. */}
          {(staffRole === "master" || staffRole === "admin") && <MultiServicoCard />}

          {/* List of companies not renewed in period */}
          {showNotRenewedCompanies && renewalMetrics.notRenewedCompanies.length > 0 && (
            <Card>
              <CardHeader className="pb-2 pt-3 px-4">
                <CardTitle className="text-xs font-medium flex items-center gap-2">
                  <RotateCcw className="h-4 w-4 text-red-400" />
                  Empresas não renovadas no período ({renewalMetrics.notRenewedCompanies.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="px-4 pb-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {renewalMetrics.notRenewedCompanies.map(company => {
                    const companyProjects = projects.filter(p => getProjectCompanyId(p) === company.id && p.status === "active");
                    const firstProject = companyProjects[0];
                    return (
                      <div 
                        key={company.id} 
                        className={cn(
                          "flex items-center gap-2 p-2 rounded-lg bg-muted/50 hover:bg-muted transition-colors",
                          firstProject && "cursor-pointer"
                        )}
                        onClick={() => {
                          if (firstProject) {
                            navigate(`/onboarding-tasks/${firstProject.id}`);
                          }
                        }}
                      >
                        <div className="h-8 w-8 rounded-full bg-red-400/10 flex items-center justify-center shrink-0">
                          <Building2 className="h-4 w-4 text-red-400" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium truncate">{company.name}</p>
                          <p className="text-[10px] text-muted-foreground truncate">
                            Vence: {company.contract_end_date ? format(new Date(company.contract_end_date), "dd/MM/yyyy") : "-"}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          )}

          {/* List of completed companies in period */}
          {showCompletedCompanies && completedMetrics.companies.length > 0 && (
            <Card>
              <CardHeader className="pb-2 pt-3 px-4">
                <CardTitle className="text-xs font-medium flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-blue-400" />
                  Projetos concluídos no período ({completedMetrics.companies.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="px-4 pb-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {completedMetrics.companies.map(company => {
                    const companyProjects = allProjectsForChurn.filter(p => getProjectCompanyId(p) === company.id && p.status === "completed");
                    const firstProject = companyProjects[0];
                    return (
                      <div 
                        key={company.id} 
                        className={cn(
                          "flex items-center gap-2 p-2 rounded-lg bg-muted/50 hover:bg-muted transition-colors",
                          firstProject && "cursor-pointer"
                        )}
                        onClick={() => {
                          if (firstProject) {
                            navigate(`/onboarding-tasks/${firstProject.id}`);
                          }
                        }}
                      >
                        <div className="h-8 w-8 rounded-full bg-blue-400/10 flex items-center justify-center shrink-0">
                          <Building2 className="h-4 w-4 text-blue-400" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium truncate">{company.name}</p>
                          <p className="text-[10px] text-muted-foreground truncate">
                            Concluído em: {company.status_changed_at ? format(new Date(company.status_changed_at), "dd/MM/yyyy") : "-"}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          )}

          {/* List of overdue companies */}
          {showOverdueCompanies && overdueCompaniesData.length > 0 && (
            <Card>
              <CardHeader className="pb-2 pt-3 px-4">
                <CardTitle className="text-xs font-medium flex items-center gap-2">
                  <DollarSign className="h-4 w-4 text-orange-600" />
                  Empresas inadimplentes ({overdueCompaniesData.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="px-4 pb-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {overdueCompaniesData.map(company => {
                    const companyProjects = projects.filter(p => getProjectCompanyId(p) === company.company_id && p.status === "active");
                    const firstProject = companyProjects[0];
                    const isMasterOrAdmin = staffRole === "master" || staffRole === "admin";
                    return (
                      <div 
                        key={company.company_id} 
                        className={cn(
                          "flex items-center gap-2 p-2 rounded-lg bg-muted/50 hover:bg-muted transition-colors",
                          firstProject && "cursor-pointer"
                        )}
                        onClick={() => {
                          if (firstProject) {
                            navigate(`/onboarding-tasks/${firstProject.id}`);
                          }
                        }}
                      >
                        <div className="h-8 w-8 rounded-full bg-orange-600/10 flex items-center justify-center shrink-0">
                          <DollarSign className="h-4 w-4 text-orange-600" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium truncate">{company.name}</p>
                          <div className="flex items-center gap-2">
                            <p className="text-[10px] text-orange-600 font-medium">
                              {company.maxDaysLate} {company.maxDaysLate === 1 ? "dia" : "dias"} em atraso
                            </p>
                            {isMasterOrAdmin && (
                              <p className="text-[10px] text-muted-foreground">
                                {(company.totalAmountCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          )}
          <div className={cn("grid grid-cols-1 md:grid-cols-2 gap-2 sm:gap-3", !mostrarGraficos && "lg:hidden")}>
            <Card>
              <CardHeader className="pb-1 sm:pb-2 pt-2 sm:pt-3 px-3 sm:px-4"><CardTitle className="text-[10px] sm:text-xs font-medium flex items-center gap-1 sm:gap-1.5"><Clock className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-indigo-500" />{staffRole === "master" ? "LTV & Retenção" : "Retenção"}</CardTitle></CardHeader>
              <CardContent className="px-3 sm:px-4 pb-3 sm:pb-4 flex items-center h-[calc(100%-2.5rem)]">
                <div className={cn("text-center w-full", staffRole === "master" ? "grid grid-cols-3 gap-2 sm:gap-4" : "")}>
                  <div><p className="text-2xl sm:text-3xl font-bold tracking-tight text-indigo-500">{ltvMetrics.averageLifetimeMonths}</p><p className="text-[10px] sm:text-[11px] text-muted-foreground mt-1">Tempo Médio (meses)</p></div>
                  {staffRole === "master" && (
                    <>
                      <div><p className="text-2xl sm:text-3xl font-bold tracking-tight text-blue-500">{ltvMetrics.averageMonthlyTicket > 0 ? formatBRLCompact(ltvMetrics.averageMonthlyTicket) : "—"}</p><p className="text-[10px] sm:text-[11px] text-muted-foreground mt-1">Ticket Médio Mensal</p></div>
                      <div><p className="text-2xl sm:text-3xl font-bold tracking-tight text-emerald-500">{ltvMetrics.ltv > 0 ? formatBRLCompact(ltvMetrics.ltv) : "—"}</p><p className="text-[10px] sm:text-[11px] text-muted-foreground mt-1">LTV Médio</p></div>
                    </>
                  )}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1 sm:pb-2 pt-2 sm:pt-3 px-3 sm:px-4">
                <CardTitle className="text-[10px] sm:text-xs font-medium flex items-center justify-between gap-1 sm:gap-1.5">
                  <span className="flex items-center gap-1 sm:gap-1.5"><Percent className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-red-500" />Churn Mensal</span>
                  {monthlyChurnData.length > 0 && (
                    <span className="flex items-center gap-1.5 font-normal text-muted-foreground">
                      <span className={cn("font-semibold", monthlyChurnData[monthlyChurnData.length - 1].churn > CHURN_TARGET_PERCENT ? "text-red-500" : "text-emerald-500")}>
                        {monthlyChurnData[monthlyChurnData.length - 1].churn}%
                      </span>
                      · meta {CHURN_TARGET_PERCENT}%
                    </span>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent className="px-3 sm:px-4 pb-2 sm:pb-3">
                <div className="h-[90px] sm:h-[120px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={monthlyChurnData} margin={{ top: 8, right: 10, bottom: 0, left: 0 }}>
                      <XAxis dataKey="month" tick={{ fontSize: 9 }} stroke="hsl(var(--muted-foreground))" tickLine={false} axisLine={false} />
                      <YAxis tick={{ fontSize: 9 }} stroke="hsl(var(--muted-foreground))" tickLine={false} axisLine={false} width={26} tickFormatter={(v) => `${v}%`} />
                      <Tooltip
                        formatter={(value: number) => [`${value}%`, "Churn"]}
                        contentStyle={{ borderRadius: 8, border: "1px solid hsl(var(--border))", background: "hsl(var(--card))", fontSize: 11 }}
                        labelStyle={{ color: "hsl(var(--muted-foreground))" }}
                      />
                      <ReferenceLine y={CHURN_TARGET_PERCENT} stroke="#10b981" strokeDasharray="4 4" strokeWidth={1.5} />
                      <Area type="monotone" dataKey="churn" stroke="#ef4444" strokeWidth={2} fill="#ef4444" fillOpacity={0.08} dot={false} activeDot={{ r: 3 }} />
                      {monthlyChurnData.length > 0 && (
                        <ReferenceDot
                          x={monthlyChurnData[monthlyChurnData.length - 1].month}
                          y={monthlyChurnData[monthlyChurnData.length - 1].churn}
                          r={3.5}
                          fill="#ef4444"
                          stroke="hsl(var(--card))"
                          strokeWidth={1.5}
                        />
                      )}
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="agenda" className="mt-2 sm:mt-3">
          <DashboardAgenda
            tasks={allTasks}
            projects={projects}
            companies={companies}
            filteredProjectIds={filteredProjectIds}
            onTaskAdded={() => {
              fetchData();
              onDataRefresh?.();
            }}
            currentStaffUserId={currentStaffUserId}
            selectedConsultantStaffId={selectedConsultantStaffId}
            consultants={consultants}
          />
        </TabsContent>

        <TabsContent value="tarefas" className="mt-2 sm:mt-3 space-y-2 sm:space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 sm:gap-2">
            <Card className="cursor-pointer hover:shadow-md transition-all" onClick={() => abrirTarefas("today", taskMetrics.todayCompletedIds, "Concluídas hoje")}><CardContent className="p-2 sm:p-3 text-center"><p className="text-lg sm:text-xl font-bold text-green-500">{taskMetrics.todayCompleted}</p><p className="text-[9px] sm:text-[10px] text-muted-foreground">Concl. Hoje</p></CardContent></Card>
            <Card className="cursor-pointer hover:shadow-md transition-all" onClick={() => abrirTarefas("status", [], "Tarefas concluídas", "completed")}><CardContent className="p-2 sm:p-3 text-center"><p className="text-lg sm:text-xl font-bold">{taskMetrics.totalCompleted}</p><p className="text-[9px] sm:text-[10px] text-muted-foreground">Total Concl.</p></CardContent></Card>
            <Card className="cursor-pointer hover:shadow-md transition-all" onClick={() => abrirTarefas("status", [], "Tarefas pendentes", "pending")}><CardContent className="p-2 sm:p-3 text-center"><p className="text-lg sm:text-xl font-bold text-amber-500">{taskMetrics.totalPending}</p><p className="text-[9px] sm:text-[10px] text-muted-foreground">Pendentes</p></CardContent></Card>
            <Card className="cursor-pointer hover:shadow-md transition-all" onClick={() => abrirTarefas("status", [], "Tarefas em progresso", "in_progress")}><CardContent className="p-2 sm:p-3 text-center"><p className="text-lg sm:text-xl font-bold text-blue-500">{taskMetrics.totalInProgress}</p><p className="text-[9px] sm:text-[10px] text-muted-foreground">Em Progresso</p></CardContent></Card>
            <Card 
              className={cn(
                "cursor-pointer hover:shadow-md transition-all", 
                showCompaniesWithoutTasks && "ring-2 ring-emerald-500"
              )} 
              onClick={() => setShowCompaniesWithoutTasks(!showCompaniesWithoutTasks)}
            >
              <CardContent className="p-2 sm:p-3 text-center">
                <p className="text-lg sm:text-xl font-bold text-emerald-500">{companiesWithoutPendingTasks.length}</p>
                <p className="text-[9px] sm:text-[10px] text-muted-foreground">Sem Tarefas</p>
              </CardContent>
            </Card>
          </div>

          {/* List of companies without pending tasks */}
          {showCompaniesWithoutTasks && companiesWithoutPendingTasks.length > 0 && (
            <Card>
              <CardHeader className="pb-2 pt-3 px-4">
                <CardTitle className="text-xs font-medium flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                  Empresas sem tarefas pendentes ({companiesWithoutPendingTasks.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="px-4 pb-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {companiesWithoutPendingTasks.map(company => {
                    const companyProjects = projects.filter(p => getProjectCompanyId(p) === company.id && p.status === "active");
                    const firstProject = companyProjects[0];
                    return (
                      <div 
                        key={company.id} 
                        className={cn(
                          "flex items-center gap-2 p-2 rounded-lg bg-muted/50 hover:bg-muted transition-colors",
                          firstProject && "cursor-pointer"
                        )}
                        onClick={() => {
                          if (firstProject) {
                            navigate(`/onboarding-tasks/${firstProject.id}`);
                          }
                        }}
                      >
                        <div className="h-8 w-8 rounded-full bg-emerald-500/10 flex items-center justify-center shrink-0">
                          <Building2 className="h-4 w-4 text-emerald-500" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium truncate">{company.name}</p>
                          <p className="text-[10px] text-muted-foreground truncate">
                            {companyProjects.map(p => p.product_name).join(", ") || "Sem projetos ativos"}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 sm:gap-3">
            <Card>
              <CardHeader className="pb-1 sm:pb-2 pt-2 sm:pt-3 px-3 sm:px-4"><CardTitle className="text-[10px] sm:text-xs font-medium flex items-center gap-1 sm:gap-1.5"><CheckCircle2 className="h-3 w-3 sm:h-3.5 sm:w-3.5 text-green-500" />Concluídas/Dia</CardTitle></CardHeader>
              <CardContent className="px-2 sm:px-4 pb-2 sm:pb-3">
                <div className="h-[70px] sm:h-[100px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={completedByDayData}>
                      <defs><linearGradient id="colorCompleted" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#22c55e" stopOpacity={0.3}/><stop offset="95%" stopColor="#22c55e" stopOpacity={0}/></linearGradient></defs>
                      <XAxis dataKey="date" tick={{ fontSize: 8 }} stroke="hsl(var(--muted-foreground))" tickLine={false} axisLine={false} interval="preserveStartEnd" />
                      <YAxis tick={{ fontSize: 8 }} stroke="hsl(var(--muted-foreground))" tickLine={false} axisLine={false} allowDecimals={false} width={16} />
                      <Area type="monotone" dataKey="concluídas" stroke="#22c55e" strokeWidth={1.5} fillOpacity={1} fill="url(#colorCompleted)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-1 sm:pb-2 pt-2 sm:pt-3 px-3 sm:px-4"><CardTitle className="text-[10px] sm:text-xs font-medium">Distribuição</CardTitle></CardHeader>
              <CardContent className="px-3 sm:px-4 pb-2 sm:pb-3">
                <div className="h-[70px] sm:h-[100px] flex items-center justify-center">
                  {taskStatusData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={taskStatusData} cx="50%" cy="50%" innerRadius={20} outerRadius={35} paddingAngle={2} dataKey="value">
                          {taskStatusData.map((entry, index) => (<Cell key={`cell-${index}`} fill={entry.color} />))}
                        </Pie>
                        <Tooltip contentStyle={{ backgroundColor: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: '8px', fontSize: '10px' }} />
                      </PieChart>
                    </ResponsiveContainer>
                  ) : <p className="text-xs text-muted-foreground">Sem tarefas</p>}
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="metas" className="mt-2 sm:mt-3">
          <div className="grid grid-cols-4 sm:grid-cols-4 lg:grid-cols-7 gap-1.5 sm:gap-2">
            <Card className={cn("cursor-pointer", isCardActive("goals", "100plus") && "ring-2 ring-green-500")} onClick={() => handleCardClick("goals", "100plus")}>
              <CardContent className="p-2 sm:p-3 text-center">
                <p className="text-lg sm:text-xl font-bold text-green-500">{goalsMetrics.meetingGoal}</p>
                <p className="text-[8px] sm:text-[9px] text-green-500/70">{companyMetrics.activeCompanies > 0 ? Math.round((goalsMetrics.meetingGoal / companyMetrics.activeCompanies) * 100) : 0}%</p>
                <p className="text-[9px] sm:text-[10px] text-muted-foreground">≥100%</p>
              </CardContent>
            </Card>
            <Card className={cn("cursor-pointer", isCardActive("goals", "above70") && "ring-2 ring-blue-500")} onClick={() => handleCardClick("goals", "above70")}>
              <CardContent className="p-2 sm:p-3 text-center">
                <p className="text-lg sm:text-xl font-bold text-blue-500">{goalsMetrics.above70}</p>
                <p className="text-[8px] sm:text-[9px] text-blue-500/70">{companyMetrics.activeCompanies > 0 ? Math.round((goalsMetrics.above70 / companyMetrics.activeCompanies) * 100) : 0}%</p>
                <p className="text-[9px] sm:text-[10px] text-muted-foreground">70-99%</p>
              </CardContent>
            </Card>
            <Card className={cn("cursor-pointer", isCardActive("goals", "between50and70") && "ring-2 ring-amber-500")} onClick={() => handleCardClick("goals", "between50and70")}>
              <CardContent className="p-2 sm:p-3 text-center">
                <p className="text-lg sm:text-xl font-bold text-amber-500">{goalsMetrics.between50And70}</p>
                <p className="text-[8px] sm:text-[9px] text-amber-500/70">{companyMetrics.activeCompanies > 0 ? Math.round((goalsMetrics.between50And70 / companyMetrics.activeCompanies) * 100) : 0}%</p>
                <p className="text-[9px] sm:text-[10px] text-muted-foreground">50-69%</p>
              </CardContent>
            </Card>
            <Card className={cn("cursor-pointer", isCardActive("goals", "below50") && "ring-2 ring-red-500")} onClick={() => handleCardClick("goals", "below50")}>
              <CardContent className="p-2 sm:p-3 text-center">
                <p className="text-lg sm:text-xl font-bold text-red-500">{goalsMetrics.below50}</p>
                <p className="text-[8px] sm:text-[9px] text-red-500/70">{companyMetrics.activeCompanies > 0 ? Math.round((goalsMetrics.below50 / companyMetrics.activeCompanies) * 100) : 0}%</p>
                <p className="text-[9px] sm:text-[10px] text-muted-foreground">&lt;50%</p>
              </CardContent>
            </Card>
            <Card className={cn("cursor-pointer", isCardActive("goals", "noEntries") && "ring-2 ring-orange-500")} onClick={() => handleCardClick("goals", "noEntries")}>
              <CardContent className="p-2 sm:p-3 text-center">
                <p className="text-lg sm:text-xl font-bold text-orange-500">{goalsMetrics.noEntriesCount}</p>
                <p className="text-[8px] sm:text-[9px] text-orange-500/70">{companyMetrics.activeCompanies > 0 ? Math.round((goalsMetrics.noEntriesCount / companyMetrics.activeCompanies) * 100) : 0}%</p>
                <p className="text-[9px] sm:text-[10px] text-muted-foreground">S/ Lanç.</p>
              </CardContent>
            </Card>
            <Card className={cn("cursor-pointer", isCardActive("goals", "noGoal") && "ring-2 ring-gray-500")} onClick={() => handleCardClick("goals", "noGoal")}>
              <CardContent className="p-2 sm:p-3 text-center">
                <p className="text-lg sm:text-xl font-bold text-gray-500">{goalsMetrics.noGoalCount}</p>
                <p className="text-[8px] sm:text-[9px] text-gray-500/70">{companyMetrics.activeCompanies > 0 ? Math.round((goalsMetrics.noGoalCount / companyMetrics.activeCompanies) * 100) : 0}%</p>
                <p className="text-[9px] sm:text-[10px] text-muted-foreground">S/ Meta</p>
              </CardContent>
            </Card>
            <Card className={cn("cursor-pointer", isCardActive("goals", "hasEntries") && "ring-2 ring-primary")} onClick={() => handleCardClick("goals", "hasEntries")}>
              <CardContent className="p-2 sm:p-3 text-center">
                <p className="text-lg sm:text-xl font-bold">{goalsMetrics.totalWithEntries}</p>
                <p className="text-[8px] sm:text-[9px] text-primary/70">{companyMetrics.activeCompanies > 0 ? Math.round((goalsMetrics.totalWithEntries / companyMetrics.activeCompanies) * 100) : 0}%</p>
                <p className="text-[9px] sm:text-[10px] text-muted-foreground">C/ Lanç.</p>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="cadastro" className="mt-2 sm:mt-3">
          <CadastroHealthPanel />
        </TabsContent>

        <TabsContent value="parcelas" className="mt-2 sm:mt-3">
          <CompanyInstallmentsPanel />
        </TabsContent>

        <TabsContent value="nps" className="mt-2 sm:mt-3 space-y-3">
          <div className="grid grid-cols-4 sm:grid-cols-4 lg:grid-cols-7 gap-1.5 sm:gap-2">
            <Card><CardContent className="p-2 sm:p-3 text-center"><p className={cn("text-lg sm:text-xl font-bold", npsMetrics.averageNps === null ? "text-muted-foreground" : npsMetrics.averageNps >= 9 ? "text-green-500" : npsMetrics.averageNps >= 7 ? "text-yellow-500" : "text-red-500")}>{npsMetrics.averageNps ?? "—"}</p><p className="text-[9px] sm:text-[10px] text-muted-foreground">Média</p></CardContent></Card>
            <Card><CardContent className="p-2 sm:p-3 text-center"><p className={cn("text-lg sm:text-xl font-bold", npsMetrics.responseRate >= 70 ? "text-green-500" : npsMetrics.responseRate >= 40 ? "text-yellow-500" : "text-orange-500")}>{npsMetrics.responseRate}%</p><p className="text-[9px] sm:text-[10px] text-muted-foreground">Taxa</p></CardContent></Card>
            <Card className={cn("cursor-pointer", isCardActive("nps", "responded") && "ring-2 ring-blue-500")} onClick={() => handleCardClick("nps", "responded")}><CardContent className="p-2 sm:p-3 text-center"><p className="text-lg sm:text-xl font-bold text-blue-500">{npsMetrics.respondedCount}</p><p className="text-[9px] sm:text-[10px] text-muted-foreground">Respond.</p></CardContent></Card>
            <Card className={cn("cursor-pointer hover:shadow-md transition-all", npsDetailType === "not_responded" && "ring-2 ring-gray-500")} onClick={() => handleNpsCardClick("not_responded")}><CardContent className="p-2 sm:p-3 text-center"><p className="text-lg sm:text-xl font-bold text-gray-500">{npsMetrics.notRespondedCount}</p><p className="text-[9px] sm:text-[10px] text-muted-foreground">Não Resp.</p></CardContent></Card>
            <Card className={cn("cursor-pointer hover:shadow-md transition-all", npsDetailType === "promoters" && "ring-2 ring-green-500")} onClick={() => handleNpsCardClick("promoters")}><CardContent className="p-2 sm:p-3 text-center"><p className="text-lg sm:text-xl font-bold text-green-500">{npsMetrics.promoters}</p><p className="text-[9px] sm:text-[10px] text-muted-foreground">Promotores</p></CardContent></Card>
            <Card className={cn("cursor-pointer hover:shadow-md transition-all", npsDetailType === "neutrals" && "ring-2 ring-yellow-500")} onClick={() => handleNpsCardClick("neutrals")}><CardContent className="p-2 sm:p-3 text-center"><p className="text-lg sm:text-xl font-bold text-yellow-500">{npsMetrics.neutrals}</p><p className="text-[9px] sm:text-[10px] text-muted-foreground">Neutros</p></CardContent></Card>
            <Card className={cn("cursor-pointer hover:shadow-md transition-all", npsDetailType === "detractors" && "ring-2 ring-red-500")} onClick={() => handleNpsCardClick("detractors")}><CardContent className="p-2 sm:p-3 text-center"><p className="text-lg sm:text-xl font-bold text-red-500">{npsMetrics.detractors}</p><p className="text-[9px] sm:text-[10px] text-muted-foreground">Detratores</p></CardContent></Card>
          </div>
          
          {npsDetailType === "not_responded" && (() => {
            const notRespondedProjects = npsMetrics.notRespondedProjects || [];
            const totalPages = Math.ceil(notRespondedProjects.length / npsNotRespondedPerPage);
            const paginatedProjects = notRespondedProjects.slice((npsNotRespondedPage - 1) * npsNotRespondedPerPage, npsNotRespondedPage * npsNotRespondedPerPage);
            
            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-medium flex items-center gap-2">
                    <UserX className="h-4 w-4 text-gray-500" />
                    Clientes sem Resposta NPS
                    <span className="text-muted-foreground">({notRespondedProjects.length})</span>
                  </h4>
                  <button onClick={() => setNpsDetailType(null)} className="text-xs text-muted-foreground hover:text-foreground">Fechar</button>
                </div>
                <div className="grid gap-2">
                  {paginatedProjects.map((project) => (
                    <Card key={project.id} className="border-l-4 border-l-gray-400">
                      <CardContent className="p-3">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                              <span className="font-medium text-sm truncate">{getCompanyName(project.id)}</span>
                              <span className="text-[10px] px-1.5 py-0.5 bg-muted rounded">{project.product_name}</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              onClick={() => copyNpsLink(project.id)}
                              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors"
                              title="Copiar link NPS"
                            >
                              <Copy className="h-3.5 w-3.5" />
                              Copiar Link
                            </button>
                            <a
                              href={getNpsLink(project.id)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-1 px-2 py-1.5 text-xs text-muted-foreground hover:text-foreground border rounded-md hover:bg-muted transition-colors"
                              title="Abrir pesquisa NPS"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
                {totalPages > 1 && (
                  <div className="flex items-center justify-center gap-2 pt-2">
                    <button 
                      onClick={() => setNpsNotRespondedPage(p => Math.max(1, p - 1))} 
                      disabled={npsNotRespondedPage === 1}
                      className="px-3 py-1 text-xs rounded border disabled:opacity-50 disabled:cursor-not-allowed hover:bg-muted"
                    >
                      Anterior
                    </button>
                    <span className="text-xs text-muted-foreground">
                      Página {npsNotRespondedPage} de {totalPages}
                    </span>
                    <button 
                      onClick={() => setNpsNotRespondedPage(p => Math.min(totalPages, p + 1))} 
                      disabled={npsNotRespondedPage === totalPages}
                      className="px-3 py-1 text-xs rounded border disabled:opacity-50 disabled:cursor-not-allowed hover:bg-muted"
                    >
                      Próxima
                    </button>
                  </div>
                )}
              </div>
            );
          })()}

          {npsDetailType && npsDetailType !== "not_responded" && (() => {
            const allResponses = getFilteredNpsResponses(npsDetailType);
            const totalPages = Math.ceil(allResponses.length / npsPerPage);
            const paginatedResponses = allResponses.slice((npsDetailPage - 1) * npsPerPage, npsDetailPage * npsPerPage);
            
            const getTitle = () => {
              switch (npsDetailType) {
                case "promoters": return "Promotores (9-10)";
                case "detractors": return "Detratores (0-6)";
                case "neutrals": return "Neutros (7-8)";
                default: return "Todas as Respostas";
              }
            };
            
            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-medium flex items-center gap-2">
                    <Star className={cn("h-4 w-4", npsDetailType === "promoters" ? "text-green-500" : npsDetailType === "detractors" ? "text-red-500" : npsDetailType === "neutrals" ? "text-yellow-500" : "text-primary")} />
                    {getTitle()}
                    <span className="text-muted-foreground">({allResponses.length})</span>
                  </h4>
                  {npsDetailType !== "all" && (
                    <button onClick={() => { setNpsDetailType("all"); setNpsDetailPage(1); }} className="text-xs text-muted-foreground hover:text-foreground">Limpar filtro</button>
                  )}
                </div>
                <div className="grid gap-2">
                  {paginatedResponses.map((response) => (
                    <Card key={response.id} className="border-l-4" style={{ borderLeftColor: response.score >= 9 ? "#22c55e" : response.score <= 6 ? "#ef4444" : "#eab308" }}>
                      <CardContent className="p-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                              <span className="font-medium text-sm truncate">{getCompanyName(response.project_id)}</span>
                              <span className="text-[10px] px-1.5 py-0.5 bg-muted rounded">{getProjectName(response.project_id)}</span>
                            </div>
                            <div className="flex items-center gap-2 mt-0.5">
                              {response.respondent_name && (
                                <span className="text-[10px] text-muted-foreground">{response.respondent_name}</span>
                              )}
                              {response.created_at && (
                                <span className="text-[10px] text-muted-foreground">
                                  {response.respondent_name ? "•" : ""} {new Date(response.created_at).toLocaleDateString("pt-BR")}
                                </span>
                              )}
                            </div>
                            {(response.feedback || response.would_recommend_why || response.what_can_improve) && (
                              <div className="mt-2 space-y-1 text-xs text-foreground/80">
                                {response.would_recommend_why && <p>"{response.would_recommend_why}"</p>}
                                {response.feedback && <p className="text-muted-foreground">{response.feedback}</p>}
                                {response.what_can_improve && <p className="text-muted-foreground italic">Melhoria: {response.what_can_improve}</p>}
                              </div>
                            )}
                          </div>
                          <div className={cn("shrink-0 text-white font-bold text-sm rounded-full w-8 h-8 flex items-center justify-center", response.score >= 9 ? "bg-green-500" : response.score <= 6 ? "bg-red-500" : "bg-yellow-500")}>
                            {response.score}
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
                {totalPages > 1 && (
                  <div className="flex items-center justify-center gap-2 pt-2">
                    <button 
                      onClick={() => setNpsDetailPage(p => Math.max(1, p - 1))} 
                      disabled={npsDetailPage === 1}
                      className="px-3 py-1 text-xs rounded border disabled:opacity-50 disabled:cursor-not-allowed hover:bg-muted"
                    >
                      Anterior
                    </button>
                    <span className="text-xs text-muted-foreground">
                      Página {npsDetailPage} de {totalPages}
                    </span>
                    <button 
                      onClick={() => setNpsDetailPage(p => Math.min(totalPages, p + 1))} 
                      disabled={npsDetailPage === totalPages}
                      className="px-3 py-1 text-xs rounded border disabled:opacity-50 disabled:cursor-not-allowed hover:bg-muted"
                    >
                      Próxima
                    </button>
                  </div>
                )}
              </div>
            );
          })()}
        </TabsContent>

        <TabsContent value="csat" className="mt-2 sm:mt-3 space-y-3">
          {(() => {
            const filteredProjectIds = new Set(projects.map(p => p.id));
            const filteredCsat = csatResponses.filter(r => r.project_id && filteredProjectIds.has(r.project_id));
            const avgScore = filteredCsat.length > 0 ? (filteredCsat.reduce((s, r) => s + r.score, 0) / filteredCsat.length).toFixed(1) : null;
            const satisfied = filteredCsat.filter(r => r.score >= 4).length;
            const neutral = filteredCsat.filter(r => r.score === 3).length;
            const unsatisfied = filteredCsat.filter(r => r.score <= 2).length;
            const satisfactionRate = filteredCsat.length > 0 ? Math.round((satisfied / filteredCsat.length) * 100) : 0;

            const getFilteredCsatResponses = (type: string) => {
              switch (type) {
                case "satisfied": return filteredCsat.filter(r => r.score >= 4);
                case "neutral": return filteredCsat.filter(r => r.score === 3);
                case "unsatisfied": return filteredCsat.filter(r => r.score <= 2);
                default: return filteredCsat;
              }
            };

            const handleCsatCardClick = (type: "all" | "satisfied" | "neutral" | "unsatisfied") => {
              setCsatDetailType(prev => prev === type ? "all" : type);
              setCsatDetailPage(1);
            };

            const displayResponses = csatDetailType ? getFilteredCsatResponses(csatDetailType) : [];
            const totalPages = Math.ceil(displayResponses.length / csatPerPage);
            const paginatedResponses = displayResponses.slice((csatDetailPage - 1) * csatPerPage, csatDetailPage * csatPerPage);

            const getScoreColor = (score: number) => score >= 4 ? "text-emerald-500" : score === 3 ? "text-amber-500" : "text-red-500";
            const getScoreBg = (score: number) => score >= 4 ? "bg-emerald-500" : score === 3 ? "bg-amber-500" : "bg-red-500";
            const getScoreBorder = (score: number) => score >= 4 ? "#10b981" : score === 3 ? "#f59e0b" : "#ef4444";

            const getTitle = () => {
              switch (csatDetailType) {
                case "satisfied": return "Satisfeitos (4-5)";
                case "unsatisfied": return "Insatisfeitos (1-2)";
                case "neutral": return "Neutros (3)";
                default: return "Todas as Respostas";
              }
            };

            return (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 sm:gap-2">
                  <Card><CardContent className="p-2 sm:p-3 text-center"><p className={cn("text-lg sm:text-xl font-bold", avgScore === null ? "text-muted-foreground" : Number(avgScore) >= 4 ? "text-emerald-500" : Number(avgScore) >= 3 ? "text-amber-500" : "text-red-500")}>{avgScore ?? "—"}</p><p className="text-[9px] sm:text-[10px] text-muted-foreground">Média</p></CardContent></Card>
                  <Card><CardContent className="p-2 sm:p-3 text-center"><p className={cn("text-lg sm:text-xl font-bold", satisfactionRate >= 80 ? "text-emerald-500" : satisfactionRate >= 50 ? "text-amber-500" : "text-red-500")}>{satisfactionRate}%</p><p className="text-[9px] sm:text-[10px] text-muted-foreground">Satisfação</p></CardContent></Card>
                  <Card className={cn("cursor-pointer hover:shadow-md transition-all", csatDetailType === "satisfied" && "ring-2 ring-emerald-500")} onClick={() => handleCsatCardClick("satisfied")}><CardContent className="p-2 sm:p-3 text-center"><p className="text-lg sm:text-xl font-bold text-emerald-500">{satisfied}</p><p className="text-[9px] sm:text-[10px] text-muted-foreground">Satisfeitos</p></CardContent></Card>
                  <Card className={cn("cursor-pointer hover:shadow-md transition-all", csatDetailType === "neutral" && "ring-2 ring-amber-500")} onClick={() => handleCsatCardClick("neutral")}><CardContent className="p-2 sm:p-3 text-center"><p className="text-lg sm:text-xl font-bold text-amber-500">{neutral}</p><p className="text-[9px] sm:text-[10px] text-muted-foreground">Neutros</p></CardContent></Card>
                  <Card className={cn("cursor-pointer hover:shadow-md transition-all", csatDetailType === "unsatisfied" && "ring-2 ring-red-500")} onClick={() => handleCsatCardClick("unsatisfied")}><CardContent className="p-2 sm:p-3 text-center"><p className="text-lg sm:text-xl font-bold text-red-500">{unsatisfied}</p><p className="text-[9px] sm:text-[10px] text-muted-foreground">Insatisfeitos</p></CardContent></Card>
                </div>

                {csatDetailType && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-medium flex items-center gap-2">
                        <SmilePlus className={cn("h-4 w-4", csatDetailType === "satisfied" ? "text-emerald-500" : csatDetailType === "unsatisfied" ? "text-red-500" : csatDetailType === "neutral" ? "text-amber-500" : "text-primary")} />
                        {getTitle()}
                        <span className="text-muted-foreground">({displayResponses.length})</span>
                      </h4>
                      {csatDetailType !== "all" && (
                        <button onClick={() => { setCsatDetailType("all"); setCsatDetailPage(1); }} className="text-xs text-muted-foreground hover:text-foreground">Limpar filtro</button>
                      )}
                    </div>
                    <div className="grid gap-2">
                      {paginatedResponses.map((response) => (
                        <Card key={response.id} className="border-l-4" style={{ borderLeftColor: getScoreBorder(response.score) }}>
                          <CardContent className="p-3">
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                                  <span className="font-medium text-sm truncate">{response.project_id ? getCompanyName(response.project_id) : "—"}</span>
                                </div>
                                <div className="flex items-center gap-2 mt-0.5">
                                  {response.respondent_name && (
                                    <span className="text-[10px] text-muted-foreground">{response.respondent_name}</span>
                                  )}
                                  {response.responded_at && (
                                    <span className="text-[10px] text-muted-foreground">
                                      {response.respondent_name ? "•" : ""} {new Date(response.responded_at).toLocaleDateString("pt-BR")}
                                    </span>
                                  )}
                                </div>
                                {response.feedback && (
                                  <p className="mt-2 text-xs text-foreground/80">"{response.feedback}"</p>
                                )}
                              </div>
                              <div className={cn("shrink-0 text-white font-bold text-sm rounded-full w-8 h-8 flex items-center justify-center", getScoreBg(response.score))}>
                                {response.score}
                              </div>
                            </div>
                          </CardContent>
                        </Card>
                      ))}
                      {displayResponses.length === 0 && (
                        <p className="text-center text-sm text-muted-foreground py-8">Nenhuma resposta CSAT encontrada</p>
                      )}
                    </div>
                    {totalPages > 1 && (
                      <div className="flex items-center justify-center gap-2 pt-2">
                        <button 
                          onClick={() => setCsatDetailPage(p => Math.max(1, p - 1))} 
                          disabled={csatDetailPage === 1}
                          className="px-3 py-1 text-xs rounded border disabled:opacity-50 disabled:cursor-not-allowed hover:bg-muted"
                        >
                          Anterior
                        </button>
                        <span className="text-xs text-muted-foreground">
                          Página {csatDetailPage} de {totalPages}
                        </span>
                        <button 
                          onClick={() => setCsatDetailPage(p => Math.min(totalPages, p + 1))} 
                          disabled={csatDetailPage === totalPages}
                          className="px-3 py-1 text-xs rounded border disabled:opacity-50 disabled:cursor-not-allowed hover:bg-muted"
                        >
                          Próxima
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </>
            );
          })()}
        </TabsContent>
      </Tabs>
    </div>
  );
};

// Os cartões do topo abrem a lista no painel flutuante do padrão do CRM (Fabrício, 31/12/2026:
// "quero que os cartões abram o painel flutuante com a lista"). Esc volta um nível.
const DashboardMetrics = (props: DashboardMetricsProps) => (
  <DetalheProvider raiz="Painel">
    <style>{COCKPIT_CSS}</style>
    <DashboardMetricsInterno {...props} />
  </DetalheProvider>
);

export default DashboardMetrics;
