// Cockpit da Visão geral do CRM (31/12/2026). Pedido do Fabrício: visual escuro e moderno, com
// cor, "dinamismo em tudo, tudo clicável, de uma forma que se eu apertar esc volta pra tela
// anterior", e o detalhe abrindo em painéis de vidro empilhados sobre a tela desfocada.
// Aqui ficam: o tema (só dentro de .vg-cockpit), a pilha de painéis com Esc, o painel da meta
// (receita recebida contra a meta, faturamento, a receber) e a leitura de faturamento x receita.
// Faturamento = total vendido. Receita = o que entrou de fato no Financeiro (crm_vendas_financeiro).
import { Paginacao, usePaginacao } from "./paginacao";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent as TeclaReact, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { format } from "date-fns";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { supabase } from "@/integrations/supabase/client";

// ------------------------------------------------------------------ cores
export const CK = {
  laranja: "#FF8A3D", laranjaForte: "#FF7A1A", vermelho: "#E91D2D", azul: "#4C8DFF", verde: "#34D399",
  ambar: "#FBBF24", rosa: "#FB7185", tinta: "#EEF1F7", suave: "#8D93A6", violeta: "#A78BFA", agua: "#2DD4BF",
};
/** séries de categoria, sempre nesta ordem (verde, âmbar e rosa ficam pra situação) */
export const CK_SERIES = [CK.laranja, CK.azul, CK.violeta, CK.agua, "#F472B6", "#94A3B8"];
export const ckTip = { fontSize: 12, borderRadius: 10, border: "1px solid rgba(255,255,255,.14)", background: "rgba(22,23,29,.96)", color: CK.tinta };

const VARS = `--background:230 22% 4%;--foreground:222 36% 95%;--card:230 14% 9%;--card-foreground:222 36% 95%;--popover:232 12% 12%;--popover-foreground:222 36% 95%;--muted:230 10% 15%;--muted-foreground:226 12% 62%;--border:230 10% 19%;--input:230 10% 24%;--secondary:230 10% 14%;--secondary-foreground:222 36% 95%;--accent:230 10% 17%;--accent-foreground:222 36% 95%;--primary:24 100% 56%;--primary-foreground:0 0% 100%;--ring:24 100% 56%;--vg-navy:#FF8A3D;--vg-navy-bg:#E8590C;--vg-navy-rgb:255,138,61;--vg-az2:#4C8DFF;--vg-az2-rgb:76,141,255;--vg-az3:#A78BFA;--vg-az4:#2DD4BF;--vg-tinta:#EEF1F7;--vg-verde:#34D399;--vg-vermelho:#FB7185;--vg-cinza:#8D93A6;--vg-mapa-a:#14161D;--vg-mapa-b:#0D0E13`;

