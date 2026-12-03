import { useState } from "react";
import {
  AlertTriangle, BarChart3, CalendarDays, CheckSquare, DollarSign, Filter, History, LineChart, Mic, Minus, NotebookPen,
  Target, TrendingDown, TrendingUp, Trophy, UserCheck, Users, Wallet, X,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { soma, type Venda, type Vendedor } from "./vendas";

// Painel do dono do cérebro Meta Batida, no padrão do Painel do CEO do Nexus:
// alertas no topo, números grandes com tendência e seções.

export type MesCalc = { mes: string; leads: number; vendas: number; faturamento: number; meta: number };
export type AcaoPainel = { acao: string; modulo: string; responsavel: string; prazo: string; feito: boolean };
export type Cerebro = { campos: number; totalCampos: number; script: boolean; objecoes: number; cadencia: number };

const titulo = { fontFamily: "'Bebas Neue', sans-serif" } as const;
const reais = (n: number) => Math.round(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const pc = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : "-");
const dataBr = (d: string) => d.split("-").reverse().join("/");
const nomeMes = (m: string) => `${m.slice(5)}/${m.slice(2, 4)}`;
const dia = (s: string) => new Date(`${s}T12:00:00`);
const iso = (d: Date) => d.toLocaleDateString("sv-SE");
const mais = (s: string, n: number) => { const d = dia(s); d.setDate(d.getDate() + n); return iso(d); };
const mesAntes = (m: string) => { const [a, n] = m.split("-").map(Number); return iso(new Date(a, n - 2, 1, 12)).slice(0, 7); };

// Dias de segunda a sexta (feriados não são descontados).
const diasUteis = (mes: string, ate = 31) => {
  const [a, m] = mes.split("-").map(Number);
  const fim = Math.min(ate, new Date(a, m, 0).getDate());
  let n = 0;
  for (let d = 1; d <= fim; d++) { const s = new Date(a, m - 1, d).getDay(); if (s && s !== 6) n++; }
  return n;
};

type Tendencia = { sentido: "sobe" | "desce" | "igual"; texto: string } | null;
const variacao = (atual: number, antes: number): Tendencia => {
  if (!(antes > 0)) return null;
  const v = ((atual - antes) / antes) * 100;
  return { sentido: v > 0.5 ? "sobe" : v < -0.5 ? "desce" : "igual", texto: `${v > 0 ? "+" : ""}${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` };
};

const CORES = {
  verde: ["text-emerald-700", "bg-emerald-50 border-emerald-200", "bg-emerald-100"],
  azul: ["text-blue-700", "bg-blue-50 border-blue-200", "bg-blue-100"],
  violeta: ["text-violet-700", "bg-violet-50 border-violet-200", "bg-violet-100"],
  ambar: ["text-amber-700", "bg-amber-50 border-amber-200", "bg-amber-100"],
  roxo: ["text-purple-700", "bg-purple-50 border-purple-200", "bg-purple-100"],
  ciano: ["text-cyan-700", "bg-cyan-50 border-cyan-200", "bg-cyan-100"],
  rosa: ["text-rose-700", "bg-rose-50 border-rose-200", "bg-rose-100"],
} as const;

function Numero({ cor, Icone, valor, nome, detalhe, tendencia }: {
  cor: keyof typeof CORES; Icone: typeof Target; valor: string; nome: string; detalhe?: string; tendencia?: Tendencia;
}) {
  const [texto, fundo, chip] = CORES[cor];
  const T = tendencia?.sentido === "sobe" ? TrendingUp : tendencia?.sentido === "desce" ? TrendingDown : Minus;
  return (
    <div className={`rounded-xl border p-3 sm:p-4 ${fundo}`}>
      <div className="flex items-center justify-between gap-1 mb-2">
        <span className={`rounded-lg p-2 ${chip} ${texto}`}><Icone className="h-4 w-4" /></span>
        {tendencia && (
          <span className={`inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold tabular-nums ${tendencia.sentido === "desce" ? "text-rose-600" : tendencia.sentido === "sobe" ? "text-emerald-600" : "text-slate-500"}`}>
            <T className="h-3 w-3" />{tendencia.texto}
          </span>
        )}
      </div>
      <p className={`text-xl sm:text-2xl font-bold tabular-nums leading-tight ${texto}`}>{valor}</p>
      <p className="text-xs font-semibold text-slate-700">{nome}</p>
      {detalhe && <p className="text-[11px] text-slate-500 mt-0.5">{detalhe}</p>}
    </div>
  );
}

function Quadro({ nome, children, lado }: { nome: string; children: React.ReactNode; lado?: React.ReactNode }) {
  return (
    <section className="bg-white border border-slate-200 rounded-xl p-4 md:p-5 space-y-3 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl uppercase text-[#082B48]" style={titulo}>{nome}</h2>
        {lado}
      </div>
      {children}
    </section>
  );
}

const vazio = (t: string) => <p className="text-sm text-slate-500">{t}</p>;
const Barra = ({ parte, cor = "#082B48" }: { parte: number; cor?: string }) => (
  <div className="h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-2 rounded-full" style={{ width: `${Math.max(0, Math.min(parte, 1)) * 100}%`, background: cor }} /></div>
);

const SECOES = [
  ["resumo", "Resumo", LineChart], ["score", "Score", Trophy], ["semana", "Semana", CalendarDays], ["vendedores", "Vendedores", Users],
  ["clientes", "Clientes", UserCheck], ["historico", "Histórico", History], ["acoes", "Ações", CheckSquare], ["hotseat", "Hotseat", Mic], ["notas", "Anotações", NotebookPen],
] as const;
type Secao = typeof SECOES[number][0];

export function PainelDono({ meses, vendas, vendedores, meta: metaPadrao, ticketAlvo, conversaoAlvo, leadsNecessarios, hoje, acoes, hotseats, cerebro, notas, onNotas, ir }: {
  meses: MesCalc[]; vendas: Venda[]; vendedores: Vendedor[]; meta: number; ticketAlvo: number; conversaoAlvo: number; leadsNecessarios: number; hoje: string;
  acoes: AcaoPainel[]; hotseats: any[]; cerebro: Cerebro; notas: string; onNotas: (v: string) => void; ir: (tela: "vendas" | "numero" | "plano" | "playbook" | "empresa") => void;
}) {
  const mesHoje = hoje.slice(0, 7);
  const [mes, setMes] = useState(mesHoje);
  const [secao, setSecao] = useState<Secao>("resumo");
  const [fechados, setFechados] = useState<string[]>([]);

  const acha = (x: string) => meses.find((y) => y.mes === x) ?? { mes: x, leads: 0, vendas: 0, faturamento: 0, meta: metaPadrao };
  const m = acha(mes), ant = acha(mesAntes(mes));
  const meta = m.meta;
  const atual = mes === mesHoje, passado = mes < mesHoje;
  const doMes = vendas.filter((v) => v.data.startsWith(mes));
  const diaHoje = Number(hoje.slice(8));
  const total = diasUteis(mes);
  const corridos = atual ? diasUteis(mes, diaHoje) : passado ? total : 0;
  const restantes = total - corridos;
  const falta = Math.max(meta - m.faturamento, 0);
  const projecao = atual && corridos > 0 ? (m.faturamento / corridos) * total : passado ? m.faturamento : null;
  const ticket = m.vendas ? m.faturamento / m.vendas : 0;
  const conversao = m.leads ? (m.vendas / m.leads) * 100 : 0;

  // No mês em curso, compara com o mesmo período do mês anterior quando ele tem venda lançada uma a uma.
  const antVendas = vendas.filter((v) => v.data.startsWith(ant.mes));
  const mesmoPeriodo = atual && antVendas.length > 0;
  const antBase = mesmoPeriodo ? antVendas.filter((v) => Number(v.data.slice(8)) <= diaHoje) : null;
  const antFat = antBase ? soma(antBase) : ant.faturamento, antQtd = antBase ? antBase.length : ant.vendas;
  const rotuloAnt = mesmoPeriodo ? "mesmo período do mês anterior" : `${nomeMes(ant.mes)} inteiro`;

  // Ritmo: acumulado dia a dia contra a linha ideal por dia útil.
  const diasNoMes = new Date(Number(mes.slice(0, 4)), Number(mes.slice(5)), 0).getDate();
  const ultimoDia = atual ? diaHoje : passado ? diasNoMes : 0;
  let acum = 0;
  const real = Array.from({ length: ultimoDia }, (_, i) => {
    const d = `${mes}-${String(i + 1).padStart(2, "0")}`;
    acum += soma(doMes.filter((v) => v.data === d));
    return acum;
  });
  const ideal = Array.from({ length: diasNoMes }, (_, i) => (total ? (meta * diasUteis(mes, i + 1)) / total : 0));
  const teto = Math.max(meta, acum, 1);
  const px = (i: number) => (diasNoMes > 1 ? (i / (diasNoMes - 1)) * 600 : 0);
  const py = (v: number) => 150 - (v / teto) * 140;
  const linha = (arr: number[]) => arr.map((v, i) => `${i ? "L" : "M"}${px(i).toFixed(1)},${py(v).toFixed(1)}`).join(" ");

  const [a, n] = mes.split("-").map(Number);
  const serie = Array.from({ length: 12 }, (_, i) => acha(iso(new Date(a, n - 12 + i, 1, 12)).slice(0, 7)));
  const tetoSerie = Math.max(...serie.map((s) => s.faturamento), 1);

  const doAno = meses.filter((x) => x.mes.startsWith(mes.slice(0, 4)) && x.mes <= mes);
  const acumuladoAno = doAno.reduce((t, x) => t + x.faturamento, 0);
  const batidos = doAno.filter((x) => x.meta > 0 && x.faturamento >= x.meta).length;
  const historico = [...meses].filter((x) => x.faturamento || x.vendas || x.leads).sort((x, y) => y.mes.localeCompare(x.mes));

  const agrupa = (lista: Venda[], chave: (v: Venda) => string) => Object.values(lista.reduce<Record<string, { nome: string; qtd: number; valor: number }>>((acc, v) => {
    const k = chave(v).trim().toLowerCase();
    const c = (acc[k] ??= { nome: chave(v).trim(), qtd: 0, valor: 0 });
    c.qtd++; c.valor += v.valor; return acc;
  }, {})).sort((x, y) => y.valor - x.valor);
  const ranking = agrupa(doMes, (v) => v.vendedor || "Sem vendedor");
  const semVenda = atual ? vendedores.filter((v) => v.ativo && !doMes.some((x) => x.vendedor_id === v.id)) : [];
  const clientesAno = agrupa(vendas.filter((v) => v.data.startsWith(mes.slice(0, 4)) && v.data.slice(0, 7) <= mes), (v) => v.cliente);
  const fatAnoVendas = clientesAno.reduce((t, c) => t + c.valor, 0);
  const clientesMes = agrupa(doMes, (v) => v.cliente);
  const novos = clientesMes.filter((c) => !vendas.some((v) => v.data.slice(0, 7) < mes && v.cliente.trim().toLowerCase() === c.nome.toLowerCase()));

  // Semana de segunda a domingo.
  const dow = (dia(hoje).getDay() + 6) % 7;
  const seg = mais(hoje, -dow), segAnt = mais(seg, -7);
  const daSemana = vendas.filter((v) => v.data >= seg && v.data <= hoje);
  const daAnterior = vendas.filter((v) => v.data >= segAnt && v.data < seg);
  const metaSemana = meta && total ? (meta / total) * 5 : 0;
  const rankSemana = agrupa(daSemana, (v) => v.vendedor || "Sem vendedor");

  const pendentes = acoes.filter((x) => !x.feito);
  const atrasadas = pendentes.filter((x) => x.prazo && x.prazo < hoje).sort((x, y) => x.prazo.localeCompare(y.prazo));
  const proximas = pendentes.filter((x) => x.prazo && x.prazo >= hoje).sort((x, y) => x.prazo.localeCompare(y.prazo));
  const daSemanaAcoes = proximas.filter((x) => x.prazo <= mais(seg, 6));
  const modulos = [...new Set(acoes.map((x) => x.modulo))].map((nome) => {
    const l = acoes.filter((x) => x.modulo === nome);
    return { nome, feitas: l.filter((x) => x.feito).length, total: l.length };
  });

  const ultimaVenda = vendas[0]?.data ?? null;
  const diasSemVenda = ultimaVenda ? Math.round((dia(hoje).getTime() - dia(ultimaVenda).getTime()) / 86400000) : null;

  // Score de saúde comercial (0 a 100), sempre do mês em curso.
  const mh = acha(mesHoje), corr = diasUteis(mesHoje, diaHoje), tot = diasUteis(mesHoje);
  const projHoje = corr ? (mh.faturamento / corr) * tot : 0;
  const montado = cerebro.campos + (cerebro.script ? 1 : 0) + (cerebro.objecoes >= 3 ? 1 : 0) + (cerebro.cadencia >= 3 ? 1 : 0);
  const partes: [string, number, number, string][] = [
    ["Ritmo da meta", mh.meta ? Math.min(projHoje / mh.meta, 1) * 40 : 0, 40, mh.meta ? `Projeção em ${pc(projHoje, mh.meta)} da meta` : "Defina a meta em Número"],
    ["Plano em dia", acoes.length ? Math.max(0, 1 - atrasadas.length / Math.max(pendentes.length, 1)) * 20 : 0, 20, atrasadas.length ? `${atrasadas.length} ${atrasadas.length === 1 ? "ação atrasada" : "ações atrasadas"}` : "Nenhuma ação atrasada"],
    ["Lançamento em dia", diasSemVenda === null ? 0 : diasSemVenda <= 3 ? 15 : diasSemVenda <= 7 ? 8 : 0, 15, diasSemVenda === null ? "Nenhuma venda lançada" : `Última venda lançada há ${diasSemVenda} ${diasSemVenda === 1 ? "dia" : "dias"}`],
    ["Cérebro montado", (montado / (cerebro.totalCampos + 3)) * 15, 15, `${montado} de ${cerebro.totalCampos + 3} itens de Minha empresa e Playbook`],
    ["Leads do mês lançados", mh.leads ? 10 : 0, 10, mh.leads ? `${mh.leads} leads no mês` : "Lance os leads em Número"],
  ];
  const score = Math.round(partes.reduce((t, p) => t + p[1], 0));
  const faixa = score >= 80 ? ["Forte", "#059669"] : score >= 60 ? ["Atenção", "#d97706"] : ["Crítico", "#F40505"];

  const alertas: { id: string; grave: boolean; titulo: string; texto: string; acao?: [string, () => void] }[] = [];
  if (!metaPadrao) alertas.push({ id: "meta", grave: true, titulo: "Sem meta definida", texto: "Sem meta o painel não mede ritmo nem projeção.", acao: ["Definir meta", () => ir("numero")] });
  if (atual && meta && projecao !== null && corridos >= 3 && projecao < meta * 0.9) alertas.push({ id: "ritmo", grave: projecao < meta * 0.7, titulo: `Meta em risco: projeção de ${reais(projecao)}`, texto: `No ritmo atual o mês fecha em ${pc(projecao, meta)} da meta. Para bater, são ${reais(falta / Math.max(restantes, 1))} por dia útil nos ${restantes} que restam.` });
  if (atual && diasSemVenda !== null && diasSemVenda > 3) alertas.push({ id: "parado", grave: diasSemVenda > 7, titulo: `${diasSemVenda} dias sem venda lançada`, texto: "Ou o time não vendeu, ou não lançou. Os dois casos pedem ação hoje.", acao: ["Lançar venda", () => ir("vendas")] });
  if (atrasadas.length) alertas.push({ id: "acoes", grave: atrasadas.length >= 3, titulo: `${atrasadas.length} ${atrasadas.length === 1 ? "ação atrasada" : "ações atrasadas"} no plano`, texto: atrasadas.slice(0, 2).map((x) => x.acao).join(" · "), acao: ["Abrir o plano", () => ir("plano")] });
  if (atual && !m.leads && diaHoje >= 5) alertas.push({ id: "leads", grave: false, titulo: "Leads do mês não lançados", texto: "Sem leads não dá para saber se o problema é captação ou conversão.", acao: ["Lançar leads", () => ir("numero")] });
  if (semVenda.length && diaHoje >= 7) alertas.push({ id: "zerado", grave: false, titulo: `${semVenda.length} ${semVenda.length === 1 ? "vendedor sem venda" : "vendedores sem venda"} no mês`, texto: semVenda.map((v) => v.nome).join(", ") });
  const visiveis = alertas.filter((x) => !fechados.includes(x.id));

  return (
    <div className="space-y-4">
      {visiveis.map((x) => (
        <div key={x.id} className={`flex items-start gap-3 rounded-xl border border-l-4 p-3 sm:p-4 ${x.grave ? "border-rose-200 border-l-[#F40505] bg-rose-50" : "border-amber-200 border-l-amber-500 bg-amber-50"}`}>
          <AlertTriangle className={`h-5 w-5 shrink-0 mt-0.5 ${x.grave ? "text-[#F40505]" : "text-amber-600"}`} />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-[#082B48]">{x.titulo}</p>
            <p className="text-xs text-slate-600">{x.texto}</p>
            {x.acao && <button onClick={x.acao[1]} className="mt-1 text-xs font-semibold text-[#F40505] underline">{x.acao[0]}</button>}
          </div>
          <button aria-label="Dispensar alerta" onClick={() => setFechados([...fechados, x.id])}><X className="h-4 w-4 text-slate-400" /></button>
        </div>
      ))}

      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="block space-y-1 w-44"><span className="text-xs font-medium text-slate-600">Mês</span>
          <Input type="month" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} /></label>
        <p className="text-xs text-slate-500">{atual ? `Dia útil ${corridos} de ${total}. Restam ${restantes}.` : passado ? "Mês encerrado" : "Mês ainda não começou"}</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
        <Numero cor="verde" Icone={DollarSign} valor={reais(m.faturamento)} nome="Faturado" detalhe={`Contra ${rotuloAnt}`} tendencia={variacao(m.faturamento, antFat)} />
        <Numero cor="azul" Icone={Target} valor={meta ? pc(m.faturamento, meta) : "-"} nome="Meta atingida" detalhe={meta ? (falta ? `Faltam ${reais(falta)}` : "Meta batida") : "Sem meta"} />
        <Numero cor="violeta" Icone={BarChart3} valor={projecao === null ? "-" : reais(projecao)} nome={passado ? "Fechamento" : "Projeção do mês"} detalhe={projecao !== null && meta ? `${pc(projecao, meta)} da meta` : ""} />
        <Numero cor="ambar" Icone={Wallet} valor={String(m.vendas)} nome="Vendas" detalhe={ticketAlvo && meta ? `Necessárias: ${Math.ceil(meta / ticketAlvo)}` : ""} tendencia={variacao(m.vendas, antQtd)} />
        <Numero cor="roxo" Icone={TrendingUp} valor={ticket ? reais(ticket) : "-"} nome="Ticket médio" detalhe={ticketAlvo ? `Alvo: ${reais(ticketAlvo)}` : ""} tendencia={ticket ? variacao(ticket, antQtd ? antFat / antQtd : 0) : null} />
        <Numero cor="ciano" Icone={Users} valor={m.leads ? String(m.leads) : "-"} nome="Leads" detalhe={leadsNecessarios ? `Necessários: ${leadsNecessarios}` : ""} tendencia={m.leads ? variacao(m.leads, ant.leads) : null} />
        <Numero cor="rosa" Icone={Filter} valor={conversao ? `${conversao.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : "-"} nome="Conversão" detalhe={conversaoAlvo ? `Alvo: ${conversaoAlvo.toLocaleString("pt-BR")}%` : ""} />
      </div>

      <nav className="flex flex-wrap gap-1.5 bg-white border border-slate-200 rounded-xl p-2">
        {SECOES.map(([id, nome, Icone]) => (
          <button key={id} onClick={() => setSecao(id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium ${secao === id ? "bg-[#082B48] text-white" : "text-slate-700 hover:bg-slate-100"}`}>
            <Icone className="h-4 w-4" />{nome}
            {id === "acoes" && atrasadas.length > 0 && <span className="rounded-full bg-[#F40505] text-white text-[10px] px-1.5">{atrasadas.length}</span>}
          </button>
        ))}
      </nav>

      {secao === "resumo" && (
        <>
          <Quadro nome="Ritmo do mês" lado={<span className="text-xs text-slate-500">{reais(m.faturamento)} de {meta ? reais(meta) : "-"}</span>}>
            {meta > 0 && <Barra parte={m.faturamento / meta} cor="#F40505" />}
            {doMes.length === 0 ? vazio("O gráfico dia a dia aparece quando as vendas do mês são lançadas uma a uma no menu Vendas.") : (
              <>
                <svg viewBox="0 0 600 160" preserveAspectRatio="none" className="w-full h-44" role="img" aria-label="Faturamento acumulado no mês contra o ritmo ideal">
                  {[0.25, 0.5, 0.75, 1].map((f) => <line key={f} x1="0" x2="600" y1={py(teto * f)} y2={py(teto * f)} stroke="#e2e8f0" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
                  {meta > 0 && <path d={linha(ideal)} fill="none" stroke="#94a3b8" strokeWidth="2" strokeDasharray="6 5" vectorEffect="non-scaling-stroke" />}
                  {real.length > 0 && <path d={`${linha(real)} L${px(real.length - 1)},150 L0,150 Z`} fill="#F40505" opacity="0.08" />}
                  {real.length > 0 && <path d={linha(real)} fill="none" stroke="#F40505" strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
                </svg>
                <p className="text-xs text-slate-500">Vermelho: faturamento acumulado. Tracejado: ritmo necessário para bater a meta.
                  {atual && meta > 0 && ultimoDia > 0 ? ` Hoje você está ${acum >= ideal[ultimoDia - 1] ? `${reais(acum - ideal[ultimoDia - 1])} à frente` : `${reais(ideal[ultimoDia - 1] - acum)} atrás`} do ritmo.` : ""}</p>
              </>
            )}
          </Quadro>
          <Quadro nome="Últimos 12 meses" lado={<span className="text-xs text-slate-500">{reais(acumuladoAno)} em {mes.slice(0, 4)} · {batidos} {batidos === 1 ? "mês" : "meses"} com meta batida</span>}>
            <div className="flex items-end gap-1 sm:gap-2 h-40">
              {serie.map((s) => (
                <div key={s.mes} className="flex-1 min-w-0 flex flex-col items-center justify-end gap-1" title={`${nomeMes(s.mes)}: ${reais(s.faturamento)}${s.meta ? ` de ${reais(s.meta)}` : ""}`}>
                  <span className="text-[10px] text-slate-600 tabular-nums truncate max-w-full">{s.faturamento ? `${(s.faturamento / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}k` : ""}</span>
                  <div className="w-full max-w-[44px] rounded-t" style={{ height: `${(s.faturamento / tetoSerie) * 110}px`, background: s.meta && s.faturamento >= s.meta ? "#059669" : s.mes === mes ? "#F40505" : "#082B48" }} />
                  <span className="text-[10px] text-slate-500">{nomeMes(s.mes)}</span>
                </div>
              ))}
            </div>
            <p className="text-xs text-slate-500">Verde: mês com meta batida. Vermelho: mês selecionado.</p>
          </Quadro>
          <div className="grid lg:grid-cols-2 gap-4">
            <Quadro nome="Ranking do mês">
              {ranking.length === 0 ? vazio("Aparece quando houver venda lançada no mês.") : (
                <ul className="space-y-3">{ranking.slice(0, 5).map((p, i) => (
                  <li key={p.nome} className="space-y-1">
                    <div className="flex justify-between gap-2 text-sm"><span className="truncate">{i + 1}º {p.nome}</span><span className="font-semibold text-[#082B48] tabular-nums">{reais(p.valor)}</span></div>
                    <Barra parte={p.valor / ranking[0].valor} />
                  </li>))}</ul>
              )}
            </Quadro>
            <Quadro nome="Últimas vendas">
              {vendas.length === 0 ? vazio("Lance a primeira no menu Vendas.") : (
                <ul className="text-sm divide-y divide-slate-100">{vendas.slice(0, 6).map((v) => (
                  <li key={v.id} className="flex justify-between gap-2 py-1.5"><span className="truncate">{dataBr(v.data).slice(0, 5)} · {v.cliente}{v.vendedor ? ` · ${v.vendedor}` : ""}</span><span className="font-semibold text-[#082B48] tabular-nums">{reais(v.valor)}</span></li>))}</ul>
              )}
            </Quadro>
          </div>
        </>
      )}

      {secao === "score" && (
        <Quadro nome="Saúde comercial" lado={<span className="text-xs text-slate-500">Mês em curso</span>}>
          <div className="grid md:grid-cols-[200px_1fr] gap-6 items-center">
            <div className="relative mx-auto w-40 h-40">
              <svg viewBox="0 0 120 120" className="w-40 h-40 -rotate-90">
                <circle cx="60" cy="60" r="52" fill="none" stroke="#e2e8f0" strokeWidth="12" />
                <circle cx="60" cy="60" r="52" fill="none" stroke={faixa[1]} strokeWidth="12" strokeLinecap="round" strokeDasharray={`${(score / 100) * 326.7} 326.7`} />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-4xl font-bold text-[#082B48] tabular-nums">{score}</span>
                <span className="text-xs font-semibold" style={{ color: faixa[1] }}>{faixa[0]}</span>
              </div>
            </div>
            <ul className="space-y-3">
              {partes.map(([nome, pontos, max, texto]) => (
                <li key={nome} className="space-y-1">
                  <div className="flex justify-between gap-2 text-sm"><span className="font-medium text-[#082B48]">{nome}</span><span className="tabular-nums text-slate-600">{Math.round(pontos)} de {max}</span></div>
                  <Barra parte={pontos / max} cor={pontos / max >= 0.8 ? "#059669" : pontos / max >= 0.5 ? "#d97706" : "#F40505"} />
                  <p className="text-xs text-slate-500">{texto}</p>
                </li>
              ))}
            </ul>
          </div>
        </Quadro>
      )}

      {secao === "semana" && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Numero cor="verde" Icone={DollarSign} valor={reais(soma(daSemana))} nome="Faturado na semana" detalhe="Contra a semana anterior inteira" tendencia={variacao(soma(daSemana), soma(daAnterior))} />
            <Numero cor="ambar" Icone={Wallet} valor={String(daSemana.length)} nome="Vendas na semana" detalhe={`Semana anterior: ${daAnterior.length}`} />
            <Numero cor="azul" Icone={Target} valor={metaSemana ? pc(soma(daSemana), metaSemana) : "-"} nome="Da meta semanal" detalhe={metaSemana ? `Meta da semana: ${reais(metaSemana)}` : "Sem meta"} />
            <Numero cor="rosa" Icone={CheckSquare} valor={String(daSemanaAcoes.length)} nome="Ações para esta semana" detalhe={atrasadas.length ? `${atrasadas.length} atrasadas` : "Nenhuma atrasada"} />
          </div>
          <div className="grid lg:grid-cols-2 gap-4">
            <Quadro nome={`Vendas desde ${dataBr(seg).slice(0, 5)}`}>
              {daSemana.length === 0 ? vazio("Nenhuma venda lançada nesta semana.") : (
                <ul className="text-sm divide-y divide-slate-100">{daSemana.map((v) => (
                  <li key={v.id} className="flex justify-between gap-2 py-1.5"><span className="truncate">{dataBr(v.data).slice(0, 5)} · {v.cliente}{v.vendedor ? ` · ${v.vendedor}` : ""}</span><span className="font-semibold text-[#082B48] tabular-nums">{reais(v.valor)}</span></li>))}</ul>
              )}
            </Quadro>
            <Quadro nome="Quem vendeu na semana">
              {rankSemana.length === 0 ? vazio("Ninguém vendeu ainda nesta semana.") : (
                <ul className="space-y-3">{rankSemana.map((p) => (
                  <li key={p.nome} className="space-y-1">
                    <div className="flex justify-between gap-2 text-sm"><span className="truncate">{p.nome} · {p.qtd} {p.qtd === 1 ? "venda" : "vendas"}</span><span className="font-semibold text-[#082B48] tabular-nums">{reais(p.valor)}</span></div>
                    <Barra parte={p.valor / rankSemana[0].valor} />
                  </li>))}</ul>
              )}
            </Quadro>
          </div>
          <Quadro nome="Para fazer nesta semana">
            {daSemanaAcoes.length + atrasadas.length === 0 ? vazio("Nenhuma ação com prazo nesta semana.") : (
              <ul className="text-sm space-y-2">
                {[...atrasadas, ...daSemanaAcoes].map((x, i) => <li key={i} className={x.prazo < hoje ? "text-[#F40505]" : ""}>{dataBr(x.prazo).slice(0, 5)} · {x.acao}{x.responsavel ? ` (${x.responsavel})` : ""}{x.prazo < hoje ? " · atrasada" : ""}</li>)}
              </ul>
            )}
          </Quadro>
        </>
      )}

      {secao === "vendedores" && (
        <Quadro nome={`Vendedores em ${nomeMes(mes)}`}>
          {ranking.length === 0 ? vazio("Aparece quando houver venda lançada no mês.") : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm tabular-nums">
                <thead><tr className="text-left text-xs text-slate-500">{["#", "Vendedor", "Faturado", "Vendas", "Ticket", "Participação"].map((h) => <th key={h} className="py-1 pr-3 font-medium">{h}</th>)}</tr></thead>
                <tbody>{ranking.map((p, i) => (
                  <tr key={p.nome} className="border-t border-slate-100">
                    <td className="py-2 pr-3">{i + 1}</td><td className="py-2 pr-3 whitespace-nowrap font-medium text-[#082B48]">{p.nome}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{reais(p.valor)}</td><td className="py-2 pr-3">{p.qtd}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{reais(p.valor / p.qtd)}</td>
                    <td className="py-2 pr-3 min-w-[120px]"><div className="flex items-center gap-2"><div className="flex-1"><Barra parte={p.valor / soma(doMes)} /></div>{pc(p.valor, soma(doMes))}</div></td>
                  </tr>))}</tbody>
              </table>
            </div>
          )}
          {semVenda.length > 0 && <p className="text-sm text-[#F40505]">Sem venda no mês: {semVenda.map((v) => v.nome).join(", ")}</p>}
          {vendedores.length === 0 && <button className="text-xs font-semibold text-[#F40505] underline" onClick={() => ir("vendas")}>Cadastrar vendedores</button>}
        </Quadro>
      )}

      {secao === "clientes" && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Numero cor="azul" Icone={UserCheck} valor={String(clientesMes.length)} nome="Clientes que compraram no mês" />
            <Numero cor="verde" Icone={Users} valor={String(novos.length)} nome="Clientes novos no mês" detalhe={`${clientesMes.length - novos.length} já tinham comprado`} />
            <Numero cor="roxo" Icone={Trophy} valor={clientesAno[0] ? pc(clientesAno[0].valor, fatAnoVendas) : "-"} nome="Peso do maior cliente no ano" detalhe={clientesAno[0]?.nome ?? ""} />
            <Numero cor="ambar" Icone={DollarSign} valor={clientesAno.length ? reais(fatAnoVendas / clientesAno.length) : "-"} nome="Média por cliente no ano" />
          </div>
          <Quadro nome={`Maiores clientes de ${mes.slice(0, 4)}`}>
            {clientesAno.length === 0 ? vazio("Sem vendas lançadas no ano.") : (
              <ul className="space-y-3">{clientesAno.slice(0, 10).map((c, i) => (
                <li key={c.nome} className="space-y-1">
                  <div className="flex justify-between gap-2 text-sm"><span className="truncate">{i + 1}º {c.nome} · {c.qtd} {c.qtd === 1 ? "compra" : "compras"}</span><span className="font-semibold text-[#082B48] tabular-nums">{reais(c.valor)} ({pc(c.valor, fatAnoVendas)})</span></div>
                  <Barra parte={c.valor / clientesAno[0].valor} />
                </li>))}</ul>
            )}
          </Quadro>
        </>
      )}

      {secao === "historico" && (
        <Quadro nome="Histórico mês a mês">
          {historico.length === 0 ? vazio("Nenhum mês com resultado ainda.") : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm tabular-nums">
                <thead><tr className="text-left text-xs text-slate-500">{["Mês", "Faturado", "Meta", "Atingido", "Vendas", "Ticket", "Leads", "Conversão"].map((h) => <th key={h} className="py-1 pr-3 font-medium">{h}</th>)}</tr></thead>
                <tbody>{historico.map((x) => (
                  <tr key={x.mes} className="border-t border-slate-100">
                    {[nomeMes(x.mes), reais(x.faturamento), x.meta ? reais(x.meta) : "-", pc(x.faturamento, x.meta), String(x.vendas), x.vendas ? reais(x.faturamento / x.vendas) : "-", x.leads ? String(x.leads) : "-", pc(x.vendas, x.leads)]
                      .map((c, i) => <td key={i} className={`py-2 pr-3 whitespace-nowrap ${i === 3 && x.meta && x.faturamento >= x.meta ? "text-emerald-600 font-semibold" : ""}`}>{c}</td>)}
                  </tr>))}</tbody>
              </table>
            </div>
          )}
        </Quadro>
      )}

      {secao === "acoes" && (
        <>
          <Quadro nome="Plano por módulo" lado={<Button variant="outline" size="sm" onClick={() => ir("plano")}>Abrir o plano</Button>}>
            {modulos.length === 0 ? vazio("O plano ainda não tem ações.") : (
              <ul className="space-y-3">{modulos.map((x) => (
                <li key={x.nome} className="space-y-1">
                  <div className="flex justify-between gap-2 text-sm"><span>{x.nome}</span><span className="tabular-nums text-slate-600">{x.feitas} de {x.total}</span></div>
                  <Barra parte={x.total ? x.feitas / x.total : 0} cor="#059669" />
                </li>))}</ul>
            )}
          </Quadro>
          <div className="grid lg:grid-cols-2 gap-4">
            <Quadro nome={`Atrasadas (${atrasadas.length})`}>
              {atrasadas.length === 0 ? vazio("Nenhuma ação atrasada.") : <ul className="text-sm space-y-2">{atrasadas.map((x, i) => <li key={i} className="text-[#F40505]">{dataBr(x.prazo)} · {x.acao}{x.responsavel ? ` (${x.responsavel})` : ""}</li>)}</ul>}
            </Quadro>
            <Quadro nome="Próximas">
              {proximas.length === 0 ? vazio("Nenhuma ação com prazo à frente. Coloque prazo nas ações do plano.") : <ul className="text-sm space-y-2">{proximas.slice(0, 8).map((x, i) => <li key={i}>{dataBr(x.prazo)} · {x.acao}{x.responsavel ? ` (${x.responsavel})` : ""}</li>)}</ul>}
            </Quadro>
          </div>
        </>
      )}

      {secao === "hotseat" && (
        hotseats.length === 0 ? <Quadro nome="Hotseat">{vazio("Seus hotseats aparecem aqui depois de cada encontro.")}</Quadro> : hotseats.map((h) => (
          <Quadro key={h.id} nome={`Hotseat de ${dataBr(h.data)}`}>
            {[["Problema levado", h.problema], ["Números", h.numeros], ["Orientação", h.orientacao], ["Decisões", h.decisoes]].filter(([, v]) => v).map(([r, v]) => (
              <div key={r}><p className="text-xs text-slate-500">{r}</p><p className="text-sm whitespace-pre-wrap">{v}</p></div>
            ))}
            {(h.passos ?? []).length > 0 && <ul className="text-sm list-disc pl-5">{h.passos.map((p: any, i: number) => <li key={i}>{p.acao}{p.prazo ? ` (até ${dataBr(p.prazo)})` : ""}</li>)}</ul>}
          </Quadro>
        ))
      )}

      {secao === "notas" && (
        <Quadro nome="Anotações do dono">
          <Textarea rows={12} value={notas} placeholder="Decisões, ideias e combinados com o time. Fica salvo no cérebro." onChange={(e) => onNotas(e.target.value)} />
          <p className="text-xs text-slate-500">Use o botão Salvar alterações no topo da tela.</p>
        </Quadro>
      )}
    </div>
  );
}
