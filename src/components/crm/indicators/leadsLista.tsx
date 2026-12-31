// Lista de leads por trás de um número ou de um gráfico da Visão geral (Fabrício, 31/12/2026:
// "tudo tem que ser clicável mas algo que de fato faça sentido"). Dados: crm_visao_geral_leads(...),
// com as mesmas regras e filtros de crm_visao_geral.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Campos, CK, Linhas, Nota, useDetalhe } from "./cockpit";
import { moeda, n } from "./dashboardShared";

export interface BaseVisao {
  from: string; to: string;
  p_origin: string | null; p_campaign: string | null; p_product: string | null; p_staff: string | null; p_pipeline: string | null;
}
export type TipoLeadsVisao = "pipeline_etapa" | "origem" | "semana" | "periodo";

const dia = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR") : "");

function LeadPainel({ l }: { l: any }) {
  const d = useDetalhe();
  return (
    <>
      <Campos itens={[
        ["Valor", n(l.valor) > 0 ? moeda(l.valor) : "sem valor"], ["Funil", l.funil], ["Etapa", l.etapa], ["Dono", l.dono || "sem dono"],
        ["Origem", l.origem], ["Criado em", dia(l.created_at)],
      ]} />
      <div className="flex flex-wrap gap-2">
        <Link to={`/crm/leads/${l.id}`} onClick={() => d.fecharTudo()} className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white" style={{ background: "linear-gradient(90deg,#E91D2D,#FF8A3D)" }}>Abrir o lead</Link>
      </div>
    </>
  );
}

export function LeadsDaVisao({ tipo, a = null, b = null, base }: { tipo: TipoLeadsVisao; a?: string | null; b?: string | null; base: BaseVisao }) {
  const d = useDetalhe();
  const [dados, setDados] = useState<any>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    setDados(null); setErro(null);
    (supabase as any).rpc("crm_visao_geral_leads", {
      p_from: base.from, p_to: base.to, p_origin: base.p_origin, p_campaign: base.p_campaign, p_product: base.p_product,
      p_staff: base.p_staff, p_pipeline: base.p_pipeline, p_tipo: tipo, p_a: a, p_b: b, p_limit: 300,
    }).then(({ data, error }: any) => { if (!vivo) return; if (error) setErro(error.message); else setDados(data || { lista: [], total: 0 }); });
    return () => { vivo = false; };
  }, [tipo, a, b, base.from, base.to, base.p_origin, base.p_campaign, base.p_product, base.p_staff, base.p_pipeline]);
  if (erro) return <Nota>Não deu para carregar a lista: {erro}</Nota>;
  if (!dados) return <p className="text-sm py-6 text-center" style={{ color: CK.suave }}><Loader2 className="h-4 w-4 animate-spin inline mr-2" />Carregando os leads...</p>;
  const lista: any[] = dados.lista || [];
  return (
    <>
      <Linhas vazio="Nenhum lead aqui com esses filtros." itens={lista.map((l) => ({
        chave: l.id,
        titulo: l.empresa ? `${l.nome} · ${l.empresa}` : l.nome,
        sub: [tipo === "pipeline_etapa" ? null : l.funil, tipo === "pipeline_etapa" ? null : l.etapa, l.dono || "sem dono", tipo === "origem" ? null : l.origem, `criado em ${dia(l.created_at)}`].filter(Boolean).join(" · "),
        valor: n(l.valor) > 0 ? moeda(l.valor) : "sem valor",
        onClick: () => d.abrir({ titulo: l.nome || "Lead", sub: l.empresa || undefined, conteudo: <LeadPainel l={l} /> }),
      }))} />
      {n(dados.total) > lista.length && <Nota>Mostrando os {lista.length} de maior valor entre {n(dados.total).toLocaleString("pt-BR")}.</Nota>}
    </>
  );
}