export const COCKPIT_CSS = `
.vg-cockpit,.vg-camada,body:has(.vg-cockpit) [data-radix-popper-content-wrapper],body:has(.vg-cockpit) [role="dialog"],body:has(.vg-cockpit) [role="alertdialog"]{${VARS}}
/* Janelas (Dialog) abertas de dentro do painel: o fundo delas é branco fixo no tema claro, e o texto claro sumia. Ficam escuras como o painel, com a fonte do CRM. */
body:has(.vg-cockpit) [role="dialog"]:not(.vg-painel),body:has(.vg-cockpit) [role="alertdialog"]{background:#12141B !important;color:#EEF1F7;border-color:rgba(255,255,255,.12) !important;font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif;box-shadow:0 30px 80px rgba(0,0,0,.6)}
body:has(.vg-cockpit) [role="dialog"]:not(.vg-painel) :where(h1,h2,h3,h4,h5,h6),body:has(.vg-cockpit) [role="alertdialog"] :where(h1,h2,h3,h4,h5,h6){font-family:inherit;color:#EEF1F7}
.vg-cockpit{position:relative;isolation:isolate;min-height:100%;background:#08090D;overflow:hidden;overflow:clip;color:#EEF1F7}
.vg-menu{position:sticky;top:12px;align-self:flex-start;width:212px;flex:none;border:1px solid rgba(255,255,255,.08);border-radius:16px;background:rgba(18,20,27,.72);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);padding:8px 8px 10px;max-height:calc(100vh - 24px);overflow-y:auto}
.vg-menu-grupo{font-size:10px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:#6F7590;padding:12px 10px 4px}
.vg-menu-item{display:flex;align-items:center;gap:9px;width:100%;text-align:left;border-radius:10px;padding:7px 10px;font-size:13px;color:#A9AFC3;transition:background .16s ease,color .16s ease,transform .16s ease}
.vg-menu-item svg{width:15px;height:15px;flex:none;opacity:.8}
.vg-menu-item:hover{background:rgba(255,255,255,.05);color:#EEF1F7;transform:translateX(2px)}
.vg-menu-item[data-ativo]{background:linear-gradient(90deg,rgba(233,29,45,.24),rgba(255,138,61,.16));color:#fff;box-shadow:inset 2px 0 0 #FF8A3D;font-weight:600}
.vg-menu-item[data-ativo] svg{opacity:1;color:#FF8A3D}
@media (max-width:1279px){.vg-menu{position:static;width:auto;max-height:none;display:flex;flex-wrap:wrap;gap:6px;padding:8px}.vg-menu-grupo{display:none}.vg-menu-item{width:auto;border:1px solid rgba(255,255,255,.1);border-radius:99px;padding:5px 11px;font-size:12px}.vg-menu-item:hover{transform:none}.vg-menu-item[data-ativo]{box-shadow:none;border-color:rgba(255,138,61,.6)}}
.vg-cockpit::before{content:"";position:absolute;left:-10%;right:-10%;top:-120px;height:980px;z-index:-1;pointer-events:none;background:radial-gradient(520px 380px at 12% 14%,rgba(255,106,26,.24),transparent 70%),radial-gradient(560px 420px at 88% 22%,rgba(233,29,45,.15),transparent 70%),radial-gradient(640px 460px at 55% 88%,rgba(76,141,255,.12),transparent 70%);animation:vgGlow 18s ease-in-out infinite alternate}
.vg-cockpit::after{content:"";position:absolute;left:0;right:0;top:0;height:520px;z-index:-1;pointer-events:none;background-image:linear-gradient(rgba(255,255,255,.035) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.035) 1px,transparent 1px);background-size:44px 44px;-webkit-mask-image:linear-gradient(#000,transparent);mask-image:linear-gradient(#000,transparent)}
.vg-cockpit .vg-conteudo{animation:vgSobe .5s ease both}
.vg-cockpit .bg-card{background-color:rgba(255,255,255,.035)!important;border-color:rgba(255,255,255,.09)!important}
.vg-cockpit .rounded-lg.bg-card{border-radius:16px}
.vg-cockpit h3,.vg-cockpit .vg-tab h3{color:var(--vg-tinta)}
.vg-cockpit thead th{font-size:10.5px;letter-spacing:.1em;text-transform:uppercase}
.vg-cockpit button.bg-card,[data-vg-clk]{transition:transform .18s ease,border-color .18s ease,box-shadow .18s ease,background-color .18s ease}
.vg-cockpit button.bg-card:not(.cursor-default):hover,.vg-cockpit [data-vg-clk]:not(tr):hover,.vg-camada [data-vg-clk]:not(tr):hover{border-color:rgba(255,138,61,.6)!important;box-shadow:0 12px 32px -14px rgba(255,106,26,.55),inset 0 0 0 1px rgba(255,138,61,.14);transform:translateY(-2px)}
[data-vg-clk]{cursor:pointer}
tr[data-vg-clk]:hover,.vg-cockpit tbody tr:hover{background:rgba(255,138,61,.09)!important}
.vg-cockpit tbody tr{cursor:pointer}
.vg-cockpit [class~="text-emerald-700"],.vg-cockpit [class~="text-emerald-600"],.vg-cockpit [class~="text-green-600"],.vg-cockpit [class~="text-green-700"]{color:#34D399}
.vg-cockpit [class~="text-rose-700"],.vg-cockpit [class~="text-red-600"],.vg-cockpit [class~="text-red-700"]{color:#FB7185}
.vg-cockpit [class~="text-amber-700"],.vg-cockpit [class~="text-amber-600"]{color:#FBBF24}
.vg-cockpit [class~="bg-emerald-50"]{background-color:rgba(52,211,153,.12)}
.vg-cockpit [class~="bg-amber-50"]{background-color:rgba(251,191,36,.12)}
.vg-cockpit [class~="bg-red-50"]{background-color:rgba(251,113,133,.12)}
.vg-cockpit .recharts-cartesian-grid line{stroke:rgba(255,255,255,.08)}
.vg-chip{border:1px solid rgba(255,255,255,.12);border-radius:99px;padding:5px 12px;font-size:12px;color:#8D93A6;transition:all .18s ease}
.vg-chip:hover{color:#EEF1F7;border-color:rgba(255,138,61,.5)}
.vg-chip[data-ativo="1"]{color:#fff;border-color:transparent;background:linear-gradient(90deg,#E91D2D,#FF8A3D);box-shadow:0 6px 22px -8px rgba(255,106,26,.8)}
.vg-cockpit [data-vg-clk]:focus-visible,.vg-camada [data-vg-clk]:focus-visible,.vg-camada button:focus-visible{outline:2px solid #FF8A3D;outline-offset:2px}
.vg-rotulo{font-size:10.5px;letter-spacing:.12em;text-transform:uppercase;color:#8D93A6}
.vg-heroi{border:1px solid transparent;border-radius:22px;background:linear-gradient(#0D0F15,#0D0F15) padding-box,linear-gradient(120deg,rgba(255,122,26,.9),rgba(255,255,255,.08) 42%,rgba(76,141,255,.75)) border-box;animation:vgSobe .5s ease both}
.vg-bloco{border:1px solid rgba(255,255,255,.09);border-radius:16px;background:rgba(255,255,255,.035)}
.vg-trilho{height:8px;border-radius:99px;background:rgba(255,255,255,.08);overflow:hidden;display:flex}
.vg-trilho>span{display:block;height:100%;transition:width .9s cubic-bezier(.2,.8,.2,1)}
.vg-arco{transition:stroke-dashoffset 1.1s cubic-bezier(.2,.8,.2,1)}
.vg-ponto{width:8px;height:8px;border-radius:99px;background:#34D399;box-shadow:0 0 0 0 rgba(52,211,153,.6);animation:vgPulso 2s infinite}
.vg-camada{position:fixed;inset:0;z-index:60;display:grid;place-items:center;padding:16px;background:rgba(5,5,8,.34);-webkit-backdrop-filter:blur(7px) brightness(.8);backdrop-filter:blur(7px) brightness(.8);animation:vgFade .18s ease both;perspective:1600px;color:#EEF1F7}
.vg-painel{grid-area:1/1;width:min(800px,100%);max-height:86vh;display:flex;flex-direction:column;border-radius:22px;background:rgba(30,31,38,.74);border:1px solid rgba(255,255,255,.17);box-shadow:0 40px 120px -20px rgba(0,0,0,.8),inset 0 1px 0 rgba(255,255,255,.08);-webkit-backdrop-filter:blur(26px) saturate(1.3);backdrop-filter:blur(26px) saturate(1.3);transform:translate(calc(var(--d)*-56px),calc(var(--d)*-42px)) scale(calc(1 - var(--d)*.06)) rotateY(calc(min(var(--d),1)*6deg));opacity:calc(1 - var(--d)*.3);filter:blur(calc(var(--d)*1.5px));transition:transform .32s cubic-bezier(.2,.8,.2,1),opacity .32s,filter .32s;animation:vgEntra .26s cubic-bezier(.2,.8,.2,1) both}
.vg-painel[data-fundo="1"]{pointer-events:none}
.vg-painel-corpo{overflow:auto;padding:4px 22px 22px}
.vg-linha{display:flex;align-items:center;gap:12px;padding:10px 12px;border:1px solid rgba(255,255,255,.08);border-radius:12px;background:rgba(255,255,255,.03);text-align:left;width:100%}
.vg-pilula{display:inline-flex;align-items:center;gap:6px;border-radius:99px;padding:2px 9px;font-size:11px;font-weight:600;white-space:nowrap}
@media (max-width:640px){.vg-painel{max-height:90vh;transform:translate(0,calc(var(--d)*-14px)) scale(calc(1 - var(--d)*.04))}.vg-painel-corpo{padding:4px 14px 16px}}
@media (prefers-reduced-motion:reduce){.vg-cockpit::before,.vg-ponto,.vg-painel,.vg-camada,.vg-heroi,.vg-cockpit .vg-conteudo{animation:none}.vg-painel,.vg-arco,.vg-trilho>span{transition:none}}
@keyframes vgGlow{from{transform:translate3d(0,0,0)}to{transform:translate3d(3%,2%,0) scale(1.06)}}
@keyframes vgSobe{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@keyframes vgFade{from{opacity:0}to{opacity:1}}
@keyframes vgEntra{from{opacity:0;transform:translateY(14px) scale(.96)}}
@keyframes vgPulso{70%{box-shadow:0 0 0 8px rgba(52,211,153,0)}100%{box-shadow:0 0 0 0 rgba(52,211,153,0)}}
`;

