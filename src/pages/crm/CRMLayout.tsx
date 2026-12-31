import { useEffect, useRef, useState, createContext, useContext } from "react";
import { Outlet, useNavigate, useLocation, Link } from "react-router-dom";
import { OfficialDispatchProgress } from "@/components/crm/OfficialDispatchProgress";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { StaffSettingsSheet } from "@/components/onboarding-tasks/StaffSettingsSheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  ChevronLeft,
  Settings,
  User,
  LogOut,
  HelpCircle,
  Menu,
  LayoutDashboard,
  Kanban,
  Users,
  ListTodo,
  MessageSquare,
  FileText,
  CalendarDays,
  TrendingUp,
  Repeat2,
  Workflow,
  Zap,
  Bot,
  ClipboardList,
  Building2,
  BarChart3,
  Phone,
  ChevronDown,
  Contact,
  Mail as MailIcon,
  Download,
  BookOpen, ShieldCheck, Radar } from "lucide-react";
import { logoUnvNexus as logoUnv } from "@/lib/logoDoMomento";
import { CRMOriginsSidebar } from "@/components/crm/CRMOriginsSidebar";
import { CRMNotificationsBell } from "@/components/crm/CRMNotificationsBell";
import { CRMInboundMessageNotifier } from "@/components/crm/CRMInboundMessageNotifier";
import { useThemeCustomization } from "@/contexts/ThemeCustomizationContext";
import { CallDockProvider } from "@/components/crm/call/CallDockProvider";
import { useIsMobile } from "@/hooks/use-mobile";
import { CRMSupportWidget } from "@/components/crm/support/CRMSupportWidget";
import { lerMostrarGrupos } from "@/lib/inboxGrupos";

const CRM_ROLES = ["master", "admin", "head_comercial", "closer", "sdr", "social_setter", "bdr"];

export interface CRMContextType {
  staffRole: string | null;
  staffName: string | null;
  staffId: string | null;
  tenantId: string | null;
  isAdmin: boolean;
  canSettings: boolean;
  isMaster: boolean;
  selectedOrigin: string | null;
  setSelectedOrigin: (id: string | null) => void;
  selectedPipeline: string | null;
  setSelectedPipeline: (id: string | null) => void;
}

export const CRMContext = createContext<CRMContextType | null>(null);

export const useCRMContext = () => {
  const context = useContext(CRMContext);
  if (!context) throw new Error("useCRMContext must be used within CRMLayout");
  return context;
};

const baseNavTabs = [
  { title: "Dashboard", href: "/crm/reports", icon: LayoutDashboard },
  { title: "Negócios", href: "/crm/pipeline", icon: Kanban },
  { title: "Contatos", href: "/crm/leads", icon: Users },
  { title: "Prospecção B2B", href: "/crm/prospeccao", icon: Radar },
  { title: "Atividades", href: "/crm/activities", icon: ListTodo },
  { title: "Discador", href: "/crm/dialer", icon: Phone },
  { title: "Atendimento", href: "/crm/inbox", icon: MessageSquare, badge: true },
  { title: "Transcrições", href: "/crm/transcriptions", icon: FileText },
  { title: "Contratos", href: "/contratos", icon: ClipboardList },
  { title: "Reuniões", href: "/crm/meetings", icon: CalendarDays },
  { title: "Forecast", href: "/crm/forecast", icon: TrendingUp },
  { title: "Cadências", href: "/crm/cadences", icon: Repeat2 },
  { title: "Fluxos", href: "/crm/fluxos", icon: Workflow },
  { title: "Disparador E-mail", href: "/crm/email-blast", icon: MailIcon },
  { title: "Disparos API", href: "/crm/disparos", icon: ShieldCheck },
  { title: "Agentes IA", href: "/crm/automacoes", icon: Bot },
  { title: "Aplicações", href: "/crm/applications", icon: BarChart3 },
  { title: "Conexão WhatsApp", href: "/crm/conexao-whatsapp", icon: MessageSquare },
  { title: "Nota Fiscal", href: "/onboarding-tasks/nota-fiscal", icon: FileText },
  { title: "Escritório", href: "/crm/office", icon: Building2 },
  { title: "UNV Office", href: "/onboarding-tasks/unv-office", icon: Building2 },
];

