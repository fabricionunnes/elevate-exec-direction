// Página (promessa) e criativos campeões do teste, lado a lado, com o ranking completo logo abaixo.
// Regra do método: vence quem tem mais clique no link; empate desempata na taxa de clique.
import { Trophy, ExternalLink } from "lucide-react";
import { PROMESSAS } from "./Playbook";

type Num = number | string | null;
export interface AnuncioPainel { anuncio: string; conjunto: string; gasto: Num; cliques: Num; impressoes: Num; leads: number; vendas: number }
export interface PaginaPainel { p: number; captura: number; venda: number; leads: number; completos: number; checkouts: number; pagos: number }

const n = (v: Num) => Number(v || 0);
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });
const pct = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : "0%");
const CRIATIVO: Record<string, string> = { VIDEO: "Vídeo do evento", "IMAGEM 1": "Imagem 1 · fundo azul", "IMAGEM 2": "Imagem 2 · fundo claro" };

interface Linha { chave: string; nome: string; detalhe?: string; gasto: number; cliques: number; impressoes: number; leads: number; pagos: number; visitas?: number }
const ordena = (a: Linha, b: Linha) => b.cliques - a.cliques || b.cliques / (b.impressoes || 1) - a.cliques / (a.impressoes || 1) || b.impressoes - a.impressoes;

function Metrica({ rotulo, valor }: { rotulo: string; valor: string | number }) {
  return (
    <div className="min-w-0 rounded-lg bg-white/10 px-2 py-2 sm:px-3">
      <div className="whitespace-nowrap text-base font-extrabold tabular-nums leading-tight sm:text-xl">{typeof valor === "number" ? valor.toLocaleString("pt-BR") : valor}</div>
      <div className="text-[9px] font-bold uppercase leading-tight tracking-wide text-white/70 sm:text-[10px] sm:tracking-wider">{rotulo}</div>
    </div>
  );
}

