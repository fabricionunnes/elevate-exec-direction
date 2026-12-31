// Desenho do funil de mini-eventos com o número ao vivo de cada etapa.
// 05/12/2026 (Fabrício: "queria ver se estamos dentro do projetado em cada métrica", "tá muito amador, parece um jogo" e, sobre a tabela, "ficou muito feio"):
// cartões grandes com os 4 números principais e funil horizontal contra o projetado; pré-venda entra no gráfico de vendas por dia.
// Projetado: tráfego (cliques, leads, página, gasto) cresce em linha reta do início do teste até o fim da venda;
// ingressos seguem a curva da turma (vendas por dia); checkout acompanha a curva dos ingressos.
import type { CSSProperties, ReactNode } from "react";
import { ChevronDown, ChevronRight, ChevronUp } from "lucide-react";

/** Faturado = vendido no CRM. Recebido = o que entrou de fato no financeiro. */
export interface VendasMM { vendas: number; faturado: number; recebido: number; desconto: number; em_atraso: number; a_vencer: number; sem_parcela: number }

export interface DesenhoDados {
  cidade: string; dataEv: string; horario: string; preco: number; vagas: number;
  cliques: number; gasto: number; receita: number; leads: number; pagina: number; checkout: number; ingressos: number; presentes: number;
  semAbordagem: number; naoComprou: number; pagouFaltou: number; presencaConfirmada: number;
  callsAgendadas: number; callsRealizadas: number; fechados: number;
  // Valor real das vendas do Mastermind Alpha da turma (função miniev_vendas_turma). null enquanto carrega.
  mm: VendasMM | null;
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
// Barra do realizado: o azul-marinho da marca some no fundo escuro do Nexus (Fabrício, 31/12/2026: "aqui ficou tudo muito apagado").
const AZUL_BARRA = "#4C9BE8";
// 14/12/2026 (Fabrício: "as vendas do mastermind tem que aparecer aqui também"): valor fechado nas duas primeiras vendas, Meire e Sueli.
// Só referência de preço para turma que ainda não vendeu. O que a turma vendeu e recebeu vem do CRM e do
// financeiro (d.mm). Fabrício, 31/12/2026: "foram 4 vendas, das 4 eu faturei 30 mil, pois teve uma de 24 mil,
// porém uma de 2 mil não pagou então faturamento foi 30 mas receita 28". Antes era vendas x R$ 2.000 fixos.
const MASTERMIND_MES = 2000;
/** "R$ 27.800 recebido · R$ 2.000 em atraso · R$ 0 a vencer", só com o que existe. */
function situacaoMM(mm: VendasMM): string {
  const partes = [`${brl(mm.recebido)} recebido`];
  if (mm.em_atraso > 0) partes.push(`${brl(mm.em_atraso)} em atraso`);
  if (mm.a_vencer > 0) partes.push(`${brl(mm.a_vencer)} a vencer`);
  if (mm.sem_parcela > 0) partes.push(`${brl(mm.sem_parcela)} sem parcela lançada`);
  if (mm.desconto > 0) partes.push(`${brl(mm.desconto)} de desconto`);
  return partes.join(" · ");
}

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
  const janela = d.dias.filter((x) => !x.ymd.startsWith("0000")); // tira a coluna de pré-venda
  const diaN = janela.findIndex((x) => x.ymd === hoje);
  return { linhas, custos, taxas, fT, fCurva, diaN: diaN >= 0 ? diaN + 1 : null, totalDias: janela.length };
}

