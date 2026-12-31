// Padrão de lista grande no CRM (Fabrício, 31/12/2026): páginas de 10 em 10, com opção de 50 ou 100
// por página. Lista de até 10 linhas aparece inteira, sem a barra.
import { useMemo, useState } from "react";

export const TAMANHOS_PAGINA = [10, 50, 100] as const;

export interface EstadoPaginacao<T> {
  visiveis: T[]; total: number; paginas: number; pagina: number; porPagina: number;
  setPagina: (p: number) => void; setPorPagina: (n: number) => void;
}

export function usePaginacao<T>(itens: T[], inicial: number = 10): EstadoPaginacao<T> {
  const [porPagina, setPorPaginaBruto] = useState(inicial);
  const [paginaPedida, setPagina] = useState(0);
  const total = itens.length;
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  // filtro novo com menos linhas não deixa a página vazia
  const pagina = Math.min(paginaPedida, paginas - 1);
  const visiveis = useMemo(() => itens.slice(pagina * porPagina, (pagina + 1) * porPagina), [itens, pagina, porPagina]);
  const setPorPagina = (n: number) => { setPorPaginaBruto(n); setPagina(0); };
  return { visiveis, total, paginas, pagina, porPagina, setPagina, setPorPagina };
}

const botao = "rounded-md border border-border px-2.5 py-1 text-xs transition-colors hover:bg-muted/60 disabled:opacity-40 disabled:pointer-events-none";

export function Paginacao<T>({ p, className = "" }: { p: EstadoPaginacao<T>; className?: string }) {
  if (p.total <= TAMANHOS_PAGINA[0]) return null;
  const de = p.pagina * p.porPagina + 1;
  const ate = Math.min((p.pagina + 1) * p.porPagina, p.total);
  return (
    <div className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-2 text-xs text-muted-foreground ${className}`} onClick={(e) => e.stopPropagation()}>
      <span className="tabular-nums">{de.toLocaleString("pt-BR")} a {ate.toLocaleString("pt-BR")} de {p.total.toLocaleString("pt-BR")}</span>
      <div className="flex items-center gap-1.5">
        <span>Por página</span>
        {TAMANHOS_PAGINA.map((t) => (
          <button type="button" key={t} onClick={() => p.setPorPagina(t)} aria-pressed={p.porPagina === t}
            className={`${botao} tabular-nums ${p.porPagina === t ? "border-primary text-primary font-semibold" : ""}`}>{t}</button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <button type="button" className={botao} disabled={p.pagina === 0} onClick={() => p.setPagina(p.pagina - 1)}>Anterior</button>
        <span className="tabular-nums">Página {p.pagina + 1} de {p.paginas}</span>
        <button type="button" className={botao} disabled={p.pagina >= p.paginas - 1} onClick={() => p.setPagina(p.pagina + 1)}>Próxima</button>
      </div>
    </div>
  );
}