function Ranking({ titulo, linhas, max, extra }: { titulo: string; linhas: Linha[]; max: number; extra?: (l: Linha) => string }) {
  return (
    <div className="rounded-xl border bg-white p-4">
      <h3 className="mb-3 text-sm font-extrabold uppercase tracking-wider text-[#082B48]">{titulo}</h3>
      <div className="space-y-2">
        {linhas.map((l, i) => (
          <div key={l.chave}>
            <div className="flex items-baseline gap-2 text-[13px]">
              <span className={`w-5 shrink-0 text-right font-extrabold tabular-nums ${i === 0 && l.cliques > 0 ? "text-[#E91D2D]" : "text-slate-400"}`}>{i + 1}</span>
              <span className={`min-w-0 truncate ${i === 0 && l.cliques > 0 ? "font-extrabold text-[#082B48]" : "font-semibold text-slate-700"}`}>{l.nome}</span>
              <span className="ml-auto shrink-0 font-extrabold tabular-nums text-[#082B48]">{l.cliques}<span className="font-medium text-slate-400"> cliques</span></span>
            </div>
            <div className="ml-7 mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full transition-all duration-700" style={{ width: `${max > 0 ? (l.cliques / max) * 100 : 0}%`, background: i === 0 ? "linear-gradient(90deg,#E91D2D,#CC572D)" : "#082B48" }} />
            </div>
            <div className="ml-7 mt-0.5 text-[11px] text-slate-500">
              Taxa de clique {pct(l.cliques, l.impressoes)} · {l.cliques ? `${brl(l.gasto / l.cliques)} por clique` : "sem clique"} · gasto {brl(l.gasto)}{extra ? ` · ${extra(l)}` : ""}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Campeoes({ anuncios, paginas, slug }: { anuncios: AnuncioPainel[]; paginas: PaginaPainel[]; slug: string }) {
  const prom = new Map<number, Linha>(), cri = new Map<string, Linha>(), ads: Linha[] = [];
  for (const a of anuncios) {
    const m = /^P(\d{1,2})\b(.*?)(?:\|\s*(.+))?$/.exec(a.anuncio || "");
    const num = m ? Number(m[1]) : 0, tipo = (m?.[3] || "").trim().toUpperCase();
    const g = n(a.gasto), c = n(a.cliques), im = n(a.impressoes);
    if (num) {
      const pg = paginas.find((x) => x.p === num);
      const o = prom.get(num) || { chave: String(num), nome: `P${String(num).padStart(2, "0")} · ${PROMESSAS[num - 1]?.[0] || a.conjunto}`, detalhe: PROMESSAS[num - 1]?.[1], gasto: 0, cliques: 0, impressoes: 0, leads: pg?.leads || 0, pagos: pg?.pagos || 0, visitas: pg?.captura || 0 };
      o.gasto += g; o.cliques += c; o.impressoes += im; prom.set(num, o);
    }
    if (tipo) {
      const o = cri.get(tipo) || { chave: tipo, nome: CRIATIVO[tipo] || tipo, gasto: 0, cliques: 0, impressoes: 0, leads: 0, pagos: 0 };
      o.gasto += g; o.cliques += c; o.impressoes += im; o.leads += a.leads; o.pagos += a.vendas; cri.set(tipo, o);
    }
    ads.push({ chave: a.anuncio, nome: num ? `P${String(num).padStart(2, "0")} · ${PROMESSAS[num - 1]?.[0] || ""} · ${CRIATIVO[tipo] || tipo}` : a.anuncio, gasto: g, cliques: c, impressoes: im, leads: a.leads, pagos: a.vendas });
  }
  const promessas = [...prom.values()].sort(ordena), criativos = [...cri.values()].sort(ordena), top = [...ads].sort(ordena).slice(0, 5);
  const total = promessas.reduce((s, l) => s + l.cliques, 0);
  const p1 = promessas[0], c1 = criativos[0], a1 = top[0];
  const temLider = total > 0 && !!p1 && !!c1;
  const empateP = temLider && promessas[1]?.cliques === p1.cliques, empateC = temLider && criativos[1]?.cliques === c1.cliques;

  if (!anuncios.length) return null;
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-base font-extrabold uppercase tracking-wide text-[#082B48]">Campeões do teste</h2>
        <span className="text-xs text-slate-500">Ranking ao vivo: o Meta é lido de 2 em 2 minutos e a ordem muda sozinha. Vence quem tem mais clique no link; empate desempata na taxa de clique.</span>
        {temLider && total < 100 && <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-extrabold text-amber-800">PARCIAL · só {total} cliques até agora</span>}
      </div>

      {!temLider ? (
        <div className="rounded-xl border bg-white p-4 text-sm text-slate-500">Ainda sem clique. Assim que os anúncios rodarem, a página e o criativo que estiverem na frente aparecem aqui.</div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="rounded-2xl p-5 text-white shadow-sm" style={{ background: "linear-gradient(135deg,#082B48,#0d3d66)" }}>
            <div className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.18em] text-white/70"><Trophy className="h-4 w-4 text-[#ffb020]" /> Página campeã{empateP ? " · empate em cliques" : ""}</div>
            <div className="mt-2 text-2xl font-extrabold leading-tight">{p1.nome}</div>
            {p1.detalhe && <div className="mt-1 text-sm leading-snug text-white/85">"{p1.detalhe}"</div>}
            <div className="mt-4 grid grid-cols-3 gap-2">
              <Metrica rotulo="Cliques" valor={p1.cliques} /><Metrica rotulo="Taxa de clique" valor={pct(p1.cliques, p1.impressoes)} /><Metrica rotulo="Por clique" valor={brl(p1.gasto / p1.cliques)} />
              <Metrica rotulo="Visitas na página" valor={p1.visitas || 0} /><Metrica rotulo="Leads" valor={p1.leads} /><Metrica rotulo="Ingressos" valor={p1.pagos} />
            </div>
            <a href={`/evento/inscricao/?p=${p1.chave}&t=${slug}`} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-white underline">Abrir a página <ExternalLink className="h-3 w-3" /></a>
          </div>
          <div className="rounded-2xl p-5 text-white shadow-sm" style={{ background: "linear-gradient(135deg,#E91D2D,#CC572D)" }}>
            <div className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.18em] text-white/80"><Trophy className="h-4 w-4 text-white" /> Criativo campeão{empateC ? " · empate em cliques" : ""}</div>
            <div className="mt-2 text-2xl font-extrabold leading-tight">{c1.nome}</div>
            <div className="mt-1 text-sm leading-snug text-white/90">Somando as {promessas.length} promessas em que ele roda.</div>
            <div className="mt-4 grid grid-cols-3 gap-2">
              <Metrica rotulo="Cliques" valor={c1.cliques} /><Metrica rotulo="Taxa de clique" valor={pct(c1.cliques, c1.impressoes)} /><Metrica rotulo="Por clique" valor={c1.cliques ? brl(c1.gasto / c1.cliques) : "-"} />
            </div>
            {a1 && a1.cliques > 0 && (
              <div className="mt-3 rounded-lg bg-white/15 px-3 py-2 text-[13px]"><b>Melhor anúncio sozinho:</b> {a1.nome} · {a1.cliques} cliques · taxa de clique {pct(a1.cliques, a1.impressoes)}</div>
            )}
          </div>
        </div>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        <Ranking titulo="Ranking das páginas (promessas)" linhas={promessas} max={p1?.cliques || 0} extra={(l) => `${l.visitas || 0} visitas, ${l.leads} leads`} />
        <div className="space-y-3">
          <Ranking titulo="Ranking dos criativos" linhas={criativos} max={c1?.cliques || 0} />
          <Ranking titulo="Os 5 melhores anúncios" linhas={top} max={a1?.cliques || 0} />
        </div>
      </div>
    </section>
  );
}