// ------------------------------------------------------------------ formatos
const num = (v: unknown) => Number(v || 0);
export const brl = (v: unknown) => num(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
export const brl2 = (v: unknown) => num(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
/** "2026-12-08" vira "08/12/2026" sem passar por fuso */
export const dataBR = (s?: string | null) => { if (!s) return "-"; const [a, m, d] = String(s).slice(0, 10).split("-"); return `${d}/${m}/${a}`; };
const diaMes = (s?: string | null) => dataBR(s).slice(0, 5);
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

// ------------------------------------------------------------------ pilha de painéis
export interface PainelDetalhe { titulo: string; sub?: string; conteudo: ReactNode }
interface DetalheApi { abrir: (p: PainelDetalhe) => void; voltar: () => void; fecharTudo: () => void; ativo: boolean }
const semPilha: DetalheApi = { abrir: () => {}, voltar: () => {}, fecharTudo: () => {}, ativo: false };
const DetalheCtx = createContext<DetalheApi>(semPilha);
/** Abre um painel de detalhe por cima da tela. Fora do cockpit não faz nada. */
export const useDetalhe = () => useContext(DetalheCtx);

/** Props pra qualquer elemento virar clicável (mouse, Enter e espaço). */
export function clicavel(fn: () => void) {
  return {
    role: "button" as const, tabIndex: 0, "data-vg-clk": "", onClick: fn,
    onKeyDown: (e: TeclaReact) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(); } },
  };
}

export function DetalheProvider({ raiz, children }: { raiz: string; children: ReactNode }) {
  const [pilha, setPilha] = useState<PainelDetalhe[]>([]);
  const focos = useRef<(HTMLElement | null)[]>([]);
  const botao = useRef<HTMLButtonElement | null>(null);
  const abrir = useCallback((p: PainelDetalhe) => {
    focos.current.push(document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setPilha((s) => [...s, p]);
  }, []);
  const voltar = useCallback(() => {
    setPilha((s) => s.slice(0, -1));
    const el = focos.current.pop();
    requestAnimationFrame(() => { if (el && document.contains(el)) el.focus(); });
  }, []);
  const fecharTudo = useCallback(() => { focos.current = []; setPilha([]); }, []);
  const api = useMemo(() => ({ abrir, voltar, fecharTudo, ativo: true }), [abrir, voltar, fecharTudo]);
  const aberto = pilha.length > 0;
  useEffect(() => {
    if (!aberto) return;
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); voltar(); } };
    window.addEventListener("keydown", tecla, true);
    return () => window.removeEventListener("keydown", tecla, true);
  }, [aberto, voltar]);
  useEffect(() => { if (aberto) botao.current?.focus(); }, [pilha.length, aberto]);
  const topo = pilha.length - 1;
  return (
    <DetalheCtx.Provider value={api}>
      {children}
      {aberto && createPortal(
        <div className="vg-camada font-crm" onMouseDown={(e) => { if (e.target === e.currentTarget) voltar(); }}>
          {pilha.map((p, i) => (
            <section key={i} className="vg-painel" role="dialog" aria-modal={i === topo} aria-label={p.titulo} aria-hidden={i !== topo}
              data-fundo={i === topo ? undefined : "1"} style={{ ["--d" as string]: topo - i }}>
              <header className="flex items-start gap-3 px-[22px] pt-5 pb-3 max-sm:px-3.5">
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] truncate" style={{ color: CK.suave }}>
                    {[raiz, ...pilha.slice(0, i + 1).map((x) => x.titulo)].map((t, k, arr) => (
                      <span key={k} style={k === arr.length - 1 ? { color: CK.laranja } : undefined}>{k > 0 ? " › " : ""}{t}</span>
                    ))}
                  </p>
                  <h2 className="text-xl font-semibold leading-tight mt-1" style={{ color: CK.tinta }}>{p.titulo}</h2>
                  {p.sub && <p className="text-xs mt-0.5" style={{ color: CK.suave }}>{p.sub}</p>}
                </div>
                <button type="button" ref={i === topo ? botao : undefined} onClick={voltar}
                  className="shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-medium hover:bg-white/10 transition-colors" style={{ borderColor: "rgba(255,255,255,.2)", color: CK.tinta }}>
                  Esc · voltar
                </button>
              </header>
              <div className="vg-painel-corpo space-y-4">{p.conteudo}</div>
            </section>
          ))}
        </div>,
        document.body,
      )}
    </DetalheCtx.Provider>
  );
}

// ------------------------------------------------------------------ clique genérico
const tituloDoBloco = (el?: Element | null) => el?.closest?.(".bg-card,.vg-bloco")?.querySelector("p,h3")?.textContent?.trim() || undefined;
const ehDinheiro = (nome: string) => /receita|faturamento|recebid|valor|invest|custo|gasto|ticket|super|hiper|forecast|pipeline|cpl|cac/i.test(nome);
const numero = (v: unknown) => (typeof v === "number" ? v.toLocaleString("pt-BR", { maximumFractionDigits: 2 }) : String(v ?? "-"));

