import { ReactNode, useEffect, useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";

// Projeto da Meta Batida não usa a tela padrão: abre direto no cérebro comercial.
export default function MetaBatidaGate({ children }: { children: ReactNode }) {
  const { projectId } = useParams<{ projectId: string }>();
  const [estado, setEstado] = useState<{ id?: string; destino: string | null } | null>(null);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const { data } = await supabase
        .from("onboarding_projects")
        .select("product_id, onboarding_company_id")
        .eq("id", projectId!)
        .maybeSingle();
      const destino = data?.product_id === "meta-batida" && data.onboarding_company_id
        ? `/meta-batida?empresa=${data.onboarding_company_id}`
        : null;
      if (vivo) setEstado({ id: projectId, destino });
    })();
    return () => { vivo = false; };
  }, [projectId]);

  if (!estado || estado.id !== projectId) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
      </div>
    );
  }
  if (estado.destino) return <Navigate to={estado.destino} replace />;
  return <>{children}</>;
}
