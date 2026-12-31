import { useOutletContext } from "react-router-dom";
import { VisaoGeralTab } from "@/components/crm/indicators/VisaoGeralTab";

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
  // Remuneração também virou item do menu lateral (Fabrício, 31/12/2026)
  const showCommission = staffRole === "closer" || staffRole === "sdr" || staffRole === "head_comercial" || isMaster;

  return (
    <div className="flex flex-col h-full">
      {/* As abas Negócios, Atendimento, Atividades, Funis, Tráfego Pago, Percurso, Formulários e Faturamento
          dos leads viraram o menu lateral da Visão geral (Fabrício, 31/12/2026). O recorte por papel
          (gestão, closer, SDR) é resolvido lá dentro. */}
      <div className="flex flex-col h-full">
        <div className="flex-1 overflow-auto">
          <VisaoGeralTab staffId={staffId} lockedStaffId={lockedStaffId} staffRole={staffRole}
            mostrarComercial={showSales} mostrarPreVendas={showPresales}
            remuneracao={showCommission ? (isMaster ? "Remuneração da equipe" : "Sua remuneração") : null} isMaster={isMaster} />
        </div>
      </div>
    </div>
  );
};