/** Clique num ponto de gráfico (barra, dia, mês): abre o painel com os valores daquele ponto. */
export function usePontoGrafico() {
  const d = useDetalhe();
  return useCallback((estado: any, ev?: any) => {
    const itens: any[] = estado?.activePayload || [];
    if (!itens.length) return;
    const algumDinheiro = itens.some((i) => ehDinheiro(String(i.name)));
    const fmt = (i: any) => (typeof i.value === "number" && (ehDinheiro(String(i.name)) || (algumDinheiro && /meta/i.test(String(i.name)))) ? brl2(i.value) : numero(i.value));
    d.abrir({ titulo: String(estado.activeLabel ?? "Ponto do gráfico"), sub: tituloDoBloco(ev?.target as Element), conteudo: <Campos itens={itens.filter((i) => i.value != null).map((i) => [String(i.name), fmt(i)])} /> });
  }, [d]);
}

/** Clique numa fatia de rosca. */
export function useFatiaGrafico() {
  const d = useDetalhe();
  return useCallback((dado: any, _i?: number, ev?: any) => {
    if (!dado) return;
    const nome = String(dado.name ?? dado.payload?.name ?? "Fatia");
    const linhas: [string, ReactNode][] = [["Valor", numero(dado.value)]];
    if (typeof dado.percent === "number") linhas.push(["Participação", `${(dado.percent * 100).toFixed(1)}%`]);
    Object.entries(dado.payload || {}).forEach(([k, v]) => { if ((typeof v === "number" || typeof v === "string") && !["name", "value", "fill", "color", "cor", "id", "nome", "stroke", "percent"].includes(k) && String(v).length < 40) linhas.push([k.replace(/_/g, " "), numero(v)]); });
    d.abrir({ titulo: nome, sub: tituloDoBloco(ev?.target as Element), conteudo: <Campos itens={linhas} /> });
  }, [d]);
}

/** Clique em qualquer linha de tabela do cockpit que não tenha um detalhe próprio: abre a linha
 *  inteira num painel (cabeçalho da coluna + valor). Vai no onClick do contêiner da tela. */
export function useLinhaGenerica() {
  const d = useDetalhe();
  return useCallback((e: { target: EventTarget | null }) => {
    const alvo = e.target as HTMLElement | null;
    if (!alvo?.closest || alvo.closest("a,button,input,select,textarea,label,[role='button'],[role='combobox'],[data-vg-clk],thead")) return;
    const tr = alvo.closest("tbody tr");
    if (!tr) return;
    const cab = Array.from(tr.closest("table")?.querySelectorAll("thead th") || []).map((th) => (th.textContent || "").replace(/[↑↓]/g, "").trim());
    const cel = Array.from(tr.children).map((td) => (td.textContent || "").trim());
    if (cel.length < 2) return;
    const itens = cel.map((v, i) => [cab[i] || `Coluna ${i + 1}`, v] as [string, ReactNode]).filter(([, v]) => v !== "");
    d.abrir({ titulo: cel[0] || "Detalhe", sub: tituloDoBloco(tr), conteudo: <Campos itens={itens} /> });
  }, [d]);
}

// ------------------------------------------------------------------ peças dos painéis
export function Tiles({ itens }: { itens: { rotulo: string; valor: ReactNode; sub?: ReactNode; cor?: string }[] }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
      {itens.map((t) => (
        <div key={t.rotulo} className="vg-bloco p-3 min-w-0">
          <p className="vg-rotulo truncate">{t.rotulo}</p>
          <p className="text-lg font-semibold tabular-nums mt-1 truncate" style={{ color: t.cor || CK.tinta }}>{t.valor}</p>
          {t.sub && <p className="text-[11px] mt-0.5 truncate" style={{ color: CK.suave }}>{t.sub}</p>}
        </div>
      ))}
    </div>
  );
}

export interface LinhaPainel { chave: string; titulo: ReactNode; sub?: ReactNode; valor?: ReactNode; extra?: ReactNode; onClick?: () => void }
export function Linhas({ itens, vazio = "Nada aqui." }: { itens: LinhaPainel[]; vazio?: string }) {
  const pag = usePaginacao(itens);
  if (!itens.length) return <p className="text-sm py-4 text-center" style={{ color: CK.suave }}>{vazio}</p>;
  return (
    <div className="space-y-1.5">
      {pag.visiveis.map((l) => (
        <div key={l.chave} className="vg-linha" {...(l.onClick ? clicavel(l.onClick) : {})}>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium truncate" style={{ color: CK.tinta }}>{l.titulo}</p>
            {l.sub && <p className="text-[11px] truncate" style={{ color: CK.suave }}>{l.sub}</p>}
          </div>
          {l.extra}
          {l.valor != null && <span className="text-sm font-semibold tabular-nums whitespace-nowrap" style={{ color: CK.tinta }}>{l.valor}</span>}
          {l.onClick && <span aria-hidden style={{ color: CK.laranja }}>›</span>}
        </div>
      ))}
      <Paginacao p={pag} />
    </div>
  );
}

