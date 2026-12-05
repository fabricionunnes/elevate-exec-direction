// Desenho do funil de mini-eventos com o número ao vivo de cada etapa.
// 05/12/2026 (Fabrício: "queria ver se estamos dentro do projetado em cada métrica" e "tá muito amador, parece um jogo"):
// placar no topo com realizado, projetado até agora, meta final e projeção de fechamento; visual sóbrio, sem caixas coloridas.
// Projetado: tráfego (cliques, leads, página, gasto) cresce em linha reta do início do teste até o fim da venda;
// ingressos seguem a curva da turma (vendas por dia); checkout acompanha a curva dos ingressos.
import type { CSSProperties, ReactNode } from "react";
import { ChevronDown, ChevronRight, ChevronUp } from "lucide-react";

export interface DesenhoDados {
  cidade: string; dataEv: string; horario: string; preco: number; vagas: number;
  cliques: number; gasto: number; receita: number; leads: number; pagina: number; checkout: number; ingressos: number; presentes: number;
  semAbordagem: number; naoComprou: number; pagouFaltou: number; presencaConfirmada: number;
  callsAgendadas: number; callsRealizadas: number; fechados: number;
  metas: Record<string, number>;
  vencedora: string | null; conjuntos: number; anuncios: number;
  dias: { ymd: string; rotulo: string; vendas: number; ref: number | null }[]; maxDia: number;
  vendaDesde?: string | null; vendaAte?: string | null; dataEvento?: string; teto?: number;
}

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const num = (v: number) => Math.round(v).toLocaleString("pt-BR");
const pctTxt = (v: number | null) => (v === null ? "—" : `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`);
const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);
const NAVY = "#082B48";

