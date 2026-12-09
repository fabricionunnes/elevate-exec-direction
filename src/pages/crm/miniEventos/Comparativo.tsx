// "Todos os eventos" (09/12/2026): uma linha por evento, lado a lado, e quem entrou por um evento e comprou outro.
// Lê a RPC miniev_comparativo (só master).
import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
type Num = number | string | null;
interface Linha {
  slug: string; nome: string; data_evento: string; horario: string; cidade: string; vagas: number; preco: Num;
  leads: number; novos: number; completos: number; checkouts: number; compras: number; pessoas: number; receita: Num; presentes: number;
  gasto: Num; impressoes: Num; cliques: Num; calls: number; fechados: number;
}
interface Par { de: string; de_nome: string; de_data: string; para: string; para_nome: string; para_data: string; leads: number; compraram: number; recompra: number }
interface Dados { turmas: Linha[]; cruzado: Par[]; repetiram: { nome: string; eventos: number; receita: Num }[]; agora: string }

const n = (v: Num) => Number(v || 0);
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: v % 1 ? 2 : 0 });
const pct = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : "sem dado");
const dia = (ymd: string) => `${ymd.slice(8)}/${ymd.slice(5, 7)}`;
const ou = (ok: boolean, txt: string) => (ok ? txt : "sem dado");

