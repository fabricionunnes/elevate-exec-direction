// Menu do celular da tela inicial do Nexus. Fabrício, 31/12/2026: "no celular o acesso ao menu está
// muito ruim, tem um botão de + e nele que acesso tudo e nem tem tudo lá". O "+" abria uma lista solta,
// escrita à mão e diferente dos menus do computador. Aqui o menu usa a MESMA lista da busca de
// aplicativos (já filtrada pelas permissões de quem está logado), então o que existe no computador
// existe no celular: atalhos com nome no topo, busca de tela ou empresa e os grupos que abrem e fecham.
import { useMemo, useState, type ElementType } from "react";
import { useNavigate } from "react-router-dom";
import {
  Briefcase, Building2, Calculator, ChevronDown, ChevronRight, Gauge, Heart, LayoutGrid, LogOut, Menu,
  Package, Search, Settings, Target, TrendingUp, User, X,
} from "lucide-react";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import type { AppDaBusca } from "./BuscaAplicativos";

export type AtalhoMenu = { titulo: string; Icone: ElementType; destaque?: boolean; caminho?: string; acao?: () => void };
/** Item que abre uma janela da própria tela (não tem endereço), ex.: Painel NPS. */
export type AcaoMenu = { titulo: string; grupo: string; palavras?: string; acao: () => void };
export type EmpresaMenu = { id: string; nome: string; ativa: boolean };

type Item = { titulo: string; grupo: string; palavras?: string; caminho?: string; acao?: () => void };