// ---------- ritmo ----------
type Status = "ok" | "perto" | "atras" | "espera";
const STATUS: Record<Status, { txt: string; cls: string; dot: string }> = {
  ok: { txt: "No ritmo", cls: "text-emerald-700 bg-emerald-50 ring-emerald-200", dot: "bg-emerald-500" },
  perto: { txt: "Perto", cls: "text-amber-700 bg-amber-50 ring-amber-200", dot: "bg-amber-500" },
  atras: { txt: "Atrás", cls: "text-rose-700 bg-rose-50 ring-rose-200", dot: "bg-rose-500" },
  espera: { txt: "Depois do evento", cls: "text-slate-500 bg-slate-50 ring-slate-200", dot: "bg-slate-300" },
};
// maior é melhor: real contra o projetado; menor é melhor (custos): real contra o limite
function status(real: number, alvo: number, menorMelhor = false): Status {
  if (!(alvo > 0)) return "espera";
  const r = menorMelhor ? (real > 0 ? alvo / real : 1) : real / alvo;
  return r >= 1 ? "ok" : r >= 0.85 ? "perto" : "atras";
}
function Pill({ s }: { s: Status }) {
  const x = STATUS[s];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${x.cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${x.dot}`} />{x.txt}
    </span>
  );
}
// barra: preenchimento = realizado sobre a meta final; traço = onde deveria estar agora
function Barra({ real, projetado, meta, s }: { real: number; projetado: number; meta: number; s: Status }) {
  const w = meta > 0 ? Math.min(100, (real / meta) * 100) : 0;
  const mk = meta > 0 ? Math.min(100, (projetado / meta) * 100) : 0;
  const cor = s === "ok" ? "bg-emerald-500" : s === "perto" ? "bg-amber-500" : s === "atras" ? "bg-rose-500" : "bg-slate-300";
  return (
    <div className="relative h-1.5 w-full min-w-[120px] rounded-full bg-slate-100">
      <div className={`absolute inset-y-0 left-0 rounded-full ${cor}`} style={{ width: `${w}%` }} />
      {meta > 0 && <div className="absolute -top-1 h-3.5 w-px bg-slate-700" style={{ left: `${mk}%` }} title="Projetado até agora" />}
    </div>
  );
}

function hojeSP() { return new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }); }
function horaSP() {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date());
  return Number(p.find((x) => x.type === "hour")?.value || 0) + Number(p.find((x) => x.type === "minute")?.value || 0) / 60;
}

function calcularRitmo(d: DesenhoDados) {
  const m = d.metas || {};
  const agora = Date.now();
  const desde = d.vendaDesde ? new Date(`${d.vendaDesde}T00:00:00-03:00`).getTime() : null;
  const iniTrafego = desde !== null ? desde - 2 * 86400000 : null; // o teste de promessa roda nos 2 dias antes da venda abrir
  const fim = d.vendaAte ? new Date(d.vendaAte).getTime() : d.dataEvento ? new Date(`${d.dataEvento}T00:00:00-03:00`).getTime() : null;
  const fT = iniTrafego !== null && fim !== null && fim > iniTrafego ? Math.min(1, Math.max(0, (agora - iniTrafego) / (fim - iniTrafego))) : 0;
  // curva dos ingressos: dias passados inteiros + a parte do dia de hoje (até as 18h no último dia)
  const hoje = hojeSP(), h = horaSP();
  const totalCurva = d.dias.reduce((s, x) => s + (x.ref || 0), 0) || m.ingressos || d.vagas || 0;
  let esperado = 0, restante = 0;
  d.dias.forEach((x, i) => {
    const ref = x.ref || 0;
    const ultimo = i === d.dias.length - 1;
    if (x.ymd < hoje) esperado += ref;
    else if (x.ymd === hoje) { const f = Math.min(1, h / (ultimo ? 18 : 24)); esperado += ref * f; restante += ref * (1 - f); }
    else restante += ref;
  });
  const fCurva = totalCurva > 0 ? esperado / totalCurva : 0;
  const metaIng = m.ingressos ?? d.vagas;
  const teto = d.teto || 0;
  const linhas: { nome: string; ajuda: string; real: number; proj: number; meta: number; fecha: number; fmt: (v: number) => string; s: Status; menor?: boolean }[] = [];
  const lin = (nome: string, ajuda: string, real: number, meta: number, f: number, fmt = num) => {
    const proj = meta * f;
    linhas.push({ nome, ajuda, real, proj, meta, fecha: f > 0.05 ? real / f : real, fmt, s: f > 0 ? status(real, proj) : "espera" });
  };
  lin("Cliques no link", "Meta, desde o teste de promessa", d.cliques, m.cliques || 0, fT);
  lin("Leads", "Formulário preenchido", d.leads, m.leads || 0, fT);
  lin("Página de venda", "Leads que abriram a página do ingresso", d.pagina, m.pagina || 0, fT);
  lin("Checkout", "Começaram o pagamento", d.checkout, m.checkout || 0, fCurva);
  const projIng = metaIng * fCurva;
  linhas.push({ nome: "Ingressos", ajuda: "Pessoas com ingresso pago, pela curva de vendas", real: d.ingressos, proj: projIng, meta: metaIng, fecha: d.ingressos + restante * (metaIng / (totalCurva || metaIng)), fmt: num, s: fCurva > 0 ? status(d.ingressos, projIng) : "espera" });
  const custos = teto > 0 ? [
    { nome: "Investimento", ajuda: `Teto de ${brl(teto)}`, real: d.gasto, proj: teto * fT, meta: teto, fecha: fT > 0.05 ? d.gasto / fT : d.gasto, fmt: brl, s: fT > 0 ? status(d.gasto, teto * fT, true) : "espera" as Status, menor: true },
    { nome: "Custo por lead", ajuda: "Limite = teto dividido pela meta de leads", real: d.leads ? d.gasto / d.leads : 0, proj: teto / (m.leads || 1), meta: teto / (m.leads || 1), fecha: 0, fmt: brl, s: d.leads ? status(d.gasto / d.leads, teto / (m.leads || 1), true) : "espera" as Status, menor: true },
    { nome: "Custo por ingresso", ajuda: `Limite = teto dividido por ${metaIng} ingressos`, real: d.ingressos ? d.gasto / d.ingressos : 0, proj: teto / (metaIng || 1), meta: teto / (metaIng || 1), fecha: 0, fmt: brl, s: d.ingressos ? status(d.gasto / d.ingressos, teto / (metaIng || 1), true) : "espera" as Status, menor: true },
  ] : [];
  const taxas = [
    { de: "Clique", para: "lead", real: pct(d.leads, d.cliques), meta: 10 },
    { de: "Lead", para: "página de venda", real: pct(d.pagina, d.leads), meta: 90 },
    { de: "Página", para: "checkout", real: pct(d.checkout, d.pagina), meta: 50 },
    { de: "Lead", para: "ingresso", real: pct(d.ingressos, d.leads), meta: 25 },
    { de: "Checkout", para: "ingresso", real: pct(d.ingressos, d.checkout), meta: metaIng && m.checkout ? (metaIng / m.checkout) * 100 : 55 },
  ];
  const diaN = d.dias.findIndex((x) => x.ymd === hoje);
  return { linhas, custos, taxas, fT, fCurva, diaN: diaN >= 0 ? diaN + 1 : null, totalDias: d.dias.length };
}

function Placar({ d }: { d: DesenhoDados }) {
  const r = calcularRitmo(d);
  const todas = [...r.linhas, ...r.custos];
  const conta = (s: Status) => todas.filter((x) => x.s === s).length;
  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 px-5 py-4">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">Ritmo da turma</div>
          <h2 className="mt-0.5 text-[17px] font-semibold text-slate-900">Realizado contra o projetado</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {r.diaN ? `Dia ${r.diaN} de ${r.totalDias} da venda · ` : ""}{Math.round(r.fT * 100)}% do período de tráfego · {Math.round(r.fCurva * 100)}% da curva de vendas
          </p>
        </div>
        <div className="flex gap-2">
          {(["ok", "perto", "atras"] as Status[]).map((s) => (
            <div key={s} className="min-w-[92px] rounded-lg border border-slate-200 px-3 py-2">
              <div className="text-xl font-semibold tabular-nums text-slate-900">{conta(s)}</div>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500"><span className={`h-1.5 w-1.5 rounded-full ${STATUS[s].dot}`} />{STATUS[s].txt}</div>
            </div>
          ))}
        </div>
      </header>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <th className="px-5 py-2.5">Métrica</th>
              <th className="px-3 py-2.5 text-right">Realizado</th>
              <th className="px-3 py-2.5 text-right">Projetado agora</th>
              <th className="px-3 py-2.5 text-right">Meta final</th>
              <th className="px-3 py-2.5 w-[200px]">Andamento</th>
              <th className="px-3 py-2.5 text-right">Fecha em</th>
              <th className="px-5 py-2.5 text-right">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {r.linhas.map((x) => (
              <tr key={x.nome} className="hover:bg-slate-50/60">
                <td className="px-5 py-3"><div className="font-medium text-slate-900">{x.nome}</div><div className="text-[11.5px] text-slate-500">{x.ajuda}</div></td>
                <td className="px-3 py-3 text-right text-base font-semibold tabular-nums text-slate-900">{x.fmt(x.real)}</td>
                <td className="px-3 py-3 text-right tabular-nums text-slate-600">{x.fmt(x.proj)}</td>
                <td className="px-3 py-3 text-right tabular-nums text-slate-400">{x.fmt(x.meta)}</td>
                <td className="px-3 py-3"><Barra real={x.real} projetado={x.proj} meta={x.meta} s={x.s} /></td>
                <td className="px-3 py-3 text-right tabular-nums text-slate-600">≈ {x.fmt(x.fecha)}</td>
                <td className="px-5 py-3 text-right"><Pill s={x.s} /></td>
              </tr>
            ))}
            {r.custos.length > 0 && (
              <tr><td colSpan={7} className="bg-slate-50 px-5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Custos · quanto menor, melhor</td></tr>
            )}
            {r.custos.map((x) => (
              <tr key={x.nome} className="hover:bg-slate-50/60">
                <td className="px-5 py-3"><div className="font-medium text-slate-900">{x.nome}</div><div className="text-[11.5px] text-slate-500">{x.ajuda}</div></td>
                <td className="px-3 py-3 text-right text-base font-semibold tabular-nums text-slate-900">{x.real ? x.fmt(x.real) : "—"}</td>
                <td className="px-3 py-3 text-right tabular-nums text-slate-600">{x.nome === "Investimento" ? x.fmt(x.proj) : `até ${x.fmt(x.proj)}`}</td>
                <td className="px-3 py-3 text-right tabular-nums text-slate-400">{x.nome === "Investimento" ? x.fmt(x.meta) : "—"}</td>
                <td className="px-3 py-3">{x.nome === "Investimento" ? <Barra real={x.real} projetado={x.proj} meta={x.meta} s={x.s} /> : null}</td>
                <td className="px-3 py-3 text-right tabular-nums text-slate-600">{x.nome === "Investimento" ? `≈ ${x.fmt(x.fecha)}` : ""}</td>
                <td className="px-5 py-3 text-right"><Pill s={x.s} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid gap-px border-t border-slate-200 bg-slate-200 sm:grid-cols-5">
        {r.taxas.map((t) => {
          const s: Status = t.real === null ? "espera" : status(t.real, t.meta);
          return (
            <div key={t.de + t.para} className="bg-white px-5 py-3">
              <div className="text-[11px] text-slate-500">{t.de} → {t.para}</div>
              <div className="mt-0.5 flex items-baseline gap-2">
                <span className="text-lg font-semibold tabular-nums text-slate-900">{pctTxt(t.real)}</span>
                <span className="text-[11px] text-slate-400">meta {pctTxt(t.meta)}</span>
              </div>
              <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500"><span className={`h-1.5 w-1.5 rounded-full ${STATUS[s].dot}`} />{t.real === null ? "Sem dado" : STATUS[s].txt}</div>
            </div>
          );
        })}
      </div>
      <p className="border-t border-slate-200 px-5 py-2.5 text-[11px] leading-relaxed text-slate-500">
        Projetado agora: cliques, leads, página e investimento em linha reta do início do teste até o fim da venda. Ingressos e checkout pela curva de vendas da turma.
        "Fecha em" estende o ritmo atual até o fim; nos ingressos, soma o que a curva ainda prevê. O traço na barra marca onde deveria estar agora.
      </p>
    </section>
  );
}

// ---------- desenho do funil ----------
function No({ titulo, sub, valor, meta, destaque, pos, passo }: {
  titulo: string; sub?: ReactNode; valor?: number | string; meta?: number | string; destaque?: boolean; tom?: string; pos?: CSSProperties; passo?: number;
}) {
  return (
    <div className={`relative h-full rounded-lg border bg-white p-3.5 ${destaque ? "border-slate-300 shadow-[inset_3px_0_0_#082B48]" : "border-slate-200"}`} style={pos}>
      <div className="flex items-center gap-2">
        {passo !== undefined && <span className="flex h-5 w-5 items-center justify-center rounded-full border border-slate-300 text-[10px] font-semibold text-slate-600">{passo}</span>}
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{titulo}</div>
      </div>
      {valor !== undefined && (
        <div className="mt-1.5 flex items-baseline gap-1.5">
          <span className="text-2xl font-semibold tabular-nums leading-none text-slate-900">{typeof valor === "number" ? valor.toLocaleString("pt-BR") : valor}</span>
          {meta !== undefined && <span className="text-xs text-slate-400">/ {typeof meta === "number" ? meta.toLocaleString("pt-BR") : meta}</span>}
        </div>
      )}
      {sub && <div className="mt-1.5 text-[11.5px] leading-snug text-slate-500">{sub}</div>}
    </div>
  );
}

function Seta({ dir = "direita", rotulo, real, alvo, pos }: { dir?: "direita" | "baixo" | "cima"; rotulo?: string; real?: number | null; alvo?: number; pos?: CSSProperties }) {
  const Icone = dir === "direita" ? ChevronRight : dir === "baixo" ? ChevronDown : ChevronUp;
  const s: Status | null = real !== undefined && real !== null && alvo ? status(real, alvo) : null;
  const cor = s === "ok" ? "text-emerald-700" : s === "perto" ? "text-amber-700" : s === "atras" ? "text-rose-700" : "text-slate-700";
  return (
    <div className={`flex items-center justify-center gap-0.5 ${dir === "direita" ? "flex-col" : "flex-row py-1"}`} style={pos}>
      {real !== undefined && real !== null && <span className={`text-[11px] font-semibold tabular-nums ${cor}`}>{pctTxt(real)}</span>}
      <Icone className="h-4 w-4 shrink-0 text-slate-300" strokeWidth={2} />
      {rotulo && <span className="text-center text-[10.5px] leading-tight text-slate-400">{rotulo}</span>}
    </div>
  );
}

function Fase({ numero, titulo, quando, children }: { numero: number; titulo: string; quando: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-slate-200 px-5 py-3.5">
        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">Fase {numero}</span>
        <h2 className="text-[15px] font-semibold text-slate-900">{titulo}</h2>
        <span className="text-xs text-slate-500">{quando}</span>
      </header>
      <div className="overflow-x-auto p-5">{children}</div>
    </section>
  );
}

const COLS = "minmax(150px,1fr) 56px minmax(150px,1fr) 56px minmax(150px,1fr) 56px minmax(150px,1fr) 56px minmax(150px,1fr)";
const em = (col: string, lin: number): CSSProperties => ({ gridColumn: col, gridRow: lin });

export default function FunilDesenho({ d }: { d: DesenhoDados }) {
  const m = d.metas || {};
  const abordados = Math.max(0, d.leads - d.semAbordagem);
  const sobraram = Math.max(0, d.leads - d.ingressos);
  const pico = d.dias.reduce((m, x, i) => ((x.ref || 0) > (d.dias[m]?.ref || 0) ? i : m), 0);
  const hoje = hojeSP();
  return (
    <div className="space-y-5">
      <Placar d={d} />

      {/* Fase 1 */}
      <Fase numero={1} titulo="Teste de promessa" quando="2 dias · ter 01 e qua 02/12">
        <div className="grid items-stretch gap-y-2" style={{ gridTemplateColumns: COLS, minWidth: 1010 }}>
          <No passo={1} destaque pos={em("1", 1)} titulo="Promessas em teste" valor={d.conjuntos || 10} meta="conjuntos"
            sub={<>{d.anuncios || 30} anúncios, 3 por promessa (1 vídeo e 2 imagens). R$ 20 por dia cada, mesmo público.</>} />
          <Seta pos={em("2", 1)} rotulo="roda 2 dias" />
          <No passo={2} pos={em("3", 1)} titulo="O clique decide" valor={d.cliques} meta={m.cliques}
            sub="Métrica única: clique no link. Empate desempata no custo por lead." />
          <Seta pos={em("4", 1)} rotulo="mais clique ganha" />
          <No passo={3} destaque pos={em("5", 1)} titulo="Promessa vencedora"
            sub={d.vencedora ? <><span className="font-medium text-slate-900">{d.vencedora}</span></> : "Ainda sem clique."} />
          <Seta pos={em("6", 1)} rotulo="desliga as outras" />
          <No passo={4} pos={em("7", 1)} titulo="Escala" valor={brl(d.gasto)} meta={d.teto ? `${brl(d.teto)} de teto` : "teto"}
            sub="A vencedora leva a verba até a véspera. A headline dela vira a da página." />
          <Seta pos={em("8", 1)} rotulo="alimenta a fase 2" />
          <No pos={em("9", 1)} titulo="A matemática"
            sub={<>1.000 cliques · 100 leads (10%) · 25 a 30 ingressos (25 a 30% dos leads) · 70+ leads sobram pra call</>} />
        </div>
      </Fase>

      {/* Fase 2 */}
      <Fase numero={2} titulo="Captação e venda do ingresso" quando="7 dias · qui 03 a qua 09/12, 18h">
        <div className="grid items-stretch gap-y-1" style={{ gridTemplateColumns: COLS, minWidth: 1010 }}>
          <No passo={1} destaque pos={em("1", 1)} titulo="Anúncio no Meta" valor={d.cliques} meta={m.cliques}
            sub={<>Empresários de {d.cidade}, raio de 60 km.</>} />
          <Seta pos={em("2", 1)} real={pct(d.leads, d.cliques)} alvo={10} rotulo="meta 10%" />
          <No passo={2} pos={em("3", 1)} titulo="Página de captura" valor={d.leads} meta={m.leads}
            sub="Formulário em 2 passos com a promessa do anúncio. O lead fica registrado mesmo sem comprar." />
          <Seta pos={em("4", 1)} real={pct(d.pagina, d.leads)} alvo={90} rotulo="meta 90%" />
          <No passo={3} pos={em("5", 1)} titulo={`Página de venda · ${brl(d.preco)}`} valor={d.pagina} meta={m.pagina}
            sub="15 a 20% dos leads compram direto aqui." />
          <Seta pos={em("6", 1)} real={pct(d.checkout, d.pagina)} alvo={50} rotulo="meta 50%" />
          <No passo={4} pos={em("7", 1)} titulo="Checkout" valor={d.checkout} meta={m.checkout}
            sub="Pix pelo Asaas e cartão em até 3x pelo Mercado Pago." />
          <Seta pos={em("8", 1)} real={pct(d.ingressos, d.leads)} alvo={25} rotulo="meta 25% dos leads" />
          <No passo={5} destaque pos={em("9", 1)} titulo="Ingresso pago" valor={d.ingressos} meta={m.ingressos ?? d.vagas}
            sub={<>{brl(d.receita)} de volta. O ingresso paga o tráfego.</>} />

          <Seta dir="baixo" pos={em("5", 2)} rotulo="80 a 85% não compram na hora" />
          <Seta dir="cima" pos={em("7", 2)} rotulo="recupera a venda" />
          <Seta dir="cima" pos={em("9", 2)} rotulo="confirmação na hora" />

          <No passo={6} destaque pos={em("3 / 8", 3)} titulo="WhatsApp · automação e agente" valor={abordados} meta={`${d.leads} leads abordados`}
            sub={<>Primeira mensagem em 3 a 5 minutos pelo número Fabrício Nunnes, com o link da vaga. Depois: 4 horas, dia seguinte, últimas vagas, checkout aberto e última chamada. Quem responde passa pro agente.{d.semAbordagem > 0 && <span className="font-medium text-rose-700"> {d.semAbordagem} na fila sem abordagem.</span>}</>} />
          <Seta pos={em("8", 3)} rotulo="não comprou" />
          <No pos={em("9", 3)} titulo="Leads que sobraram" valor={sobraram} meta="70+"
            sub={<>Convite pra call de diagnóstico no dia seguinte ao evento.{d.naoComprou > 0 && <> {d.naoComprou} já na etapa.</>}</>} />
        </div>

        {/* Semana de vendas */}
        <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_300px]" style={{ minWidth: 1010 }}>
          <div className="rounded-lg border border-slate-200 p-4">
            <div className="flex items-baseline justify-between">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Vendas por dia</div>
              <div className="flex items-center gap-3 text-[11px] text-slate-500">
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: NAVY }} />Realizado</span>
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm border border-slate-300 bg-slate-100" />Curva de referência</span>
              </div>
            </div>
            <div className="mt-3 flex h-32 items-end gap-3">
              {d.dias.map((x, i) => (
                <div key={x.ymd} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                  <span className="text-xs tabular-nums text-slate-900"><b className="font-semibold">{x.vendas}</b><span className="text-slate-400">{x.ref !== null ? ` / ${x.ref}` : ""}</span></span>
                  <div className="relative flex w-full max-w-[56px] flex-1 items-end">
                    <div className="w-full rounded-sm border border-slate-200 bg-slate-100" style={{ height: `${((x.ref || 0) / d.maxDia) * 100}%` }} />
                    <div className="absolute bottom-0 left-1.5 right-1.5 rounded-sm" style={{ height: `${(x.vendas / d.maxDia) * 100}%`, background: NAVY }} />
                  </div>
                  <span className={`text-[11px] ${x.ymd === hoje ? "font-semibold text-slate-900" : i === pico ? "font-medium text-slate-700" : "text-slate-500"}`}>
                    {x.rotulo}{x.ymd === hoje ? " · hoje" : i === pico ? " · pico" : ""}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 p-4 text-[12px] leading-relaxed text-slate-600">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Risco calculado</div>
            <p className="mt-1.5">Antes do pico, até R$ 800 queimados. Cada venda devolve {brl(d.preco)} pro tráfego.</p>
            <p className="mt-1.5"><span className="font-medium text-slate-900">O dia do pico fechou sem venda?</span> Encerra a campanha e trabalha os leads pra call.</p>
          </div>
        </div>
      </Fase>

      {/* Fase 3 */}
      <Fase numero={3} titulo="O evento e a venda do Mastermind Alpha" quando={`qui ${d.dataEv} · ${d.horario} · calls de seg 14 a qua 16/12`}>
        <div className="grid items-stretch gap-y-1" style={{ gridTemplateColumns: COLS, minWidth: 1010 }}>
          <No passo={1} pos={em("1", 1)} titulo="Presença confirmada" valor={d.presencaConfirmada} meta={d.ingressos}
            sub="Véspera às 17h: endereço, mapa e pedido de OK. No dia às 9h: lembrete." />
          <Seta pos={em("2", 1)} rotulo="meta 80% presentes" />
          <No passo={2} destaque pos={em("3", 1)} titulo="Mini-evento · 7 horas" valor={d.presentes} meta={m.presentes}
            sub={<>Evento em {d.cidade}. Cada bloco termina com um documento preenchido.</>} />
          <Seta pos={em("4", 1)} real={pct(d.callsAgendadas, d.presentes)} alvo={50} rotulo="meta 50%" />
          <No passo={3} pos={em("5", 1)} titulo="Pitch pra call" valor={d.callsAgendadas} meta={m.calls_agendadas}
            sub="No fim do dia, com QR code na sala. Não vende no palco, não fala preço." />
          <Seta pos={em("6", 1)} real={pct(d.callsRealizadas, d.callsAgendadas)} alvo={80} rotulo="meta 80%" />
          <No passo={4} pos={em("7", 1)} titulo="Call de fechamento" valor={d.callsRealizadas} meta={m.calls_realizadas}
            sub="40 minutos. Prazo de decisão de 48h." />
          <Seta pos={em("8", 1)} real={pct(d.fechados, d.callsRealizadas)} alvo={25} rotulo="meta 25%" />
          <No passo={5} destaque pos={em("9", 1)} titulo="Mastermind Alpha" valor={d.fechados} meta={m.fechamentos}
            sub={<>R$ 1.500 por mês, 12 meses. {brl(d.fechados * 1500)} de receita nova por mês.</>} />

          <Seta dir="baixo" pos={em("1", 2)} rotulo="não apareceu" />
          <Seta dir="baixo" pos={em("3", 2)} rotulo="dia seguinte, 10h" />
          <Seta dir="baixo" pos={em("7", 2)} rotulo="não fechou" />

          <No pos={em("1", 3)} titulo="Pagou e faltou" valor={d.pagouFaltou}
            sub="A vaga vale pra próxima turma. Oferta de uma conversa rápida sobre o comercial." />
          <No pos={em("3 / 6", 3)} titulo="Reaquecimento"
            sub="Presentes: mensagem pra marcar os 40 minutos com o Fabrício. Quem não foi: pergunta da maior dificuldade e convite de 30 minutos." />
          <No pos={em("7", 3)} titulo="Cadência de 7 dias"
            sub="Quem não fecha na call entra em acompanhamento de uma semana." />
          <No pos={em("9", 3)} titulo="Pior cenário"
            sub="Se o evento não vender, os leads ficam: uma lista de empresários qualificados pro comercial trabalhar." />
        </div>
      </Fase>
    </div>
  );
}