const getNavTabs = (role: string | null, isUnvStaff: boolean) => {
  const tabs = [...baseNavTabs];
  // Manual de Processos: só staff UNV (tenant nulo) — cliente white-label
  // do CRM nunca vê link do manual interno.
  if (isUnvStaff) {
    const at = tabs.findIndex((t) => t.href === "/crm/transcriptions");
    const processos = { title: "Processos", href: "/processos", icon: BookOpen };
    if (at >= 0) tabs.splice(at, 0, processos);
    else tabs.push(processos);
  }
  if (role === "master" || role === "head_comercial") {
    tabs.push({ title: "Head Comercial", href: "/crm/head", icon: BarChart3 });
  }
  if (role === "master" || role === "admin" || role === "head_comercial") {
    tabs.push({ title: "Resumo Calls", href: "/crm/call-summary", icon: Phone });
    tabs.push({ title: "UNV Profile", href: "/unv-profile", icon: Contact });
  }
  return tabs;
};

// Tabs principais visíveis na navbar (sem overflow)
const MAIN_TAB_HREFS = [
  "/crm/reports",
  "/crm/pipeline",
  "/crm/leads",
  "/crm/activities",
  "/crm/dialer",
  "/crm/inbox",
];

// Menu "Mais" agrupado (Fabrício, 16/12/2026: "esse menu mais tem muita coisa, eu queria ou otimizar ou
// agrupar alguns botões"). Eram 25 itens numa lista só, com rolagem. Agora são grupos lado a lado.
// Item novo que não estiver em nenhum grupo cai em "Outros", pra nunca sumir do menu.
const COPILOT_INSTALAR = "https://unv-closer-install.pages.dev/";
const COPILOT_GESTOR = "https://unv-closer-gestor.pages.dev/";
const MAIS_GRUPOS: { titulo: string; hrefs: string[] }[] = [
  { titulo: "Vendas", hrefs: ["/crm/prospeccao", "/crm/meetings", "/crm/forecast", "/contratos", "/onboarding-tasks/nota-fiscal", "/crm/applications", "/crm/mini-eventos"] },
  { titulo: "Automação e disparos", hrefs: ["/crm/cadences", "/crm/fluxos", "/crm/automacoes", "/crm/email-blast", "/crm/disparos", "/crm/conexao-whatsapp"] },
  { titulo: "Gestão e análise", hrefs: ["/crm/head", "/crm/call-summary", "/crm/transcriptions", COPILOT_GESTOR] },
  { titulo: "Equipe", hrefs: ["/processos", "/crm/office", "/onboarding-tasks/unv-office", "/unv-profile", COPILOT_INSTALAR] },
  { titulo: "Sistema", hrefs: ["/crm/settings", "/crm/api", "/crm/trafego-pago/api"] },
];
type MaisItem = { title: string; href: string; icon: any; externo?: boolean };