const TOM: Record<Status, { txt: string; bar: string; dot: string; chip: string }> = {
  ok: { txt: "text-emerald-700", bar: "bg-emerald-500", dot: "bg-emerald-500", chip: "bg-emerald-50 text-emerald-700" },
  perto: { txt: "text-amber-700", bar: "bg-amber-500", dot: "bg-amber-500", chip: "bg-amber-50 text-amber-700" },
  atras: { txt: "text-rose-700", bar: "bg-rose-500", dot: "bg-rose-500", chip: "bg-rose-50 text-rose-700" },
  espera: { txt: "text-slate-500", bar: "bg-slate-300", dot: "bg-slate-300", chip: "bg-slate-100 text-slate-600" },
};
type Linha = ReturnType<typeof calcularRitmo>["linhas"][number];

// frase do desvio: "3 acima do projetado" / "R$ 7 acima do limite"
function desvio(x: Linha, menor = false) {
  if (x.s === "espera") return "Ainda sem base";
  const dif = x.real - x.proj;
  if (menor) return dif <= 0 ? `${x.fmt(-dif)} abaixo do limite` : `${x.fmt(dif)} acima do limite`;
  return dif >= 0 ? `${x.fmt(dif)} acima do projetado` : `${x.fmt(-dif)} abaixo do projetado`;
}

function Trilho({ real, proj, meta, s, alto = false }: { real: number; proj: number; meta: number; s: Status; alto?: boolean }) {
  const w = meta > 0 ? Math.min(100, (real / meta) * 100) : 0;
  const mk = meta > 0 ? Math.min(100, (proj / meta) * 100) : 0;
  return (
    <div className={`relative w-full rounded-full bg-slate-100 ${alto ? "h-2" : "h-1.5"}`}>
      <div className={`absolute inset-y-0 left-0 rounded-full ${TOM[s].bar}`} style={{ width: `${Math.max(w, real > 0 ? 2 : 0)}%` }} />
      {meta > 0 && <div className="absolute -top-1 -bottom-1 w-0.5 rounded bg-foreground" style={{ left: `calc(${mk}% - 1px)` }} title="Onde deveria estar hoje" />}
    </div>
  );
}

