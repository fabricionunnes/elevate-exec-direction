// Aba "Tráfego pago" do painel do mini-evento (04/12/2026, pedido do Fabrício): custo por lead, leads por dia, CAC,
// taxa de clique por criativo e as demais métricas, só das campanhas da turma (teste e escala).
// Meta: miniev_meta_dia, gravado pela função mini-evento de 10 em 10 minutos. Leads e vendas: CRM, ligados ao anúncio pelo id.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Info, Loader2 } from "lucide-react";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { supabase } from "@/integrations/supabase/client";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

type Num = number | string | null | undefined;
interface Anuncio {
  ad_id: string; anuncio: string; conjunto: string; campanha: string; status: string;
  gasto: Num; impressoes: Num; alcance: Num; cliques: Num; lpv: Num; leads_meta: Num; leads: Num; checkouts: Num; vendas: Num; pessoas: Num; receita: Num;
}
interface Dia { dia: string; gasto: Num; impressoes: Num; cliques: Num; lpv: Num; leads_meta: Num; leads: Num; leads_anuncio: Num; checkouts: Num; vendas: Num; pessoas: Num; receita: Num }
interface Campanha { campanha: string; gasto: Num; impressoes: Num; cliques: Num; lpv: Num; leads: Num; checkouts: Num; vendas: Num; pessoas: Num; receita: Num; ativos: number }
interface Dados {
  anuncios: Anuncio[]; campanhas: Campanha[]; dias: Dia[];
  crm: { leads: number; vendas: number; pessoas: number; receita: Num; checkouts: number };
  sem_anuncio: { leads: number; vendas: number; pessoas: number; receita: Num };
  lido_em: string | null; vivo_em: string | null; agora: string;
}

const n = (v: Num) => Number(v || 0);
const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const int = (v: number) => Math.round(v).toLocaleString("pt-BR");
const pctTxt = (v: number) => `${v.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 })}%`;
const div = (a: number, b: number) => (b > 0 ? a / b : null);
const dinheiro = (v: number | null) => (v === null ? "—" : brl(v));
const taxa = (v: number | null) => (v === null ? "—" : pctTxt(v * 100));
const vezes = (v: number | null) => (v === null ? "—" : `${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}x`);
const diaCurto = (ymd: string) => { const [, m, d] = ymd.split("-"); const w = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"][new Date(`${ymd}T12:00:00`).getDay()]; return `${w} ${d}/${m}`; };
const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "—");
const STATUS: Record<string, [string, string]> = {
  ACTIVE: ["Ativo", "bg-green-100 text-green-800"], PAUSED: ["Pausado", "bg-slate-100 text-slate-600"], CAMPAIGN_PAUSED: ["Campanha pausada", "bg-slate-100 text-slate-600"],
  ADSET_PAUSED: ["Conjunto pausado", "bg-slate-100 text-slate-600"], IN_PROCESS: ["Em análise", "bg-amber-100 text-amber-800"], PENDING_REVIEW: ["Em análise", "bg-amber-100 text-amber-800"],
  DISAPPROVED: ["Reprovado", "bg-red-100 text-red-700"], WITH_ISSUES: ["Com problema", "bg-red-100 text-red-700"],
};
const ehAtivo = (s: string) => s === "ACTIVE" || s === "IN_PROCESS" || s === "PENDING_REVIEW";
const campCurta = (c: string) => (/escala/i.test(c) ? "Escala" : /teste/i.test(c) ? "Teste" : c);

/** Métricas derivadas de qualquer linha (dia, campanha, anúncio ou total) */
function calc(x: { gasto: Num; impressoes: Num; cliques: Num; lpv: Num; leads: Num; checkouts: Num; vendas: Num; receita: Num; alcance?: Num }) {
  const g = n(x.gasto), im = n(x.impressoes), cl = n(x.cliques), lp = n(x.lpv), ld = n(x.leads), ck = n(x.checkouts), vd = n(x.vendas), rc = n(x.receita);
  return {
    g, im, cl, lp, ld, ck, vd, rc,
    ctr: div(cl, im), cpc: div(g, cl), cpm: im > 0 ? (g / im) * 1000 : null, cpv: div(g, lp), cpl: div(g, ld), cpck: div(g, ck), cac: div(g, vd),
    roas: div(rc, g), convLead: div(vd, ld), convClique: div(ld, cl), freq: x.alcance !== undefined ? div(im, n(x.alcance)) : null,
  };
}