export default function Comparativo({ onAbrir }: { onAbrir: (slug: string) => void }) {
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [lendo, setLendo] = useState(false);

  const carregar = useCallback(async () => {
    setLendo(true);
    const { data, error } = await db.rpc("miniev_comparativo");
    setLendo(false);
    if (error) { setErro(error.message); return; }
    setD(data as Dados); setErro(null);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  if (!d) return <div className="p-8 text-center text-slate-500">{erro ? <p className="font-semibold text-red-600">{erro}</p> : <Loader2 className="mx-auto h-6 w-6 animate-spin" />}</div>;

  const T = d.turmas;
  const soma = (f: (x: Linha) => number) => T.reduce((s, x) => s + f(x), 0);
  const tot = { leads: soma((x) => x.leads), compras: soma((x) => x.compras), pessoas: soma((x) => x.pessoas), receita: soma((x) => n(x.receita)), gasto: soma((x) => n(x.gasto)), calls: soma((x) => x.calls), fechados: soma((x) => x.fechados) };
  const linhas: { rotulo: string; v: (x: Linha) => string; melhor?: "maior" | "menor"; num?: (x: Linha) => number | null }[] = [
    { rotulo: "Gasto em tráfego", v: (x) => brl(n(x.gasto)) },
    { rotulo: "Taxa de clique no link", v: (x) => pct(n(x.cliques), n(x.impressoes)), melhor: "maior", num: (x) => (n(x.impressoes) ? n(x.cliques) / n(x.impressoes) : null) },
    { rotulo: "Leads", v: (x) => String(x.leads) },
    { rotulo: "Leads novos (entraram por este evento)", v: (x) => String(x.novos) },
    { rotulo: "Clique que virou lead", v: (x) => pct(x.novos, n(x.cliques)), melhor: "maior", num: (x) => (n(x.cliques) ? x.novos / n(x.cliques) : null) },
    { rotulo: "Custo por lead", v: (x) => ou(x.novos > 0, brl(n(x.gasto) / Math.max(1, x.novos))), melhor: "menor", num: (x) => (x.novos ? n(x.gasto) / x.novos : null) },
    { rotulo: "Formulário completo", v: (x) => String(x.completos) },
    { rotulo: "Abriram o pagamento", v: (x) => String(x.checkouts) },
    { rotulo: "Compras", v: (x) => String(x.compras) },
    { rotulo: "Pessoas (com acompanhante)", v: (x) => `${x.pessoas} de ${x.vagas}` },
    { rotulo: "Lead que comprou", v: (x) => pct(x.compras, x.leads), melhor: "maior", num: (x) => (x.leads ? x.compras / x.leads : null) },
    { rotulo: "Custo por compra", v: (x) => ou(x.compras > 0, brl(n(x.gasto) / Math.max(1, x.compras))), melhor: "menor", num: (x) => (x.compras ? n(x.gasto) / x.compras : null) },
    { rotulo: "Receita de ingresso", v: (x) => brl(n(x.receita)) },
    { rotulo: "Saldo (receita menos tráfego)", v: (x) => brl(n(x.receita) - n(x.gasto)) },
    { rotulo: "Presentes no dia", v: (x) => `${x.presentes} (${pct(x.presentes, x.pessoas)})` },
    { rotulo: "Calls marcadas", v: (x) => String(x.calls) },
    { rotulo: "Mastermind fechado", v: (x) => String(x.fechados) },
  ];
  const campeao = (l: (typeof linhas)[number]) => {
    if (!l.melhor || !l.num || T.length < 2) return null;
    const vals = T.map((x) => ({ slug: x.slug, v: l.num!(x) })).filter((x) => x.v !== null) as { slug: string; v: number }[];
    if (vals.length < 2) return null;
    return vals.sort((a, b) => (l.melhor === "maior" ? b.v - a.v : a.v - b.v))[0].slug;
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        {[["Eventos", String(T.length)], ["Leads", String(tot.leads)], ["Compras", String(tot.compras)], ["Pessoas", String(tot.pessoas)], ["Gasto", brl(tot.gasto)], ["Receita", brl(tot.receita)], ["Mastermind fechado", String(tot.fechados)]].map(([r, v]) => (
          <div key={r} className="rounded-xl border bg-white p-4">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{r}</div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums text-[#082B48]">{v}</div>
          </div>
        ))}
      </div>

      <div className="rounded-xl border bg-white p-4">
        <div className="mb-3 flex items-center gap-3">
          <h2 className="mr-auto text-sm font-extrabold uppercase tracking-wider text-[#082B48]">Evento por evento</h2>
          <button onClick={carregar} className="inline-flex h-8 items-center gap-1.5 rounded-md border bg-white px-3 text-xs font-semibold text-[#082B48]">
            {lendo ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Atualizar
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left">
                <th className="py-2 pr-3 text-xs font-bold uppercase tracking-wider text-slate-500">Indicador</th>
                {T.map((x) => (
                  <th key={x.slug} className="px-3 py-2 text-right">
                    <button onClick={() => onAbrir(x.slug)} className="font-extrabold text-[#082B48] underline decoration-slate-300 underline-offset-2 hover:decoration-[#E91D2D]" title="Abrir só este evento">{dia(x.data_evento)}</button>
                    <div className="text-[11px] font-medium text-slate-500">{x.cidade}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => {
                const c = campeao(l);
                return (
                  <tr key={l.rotulo} className="border-b last:border-0">
                    <td className="py-2 pr-3 text-slate-700">{l.rotulo}</td>
                    {T.map((x) => <td key={x.slug} className={`px-3 py-2 text-right font-semibold tabular-nums ${c === x.slug ? "text-green-700" : "text-[#082B48]"}`}>{l.v(x)}</td>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {T.length < 2 && <p className="mt-3 text-xs text-slate-500">Com um evento só ainda não há comparação. Quando o próximo abrir, ele entra aqui ao lado, com o melhor número de cada linha em verde.</p>}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="rounded-xl border bg-white p-4">
          <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#082B48]">De um evento pro outro</h2>
          <p className="mb-3 text-xs text-slate-500">Lead que entrou por um evento e apareceu em outro: quantos voltaram, quantos compraram e quantos já tinham comprado o primeiro.</p>
          {d.cruzado.length === 0 ? <p className="text-sm text-slate-500">Ninguém passou de um evento pra outro ainda.</p> : (
            <table className="w-full text-sm">
              <thead><tr className="border-b text-left text-xs font-bold uppercase tracking-wider text-slate-500"><th className="py-2">Entrou pelo</th><th>Foi pro</th><th className="text-right">Leads</th><th className="text-right">Compraram</th><th className="text-right">Já tinham comprado</th></tr></thead>
              <tbody>
                {d.cruzado.map((x) => (
                  <tr key={`${x.de}>${x.para}`} className="border-b last:border-0">
                    <td className="py-2 font-semibold text-[#082B48]">{dia(x.de_data)}</td>
                    <td className="font-semibold text-[#082B48]">{dia(x.para_data)}</td>
                    <td className="text-right tabular-nums">{x.leads}</td>
                    <td className="text-right font-bold tabular-nums text-green-700">{x.compraram} <span className="font-medium text-slate-400">({pct(x.compraram, x.leads)})</span></td>
                    <td className="text-right tabular-nums">{x.recompra}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="rounded-xl border bg-white p-4">
          <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#082B48]">Quem comprou mais de um evento</h2>
          <p className="mb-3 text-xs text-slate-500">Mesma pessoa com ingresso pago em eventos diferentes.</p>
          {d.repetiram.length === 0 ? <p className="text-sm text-slate-500">Ninguém repetiu ainda.</p> : (
            <ul className="divide-y text-sm">
              {d.repetiram.map((x) => <li key={x.nome} className="flex items-center gap-3 py-2"><span className="mr-auto font-semibold text-[#082B48]">{x.nome}</span><span className="text-slate-600">{x.eventos} eventos</span><span className="font-bold tabular-nums">{brl(n(x.receita))}</span></li>)}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