export const CRMLayout = () => {
  // (fica no topo: tem return antecipado mais abaixo e hook não pode vir depois dele)
  // A aba Conversas do lead avisa quando tem a barra de envio na tela: o botão
  // flutuante de Ajuda ficava em cima do botão de enviar (13/10/2026).
  const [chatComposerOnScreen, setChatComposerOnScreen] = useState(false);
  // Pontinho do menu Atendimento (Fabrício, 20/10/2026): só acende com conversa não lida.
  // RPC crm_inbox_nao_lidas; atualiza a cada 60 s e quando uma conversa muda (realtime).
  const [inboxNaoLidas, setInboxNaoLidas] = useState(0);

  // CRM inteiro no esquema de cores do dashboard (Fabrício, 31/12/2026): enquanto o CRM está
  // montado, o <html> fica com "crm-cockpit" (paleta no index.css) e "dark" (liga as variantes
  // escuras do Tailwind, inclusive em janelas e menus que abrem em portal). O tema do sistema
  // reaplica a própria classe quando carrega, por isso o observador. Ao sair do CRM, volta ao tema
  // que a pessoa escolheu para o resto do Nexus.
  const { currentPreset } = useThemeCustomization();
  const temaEscuroRef = useRef(currentPreset.isDark);
  temaEscuroRef.current = currentPreset.isDark;
  useEffect(() => {
    const raiz = document.documentElement;
    const garantir = () => {
      if (!raiz.classList.contains("crm-cockpit")) raiz.classList.add("crm-cockpit");
      if (!raiz.classList.contains("dark")) raiz.classList.add("dark");
    };
    garantir();
    const obs = new MutationObserver(garantir);
    obs.observe(raiz, { attributes: true, attributeFilter: ["class"] });
    return () => {
      obs.disconnect();
      raiz.classList.remove("crm-cockpit");
      raiz.classList.toggle("dark", temaEscuroRef.current);
    };
  }, []);
  useEffect(() => {
    let vivo = true;
    // Mesmo filtro de número/canal que o Atendimento deixou salvo (20/10/2026): o pontinho
    // mostra o que a lista mostra, não contagem global. Grupos desligados não acendem (02/12/2026).
    const filtroSalvo = () => { try { return localStorage.getItem("crm_inbox_instance_filter") || "all"; } catch { return "all"; } };
    const ler = async () => {
      const { data } = await (supabase as any).rpc("crm_inbox_nao_lidas", { p_filtro: filtroSalvo(), p_grupos: lerMostrarGrupos() });
      if (vivo) setInboxNaoLidas(Number(data || 0));
    };
    ler();
    const timer = setInterval(ler, 60000);
    window.addEventListener("crm-inbox-filter", ler);
    window.addEventListener("storage", ler);
    // Freio (16/11/2026): num disparo são centenas de mudanças por minuto e cada uma chamava a contagem
    // no banco. Agora recalcula no máximo uma vez a cada 4 s.
    let espera: ReturnType<typeof setTimeout> | null = null;
    const lerComFreio = () => { if (!espera) espera = setTimeout(() => { espera = null; ler(); }, 4000); };
    const canal = supabase.channel("crm-inbox-nao-lidas")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "crm_whatsapp_conversations" }, lerComFreio)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "instagram_conversations" }, lerComFreio)
      .subscribe();
    return () => { vivo = false; clearInterval(timer); if (espera) clearTimeout(espera); window.removeEventListener("crm-inbox-filter", ler); window.removeEventListener("storage", ler); supabase.removeChannel(canal); };
  }, []);
  useEffect(() => {
    const onComposer = (e: Event) => setChatComposerOnScreen(!!(e as CustomEvent).detail);
    window.addEventListener("crm-chat-composer", onComposer);
    return () => window.removeEventListener("crm-chat-composer", onComposer);
  }, []);
  const [isLoading, setIsLoading] = useState(true);
  const [hasAccess, setHasAccess] = useState(false);
  const [staffRole, setStaffRole] = useState<string | null>(null);
  const [staffName, setStaffName] = useState<string | null>(null);
  const [staffId, setStaffId] = useState<string | null>(null);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [dialerOnly, setDialerOnly] = useState(false);
  const [staffAvatarUrl, setStaffAvatarUrl] = useState<string | null>(null);
  // "Conta" no menu do usuário: foto e senha (mesma folha "Meu Perfil" do Nexus)
  const [accountOpen, setAccountOpen] = useState(false);
  // Widget de ajuda e suporte (botão flutuante + item "Ajuda e suporte" do menu)
  const [supportOpen, setSupportOpen] = useState(false);
  const [selectedOrigin, setSelectedOrigin] = useState<string | null>(null);
  const [selectedPipeline, setSelectedPipeline] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const isMobile = useIsMobile();

  useEffect(() => {
    const checkAccess = async () => {
      try {
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        
        if (authError || !user) {
          navigate("/onboarding-tasks/login");
          return;
        }

        const { data: staff, error: staffError } = await supabase
          .from("onboarding_staff")
          .select("id, role, name, avatar_url, tenant_id, dialer_only")
          .eq("user_id", user.id)
          .eq("is_active", true)
          .maybeSingle();

        // Tenant do usuário (cliente do discador). NULL = staff UNV/owner.
        setTenantId(staff?.tenant_id ?? null);
        setDialerOnly(!!(staff as any)?.dialer_only);

        if (!staff) {
          navigate("/onboarding-tasks");
          return;
        }

        // Only master has automatic access - admins need explicit permission
        if (staff.role === "master") {
          setHasAccess(true);
          setStaffRole(staff.role);
          setStaffName(staff.name);
          setStaffId(staff.id);
          setStaffAvatarUrl(staff.avatar_url);
          setIsLoading(false);
          return;
        }

        if (!CRM_ROLES.includes(staff.role)) {
          navigate("/onboarding-tasks");
          return;
        }

        const { data: permission } = await supabase
          .from("staff_menu_permissions")
          .select("id")
          .eq("staff_id", staff.id)
          .eq("menu_key", "crm")
          .maybeSingle();

        if (!permission) {
          navigate("/onboarding-tasks");
          return;
        }

        setHasAccess(true);
        setStaffRole(staff.role);
        setStaffName(staff.name);
        setStaffId(staff.id);
        setStaffAvatarUrl(staff.avatar_url);
      } catch (error) {
        console.error("[CRM] Error checking access:", error);
        navigate("/onboarding-tasks/login");
      } finally {
        setIsLoading(false);
      }
    };

    checkAccess();
  }, [navigate]);

  // Cliente "só discador": trava em /crm/dialer.
  useEffect(() => {
    if (dialerOnly && hasAccess && !location.pathname.startsWith("/crm/dialer")) {
      navigate("/crm/dialer", { replace: true });
    }
  }, [dialerOnly, hasAccess, location.pathname, navigate]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
      </div>
    );
  }

  if (!hasAccess) return null;

  const isAdmin = staffRole === "master" || staffRole === "admin" || staffRole === "head_comercial";
  // Configurações do CRM: master/admin e head comercial (gerencia funis,
  // metas, automações e distribuição do próprio time).
  const canSettings = staffRole === "master" || staffRole === "admin" || staffRole === "head_comercial";
  const isMaster = staffRole === "master";
  const initials = staffName?.split(" ").map(n => n[0]).join("").slice(0, 2).toUpperCase() || "U";
  // Cliente "só discador": vê apenas a aba Discador.
  const navTabs = dialerOnly
    ? [{ title: "Discador", href: "/crm/dialer", icon: Phone }]
    : getNavTabs(staffRole, tenantId === null);

  const isTabActive = (href: string) => {
    if (href === "/crm/reports") {
      return location.pathname === "/crm" || location.pathname.startsWith("/crm/reports");
    }
    return location.pathname.startsWith(href);
  };

  const isInboxRoute = location.pathname.includes("/crm/inbox");
  const isPipelineRoute = location.pathname.includes("/crm/pipeline");
  // Dashboard (índice do CRM e /crm/reports): a página rola por dentro, então o menu lateral do
  // painel fica parado na tela (Fabrício, 31/12/2026).
  const isDashboardRoute = /\/crm\/?$/.test(location.pathname) || location.pathname.includes("/crm/reports");
  const lockViewportHeight = isInboxRoute || isPipelineRoute || isDashboardRoute;

  const mainTabs = navTabs.filter((t) => MAIN_TAB_HREFS.includes(t.href));
  const moreTabs = navTabs.filter((t) => !MAIN_TAB_HREFS.includes(t.href));
  const maisItens: MaisItem[] = dialerOnly ? [] : [
    ...moreTabs,
    { title: "Baixar Copilot", href: COPILOT_INSTALAR, icon: Download, externo: true },
    ...(canSettings ? [
      { title: "Painel do Gestor (Copilot)", href: COPILOT_GESTOR, icon: BarChart3, externo: true },
      { title: "Configurações", href: "/crm/settings", icon: Settings },
    ] : []),
    ...(isMaster ? [
      { title: "Mini-eventos", href: "/crm/mini-eventos", icon: Zap },
      { title: "API", href: "/crm/api", icon: FileText },
      { title: "API · Tráfego Pago", href: "/crm/trafego-pago/api", icon: FileText },
    ] : []),
  ];
  const maisGrupos = [
    ...MAIS_GRUPOS.map((g) => ({
      titulo: g.titulo,
      itens: g.hrefs.map((h) => maisItens.find((i) => i.href === h)).filter(Boolean) as MaisItem[],
    })),
    { titulo: "Outros", itens: maisItens.filter((i) => !MAIS_GRUPOS.some((g) => g.hrefs.includes(i.href))) },
  ].filter((g) => g.itens.length > 0);
  // Os internos casam por prefixo de rota: vale o item mais específico (href mais longo) que bate.
  const maisAtivo = maisItens
    .filter((i) => !i.externo && isTabActive(i.href))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href || null;
  const isMoreActive = !!maisAtivo;

  return (
    <CRMContext.Provider value={{
      staffRole,
      staffName,
      staffId,
      tenantId,
      isAdmin,
      canSettings,
      isMaster,
      selectedOrigin,
      setSelectedOrigin,
      selectedPipeline,
      setSelectedPipeline,
    }}>
      <div
        className={cn(
          "crm-app bg-background flex flex-col",
          lockViewportHeight ? "h-dvh overflow-hidden" : "min-h-screen",
        )}
      >
        {/* Top Header */}
        <header className="mobile-safe-header sticky top-0 z-50 border-b border-border/60 bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
          <div className="flex items-center h-14 px-3 sm:px-5 gap-3">

            {/* Mobile Menu Toggle */}
            {isMobile && (
              <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
                <SheetTrigger asChild>
                  <Button variant="ghost" size="icon" className="shrink-0 h-8 w-8">
                    <Menu className="h-4 w-4" />
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="w-[280px] p-0 overflow-y-auto">
                  <SheetHeader className="p-4 border-b border-border">
                    <SheetTitle className="flex items-center gap-2">
                      <img src={logoUnv} alt="UNV Nexus" className="h-6" />
                    </SheetTitle>
                  </SheetHeader>
                  <nav className="flex flex-col p-2 gap-0.5">
                    {mainTabs.map((tab) => {
                      const Icon = tab.icon;
                      return (
                        <Link
                          key={tab.href}
                          to={tab.href}
                          onClick={() => setMobileMenuOpen(false)}
                          className={cn(
                            "px-3 py-2.5 text-sm font-medium rounded-lg transition-all flex items-center gap-3",
                            isTabActive(tab.href)
                              ? "text-primary bg-primary/10"
                              : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
                          )}
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          {tab.title}
                          {tab.badge && inboxNaoLidas > 0 && (
                            <span className="ml-auto w-2 h-2 bg-emerald-500 rounded-full" title={`${inboxNaoLidas} não lida(s)`} />
                          )}
                        </Link>
                      );
                    })}
                    {maisGrupos.map((g) => (
                      <div key={g.titulo} className="mt-3">
                        <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/70">{g.titulo}</p>
                        {g.itens.map((item) => {
                          const Icon = item.icon;
                          const classe = cn(
                            "px-3 py-2.5 text-sm font-medium rounded-lg transition-all flex items-center gap-3",
                            maisAtivo === item.href
                              ? "text-primary bg-primary/10"
                              : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
                          );
                          return item.externo ? (
                            <a key={item.href} href={item.href} target="_blank" rel="noopener noreferrer" onClick={() => setMobileMenuOpen(false)} className={classe}>
                              <Icon className="h-4 w-4 shrink-0" />
                              {item.title}
                            </a>
                          ) : (
                            <Link key={item.href} to={item.href} onClick={() => setMobileMenuOpen(false)} className={classe}>
                              <Icon className="h-4 w-4 shrink-0" />
                              {item.title}
                            </Link>
                          );
                        })}
                      </div>
                    ))}
                    {dialerOnly && canSettings && (
                      <Link
                        to="/crm/settings"
                        onClick={() => setMobileMenuOpen(false)}
                        className="px-3 py-2.5 text-sm font-medium rounded-lg transition-all text-muted-foreground hover:text-foreground hover:bg-muted/60 flex items-center gap-3"
                      >
                        <Settings className="h-4 w-4" />
                        Configurações
                      </Link>
                    )}
                  </nav>
                </SheetContent>
              </Sheet>
            )}

            {/* Logo */}
            <Link to="/crm" className="flex items-center gap-2 shrink-0 mr-1">
              <img src={logoUnv} alt="UNV Nexus" className="h-6 sm:h-7" />
            </Link>

            {/* Divider */}
            <div className="hidden md:block h-5 w-px bg-border/70 shrink-0" />

            {/* Navigation Tabs - Desktop */}
            <nav className="hidden md:flex items-stretch h-14 gap-0.5 flex-1">
              {mainTabs.map((tab) => {
                const Icon = tab.icon;
                const active = isTabActive(tab.href);
                return (
                  <Link
                    key={tab.href}
                    to={tab.href}
                    className={cn(
                      "relative flex items-center gap-1.5 px-3.5 text-sm font-medium transition-all",
                      "border-b-2 -mb-px",
                      active
                        ? "text-primary border-primary"
                        : "text-muted-foreground border-transparent hover:text-foreground hover:border-border"
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    {tab.title}
                    {tab.badge && inboxNaoLidas > 0 && (
                      <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full" title={`${inboxNaoLidas} não lida(s)`} />
                    )}
                  </Link>
                );
              })}

              {/* Mais dropdown — escondido para cliente "só discador" */}
              {!dialerOnly && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    className={cn(
                      "relative flex items-center gap-1.5 px-3.5 text-sm font-medium transition-all outline-none",
                      "border-b-2 -mb-px",
                      isMoreActive
                        ? "text-primary border-primary"
                        : "text-muted-foreground border-transparent hover:text-foreground hover:border-border"
                    )}
                  >
                    Mais
                    <ChevronDown className="h-3 w-3" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-[680px] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-6rem)] overflow-y-auto p-3">
                  <div className="columns-2 lg:columns-3 gap-3">
                    {maisGrupos.map((g) => (
                      <div key={g.titulo} className="break-inside-avoid mb-3">
                        <DropdownMenuLabel className="px-2 pt-0 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                          {g.titulo}
                        </DropdownMenuLabel>
                        {g.itens.map((item) => {
                          const Icon = item.icon;
                          const ativo = maisAtivo === item.href;
                          return (
                            <DropdownMenuItem key={item.href} asChild>
                              {item.externo ? (
                                <a href={item.href} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2">
                                  <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                                  <span className="truncate">{item.title}</span>
                                </a>
                              ) : (
                                <Link to={item.href} className={cn("flex items-center gap-2", ativo && "text-primary font-medium")}>
                                  <Icon className={cn("h-4 w-4 shrink-0", ativo ? "text-primary" : "text-muted-foreground")} />
                                  <span className="truncate">{item.title}</span>
                                </Link>
                              )}
                            </DropdownMenuItem>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </DropdownMenuContent>
              </DropdownMenu>
              )}
            </nav>

            {/* Right Actions */}
            <div className="flex items-center gap-1.5 ml-auto">
              {/* E-mail de cada usuário dentro do Nexus (06/11/2026) */}
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => navigate("/email")} title="Meus e-mails">
                <MailIcon className="h-4 w-4" />
              </Button>
              <CRMNotificationsBell staffId={staffId} />
              {!dialerOnly && <CRMInboundMessageNotifier staffId={staffId} isAdmin={isAdmin} isMaster={isMaster} />}

              {/* Profile Dropdown */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    className="flex items-center gap-2 h-8 px-2 rounded-lg hover:bg-muted/60"
                  >
                    <Avatar className="h-6 w-6">
                      {staffAvatarUrl && <AvatarImage src={staffAvatarUrl} alt={staffName || ""} />}
                      <AvatarFallback className="bg-primary/10 text-primary text-[10px] font-semibold">
                        {initials}
                      </AvatarFallback>
                    </Avatar>
                    <span className="hidden sm:block text-sm font-medium max-w-[120px] truncate">
                      {staffName?.split(" ")[0]}
                    </span>
                    <ChevronDown className="h-3 w-3 text-muted-foreground hidden sm:block" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <div className="px-3 py-2 border-b border-border mb-1">
                    <p className="font-semibold text-sm">{staffName}</p>
                    <p className="text-xs text-muted-foreground capitalize mt-0.5">{staffRole?.replace("_", " ")}</p>
                  </div>
                  <DropdownMenuItem className="flex items-center gap-2" onSelect={() => setAccountOpen(true)}>
                    <User className="h-4 w-4" />
                    Conta
                  </DropdownMenuItem>
                  {canSettings && (
                    <DropdownMenuItem asChild>
                      <Link to="/crm/settings" className="flex items-center gap-2">
                        <Settings className="h-4 w-4" />
                        Configurações
                      </Link>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem className="flex items-center gap-2" onSelect={() => setSupportOpen(true)}>
                    <HelpCircle className="h-4 w-4" />
                    Ajuda e suporte
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link to="/onboarding-tasks" className="flex items-center gap-2">
                      <ChevronLeft className="h-4 w-4" />
                      Voltar ao Nexus
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="flex items-center gap-2 text-destructive focus:text-destructive"
                    onClick={() => {
                      supabase.auth.signOut();
                      navigate("/onboarding-tasks/login");
                    }}
                  >
                    <LogOut className="h-4 w-4" />
                    Sair
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </header>

      {/* Main Content with Sidebar */}
        <div className={cn(
          "flex flex-1 min-h-0",
          lockViewportHeight ? "overflow-hidden" : ""
        )}>
          {/* Origins Sidebar - Hidden on Mobile, use Sheet instead */}
          {!isMobile && (location.pathname.includes("/crm/pipeline") || 
            location.pathname.includes("/crm/leads")) && (
            <div className={cn(
              "shrink-0 self-start",
              lockViewportHeight
                ? "h-full"
                : "sticky top-14 h-[calc(100dvh-3.5rem)]"
            )}>
              <CRMOriginsSidebar
                collapsed={sidebarCollapsed}
                onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)}
              />
            </div>
          )}

          {/* Mobile Sidebar Sheet */}
          {isMobile && (location.pathname.includes("/crm/pipeline") || 
            location.pathname.includes("/crm/leads")) && (
            <Sheet open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
              <SheetTrigger asChild>
                <Button 
                  variant="outline" 
                  size="sm" 
                  className="fixed bottom-4 left-4 z-40 shadow-lg"
                >
                  Origens
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-[280px] p-0">
                <CRMOriginsSidebar
                  collapsed={false}
                  onToggleCollapse={() => setMobileSidebarOpen(false)}
                />
              </SheetContent>
            </Sheet>
          )}

          {/* Main Content - use overflow-hidden for inbox page to contain scroll internally */}
          <main className={cn(
            "flex-1 min-h-0",
             lockViewportHeight ? "overflow-hidden" : "overflow-auto"
          )}>
            <CallDockProvider staffId={staffId} tenantId={tenantId}>
              <Outlet context={{ staffRole, isAdmin, canSettings, staffId }} />
              <OfficialDispatchProgress />
            </CallDockProvider>
          </main>
        </div>
      </div>
      {/* Ajuda e suporte: em Atendimento o canto inferior direito é do botão de enviar,
          então lá o painel abre só pelo menu do usuário */}
      <CRMSupportWidget
        open={supportOpen}
        onOpenChange={setSupportOpen}
        staffId={staffId}
        isUnvStaff={tenantId === null}
        isMaster={isMaster}
        isAdmin={staffRole === "master" || staffRole === "admin"}
        canSettings={canSettings}
        isSupportTeam={tenantId === null && (staffRole === "master" || staffRole === "admin")}
        hideLauncher={isInboxRoute || chatComposerOnScreen}
      />
      <StaffSettingsSheet
        open={accountOpen}
        onOpenChange={async (v) => {
          setAccountOpen(v);
          // ao fechar, recarrega a foto do cabeçalho (pode ter mudado)
          if (!v && staffId) {
            const { data } = await supabase.from("onboarding_staff").select("avatar_url").eq("id", staffId).maybeSingle();
            setStaffAvatarUrl(data?.avatar_url ?? null);
          }
        }}
      />
    </CRMContext.Provider>
  );
};
