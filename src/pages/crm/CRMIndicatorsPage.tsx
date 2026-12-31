import { useState } from "react";
import { useOutletContext } from "react-router-dom";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { VisaoGeralTab } from "@/components/crm/indicators/VisaoGeralTab";
import { CRMCommissionCard, CommissionSummary } from "@/components/crm/CRMCommissionCard";
import { DollarSign, ChevronDown, TrendingUp, Wallet } from "lucide-react";

export const CRMIndicatorsPage = () => {
  const { staffRole, staffId } = useOutletContext<{ staffRole: string; isAdmin: boolean; staffId: string | null }>();
  const isMaster = staffRole === "master";
  const isAdmin = staffRole === "master" || staffRole === "admin" || staffRole === "head_comercial";
  // Comercial e Pré vendas deixaram de ser abas (Fabrício, 30/12/2026): os blocos das duas moram
  // na Visão geral. Closer não vê os de pré-vendas; SDR não vê os de vendas. Gestão: tudo.
  const isCloserUser = staffRole === "closer";
  const isSdrUser = staffRole === "sdr" || staffRole === "social_setter" || staffRole === "bdr";
  const showSales = !isSdrUser;      // comercial: todos menos SDR
  const showPresales = !isCloserUser; // pré-vendas: todos menos closer
  // Negócios, Atendimento e Atividades (benchmark Datacrazy): todo mundo vê; fora da gestão
  // o painel fica travado no próprio usuário (dono / atendente / responsável).
  const lockedStaffId = isAdmin ? null : staffId;
  // Visão geral (do digital) é a aba principal do CRM Comercial (Fabrício, 30/09/2026)
  const [commissionOpen, setCommissionOpen] = useState(false);
  const [summary, setSummary] = useState<CommissionSummary | null>(null);

  const formatCurrency = (value: number) =>
    new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);

  const showCommission = staffRole === "closer" || staffRole === "sdr" || staffRole === "head_comercial" || isMaster;

  return (
    <div className="flex flex-col h-full">
      {showCommission && (
        <div className="px-4 pt-4">
          <Collapsible open={commissionOpen} onOpenChange={setCommissionOpen}>
            <CollapsibleTrigger className="w-full">
              <div className="flex items-center justify-between p-3 rounded-xl border border-border/40 bg-card shadow-sm hover:shadow-md transition-all duration-200 cursor-pointer active:scale-[0.98]">
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <div className="p-2 rounded-lg shrink-0" style={{ background: "linear-gradient(135deg, #10b981, #059669)" }}>
                    <DollarSign className="h-4 w-4 text-white" />
                  </div>
                  <div className="text-left min-w-0">
                    <p className="text-sm font-semibold">{isMaster ? "Remuneração da Equipe" : "Sua Remuneração"}</p>
                    {summary && !commissionOpen ? (
                      <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <Wallet className="h-3 w-3" />
                          Total: <span className="font-semibold text-foreground">{formatCurrency(summary.total)}</span>
                        </span>
                        <span className="text-border">•</span>
                        <span className="flex items-center gap-1">
                          <TrendingUp className="h-3 w-3" />
                          Meta: <span className="font-semibold text-foreground">{summary.achievedPercent}%</span>
                        </span>
                      </div>
                    ) : (
                      <p className="text-[11px] text-muted-foreground">Toque para {commissionOpen ? "recolher" : "expandir"}</p>
                    )}
                  </div>
                </div>
                <ChevronDown className={`h-5 w-5 text-muted-foreground transition-transform duration-200 shrink-0 ${commissionOpen ? "rotate-180" : ""}`} />
              </div>
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-2">
              <CRMCommissionCard staffId={staffId} staffRole={staffRole} isMaster={isMaster} onSummaryReady={setSummary} />
            </CollapsibleContent>
          </Collapsible>
        </div>
      )}

      {/* As abas Negócios, Atendimento, Atividades, Funis, Tráfego Pago, Percurso, Formulários e Faturamento
          dos leads viraram o menu lateral da Visão geral (Fabrício, 31/12/2026). O recorte por papel
          (gestão, closer, SDR) é resolvido lá dentro. */}
      <div className="flex flex-col h-full">
        <div className="flex-1 overflow-auto">
          <VisaoGeralTab staffId={staffId} lockedStaffId={lockedStaffId} staffRole={staffRole}
            mostrarComercial={showSales} mostrarPreVendas={showPresales} />
        </div>
      </div>
    </div>
  );
};
