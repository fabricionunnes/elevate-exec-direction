import { Navigate, useSearchParams } from "react-router-dom";

// Módulo Financeiro antigo (o de abas), aposentado em 23/12/2026 a pedido do Fabrício.
// O Financeiro agora é um só: o de menu lateral, em /onboarding-tasks/financeiro/recorrencias.
// Este arquivo ficou só pra levar os links antigos (busca, assistente do time, retorno do Conta Azul,
// avisos já enviados) pra seção equivalente, mantendo os outros parâmetros do endereço.
const SECAO_NOVA: Record<string, string> = {
  overview: "dashboard",
  receivables: "recurring",
  payables: "payables",
  clients: "clients",
  banks: "banks",
  billing: "billing",
  reports: "dre",
  planning: "planejamento",
  cfo: "cfo-ai",
  integrations: "integrations",
  integracoes: "integrations",
  "billing-rules": "billing-rules",
  "agente-cobranca": "agente-cobranca",
  negativacao: "negativados",
  suppliers: "suppliers",
  inbox: "inbox",
  "whatsapp-instance": "whatsapp-instance",
  "bank-statement": "bank-statement",
  reconciliation: "reconciliation",
  "general-statement": "general-statement",
  nfse: "nfse",
};

export default function FinancialModulePage() {
  const [searchParams] = useSearchParams();
  const antiga = searchParams.get("tab");
  if (antiga === "api") return <Navigate to="/onboarding-tasks/api-docs" replace />;
  const destino = new URLSearchParams(searchParams);
  if (antiga) destino.set("tab", SECAO_NOVA[antiga] || "dashboard");
  const qs = destino.toString();
  return <Navigate to={`/onboarding-tasks/financeiro/recorrencias${qs ? `?${qs}` : ""}`} replace />;
}
