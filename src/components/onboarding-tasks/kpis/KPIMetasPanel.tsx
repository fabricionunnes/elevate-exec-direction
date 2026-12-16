import { useState, useEffect } from "react";
import { IntegrationDialog } from "./IntegrationDialog";
import { supabase } from "@/integrations/supabase/client";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Settings, Users, BarChart3, Link, Sparkles, Building2, Trophy, Gamepad2, ChevronDown, Megaphone, UsersRound, Layers, ExternalLink, Copy } from "lucide-react";
import { getPublicBaseUrl } from "@/lib/publicDomain";
import { Badge } from "@/components/ui/badge";
import { KPIConfigurationTab } from "./KPIConfigurationTab";
import { SalespeopleTab } from "./SalespeopleTab";
import { KPIDashboardTab } from "./KPIDashboardTab";
import { KPIAnalysisTab } from "./KPIAnalysisTab";
import { UnitsTab } from "./UnitsTab";
import { TeamsTab } from "./TeamsTab";
import { SectorsTab } from "./SectorsTab";
import { EndomarketingPanel } from "../endomarketing/EndomarketingPanel";
import { ClientSalesLinksPanel } from "./ClientSalesLinksPanel";
import { KPIsV2 } from "./KPIsV2";
import { GamificationPanel } from "../gamification/GamificationPanel";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

interface KPIMetasPanelProps {
  companyId: string;
  isAdmin: boolean;
  projectId?: string;
  isStaff?: boolean;
  defaultTab?: string;
  salespersonId?: string | null;
  canSeeDashboard?: boolean;
  canSeeEndomarketing?: boolean;
  canSeeSalesLinks?: boolean;
  canSeeConfig?: boolean;
  isClientView?: boolean;
  /** usuário logado é VENDEDOR: só vê os próprios números (esconde NSM,
   * comparativo e ranking geral; trava o filtro no próprio vendedor) */
  isSalespersonView?: boolean;
}