export function Campos({ itens }: { itens: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
      {itens.filter(([, v]) => v != null && v !== "").map(([k, v]) => (
        <div key={k} className="flex items-baseline justify-between gap-3 border-b py-1.5" style={{ borderColor: "rgba(255,255,255,.08)" }}>
          <dt className="text-xs" style={{ color: CK.suave }}>{k}</dt>
          <dd className="text-sm font-medium tabular-nums text-right" style={{ color: CK.tinta }}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Nota({ children }: { children: ReactNode }) {
  return <p className="text-xs leading-relaxed" style={{ color: CK.suave }}>{children}</p>;
}

/** Painel genérico de um indicador: o número, a comparação, como é calculado e pra onde ir. */
export function PainelIndicador({ valor, linhas, explicacao, acao }: {
  valor: ReactNode; linhas?: [string, ReactNode][]; explicacao?: string; acao?: { rotulo: string; onClick: () => void } | null;
}) {
  const d = useDetalhe();
  return (
    <>
      <p className="text-4xl font-bold tabular-nums tracking-tight" style={{ color: CK.tinta }}>{valor}</p>
      {linhas && linhas.length > 0 && <Campos itens={linhas} />}
      {explicacao && <div className="vg-bloco p-3"><p className="vg-rotulo mb-1">Como é calculado</p><Nota>{explicacao}</Nota></div>}
      {acao && (
        <button type="button" onClick={() => { d.fecharTudo(); acao.onClick(); }}
          className="rounded-full px-4 py-2 text-xs font-semibold text-white" style={{ background: "linear-gradient(90deg,#E91D2D,#FF8A3D)" }}>
          {acao.rotulo}
        </button>
      )}
    </>
  );
}

/** Contagem animada até o valor (1 s, desacelerando). */
export function Contagem({ valor, formato, ms = 1000 }: { valor: number; formato: (v: number) => string; ms?: number }) {
  const [v, setV] = useState(0);
  const de = useRef(0);
  useEffect(() => {
    const parado = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (parado || document.hidden) { de.current = valor; setV(valor); return; }
    const ini = de.current, t0 = performance.now();
    let raf = 0;
    const passo = (t: number) => {
      const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      setV(ini + (valor - ini) * e);
      if (k < 1) raf = requestAnimationFrame(passo); else de.current = valor;
    };
    raf = requestAnimationFrame(passo);
    return () => { cancelAnimationFrame(raf); de.current = valor; };
  }, [valor, ms]);
  return <>{formato(v)}</>;
}

// ------------------------------------------------------------------ faturamento x receita
export interface ParcelaFin { n: number | null; t: number | null; venc: string; pago_em: string | null; valor: number; pago: number | null; status: string }
interface BaseFin {
  sale_id: string; sale_date: string; lead_id: string | null; cliente: string | null; funil: string | null; produto: string | null;
  closer_staff_id: string | null; sdr_staff_id: string | null; pipeline_id: string | null; origin_id: string | null; meta_campaign_id: string | null; vendido: number;
}
export interface VendaFin extends BaseFin { empresa_id: string | null; recebido: number; desconto: number; em_atraso: number; a_vencer: number; sem_parcela: number; parcelas: ParcelaFin[] }
export interface PagamentoFin extends BaseFin { pago_em: string; valor: number }
export interface FinanceiroVendas { vendas: VendaFin[]; pagamentos: PagamentoFin[]; carregando: boolean; erro: string | null }

/** Funis de evento não são venda comercial (mesma regra do painel de vendas). */
export const funilDeEvento = (funil?: string | null) => /(?<!mini-)evento|mans[ãa]o|palestra/i.test(funil || "");

/** Vendas do período com o que cada uma já recebeu, e os pagamentos que caíram no período. */
export function useVendasFinanceiro(inicio?: Date | null, fim?: Date | null, tick = 0): FinanceiroVendas {
  const [st, setSt] = useState<FinanceiroVendas>({ vendas: [], pagamentos: [], carregando: true, erro: null });
  const a = inicio ? format(inicio, "yyyy-MM-dd") : null;
  const b = fim ? format(fim, "yyyy-MM-dd") : null;
  useEffect(() => {
    if (!a || !b) return;
    let vivo = true;
    setSt((s) => ({ ...s, carregando: true }));
    (supabase as any).rpc("crm_vendas_financeiro", { p_inicio: a, p_fim: b }).then(({ data, error }: any) => {
      if (!vivo) return;
      const vendas: VendaFin[] = (data?.vendas || []).map((v: any) => ({
        ...v, vendido: num(v.vendido), recebido: num(v.recebido), desconto: num(v.desconto), em_atraso: num(v.em_atraso), a_vencer: num(v.a_vencer), sem_parcela: num(v.sem_parcela),
        parcelas: (v.parcelas || []).map((p: any) => ({ ...p, valor: num(p.valor), pago: p.pago == null ? null : num(p.pago) })),
      }));
      const pagamentos: PagamentoFin[] = (data?.pagamentos || []).map((p: any) => ({ ...p, vendido: num(p.vendido), valor: num(p.valor) }));
      setSt({ vendas, pagamentos, carregando: false, erro: error ? String(error.message || error) : null });
    });
    return () => { vivo = false; };
  }, [a, b, tick]);
  return st;
}

export type Situacao = "pago" | "parcial" | "atraso" | "sem_parcela" | "a_vencer" | "sem_vinculo";
const SIT: Record<Situacao, { rotulo: string; cor: string }> = {
  pago: { rotulo: "Pago", cor: CK.verde }, parcial: { rotulo: "Parcial", cor: CK.azul }, atraso: { rotulo: "Em atraso", cor: CK.rosa },
  sem_parcela: { rotulo: "Sem parcela", cor: CK.ambar }, a_vencer: { rotulo: "A vencer", cor: CK.suave }, sem_vinculo: { rotulo: "Sem vínculo", cor: CK.suave },
};
export function situacaoVenda(v: VendaFin): Situacao {
  if (!v.empresa_id) return "sem_vinculo";
  if (v.recebido + v.desconto >= v.vendido - 0.5) return "pago";
  if (v.em_atraso > 0) return "atraso";
  if (v.recebido > 0) return "parcial";
  if (v.sem_parcela > 0 && v.a_vencer <= 0) return "sem_parcela";
  return "a_vencer";
}
export function PilulaSituacao({ s }: { s: Situacao }) {
  const c = SIT[s];
  return <span className="vg-pilula" style={{ color: c.cor, background: `${c.cor}22` }}><span style={{ width: 6, height: 6, borderRadius: 99, background: c.cor }} />{c.rotulo}</span>;
}
export const aReceber = (v: VendaFin) => v.em_atraso + v.a_vencer + v.sem_parcela;

/** Detalhe de uma venda: quanto vendeu, quanto entrou e cada parcela. */
export function VendaPainel({ v, extras }: { v: VendaFin; extras?: [string, ReactNode][] }) {
  const d = useDetalhe();
  const s = situacaoVenda(v);
  const cor = (p: ParcelaFin) => (p.status === "paid" ? CK.verde : p.status === "overdue" ? CK.rosa : "rgba(255,255,255,.28)");
  return (
    <>
      <Tiles itens={[
        { rotulo: "Faturamento", valor: brl(v.vendido), sub: `vendido em ${dataBR(v.sale_date)}` },
        { rotulo: "Receita recebida", valor: brl(v.recebido), cor: CK.verde, sub: v.vendido > 0 ? `${Math.round((v.recebido / v.vendido) * 100)}% do vendido` : undefined },
        { rotulo: "A receber", valor: brl(aReceber(v)), cor: v.em_atraso > 0 ? CK.rosa : CK.tinta, sub: v.em_atraso > 0 ? `${brl(v.em_atraso)} em atraso` : v.sem_parcela > 0 ? `${brl(v.sem_parcela)} sem parcela lançada` : undefined },
        { rotulo: "Situação", valor: <PilulaSituacao s={s} />, sub: v.desconto > 0 ? `${brl(v.desconto)} de desconto` : undefined },
      ]} />
      {s === "sem_vinculo" ? (
        <Nota>Esta venda não está ligada a nenhuma empresa do Financeiro (nem pelo projeto criado a partir do lead, nem pelo CNPJ). Por isso a receita recebida dela aparece zerada.</Nota>
      ) : v.parcelas.length === 0 ? (
        <Nota>Nenhuma parcela lançada no Financeiro para esta venda ainda.</Nota>
      ) : (
        <>
          <div className="flex items-center gap-1.5 flex-wrap" aria-hidden>
            {v.parcelas.map((p, i) => <span key={i} title={`${dataBR(p.venc)}: ${brl2(p.valor)}`} style={{ width: 14, height: 14, borderRadius: 99, background: cor(p) }} />)}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left" style={{ color: CK.suave }}>
                <th className="vg-rotulo font-medium py-1.5">Parcela</th><th className="vg-rotulo font-medium">Vencimento</th><th className="vg-rotulo font-medium">Pago em</th><th className="vg-rotulo font-medium text-right">Valor</th><th className="vg-rotulo font-medium text-right">Pago</th>
              </tr></thead>
              <tbody>
                {v.parcelas.map((p, i) => (
                  <tr key={i} className="border-t" style={{ borderColor: "rgba(255,255,255,.08)" }}>
                    <td className="py-1.5 tabular-nums"><span className="inline-block mr-2 align-middle" style={{ width: 8, height: 8, borderRadius: 99, background: cor(p) }} />{p.n ?? i + 1}{p.t ? `/${p.t}` : ""}</td>
                    <td className="tabular-nums">{dataBR(p.venc)}</td>
                    <td className="tabular-nums">{p.pago_em ? dataBR(p.pago_em) : p.status === "overdue" ? "em atraso" : "-"}</td>
                    <td className="tabular-nums text-right">{brl2(p.valor)}</td>
                    <td className="tabular-nums text-right" style={{ color: p.pago != null ? CK.verde : CK.suave }}>{p.pago != null ? brl2(p.pago) : "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <Campos itens={[["Funil", v.funil], ["Produto", v.produto], ...(extras || [])]} />
      {v.lead_id && (
        <Link to={`/crm/leads/${v.lead_id}`} onClick={() => d.fecharTudo()} className="inline-block rounded-full px-4 py-2 text-xs font-semibold text-white" style={{ background: "linear-gradient(90deg,#E91D2D,#FF8A3D)" }}>
          Abrir o lead
        </Link>
      )}
    </>
  );
}

export function useAbrirVenda() {
  const d = useDetalhe();
  return useCallback((v: VendaFin, extras?: [string, ReactNode][]) => d.abrir({ titulo: v.cliente || "Venda", sub: `Venda de ${dataBR(v.sale_date)}${v.funil ? ` · ${v.funil}` : ""}`, conteudo: <VendaPainel v={v} extras={extras} /> }), [d]);
}

/** Lista de vendas clicável (cada uma abre o detalhe com as parcelas). */
export function VendasLista({ vendas, vazio }: { vendas: VendaFin[]; vazio?: string }) {
  const abrir = useAbrirVenda();
  return (
    <Linhas vazio={vazio || "Nenhuma venda aqui."} itens={[...vendas].sort((a, b) => b.vendido - a.vendido).map((v) => ({
      chave: v.sale_id, titulo: v.cliente || "Venda", sub: `${dataBR(v.sale_date)}${v.funil ? ` · ${v.funil}` : ""} · recebido ${brl(v.recebido)}`,
      valor: brl(v.vendido), extra: <PilulaSituacao s={situacaoVenda(v)} />, onClick: () => abrir(v),
    }))} />
  );
}

/** Lista de pagamentos; quando a venda está no período, o clique abre o detalhe dela. */
export function PagamentosLista({ pagamentos, vendas }: { pagamentos: PagamentoFin[]; vendas?: VendaFin[] }) {
  const abrir = useAbrirVenda();
  const porId = useMemo(() => new Map((vendas || []).map((v) => [v.sale_id, v])), [vendas]);
  return (
    <Linhas vazio="Nenhum pagamento no período." itens={pagamentos.map((p, i) => {
      const v = porId.get(p.sale_id);
      return { chave: `${p.sale_id}-${p.pago_em}-${i}`, titulo: p.cliente || "Venda", sub: `pago em ${dataBR(p.pago_em)} · venda de ${dataBR(p.sale_date)}${p.funil ? ` · ${p.funil}` : ""}`, valor: brl2(p.valor), onClick: v ? () => abrir(v) : undefined };
    })} />
  );
}

// ------------------------------------------------------------------ painel da meta
export interface HeroExtra { rotulo: string; valor: string; sub?: string; cor?: string; onClick?: () => void }
export function HeroReceita({ recebido, meta, faturamento, recebidoDasVendas, emAtraso, semParcela, aVencer, carregando, variacao, extras, onReceita, onFaturamento, onReceber, onMeta, rotuloMeta = "da meta do mês" }: {
  recebido: number; meta: number; faturamento: number; recebidoDasVendas: number; emAtraso: number; semParcela: number; aVencer: number;
  carregando?: boolean; variacao?: ReactNode; extras?: HeroExtra[]; rotuloMeta?: string;
  onReceita?: () => void; onFaturamento?: () => void; onReceber?: () => void; onMeta?: () => void;
}) {
  const [montado, setMontado] = useState(false);
  useEffect(() => { const t = requestAnimationFrame(() => setMontado(true)); return () => cancelAnimationFrame(t); }, []);
  const base = meta > 0 ? meta : faturamento;
  const pct = base > 0 ? (recebido / base) * 100 : 0;
  const arco = montado && !carregando ? Math.max(0, Math.min(100, pct)) : 0;
  const totalReceber = emAtraso + semParcela + aVencer;
  const entrou = faturamento > 0 ? Math.min(100, (recebidoDasVendas / faturamento) * 100) : 0;
  const falta = Math.max(0, meta - recebido);
  const fatia = (v: number) => (totalReceber > 0 ? `${(v / totalReceber) * 100}%` : "0%");
  const R = 95, CX = 120, CY = 122;
  const clk = (fn?: () => void) => (fn ? clicavel(fn) : {});
  return (
    <div className="vg-heroi p-4 md:p-6">
      <div className="grid gap-5 lg:grid-cols-[minmax(260px,340px)_1fr] lg:items-center">
        <div className="rounded-2xl p-2 -m-2 text-center" {...clk(onReceita)}>
          <p className="vg-rotulo flex items-center justify-center gap-2"><span className="vg-ponto" />Receita recebida</p>
          <svg viewBox="0 0 240 140" className="w-full max-w-[340px] mx-auto mt-1" role="img" aria-label={`Receita recebida: ${brl(recebido)}${meta > 0 ? `, ${Math.round(pct)}% da meta` : ""}`}>
            <defs><linearGradient id="vgArco" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stopColor="#E91D2D" /><stop offset="55%" stopColor="#FF8A3D" /><stop offset="100%" stopColor="#34D399" /></linearGradient></defs>
            <path d={`M ${CX - R} ${CY} A ${R} ${R} 0 0 1 ${CX + R} ${CY}`} fill="none" stroke="rgba(255,255,255,.08)" strokeWidth="14" strokeLinecap="round" />
            <path className="vg-arco" d={`M ${CX - R} ${CY} A ${R} ${R} 0 0 1 ${CX + R} ${CY}`} fill="none" stroke="url(#vgArco)" strokeWidth="14" strokeLinecap="round" pathLength={100} strokeDasharray="100 100" strokeDashoffset={100 - arco} />
            {[0, 25, 50, 75, 100].map((t) => {
              const ang = Math.PI * (1 - t / 100);
              return <text key={t} x={CX + (R + 17) * Math.cos(ang)} y={CY - (R + 17) * Math.sin(ang) + 3} textAnchor="middle" fontSize="8" fill="#6B7183">{t}</text>;
            })}
            <text x={CX} y={CY - 26} textAnchor="middle" fontSize="27" fontWeight="700" fill="#EEF1F7" style={{ fontVariantNumeric: "tabular-nums" }}>
              {carregando ? "..." : <Contagem valor={recebido} formato={brl} />}
            </text>
            <text x={CX} y={CY - 6} textAnchor="middle" fontSize="10.5" fill={meta > 0 && pct >= 100 ? CK.verde : CK.suave}>
              {carregando ? "lendo o Financeiro" : meta > 0 ? `${Math.round(pct)}% ${rotuloMeta}` : faturamento > 0 ? `${Math.round(pct)}% do faturamento já entrou` : "sem meta cadastrada"}
            </text>
          </svg>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="vg-bloco p-4 min-w-0" {...clk(onFaturamento)}>
            <p className="vg-rotulo">Faturamento{onFaturamento ? " ↗" : ""}</p>
            <p className="text-2xl font-bold tabular-nums mt-1" style={{ color: CK.tinta }}><Contagem valor={faturamento} formato={brl} /></p>
            <div className="vg-trilho mt-3"><span style={{ width: montado ? `${entrou}%` : "0%", background: "linear-gradient(90deg,#FF7A1A,#34D399)" }} /></div>
            <p className="text-[11px] mt-1.5" style={{ color: CK.suave }}>{carregando ? "total vendido no período" : `${Math.round(entrou)}% do vendido já entrou`}</p>
            {variacao && <div className="mt-1.5">{variacao}</div>}
          </div>
          <div className="vg-bloco p-4 min-w-0" {...clk(onReceber)}>
            <p className="vg-rotulo">A receber{onReceber ? " ↗" : ""}</p>
            <p className="text-2xl font-bold tabular-nums mt-1" style={{ color: CK.tinta }}>{carregando ? "..." : <Contagem valor={totalReceber} formato={brl} />}</p>
            <div className="vg-trilho mt-3" style={{ gap: 2 }}>
              <span style={{ width: montado ? fatia(emAtraso) : "0%", background: CK.rosa }} />
              <span style={{ width: montado ? fatia(semParcela) : "0%", background: CK.ambar }} />
              <span style={{ width: montado ? fatia(aVencer) : "0%", background: CK.azul }} />
            </div>
            <p className="text-[11px] mt-1.5 flex flex-wrap gap-x-2.5" style={{ color: CK.suave }}>
              <span><b style={{ color: CK.rosa }}>●</b> atraso {brl(emAtraso)}</span>
              <span><b style={{ color: CK.ambar }}>●</b> sem parcela {brl(semParcela)}</span>
              <span><b style={{ color: CK.azul }}>●</b> a vencer {brl(aVencer)}</span>
            </p>
          </div>
          <div className="vg-bloco p-4 min-w-0" {...clk(onMeta)}>
            <p className="vg-rotulo">Meta do mês{onMeta ? " ↗" : ""}</p>
            <p className="text-2xl font-bold tabular-nums mt-1" style={{ color: CK.tinta }}>{meta > 0 ? brl(meta) : "sem meta"}</p>
            <div className="vg-trilho mt-3"><span style={{ width: montado && meta > 0 ? `${Math.min(100, pct)}%` : "0%", background: pct >= 100 ? CK.verde : "linear-gradient(90deg,#E91D2D,#FF8A3D)" }} /></div>
            <p className="text-[11px] mt-1.5" style={{ color: meta > 0 && falta <= 0 ? CK.verde : CK.suave }}>
              {meta <= 0 ? "cadastre a meta de receita do mês" : carregando ? "a meta conta sobre a receita recebida" : falta > 0 ? `Faltam ${brl(falta)} de receita` : `Meta batida, ${brl(recebido - meta)} acima`}
            </p>
          </div>
          {(extras || []).length > 0 && (
            <div className={`sm:col-span-3 grid grid-cols-2 gap-2 ${(extras || []).length > 2 ? "lg:grid-cols-4" : ""}`}>
              {(extras || []).map((x) => (
                <div key={x.rotulo} className="vg-bloco px-3 py-2.5 min-w-0" {...clk(x.onClick)}>
                  <p className="vg-rotulo">{x.rotulo}</p>
                  <p className="text-base font-semibold tabular-nums mt-0.5 truncate" style={{ color: x.cor || CK.tinta }}>{x.valor}</p>
                  {x.sub && <p className="text-[11px] leading-snug" style={{ color: CK.suave }}>{x.sub}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ resultado mensal
/** Faturamento (vendido no mês) contra receita recebida (pago no mês), últimos 12 meses. */
export function ResultadoMensal({ filtro }: { filtro?: (x: BaseFin) => boolean }) {
  const d = useDetalhe();
  const [ini, fim] = useMemo(() => { const h = new Date(); return [new Date(h.getFullYear(), h.getMonth() - 11, 1), h] as const; }, []);
  const fin = useVendasFinanceiro(ini, fim);
  const meses = useMemo(() => {
    const passa = (x: BaseFin) => !funilDeEvento(x.funil) && (!filtro || filtro(x));
    const lista: { chave: string; mes: string; faturamento: number; recebido: number; vendas: VendaFin[]; pagamentos: PagamentoFin[] }[] = [];
    for (let i = 0; i < 12; i++) {
      const dt = new Date(ini.getFullYear(), ini.getMonth() + i, 1);
      const chave = format(dt, "yyyy-MM");
      const vendas = fin.vendas.filter((v) => passa(v) && v.sale_date.slice(0, 7) === chave);
      const pagamentos = fin.pagamentos.filter((p) => passa(p) && p.pago_em.slice(0, 7) === chave);
      lista.push({ chave, mes: `${MESES[dt.getMonth()]}/${String(dt.getFullYear()).slice(2)}`, faturamento: vendas.reduce((s, v) => s + v.vendido, 0), recebido: pagamentos.reduce((s, p) => s + p.valor, 0), vendas, pagamentos });
    }
    return lista;
  }, [fin.vendas, fin.pagamentos, filtro, ini]);
  const semVinculo = useMemo(() => meses.reduce((s, m) => s + m.vendas.filter((v) => !v.empresa_id).length, 0), [meses]);
  const abrirMes = (m: (typeof meses)[number]) => d.abrir({
    titulo: `Resultado de ${m.mes}`, sub: "Faturamento é o que foi vendido no mês. Receita é o que foi pago no mês, de qualquer venda.",
    conteudo: (
      <>
        <Tiles itens={[
          { rotulo: "Faturamento", valor: brl(m.faturamento), sub: `${m.vendas.length} venda(s)` },
          { rotulo: "Receita recebida", valor: brl(m.recebido), cor: CK.verde, sub: `${m.pagamentos.length} pagamento(s)` },
          { rotulo: "A receber das vendas", valor: brl(m.vendas.reduce((s, v) => s + aReceber(v), 0)) },
          { rotulo: "Em atraso", valor: brl(m.vendas.reduce((s, v) => s + v.em_atraso, 0)), cor: CK.rosa },
        ]} />
        <p className="vg-rotulo">Vendas do mês</p>
        <VendasLista vendas={m.vendas} vazio="Nenhuma venda no mês." />
        <p className="vg-rotulo">Pagamentos que entraram no mês</p>
        <PagamentosLista pagamentos={m.pagamentos} vendas={fin.vendas} />
      </>
    ),
  });
  return (
    <div className="vg-bloco p-4">
      <div className="flex flex-wrap items-start gap-2 mb-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold" style={{ color: CK.tinta }}>Resultado mensal</p>
          <p className="text-xs" style={{ color: CK.suave }}>Faturamento vendido e receita recebida em cada mês. Clique no mês para ver as vendas e os pagamentos.</p>
        </div>
        <p className="ml-auto text-[11px] flex gap-3" style={{ color: CK.suave }}>
          <span><b style={{ color: CK.laranja }}>■</b> Faturamento</span><span><b style={{ color: CK.verde }}>■</b> Receita recebida</span>
        </p>
      </div>
      {fin.carregando ? <p className="text-sm py-10 text-center" style={{ color: CK.suave }}>Lendo o Financeiro...</p> : fin.erro ? <p className="text-sm py-10 text-center" style={{ color: CK.rosa }}>Não consegui ler o Financeiro: {fin.erro}</p> : (
        <div style={{ height: 260 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={meses} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2} barCategoryGap="22%"
              onClick={(e: any) => { const m = e?.activePayload?.[0]?.payload; if (m) abrirMes(m); }} style={{ cursor: "pointer" }}>
              <CartesianGrid vertical={false} stroke="rgba(255,255,255,.07)" />
              <XAxis dataKey="mes" tick={{ fontSize: 11, fill: CK.suave }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10, fill: CK.suave }} axisLine={false} tickLine={false} width={44} tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
              <Tooltip cursor={{ fill: "rgba(255,255,255,.05)" }} contentStyle={ckTip} formatter={(v: any, nome: any) => [brl(v), nome]} />
              <Bar dataKey="faturamento" name="Faturamento" fill={CK.laranja} radius={[4, 4, 0, 0]} maxBarSize={22} />
              <Bar dataKey="recebido" name="Receita recebida" fill={CK.verde} radius={[4, 4, 0, 0]} maxBarSize={22} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      {!fin.carregando && semVinculo > 0 && (
        <p className="text-[11px] mt-2" style={{ color: CK.suave }}>{semVinculo} venda(s) desses meses não estão ligadas a uma empresa do Financeiro. A receita recebida delas não entra na barra verde.</p>
      )}
    </div>
  );
}

export { diaMes };