function Kpi({ rotulo, x, menor = false, rodape }: { rotulo: string; x: Linha; menor?: boolean; rodape: string }) {
  return (
    <div className="flex flex-col rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200/80">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-slate-600">{rotulo}</span>
        <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${TOM[x.s].chip}`}>{STATUS[x.s].txt}</span>
      </div>
      <div className="mt-3 flex items-baseline gap-2">
        <span className="text-[34px] font-semibold leading-none tracking-tight tabular-nums text-slate-900">{x.real ? x.fmt(x.real) : "—"}</span>
        <span className="text-sm text-slate-400">{menor ? `limite ${x.fmt(x.meta)}` : `de ${x.fmt(x.meta)}`}</span>
      </div>
      <div className={`mt-1.5 text-[13px] font-medium ${TOM[x.s].txt}`}>{desvio(x, menor)}</div>
      {!menor && <div className="mt-4"><Trilho real={x.real} proj={x.proj} meta={x.meta} s={x.s} alto /></div>}
      <div className="mt-auto pt-3 text-xs text-slate-500">{rodape}</div>
    </div>
  );
}

function Placar({ d }: { d: DesenhoDados }) {
  const r = calcularRitmo(d);
  const L = (n: string) => r.linhas.find((x) => x.nome === n)!;
  const C = (n: string) => r.custos.find((x) => x.nome === n);
  const ing = L("Ingressos"), leads = L("Leads");
  const inv = C("Investimento"), cpl = C("Custo por lead");
  const etapas = r.linhas;
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900">Ritmo da turma</h2>
          <p className="text-sm text-slate-500">Cada número contra onde ele deveria estar hoje. O traço na barra é o projetado.</p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          {r.diaN && <span className="rounded-md bg-foreground px-2.5 py-1 font-medium text-background">Dia {r.diaN} de {r.totalDias}</span>}
          <span className="rounded-md bg-white px-2.5 py-1 text-slate-600 ring-1 ring-slate-200">{Math.round(r.fT * 100)}% do tráfego</span>
          <span className="rounded-md bg-white px-2.5 py-1 text-slate-600 ring-1 ring-slate-200">{Math.round(r.fCurva * 100)}% da curva de vendas</span>
        </div>
      </div>

      <Resultado d={d} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi rotulo="Ingressos vendidos" x={ing} rodape={`Projetado hoje ${ing.fmt(ing.proj)} · fecha em ≈ ${ing.fmt(ing.fecha)}`} />
        <Kpi rotulo="Leads" x={leads} rodape={`Projetado hoje ${leads.fmt(leads.proj)} · fecha em ≈ ${leads.fmt(leads.fecha)}`} />
        {inv && <Kpi rotulo="Investimento" x={inv} rodape={`Projetado hoje ${inv.fmt(inv.proj)} · teto ${inv.fmt(inv.meta)}`} />}
        {cpl && <Kpi rotulo="Custo por lead" x={cpl} menor rodape={`Custo por ingresso ${C("Custo por ingresso")?.real ? brl(C("Custo por ingresso")!.real) : "—"} · limite ${brl(C("Custo por ingresso")?.meta || 0)}`} />}
      </div>

      <Funil3D d={d} />

      <div className="rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/80">
        <div className="flex items-baseline justify-between border-b border-slate-100 px-5 py-3.5">
          <h3 className="text-[15px] font-semibold text-slate-900">Funil contra o projetado</h3>
          <span className="text-xs text-slate-500">Realizado · projetado hoje · meta final</span>
        </div>
        <div className="overflow-x-auto">
          <div className="grid min-w-[900px]" style={{ gridTemplateColumns: "1fr auto 1fr auto 1fr auto 1fr auto 1fr" }}>
            {etapas.map((x, i) => {
              const t = i > 0 ? r.taxas[[0, 1, 2, 4][i - 1]] : null;
              const st: Status = t && t.real !== null ? status(t.real, t.meta) : "espera";
              return [
                i > 0 && (
                  <div key={x.nome + "t"} className="flex flex-col items-center justify-center px-1 text-center">
                    <span className={`text-xs font-semibold tabular-nums ${TOM[st].txt}`}>{pctTxt(t?.real ?? null)}</span>
                    <ChevronRight className="h-4 w-4 text-slate-300" />
                    <span className="text-[10.5px] text-slate-400">meta {pctTxt(t?.meta ?? null)}</span>
                  </div>
                ),
                <div key={x.nome} className="px-5 py-5">
                  <div className="flex items-center gap-1.5 text-[13px] font-medium text-slate-600"><span className={`h-2 w-2 rounded-full ${TOM[x.s].dot}`} />{x.nome}</div>
                  <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-slate-900">{x.fmt(x.real)}</div>
                  <div className="mt-0.5 text-xs tabular-nums text-slate-500">projetado {x.fmt(x.proj)} · meta {x.fmt(x.meta)}</div>
                  <div className="mt-3"><Trilho real={x.real} proj={x.proj} meta={x.meta} s={x.s} /></div>
                  <div className={`mt-2 text-xs font-medium ${TOM[x.s].txt}`}>{desvio(x)}</div>
                </div>,
              ];
            })}
          </div>
        </div>
        <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
          Projetado hoje: cliques, leads, página e investimento crescem em linha reta do teste até o fim da venda; checkout e ingressos seguem a curva de vendas da turma.
          Lead para ingresso está em {pctTxt(r.taxas[3].real)} contra a meta de {pctTxt(r.taxas[3].meta)}.
        </p>
      </div>

      <PosEvento d={d} />
    </section>
  );
}

// ---------- resultado: quanto gastou e quanto voltou ----------
// 14/12/2026 (Fabrício: "quero que mostre de forma clara quanto gastei e quanto retornou no final tanto de venda de MM quanto de ingresso").
function Resultado({ d }: { d: DesenhoDados }) {
  const mm = d.mm;
  // Quantidade de vendas de serviço, seja ele qual for (função miniev_vendas_turma). Enquanto ela não
  // responde, usa a contagem de cards em "Mastermind fechado" que já está na tela.
  const qtd = mm ? mm.vendas : d.fechados;
  // Saldo pelo recebido (não pelo faturado): ingresso pago mais o que as vendas já pagaram, menos o tráfego.
  const voltou = d.receita + (mm?.recebido || 0);
  const saldo = voltou - d.gasto;
  const vezes = d.gasto > 0 ? voltou / d.gasto : 0;
  const Item = ({ rotulo, valor, sub, cor }: { rotulo: string; valor: string; sub: string; cor?: string }) => (
    <div className="px-5 py-4">
      <div className="text-xs font-medium uppercase tracking-wide text-white/60">{rotulo}</div>
      <div className="mt-1.5 text-[28px] font-semibold leading-none tracking-tight tabular-nums" style={{ color: cor || "#fff" }}>{valor}</div>
      <div className="mt-2 text-xs text-white/70">{sub}</div>
    </div>
  );
  return (
    <div className="overflow-hidden rounded-2xl shadow-sm" style={{ background: NAVY }}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-white/10 px-5 py-3">
        <h3 className="text-[15px] font-semibold text-white">Resultado da turma: quanto gastou e quanto voltou</h3>
        <span className="text-xs text-white/60">Tráfego pago contra ingresso e serviços vendidos</span>
      </div>
      <div className="grid divide-white/10 sm:grid-cols-2 sm:divide-x lg:grid-cols-3 xl:grid-cols-5">
        <Item rotulo="Gastou em tráfego" valor={brl(d.gasto)} sub={d.ingressos ? `${brl(d.gasto / d.ingressos)} por ingresso vendido` : "Nenhum ingresso vendido ainda"} />
        <Item rotulo="Voltou em ingresso" valor={brl(d.receita)} sub={`${num(d.ingressos)} ${d.ingressos === 1 ? "pessoa" : "pessoas"} com ingresso pago${d.gasto > 0 ? ` · cobre ${Math.round((d.receita / d.gasto) * 100)}% do tráfego` : ""}`} />
        {/* Fabrício, 31/12/2026: "aqui quero um card de quantidade de vendas também" · "não de ingresso, mas de algum serviço" · "seja ele qual for" */}
        <Item rotulo="Vendas de serviço" valor={num(qtd)}
          sub={!qtd ? "Nenhuma venda de serviço ainda. Ingresso não conta aqui" : `Fora o ingresso${mm ? ` · ticket médio ${brl(mm.faturado / qtd)}` : ""}${d.gasto > 0 ? ` · ${brl(d.gasto / qtd)} de tráfego por venda` : ""}`} />
        <Item rotulo="Faturou em serviços" valor={!qtd ? "R$ 0" : mm ? brl(mm.faturado) : "—"}
          sub={!qtd ? "Nenhuma venda fechada ainda" : mm ? `${num(qtd)} ${qtd === 1 ? "venda" : "vendas"} · ${situacaoMM(mm)}` : `${num(qtd)} ${qtd === 1 ? "venda" : "vendas"} · lendo os valores no financeiro`} />
        <Item rotulo="Saldo da turma" valor={qtd && !mm ? "—" : `${saldo >= 0 ? "+" : "−"} ${brl(Math.abs(saldo))}`} cor={saldo >= 0 ? "#6EE7B7" : "#FCA5A5"}
          sub={d.gasto > 0 ? `Voltou ${vezes.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} vezes o que gastou, contando o ingresso e o que as vendas já pagaram` : "Sem gasto de tráfego registrado"} />
      </div>
    </div>
  );
}

// 14/12/2026 (Fabrício: "em calls agendadas, queria que contabilizasse só em cima dos ICPs"): quem pode virar cliente é o dono presente.
// Sai da conta quem já é cliente e quem veio como gerente ou vendedor de outro participante. O número fica em metas.icp_presentes da turma;
// sem ele, vale o total de presentes.
const icpPresentes = (d: DesenhoDados) => (d.metas?.icp_presentes > 0 ? d.metas.icp_presentes : d.presentes);
const temIcp = (d: DesenhoDados) => d.metas?.icp_presentes > 0;

// ---------- funil 3D: do clique à venda do Mastermind Alpha ----------
// 14/12/2026 (Fabrício: "queria que mostrasse também um funil 3D premium com os números, além dos cards que já tem").
function Funil3D({ d }: { d: DesenhoDados }) {
  const et = [
    { nome: "Cliques no link", v: d.cliques },
    { nome: "Leads", v: d.leads },
    { nome: "Página de venda", v: d.pagina },
    { nome: "Checkout", v: d.checkout },
    { nome: "Ingressos pagos", v: d.ingressos },
    { nome: "Presentes no evento", v: d.presentes },
    ...(temIcp(d) ? [{ nome: "Possíveis clientes", v: icpPresentes(d) }] : []),
    { nome: "Calls agendadas", v: d.callsAgendadas },
    { nome: "Calls realizadas", v: d.callsRealizadas },
    { nome: "Vendas do Mastermind Alpha", v: d.fechados },
  ];
  const N = et.length, H = 58, GAP = 7, TOPO = 34, CX = 330, RY = 13;
  const W0 = 600, WN = 170;
  const larg = (i: number) => W0 - ((W0 - WN) * i) / N; // largura no topo da fatia i (i = N é a base da última)
  const alt = TOPO + N * (H + GAP) + 30;
  return (
    <div className="overflow-hidden rounded-2xl shadow-sm" style={{ background: "linear-gradient(160deg, #0B3557 0%, #082B48 45%, #041829 100%)" }}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-white/10 px-5 py-3.5">
        <h3 className="text-[15px] font-semibold text-white">Funil da turma, do clique à venda</h3>
        <span className="text-xs text-white/60">Número de cada etapa e quanto passou da etapa anterior</span>
      </div>
      <div className="overflow-x-auto px-3 py-4">
        <svg viewBox={`0 0 1000 ${alt}`} className="mx-auto block w-full min-w-[640px] max-w-[980px]" role="img" aria-label="Funil da turma em 3D">
          <defs>
            <linearGradient id="f3d-azul" x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopColor="#0A2B49" /><stop offset="0.22" stopColor="#1C5C92" /><stop offset="0.5" stopColor="#4F9BD9" /><stop offset="0.78" stopColor="#1C5C92" /><stop offset="1" stopColor="#0A2B49" />
            </linearGradient>
            <linearGradient id="f3d-verm" x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopColor="#7A0707" /><stop offset="0.22" stopColor="#D40909" /><stop offset="0.5" stopColor="#FF5A4D" /><stop offset="0.78" stopColor="#D40909" /><stop offset="1" stopColor="#7A0707" />
            </linearGradient>
            <linearGradient id="f3d-tampa" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#9CCBF2" /><stop offset="1" stopColor="#3F86C4" />
            </linearGradient>
            <linearGradient id="f3d-tampa-verm" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#FFB0A8" /><stop offset="1" stopColor="#E0281C" />
            </linearGradient>
            <filter id="f3d-sombra" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="9" /></filter>
          </defs>
          <ellipse cx={CX} cy={alt - 20} rx={WN / 2 + 40} ry={11} fill="#000" opacity="0.45" filter="url(#f3d-sombra)" />
          {et.map((x, i) => {
            const y = TOPO + i * (H + GAP);
            const wt = larg(i), wb = larg(i + 1);
            const ult = i === N - 1;
            const ant = i > 0 ? et[i - 1].v : 0;
            const taxa = i > 0 ? pct(x.v, ant) : null;
            const corpo = `M ${CX - wt / 2} ${y} L ${CX - wb / 2} ${y + H} A ${wb / 2} ${RY} 0 0 0 ${CX + wb / 2} ${y + H} L ${CX + wt / 2} ${y} A ${wt / 2} ${RY} 0 0 1 ${CX - wt / 2} ${y} Z`;
            const xl = CX + wt / 2 + 18;
            return (
              <g key={x.nome}>
                <path d={corpo} fill={`url(#${ult ? "f3d-verm" : "f3d-azul"})`} opacity={0.97 - i * 0.02} />
                <ellipse cx={CX} cy={y} rx={wt / 2} ry={RY} fill={`url(#${ult ? "f3d-tampa-verm" : "f3d-tampa"})`} opacity="0.95" />
                <ellipse cx={CX} cy={y} rx={wt / 2 - 10} ry={RY - 4} fill="#041829" opacity="0.28" />
                <text x={CX} y={y + H / 2 + 16} textAnchor="middle" fill="#fff" fontSize="27" fontWeight="700" style={{ fontVariantNumeric: "tabular-nums" }}>{num(x.v)}</text>
                <line x1={xl - 12} y1={y + H / 2 + 6} x2={690} y2={y + H / 2 + 6} stroke="#fff" strokeOpacity="0.22" strokeDasharray="2 4" />
                <circle cx={xl - 12} cy={y + H / 2 + 6} r="3" fill={ult ? "#FF5A4D" : "#7DB9EC"} />
                <text x={702} y={y + H / 2 + 2} fill="#fff" fontSize="16" fontWeight="600">{x.nome}</text>
                <text x={702} y={y + H / 2 + 22} fill="#fff" fillOpacity="0.62" fontSize="13">
                  {i === 0 ? "Entrada do funil" : taxa === null ? "Sem base na etapa anterior" : `${pctTxt(taxa)} de ${et[i - 1].nome.toLowerCase()}`}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <p className="border-t border-white/10 px-5 py-3 text-xs text-white/60">
        Do clique à venda: {d.cliques > 0 ? `${num(d.cliques)} cliques viraram ${num(d.fechados)} ${d.fechados === 1 ? "venda" : "vendas"} do Mastermind Alpha` : "ainda sem cliques registrados"}.
        A página de venda pode passar de leads porque a mesma pessoa abre mais de uma vez.
        {temIcp(d) && <> Possíveis clientes são os donos presentes, sem quem já é cliente e sem gerente ou vendedor que veio junto. As calls são medidas em cima deles.</>}
      </p>
    </div>
  );
}

// ---------- depois do evento: presença, calls e vendas do Mastermind Alpha ----------
function PosEvento({ d }: { d: DesenhoDados }) {
  const m = d.metas || {};
  const aconteceu = !!d.dataEvento && hojeSP() >= d.dataEvento;
  const et = [
    { nome: "Presentes", real: d.presentes, meta: m.presentes || 0, taxa: pct(d.presentes, d.ingressos), metaTaxa: 80 },
    ...(temIcp(d) ? [{ nome: "Possíveis clientes", real: icpPresentes(d), meta: icpPresentes(d), taxa: pct(icpPresentes(d), d.presentes), metaTaxa: 0 }] : []),
    { nome: "Calls agendadas", real: d.callsAgendadas, meta: m.calls_agendadas || 0, taxa: pct(d.callsAgendadas, icpPresentes(d)), metaTaxa: 50 },
    { nome: "Calls realizadas", real: d.callsRealizadas, meta: m.calls_realizadas || 0, taxa: pct(d.callsRealizadas, d.callsAgendadas), metaTaxa: 80 },
    { nome: "Vendas do Mastermind Alpha", real: d.fechados, meta: m.fechamentos || 0, taxa: pct(d.fechados, d.callsRealizadas), metaTaxa: 25 },
  ];
  const mm = d.mm;
  return (
    <div className="rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/80">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
        <h3 className="text-[15px] font-semibold text-slate-900">Depois do evento: calls e vendas do Mastermind Alpha</h3>
        <span className="text-xs text-slate-500">{aconteceu ? "Realizado · meta final" : "Começa a contar no dia do evento"}</span>
      </div>
      <div className="overflow-x-auto">
        <div className="grid min-w-[900px]" style={{ gridTemplateColumns: et.map((_, i) => (i === et.length - 1 ? "auto 1.2fr" : "auto 1fr")).join(" ") }}>
          {et.map((x, i) => {
            const icp = x.nome === "Possíveis clientes";
            const s: Status = aconteceu ? status(x.real, x.meta) : "espera";
            const st: Status = aconteceu && x.taxa !== null && !icp ? status(x.taxa, x.metaTaxa) : "espera";
            const venda = i === et.length - 1;
            return [
              <div key={x.nome + "t"} className="flex flex-col items-center justify-center px-2 text-center">
                <span className={`text-xs font-semibold tabular-nums ${TOM[st].txt}`}>{pctTxt(aconteceu ? x.taxa : null)}</span>
                <ChevronRight className="h-4 w-4 text-slate-300" />
                <span className="text-[10.5px] text-slate-400">{icp ? "dos presentes" : `meta ${pctTxt(x.metaTaxa)}`}</span>
              </div>,
              <div key={x.nome} className={`px-5 py-5 ${venda ? "bg-slate-50" : ""}`}>
                <div className="flex items-center gap-1.5 text-[13px] font-medium text-slate-600"><span className={`h-2 w-2 rounded-full ${TOM[s].dot}`} />{x.nome}</div>
                <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-slate-900">{num(x.real)}</div>
                <div className="mt-0.5 text-xs tabular-nums text-slate-500">{icp ? `de ${num(d.presentes)} presentes` : `meta ${num(x.meta)}`}</div>
                <div className="mt-3"><Trilho real={x.real} proj={icp ? d.presentes : x.meta} meta={icp ? d.presentes : x.meta} s={s} /></div>
                <div className={`mt-2 text-xs font-medium ${TOM[s].txt}`}>
                  {icp ? "Donos, sem cliente e sem time que veio junto" : !aconteceu ? "Ainda sem base" : x.real >= x.meta ? (x.real > x.meta ? `${num(x.real - x.meta)} acima da meta` : "Meta batida") : `${num(x.meta - x.real)} abaixo da meta`}
                </div>
                {venda && d.fechados > 0 && mm && <div className="mt-2 text-xs font-semibold text-slate-900">{brl(mm.faturado)} faturado · {brl(mm.recebido)} recebido</div>}
              </div>,
            ];
          })}
        </div>
      </div>
      <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
        {d.fechados > 0
          ? <>Custo de tráfego por venda: {brl(d.gasto / d.fechados)}.{mm ? <> As {num(d.fechados)} vendas somam {brl(mm.faturado)} de faturamento: {situacaoMM(mm)}. O recebido paga {(mm.recebido / Math.max(1, d.gasto)).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} vezes o tráfego da turma.</> : null}</>
          : <>A venda do Mastermind Alpha conta quando o card entra em Mastermind fechado, pelo valor da venda no CRM. O recebido vem do financeiro.</>}
      </p>
    </div>
  );
}

// ---------- desenho do funil ----------
function No({ titulo, sub, valor, meta, destaque, pos, passo }: {
  titulo: string; sub?: ReactNode; valor?: number | string; meta?: number | string; destaque?: boolean; tom?: string; pos?: CSSProperties; passo?: number;
}) {
  return (
    <div className={`relative h-full rounded-xl bg-white p-4 ring-1 ${destaque ? "ring-slate-300 shadow-sm" : "ring-slate-200/80"}`} style={pos}>
      <div className="flex items-center gap-2">
        {passo !== undefined && <span className={`flex h-5 w-5 items-center justify-center rounded-md text-[11px] font-semibold ${destaque ? "bg-foreground text-background" : "bg-slate-100 text-slate-600"}`}>{passo}</span>}
        <div className="text-[13px] font-medium text-slate-700">{titulo}</div>
      </div>
      {valor !== undefined && (
        <div className="mt-1.5 flex items-baseline gap-1.5">
          <span className="text-2xl font-semibold tabular-nums leading-none text-slate-900">{typeof valor === "number" ? valor.toLocaleString("pt-BR") : valor}</span>
          {meta !== undefined && <span className="text-xs text-slate-400">/ {typeof meta === "number" ? meta.toLocaleString("pt-BR") : meta}</span>}
        </div>
      )}
      {sub && <div className="mt-2 text-xs leading-relaxed text-slate-500">{sub}</div>}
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
    <section className="rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/80">
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-slate-100 px-5 py-3.5">
        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">Fase {numero}</span>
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
          <div className="rounded-xl p-4 ring-1 ring-slate-200/80">
            <div className="flex items-baseline justify-between">
              <div className="text-[13px] font-semibold text-slate-900">Vendas por dia</div>
              <div className="flex items-center gap-3 text-[11px] text-slate-500">
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: AZUL_BARRA }} />Realizado</span>
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-slate-200" />Curva de referência</span>
              </div>
            </div>
            <div className="mt-3 flex h-32 items-end gap-3">
              {d.dias.map((x, i) => (
                <div key={x.ymd} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                  <span className="text-xs tabular-nums text-slate-900"><b className="font-semibold">{x.vendas}</b><span className="text-slate-400">{x.ref !== null ? ` / ${x.ref}` : ""}</span></span>
                  <div className="relative flex w-full max-w-[56px] flex-1 items-end">
                    <div className="w-full rounded-md bg-slate-100" style={{ height: `${((x.ref || 0) / d.maxDia) * 100}%` }} />
                    <div className="absolute bottom-0 left-2 right-2 rounded-md" style={{ height: `${(x.vendas / d.maxDia) * 100}%`, background: AZUL_BARRA }} />
                  </div>
                  <span className={`text-[11px] ${x.ymd === hoje ? "font-semibold text-slate-900" : i === pico ? "font-medium text-slate-700" : "text-slate-500"}`}>
                    {x.rotulo}{x.ymd === hoje ? " · hoje" : i === pico ? " · pico" : ""}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 p-4 text-[13px] leading-relaxed text-slate-600">
            <div className="text-[13px] font-semibold text-slate-900">Risco calculado</div>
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
          <Seta pos={em("4", 1)} real={pct(d.callsAgendadas, icpPresentes(d))} alvo={50} rotulo={temIcp(d) ? `meta 50% de ${icpPresentes(d)} donos` : "meta 50%"} />
          <No passo={3} pos={em("5", 1)} titulo="Pitch pra call" valor={d.callsAgendadas} meta={m.calls_agendadas}
            sub="No fim do dia, com QR code na sala. Não vende no palco, não fala preço." />
          <Seta pos={em("6", 1)} real={pct(d.callsRealizadas, d.callsAgendadas)} alvo={80} rotulo="meta 80%" />
          <No passo={4} pos={em("7", 1)} titulo="Call de fechamento" valor={d.callsRealizadas} meta={m.calls_realizadas}
            sub="40 minutos. Prazo de decisão de 48h." />
          <Seta pos={em("8", 1)} real={pct(d.fechados, d.callsRealizadas)} alvo={25} rotulo="meta 25%" />
          <No passo={5} destaque pos={em("9", 1)} titulo="Mastermind Alpha" valor={d.fechados} meta={m.fechamentos}
            sub={d.fechados > 0 && d.mm ? <>{brl(d.mm.faturado)} faturado. {brl(d.mm.recebido)} recebido.</> : <>Preço de referência: {brl(MASTERMIND_MES)} por mês.</>} />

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
