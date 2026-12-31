// Menu lateral das telas do Nexus, no mesmo padrão do dashboard do CRM (Fabrício, 31/12/2026: "não é só
// cores não, é tudo"). No computador fica parado do lado esquerdo enquanto a página rola; em tela menor
// some e a tela usa a faixa de abas de sempre. O visual (.nx-menu) está no index.css.
import type { ElementType } from "react";
import { Building2, Calendar, ClipboardCheck, CreditCard, ListTodo, SmilePlus, Star, Target } from "lucide-react";

export interface ItemMenu { id: string; rotulo: string; icone: ElementType }
export interface GrupoMenu { titulo: string; itens: ItemMenu[] }

export function MenuLateral({ grupos, ativo, onChange, rotulo }: { grupos: GrupoMenu[]; ativo: string; onChange: (id: string) => void; rotulo: string }) {
  return (
    <nav className="nx-menu" aria-label={rotulo}>
      {grupos.map((g) => (
        <div key={g.titulo}>
          <p className="nx-menu-grupo">{g.titulo}</p>
          {g.itens.map((i) => {
            const Icone = i.icone;
            return (
              <button key={i.id} type="button" className="nx-menu-item" data-ativo={ativo === i.id ? "" : undefined}
                aria-current={ativo === i.id ? "page" : undefined} onClick={() => onChange(i.id)}>
                <Icone className="h-4 w-4 shrink-0" />
                <span className="truncate">{i.rotulo}</span>
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

/** Áreas do dashboard principal (as mesmas das abas Empresas, Agenda, Tarefas...). */
export const GRUPOS_PAINEL_NEXUS: GrupoMenu[] = [
  { titulo: "Carteira", itens: [{ id: "empresas", rotulo: "Empresas", icone: Building2 }, { id: "cadastro", rotulo: "Cadastro", icone: ClipboardCheck }] },
  { titulo: "Operação", itens: [{ id: "agenda", rotulo: "Agenda", icone: Calendar }, { id: "tarefas", rotulo: "Tarefas", icone: ListTodo }] },
  { titulo: "Resultado", itens: [{ id: "metas", rotulo: "Metas", icone: Target }, { id: "parcelas", rotulo: "Parcelas", icone: CreditCard }] },
  { titulo: "Satisfação", itens: [{ id: "nps", rotulo: "NPS", icone: Star }, { id: "csat", rotulo: "CSAT", icone: SmilePlus }] },
];