function Card({ rotulo, valor, sub, destaque, dica }: { rotulo: string; valor: string; sub?: string; destaque?: "bom" | "ruim"; dica?: string }) {
  return (
    <div className="rounded-xl border bg-white p-4" title={dica}>
      <div className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">{rotulo}{dica && <Info className="h-3 w-3 text-slate-400" />}</div>
      <div className={`mt-1 text-2xl font-extrabold tabular-nums ${destaque === "bom" ? "text-green-700" : destaque === "ruim" ? "text-red-600" : "text-[#082B48]"}`}>{valor}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

type Coluna = { k: string; r: string; v: (a: Anuncio) => number | null; f: (v: number | null) => string; menorMelhor?: boolean };

export default function Trafego({ slug, cplMeta = 30 }: { slug: string; cplMeta?: number }) {
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [soAtivos, setSoAtivos] = useState(true);
  const [ordem, setOrdem] = useState<{ k: string; desc: boolean }>({ k: "gasto", desc: true });
  const rodando = useRef(false);

  const carregar = useCallback(async () => {
    if (rodando.current) return;
    rodando.current = true;
    try {
      const { data, error } = await db.rpc("miniev_trafego", { p_slug: slug });
      if (error) throw error;
      setD(data as Dados); setErro(null);
    } catch (e) { setErro((e as { message?: string }).message || "Não consegui ler os números."); }
    finally { rodando.current = false; }
  }, [slug]);

  useEffect(() => {
    carregar();
    const t = setInterval(() => { if (!document.hidden) carregar(); }, 60000);
    return () => clearInterval(t);
  }, [carregar]);

  const tot = useMemo(() => {
    if (!d) return null;
    const s = (k: keyof Anuncio) => d.anuncios.reduce((a, x) => a + n(x[k] as Num), 0);
    return calc({ gasto: s("gasto"), impressoes: s("impressoes"), cliques: s("cliques"), lpv: s("lpv"), leads: s("leads"), checkouts: s("checkouts"), vendas: s("vendas"), receita: s("receita") });
  }, [d]);

  const dias = useMemo(() => (d?.dias || []).map((x) => ({ ...x, ...calc({ ...x, leads: x.leads_anuncio }), rotulo: diaCurto(x.dia), leadsTodos: n(x.leads) })), [d]);
  const diasComGasto = dias.filter((x) => x.g > 0);
  const hoje = dias[dias.length - 1];

  const colunas: Coluna[] = [
    { k: "gasto", r: "Gasto", v: (a) => n(a.gasto), f: (v) => dinheiro(v) },
    { k: "impressoes", r: "Impressões", v: (a) => n(a.impressoes), f: (v) => (v === null ? "—" : int(v)) },
    { k: "freq", r: "Frequência", v: (a) => calc(a).freq, f: (v) => (v === null ? "—" : v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })), menorMelhor: true },
    { k: "cliques", r: "Cliques", v: (a) => n(a.cliques), f: (v) => (v === null ? "—" : int(v)) },
    { k: "ctr", r: "CTR", v: (a) => calc(a).ctr, f: taxa },
    { k: "cpc", r: "CPC", v: (a) => calc(a).cpc, f: dinheiro, menorMelhor: true },
    { k: "cpm", r: "CPM", v: (a) => calc(a).cpm, f: dinheiro, menorMelhor: true },
    { k: "lpv", r: "Visitas", v: (a) => n(a.lpv), f: (v) => (v === null ? "—" : int(v)) },
    { k: "leads", r: "Leads", v: (a) => n(a.leads), f: (v) => (v === null ? "—" : int(v)) },
    { k: "cpl", r: "CPL", v: (a) => calc(a).cpl, f: dinheiro, menorMelhor: true },
    { k: "checkouts", r: "Checkouts", v: (a) => n(a.checkouts), f: (v) => (v === null ? "—" : int(v)) },
    { k: "vendas", r: "Vendas", v: (a) => n(a.vendas), f: (v) => (v === null ? "—" : int(v)) },
    { k: "cac", r: "CAC", v: (a) => calc(a).cac, f: dinheiro, menorMelhor: true },
    { k: "receita", r: "Receita", v: (a) => n(a.receita), f: dinheiro },
    { k: "roas", r: "ROAS", v: (a) => calc(a).roas, f: vezes },
  ];

  const anuncios = useMemo(() => {
    if (!d) return [];
    const col = colunas.find((c) => c.k === ordem.k) || colunas[0];
    return d.anuncios.filter((a) => !soAtivos || ehAtivo(a.status)).sort((a, b) => {
      const va = col.v(a), vb = col.v(b);
      if (va === null && vb === null) return 0; if (va === null) return 1; if (vb === null) return -1;
      return ordem.desc ? vb - va : va - vb;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, soAtivos, ordem]);

  if (!d || !tot) {
    return <div className="flex items-center gap-2 rounded-xl border bg-white p-6 text-sm text-slate-500">{erro ? `Não consegui ler os números (${erro}).` : <><Loader2 className="h-4 w-4 animate-spin" /> Lendo o tráfego…</>}</div>;
  }
  if (!d.anuncios.length) {
    return <div className="rounded-xl border bg-white p-6 text-sm text-slate-600">O resultado do Meta por dia ainda não chegou. A primeira leitura sai em até 10 minutos depois que a campanha começa a rodar.</div>;
  }

  const media = diasComGasto.length ? tot.ld / diasComGasto.length : 0;
  const sem = d.sem_anuncio;

  return (
    <div className="space-y-5">
      {erro && <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900">Não consegui atualizar agora ({erro}). Os números são da última leitura.</div>}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-extrabold uppercase tracking-wide text-[#082B48]">Tráfego pago · campanhas de teste e de escala</h2>
        <span className="text-xs text-slate-500">Meta lido às {hora(d.lido_em)} (de 10 em 10 minutos). Leads e vendas vêm do CRM, pelo anúncio em que a pessoa clicou.</span>
      </div>

      {/* Investimento e mídia */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Card rotulo="Investido" valor={brl(tot.g)} sub={hoje && hoje.g > 0 ? `${brl(hoje.g)} hoje` : undefined} />
        <Card rotulo="Impressões" valor={int(tot.im)} />
        <Card rotulo="Cliques no link" valor={int(tot.cl)} sub={hoje ? `${int(hoje.cl)} hoje` : undefined} />
        <Card rotulo="CTR" valor={taxa(tot.ctr)} dica="Cliques no link divididos pelas impressões" />
        <Card rotulo="CPC" valor={dinheiro(tot.cpc)} dica="Custo por clique no link" />
        <Card rotulo="CPM" valor={dinheiro(tot.cpm)} dica="Custo por mil impressões" />
      </div>

      {/* Resultado */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Card rotulo="Leads do anúncio" valor={int(tot.ld)} sub={`${media.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} por dia de campanha`} />
        <Card rotulo="Custo por lead" valor={dinheiro(tot.cpl)} sub={`meta até ${brl(cplMeta)}`} destaque={tot.cpl === null ? undefined : tot.cpl <= cplMeta ? "bom" : "ruim"} />
        <Card rotulo="Checkouts" valor={int(tot.ck)} sub={tot.cpck !== null ? `${brl(tot.cpck)} cada` : undefined} />
        <Card rotulo="Vendas do anúncio" valor={int(tot.vd)} sub={`${taxa(tot.convLead)} dos leads`} />
        <Card rotulo="CAC" valor={dinheiro(tot.cac)} sub="investido ÷ vendas do anúncio" destaque={tot.cac === null ? undefined : tot.cac <= 97 ? "bom" : "ruim"} dica="Custo de aquisição: quanto o tráfego custou por venda que veio de anúncio" />
        <Card rotulo="ROAS" valor={vezes(tot.roas)} sub={`${brl(tot.rc)} de receita`} destaque={tot.roas === null ? undefined : tot.roas >= 1 ? "bom" : "ruim"} dica="Receita das vendas de anúncio dividida pelo investido" />
      </div>
      {sem.leads > 0 && (
        <div className="rounded-lg border bg-slate-50 px-4 py-2 text-xs text-slate-600">
          Fora do tráfego (WhatsApp, grupos, orgânico): {int(sem.leads)} lead{sem.leads === 1 ? "" : "s"}, {int(sem.vendas)} venda{sem.vendas === 1 ? "" : "s"}, {brl(n(sem.receita))}. Não entram no custo por lead, no CAC nem no ROAS acima.
        </div>
      )}

      {/* Dia a dia */}
      <div className="rounded-xl border bg-white p-4">
        <h3 className="mb-3 text-sm font-extrabold uppercase tracking-wider text-[#082B48]">Investimento e leads por dia</h3>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={dias} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="rotulo" tick={{ fontSize: 11 }} />
              <YAxis yAxisId="g" tick={{ fontSize: 11 }} tickFormatter={(v) => `R$ ${v}`} width={60} />
              <YAxis yAxisId="l" orientation="right" allowDecimals={false} tick={{ fontSize: 11 }} width={30} />
              <Tooltip formatter={(v: number, nome: string) => (nome === "Investido" ? brl(v) : int(v))} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar yAxisId="g" dataKey="g" name="Investido" fill="#082B48" radius={[4, 4, 0, 0]} />
              <Line yAxisId="l" dataKey="ld" name="Leads do anúncio" stroke="#E91D2D" strokeWidth={2.5} dot={{ r: 3 }} />
              <Line yAxisId="l" dataKey="vd" name="Vendas" stroke="#16a34a" strokeWidth={2} dot={{ r: 3 }} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[900px] text-[13px] tabular-nums">
            <thead><tr className="border-b text-left text-[11px] uppercase tracking-wider text-slate-500">
              {["Dia", "Investido", "Impressões", "Cliques", "CTR", "CPC", "Visitas", "Leads", "CPL", "Checkouts", "Vendas", "CAC", "Receita"].map((h, i) => <th key={h} className={`py-2 pr-3 ${i ? "text-right" : ""}`}>{h}</th>)}
            </tr></thead>
            <tbody>
              {[...dias].reverse().map((x) => (
                <tr key={x.dia} className="border-b last:border-0">
                  <td className="py-1.5 pr-3 font-semibold text-[#082B48]">{x.rotulo}</td>
                  <td className="pr-3 text-right">{brl(x.g)}</td><td className="pr-3 text-right">{int(x.im)}</td><td className="pr-3 text-right">{int(x.cl)}</td>
                  <td className="pr-3 text-right">{taxa(x.ctr)}</td><td className="pr-3 text-right">{dinheiro(x.cpc)}</td><td className="pr-3 text-right">{int(x.lp)}</td>
                  <td className="pr-3 text-right font-bold">{int(x.ld)}{x.leadsTodos > x.ld && <span className="font-normal text-slate-400"> +{x.leadsTodos - x.ld}</span>}</td>
                  <td className={`pr-3 text-right ${x.cpl !== null && x.cpl > cplMeta ? "text-red-600" : ""}`}>{dinheiro(x.cpl)}</td>
                  <td className="pr-3 text-right">{int(x.ck)}</td><td className="pr-3 text-right font-bold">{int(x.vd)}</td>
                  <td className="pr-3 text-right">{dinheiro(x.cac)}</td><td className="pr-3 text-right">{brl(x.rc)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[11px] text-slate-500">Leads e CPL contam só quem veio de anúncio; o "+N" cinza são leads do dia que vieram por outro caminho. Vendas pelo dia do pagamento.</p>
        </div>
      </div>

      {/* Por campanha */}
      <div className="rounded-xl border bg-white p-4">
        <h3 className="mb-3 text-sm font-extrabold uppercase tracking-wider text-[#082B48]">Por campanha</h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[800px] text-[13px] tabular-nums">
            <thead><tr className="border-b text-left text-[11px] uppercase tracking-wider text-slate-500">
              {["Campanha", "Investido", "CTR", "CPC", "CPM", "Leads", "CPL", "Vendas", "CAC", "ROAS"].map((h, i) => <th key={h} className={`py-2 pr-3 ${i ? "text-right" : ""}`}>{h}</th>)}
            </tr></thead>
            <tbody>
              {d.campanhas.map((c) => { const m = calc(c); return (
                <tr key={c.campanha} className="border-b last:border-0">
                  <td className="py-1.5 pr-3 font-semibold text-[#082B48]">{campCurta(c.campanha)} <span className="text-xs font-normal text-slate-400">· {c.ativos} ativo{c.ativos === 1 ? "" : "s"}</span></td>
                  <td className="pr-3 text-right">{brl(m.g)}</td><td className="pr-3 text-right">{taxa(m.ctr)}</td><td className="pr-3 text-right">{dinheiro(m.cpc)}</td>
                  <td className="pr-3 text-right">{dinheiro(m.cpm)}</td><td className="pr-3 text-right font-bold">{int(m.ld)}</td><td className="pr-3 text-right">{dinheiro(m.cpl)}</td>
                  <td className="pr-3 text-right font-bold">{int(m.vd)}</td><td className="pr-3 text-right">{dinheiro(m.cac)}</td><td className="pr-3 text-right">{vezes(m.roas)}</td>
                </tr>); })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Por criativo */}
      <div className="rounded-xl border bg-white p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold uppercase tracking-wider text-[#082B48]">Por criativo</h3>
          <div className="flex gap-1">
            {([[true, "Só os ativos"], [false, "Todos"]] as const).map(([v, r]) => (
              <button key={r} onClick={() => setSoAtivos(v)} className={`rounded-md px-3 py-1 text-xs font-bold ${soAtivos === v ? "bg-[#082B48] text-white" : "border bg-white text-[#082B48]"}`}>{r}</button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1300px] text-[13px] tabular-nums">
            <thead><tr className="border-b text-left text-[11px] uppercase tracking-wider text-slate-500">
              <th className="py-2 pr-3">Anúncio</th>
              {colunas.map((c) => (
                <th key={c.k} className="cursor-pointer select-none whitespace-nowrap py-2 pr-3 text-right hover:text-[#082B48]" onClick={() => setOrdem((o) => ({ k: c.k, desc: o.k === c.k ? !o.desc : !c.menorMelhor }))}>
                  {c.r}{ordem.k === c.k && (ordem.desc ? <ArrowDown className="ml-0.5 inline h-3 w-3" /> : <ArrowUp className="ml-0.5 inline h-3 w-3" />)}
                </th>
              ))}
            </tr></thead>
            <tbody>
              {anuncios.map((a) => {
                const [st, cor] = STATUS[a.status] || [a.status.toLowerCase(), "bg-slate-100 text-slate-600"];
                return (
                  <tr key={a.ad_id} className="border-b align-top last:border-0">
                    <td className="py-2 pr-3">
                      <div className="font-semibold text-[#082B48]">{a.anuncio}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                        <span className={`rounded px-1.5 py-0.5 font-bold ${cor}`}>{st}</span>{campCurta(a.campanha)} · {a.conjunto}
                      </div>
                    </td>
                    {colunas.map((c) => {
                      const v = c.v(a);
                      const ruim = (c.k === "cpl" && v !== null && v > cplMeta) || (c.k === "cac" && v !== null && v > 97);
                      return <td key={c.k} className={`whitespace-nowrap py-2 pr-3 text-right ${["leads", "vendas"].includes(c.k) ? "font-bold" : ""} ${ruim ? "text-red-600" : ""}`}>{c.f(v)}</td>;
                    })}
                  </tr>
                );
              })}
              {!anuncios.length && <tr><td colSpan={colunas.length + 1} className="py-4 text-center text-sm text-slate-500">Nenhum anúncio ativo agora.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] text-slate-500">Clique no nome da coluna pra ordenar. Visitas = página carregada depois do clique. CAC e CPL em vermelho quando passam do preço do ingresso (R$ 97) e da meta de {brl(cplMeta)}. Frequência = impressões ÷ pessoas alcançadas.</p>
      </div>
    </div>
  );
}