const ORDEM = ["Gestão", "Operações", "CRM", "Financeiro", "Produtos", "Engajamento", "Sucesso do Cliente", "Administrar"];
const ICONES: Record<string, ElementType> = {
  "Gestão": Gauge, "Operações": LayoutGrid, "CRM": Target, "Financeiro": Calculator, "Produtos": Package,
  "Engajamento": Heart, "Sucesso do Cliente": TrendingUp, "Administrar": Settings,
};
const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function MenuCelular({ apps, acoes, atalhos, empresas, aoAbrirPerfil, aoSair }: {
  apps: AppDaBusca[];
  acoes: AcaoMenu[];
  atalhos: AtalhoMenu[];
  empresas: EmpresaMenu[];
  aoAbrirPerfil: () => void;
  aoSair: () => void;
}) {
  const navigate = useNavigate();
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const [grupoAberto, setGrupoAberto] = useState<string | null>(null);

  const itens = useMemo(() => {
    const vistos = new Set<string>();
    const lista: Item[] = [];
    for (const i of [...apps, ...acoes] as Item[]) {
      const chave = `${i.grupo}|${i.titulo}`;
      if (vistos.has(chave)) continue;
      vistos.add(chave);
      lista.push(i);
    }
    return lista;
  }, [apps, acoes]);

  const grupos = useMemo(() => {
    const mapa = new Map<string, Item[]>();
    for (const i of itens) {
      if (!mapa.has(i.grupo)) mapa.set(i.grupo, []);
      mapa.get(i.grupo)!.push(i);
    }
    const nomes = [...ORDEM.filter((g) => mapa.has(g)), ...[...mapa.keys()].filter((g) => !ORDEM.includes(g))];
    return nomes.map((g) => ({ nome: g, itens: mapa.get(g)! }));
  }, [itens]);

  const termos = semAcento(busca).split(/\s+/).filter(Boolean);
  const achados = useMemo(() => {
    if (!termos.length) return { telas: [] as Item[], empresas: [] as EmpresaMenu[] };
    const bate = (texto: string) => termos.every((t) => texto.includes(t));
    const telas = itens
      .map((i) => ({ i, noTitulo: bate(semAcento(i.titulo)), noResto: bate(semAcento(`${i.titulo} ${i.palavras || ""} ${i.grupo}`)) }))
      .filter((x) => x.noResto)
      .sort((a, b) => Number(b.noTitulo) - Number(a.noTitulo))
      .map((x) => x.i);
    const emp = semAcento(busca).trim().length >= 2 ? empresas.filter((e) => bate(semAcento(e.nome))).slice(0, 8) : [];
    return { telas, empresas: emp };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busca, itens, empresas]);

  const fechar = () => { setAberto(false); setBusca(""); };
  const abrir = (i: { caminho?: string; acao?: () => void }) => {
    fechar();
    if (i.acao) i.acao();
    else if (i.caminho) navigate(i.caminho);
  };

  const linha = "flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 text-left text-sm text-foreground/90 active:bg-foreground/10";

  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        className="flex h-9 items-center gap-1.5 rounded-lg border border-primary/50 bg-primary/10 px-3 text-sm font-semibold text-primary active:bg-primary/20"
        aria-label="Abrir o menu"
      >
        <Menu className="h-4 w-4" />
        Menu
      </button>
      <Sheet open={aberto} onOpenChange={(v) => (v ? setAberto(true) : fechar())}>
        <SheetContent side="right" className="flex w-full max-w-none flex-col gap-0 p-0 sm:max-w-sm [&>button]:hidden">
          <div className="flex items-center justify-between gap-2 border-b border-border/60 px-4 pb-3 pt-[max(env(safe-area-inset-top,0px),14px)]">
            <SheetTitle className="text-base font-semibold">Menu</SheetTitle>
            <button type="button" onClick={fechar} className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground active:bg-foreground/10" aria-label="Fechar o menu">
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="border-b border-border/60 px-4 py-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar tela ou empresa..."
                className="h-11 w-full rounded-lg border border-border bg-background/60 pl-9 pr-9 text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/60"
                autoCapitalize="none"
                autoCorrect="off"
              />
              {busca && (
                <button type="button" onClick={() => setBusca("")} className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center text-muted-foreground" aria-label="Limpar a busca">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-3">
            {termos.length > 0 ? (
              <>
                {achados.telas.length === 0 && achados.empresas.length === 0 && (
                  <p className="px-3 py-6 text-center text-sm text-muted-foreground">Nada encontrado com esse nome.</p>
                )}
                {achados.telas.length > 0 && <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Telas</p>}
                {achados.telas.map((i) => (
                  <button key={`${i.grupo}|${i.titulo}`} type="button" className={linha} onClick={() => abrir(i)}>
                    <span className="min-w-0 flex-1 break-words leading-snug">{i.titulo}</span>
                    <span className="shrink-0 text-[11px] text-muted-foreground">{i.grupo}</span>
                  </button>
                ))}
                {achados.empresas.length > 0 && <p className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Empresas</p>}
                {achados.empresas.map((e) => (
                  <button key={e.id} type="button" className={linha} onClick={() => abrir({ caminho: `/onboarding-tasks/companies/${e.id}` })}>
                    <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 break-words leading-snug">{e.nome}</span>
                    {!e.ativa && <span className="shrink-0 text-[11px] text-muted-foreground">Inativa</span>}
                  </button>
                ))}
              </>
            ) : (
              <>
                {atalhos.length > 0 && (
                  <div className="mb-3 grid grid-cols-4 gap-2 px-2">
                    {atalhos.map((a) => (
                      <button
                        key={a.titulo}
                        type="button"
                        onClick={() => abrir(a)}
                        className={`flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-xl border px-1 py-2 text-center text-[11px] font-medium leading-tight active:scale-[0.97] ${a.destaque ? "border-primary/60 bg-primary/15 text-primary" : "border-border/70 bg-foreground/[0.04] text-foreground/90"}`}
                      >
                        <a.Icone className="h-5 w-5 shrink-0" />
                        <span className="break-words">{a.titulo}</span>
                      </button>
                    ))}
                  </div>
                )}
                {grupos.map((g) => {
                  const Icone = ICONES[g.nome] || Briefcase;
                  const expandido = grupoAberto === g.nome;
                  return (
                    <div key={g.nome}>
                      <button
                        type="button"
                        className={`${linha} font-semibold`}
                        aria-expanded={expandido}
                        onClick={(e) => {
                          setGrupoAberto(expandido ? null : g.nome);
                          // ao abrir, sobe o grupo para o topo da lista: os itens aparecem sem precisar rolar
                          const alvo = e.currentTarget;
                          if (!expandido) setTimeout(() => alvo.scrollIntoView({ block: "start", behavior: "smooth" }), 60);
                        }}
                      >
                        <Icone className={`h-[18px] w-[18px] shrink-0 ${expandido ? "text-primary" : "text-muted-foreground"}`} />
                        <span className="min-w-0 flex-1">{g.nome}</span>
                        <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground">{g.itens.length}</span>
                        {expandido ? <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
                      </button>
                      {expandido && (
                        <div className="mb-2 ml-[21px] border-l border-border/70 pl-2">
                          {g.itens.map((i) => (
                            <button key={i.titulo} type="button" className={linha} onClick={() => abrir(i)}>
                              <span className="min-w-0 flex-1 break-words leading-snug">{i.titulo}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 border-t border-border/60 px-4 pb-[max(env(safe-area-inset-bottom,0px),12px)] pt-3">
            <button type="button" onClick={() => abrir({ acao: aoAbrirPerfil })} className="flex h-11 items-center justify-center gap-2 rounded-lg border border-border/70 text-sm font-medium text-foreground/90 active:bg-foreground/10">
              <User className="h-4 w-4" /> Meu perfil
            </button>
            <button type="button" onClick={() => abrir({ acao: aoSair })} className="flex h-11 items-center justify-center gap-2 rounded-lg border border-border/70 text-sm font-medium text-foreground/90 active:bg-foreground/10">
              <LogOut className="h-4 w-4" /> Sair
            </button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