export const KPIMetasPanel = ({
  companyId,
  isAdmin,
  projectId,
  isStaff = false,
  defaultTab,
  salespersonId,
  canSeeDashboard = true,
  canSeeEndomarketing = true,
  canSeeSalesLinks = false,
  canSeeConfig = false,
  isClientView = false,
  isSalespersonView = false,
}: KPIMetasPanelProps) => {
  const canAccessAllTabs = isStaff || isAdmin;
  
  // Determine initial tab based on permissions
  const getDefaultTab = () => {
    if (defaultTab) return defaultTab;
    if (canSeeDashboard) return "dashboard";
    if (canSeeEndomarketing) return "gamification";
    return "dashboard"; // fallback
  };
  
  const [activeTab, setActiveTab] = useState(getDefaultTab());
  const [companyName, setCompanyName] = useState("");
  const [salespersonAccessCode, setSalespersonAccessCode] = useState<string | null>(null);
  const [showSalesLinks, setShowSalesLinks] = useState(false);

  // Metas & KPIs 2.0 (16/12/2026): a equipe UNV já abre na versão nova; o login do cliente continua
  // na clássica e troca pelo botão. O vendedor fica sempre na clássica, que trava nos números dele.
  // A escolha fica guardada no navegador.
  const podeV2 = canSeeDashboard && !isSalespersonView && !salespersonId;
  const [versao, setVersao] = useState<"v2" | "classico">(() => {
    try {
      const v = localStorage.getItem("kpis_versao");
      if (v === "v2" || v === "classico") return v;
    } catch { /* navegador sem armazenamento */ }
    return canAccessAllTabs ? "v2" : "classico";
  });
  const trocarVersao = (v: "v2" | "classico") => {
    setVersao(v);
    try { localStorage.setItem("kpis_versao", v); } catch { /* segue sem guardar */ }
  };

  useEffect(() => {
    fetchCompanyName();
    // Fetch access code if salesperson is logged in
    if (salespersonId) {
      fetchSalespersonAccessCode();
    }
  }, [companyId, salespersonId]);

  const fetchSalespersonAccessCode = async () => {
    if (!salespersonId) return;
    const { data } = await supabase
      .from("company_salespeople")
      .select("access_code")
      .eq("id", salespersonId)
      .single();
    if (data?.access_code) {
      setSalespersonAccessCode(data.access_code);
    }
  };

  useEffect(() => {
    if (defaultTab) {
      setActiveTab(defaultTab);
    }
  }, [defaultTab]);

  const fetchCompanyName = async () => {
    const { data } = await supabase
      .from("onboarding_companies")
      .select("name")
      .eq("id", companyId)
      .single();
    
    if (data) {
      setCompanyName(data.name);
    }
  };

  const getEntryLink = () => {
    const baseLink = `${getPublicBaseUrl()}/#/kpi-entry/${companyId}`;
    return salespersonAccessCode ? `${baseLink}?code=${salespersonAccessCode}` : baseLink;
  };

  const openEntryLink = () => {
    window.open(getEntryLink(), '_blank');
  };

  const copyAccessCode = () => {
    if (salespersonAccessCode) {
      navigator.clipboard.writeText(salespersonAccessCode);
      toast.success("Código copiado!");
    }
  };

  // Check if current tab is within a submenu
  const isEndomarketingActive = activeTab === "gamification" || activeTab === "campaigns";
  const isConfigActive = activeTab === "units" || activeTab === "teams" || activeTab === "sectors" || activeTab === "salespeople" || activeTab === "config";

  if (!companyId) {
    return (
      <Card>
        <CardContent className="py-12 text-center text-muted-foreground">
          <p>Esta funcionalidade requer uma empresa vinculada ao projeto.</p>
        </CardContent>
      </Card>
    );
  }

  // Show sales links panel if active
  if (showSalesLinks) {
    return (
      <div className="space-y-4 sm:space-y-6">
        <ClientSalesLinksPanel
          companyId={companyId}
          onBack={() => setShowSalesLinks(false)}
          canAddSalespeople={canAccessAllTabs || canSeeSalesLinks}
        />
      </div>
    );
  }

  if (podeV2 && versao === "v2") {
    return (
      <KPIsV2
        companyId={companyId}
        projectId={projectId}
        isStaff={isStaff}
        acessoTotal={canAccessAllTabs}
        podeEndomarketing={canSeeEndomarketing}
        podeConfig={canSeeConfig}
        podeLancar={canAccessAllTabs || canSeeSalesLinks}
        abaInicial={defaultTab}
        onLancar={() => setShowSalesLinks(true)}
        onClassico={() => trocarVersao("classico")}
      />
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Header with public link */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-semibold">Metas & KPIs</h2>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Configure e acompanhe os indicadores de performance
          </p>
        </div>
        <div className="flex gap-2 w-full sm:w-auto">
          {podeV2 && (
            <Button size="sm" onClick={() => trocarVersao("v2")} className="gap-2 flex-1 sm:flex-initial h-8 sm:h-9 text-xs sm:text-sm bg-[#082B48] text-white hover:bg-[#0E426F]">
              <Sparkles className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              <span className="sm:hidden">2.0</span>
              <span className="hidden sm:inline">Ver a versão 2.0</span>
            </Button>
          )}
          {canAccessAllTabs && <IntegrationDialog companyId={companyId} />}
          {(canAccessAllTabs || canSeeSalesLinks) && (
            <Button variant="outline" size="sm" onClick={() => setShowSalesLinks(true)} className="gap-2 flex-1 sm:flex-initial h-8 sm:h-9 text-xs sm:text-sm">
              <Link className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              <span className="sm:hidden">Links</span>
              <span className="hidden sm:inline">Lançar Vendas</span>
            </Button>
          )}
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <div className="overflow-x-auto -mx-2 px-2 sm:mx-0 sm:px-0 pb-1">
          <TabsList className="h-auto w-max sm:w-full inline-flex sm:flex flex-nowrap sm:flex-wrap justify-start gap-1 bg-transparent p-0">
            {/* Dashboard - only show if has permission */}
            {canSeeDashboard && (
              <TabsTrigger value="dashboard" className="gap-1 sm:gap-2 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs sm:text-sm data-[state=active]:bg-primary data-[state=active]:text-primary-foreground bg-muted whitespace-nowrap">
                <BarChart3 className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                <span className="hidden sm:inline">Dashboard</span>
                <span className="sm:hidden">Dash</span>
              </TabsTrigger>
            )}

            {/* Análise IA */}
            {canAccessAllTabs && (
              <TabsTrigger value="analysis" className="gap-1 sm:gap-2 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs sm:text-sm data-[state=active]:bg-primary data-[state=active]:text-primary-foreground bg-muted whitespace-nowrap">
                <Sparkles className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                <span className="hidden sm:inline">Análise IA</span>
                <span className="sm:hidden">IA</span>
              </TabsTrigger>
            )}

            {/* Endomarketing Dropdown - only show if has permission */}
            {canSeeEndomarketing && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    className={cn(
                      "inline-flex items-center justify-center gap-1 sm:gap-2 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs sm:text-sm font-medium rounded-md whitespace-nowrap transition-colors",
                      isEndomarketingActive
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted hover:bg-muted/80 text-foreground"
                    )}
                  >
                    <Trophy className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    <span className="hidden sm:inline">Endomarketing</span>
                    <span className="sm:hidden">Endo</span>
                    <ChevronDown className="h-3 w-3" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-48">
                  <DropdownMenuItem
                    onClick={() => setActiveTab("gamification")}
                    className={cn(
                      "gap-2 cursor-pointer",
                      activeTab === "gamification" && "bg-accent"
                    )}
                  >
                    <Gamepad2 className="h-4 w-4" />
                    Gamificação
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setActiveTab("campaigns")}
                    className={cn(
                      "gap-2 cursor-pointer",
                      activeTab === "campaigns" && "bg-accent"
                    )}
                  >
                    <Megaphone className="h-4 w-4" />
                    Campanhas
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            {/* Configuração Dropdown */}
            {(canAccessAllTabs || canSeeConfig) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    className={cn(
                      "inline-flex items-center justify-center gap-1 sm:gap-2 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs sm:text-sm font-medium rounded-md whitespace-nowrap transition-colors",
                      isConfigActive
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted hover:bg-muted/80 text-foreground"
                    )}
                  >
                    <Settings className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    <span className="hidden sm:inline">Configuração</span>
                    <span className="sm:hidden">Config</span>
                    <ChevronDown className="h-3 w-3" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-48">
                  <DropdownMenuItem
                    onClick={() => setActiveTab("units")}
                    className={cn(
                      "gap-2 cursor-pointer",
                      activeTab === "units" && "bg-accent"
                    )}
                  >
                    <Building2 className="h-4 w-4" />
                    Unidades
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setActiveTab("sectors")}
                    className={cn(
                      "gap-2 cursor-pointer",
                      activeTab === "sectors" && "bg-accent"
                    )}
                  >
                    <Layers className="h-4 w-4" />
                    Setores
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setActiveTab("teams")}
                    className={cn(
                      "gap-2 cursor-pointer",
                      activeTab === "teams" && "bg-accent"
                    )}
                  >
                    <UsersRound className="h-4 w-4" />
                    Equipes
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setActiveTab("salespeople")}
                    className={cn(
                      "gap-2 cursor-pointer",
                      activeTab === "salespeople" && "bg-accent"
                    )}
                  >
                    <Users className="h-4 w-4" />
                    Vendedores
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setActiveTab("config")}
                    className={cn(
                      "gap-2 cursor-pointer",
                      activeTab === "config" && "bg-accent"
                    )}
                  >
                    <Settings className="h-4 w-4" />
                    Configuração de KPIs
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </TabsList>
        </div>

        {/* Tab Contents */}
        {canSeeDashboard && (
          <TabsContent value="dashboard" className="mt-6">
            <KPIDashboardTab
              companyId={companyId}
              projectId={projectId}
              canDeleteEntries={canAccessAllTabs || isClientView}
              canEditSalesHistory={!salespersonId}
              salespersonId={salespersonId}
              isClientView={isClientView}
              isSalespersonView={isSalespersonView}
            />
          </TabsContent>
        )}

        <TabsContent value="gamification" className="mt-6">
          <GamificationPanel
            companyId={companyId}
            projectId={projectId || ""}
            isAdmin={true}
          />
        </TabsContent>

        <TabsContent value="campaigns" className="mt-6">
          <EndomarketingPanel
            companyId={companyId}
            projectId={projectId || ""}
            isAdmin={true}
          />
        </TabsContent>

        <TabsContent value="salespeople" className="mt-6">
          <SalespeopleTab companyId={companyId} isAdmin={true} />
        </TabsContent>

        {(canAccessAllTabs || canSeeConfig) && (
          <>
            <TabsContent value="units" className="mt-6">
              <UnitsTab companyId={companyId} isAdmin={true} />
            </TabsContent>

            <TabsContent value="teams" className="mt-6">
              <TeamsTab companyId={companyId} isAdmin={true} />
            </TabsContent>

            <TabsContent value="sectors" className="mt-6">
              <SectorsTab companyId={companyId} isAdmin={true} />
            </TabsContent>

            {canAccessAllTabs && (
              <TabsContent value="analysis" className="mt-6">
                <KPIAnalysisTab companyId={companyId} projectId={projectId} />
              </TabsContent>
            )}

            <TabsContent value="config" className="mt-6">
              <KPIConfigurationTab companyId={companyId} isAdmin={canAccessAllTabs || canSeeConfig} isClient={!isStaff} />
            </TabsContent>
          </>
        )}
      </Tabs>
    </div>
  );
};