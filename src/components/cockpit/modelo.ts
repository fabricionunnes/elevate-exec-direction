// Cockpit do Diretor (etapa 2, 24/12/2026): contas do painel.
// Os dados chegam da RPC cockpit_painel, que já corta no banco o que cada papel pode ver
// (o vendedor recebe só os próprios lançamentos e o percentual dos colegas). As contas reaproveitam
// as do Painel de KPIs (calcMes, serieRitmo, serieMeses, alertas), com os dias úteis da empresa
// (company_daily_goal_settings) no lugar da regra padrão. Nada aqui chama IA: tudo é regra fixa.
import { isHoliday } from "@/lib/businessDays";
import {
  alertas, calcMes, primeiroNome, serieMeses, serieRitmo, ym,
  type Alerta, type Bruto, type Calc, type DiasUteis, type Pessoa,
} from "@/components/painel-kpis/modelo";

export type Colega = { nome: string; eu: boolean; ritmo: number | null; pct_meta: number | null };
/** orçamento em aberto sem mudança há 7 dias ou mais (etapa 3). Nada do comprador: só id no sistema, valor e datas. */
export type Orcamento = {
  id: string; sistema: Sistema; vendedor: string | null; valor: number; situacao: string | null;
  criado_em: string | null; ultima_mudanca: string; dias: number;
};
export type Sistema = "bling" | "kommo" | "rdstation";
/** uma ligação com o sistema de vendas, gravada no fim de toda rodada (cockpit_fontes) */
export type Fonte = {
  sistema: Sistema; rotina: "vendas" | "orcamentos" | "reunioes";
  ultima_tentativa: string | null; ultima_leitura_boa: string | null;
  /** mesma regra da vigia: 1 dia útil inteiro sem leitura boa */
  atrasada: boolean;
  /** só vem para a equipe da UNV */
  erro: string | null;
};
export const nomeSistema = (s: Sistema) => ({ bling: "Bling", kommo: "Kommo", rdstation: "RD Station" })[s] ?? s;
export const nomeRotina = (r: Fonte["rotina"]) => ({ vendas: "vendas", orcamentos: "orçamentos", reunioes: "reuniões" })[r] ?? r;
export type ConfigDias = { sabado: boolean; domingo: boolean; feriados: boolean };
export type BrutoCockpit = Bruto & {
  papel: "dono" | "vendedor";
  eu: string | null;
  dias: { total: number; passados: number; restantes: number; corte: number; fim: number; util: boolean[] };
  config: ConfigDias;
  /** só para o vendedor: ritmo e % da meta de cada um, sem valor em reais */
  colegas: Colega[] | null;
  /** etapa 3: orçamentos parados (null enquanto a empresa não tem leitura de orçamentos) */
  orcamentos: Orcamento[] | null;
  origem: unknown | null;
  /** etapa 3: ligações com o sistema de vendas e até quando os números de venda valem */
  fontes?: Fonte[];
  valem_ate?: string | null;
  so_leitura: boolean;
};

/** faixas do semáforo: verde a partir de 100%, amarelo de 85% a 99%, vermelho abaixo de 85% */
export type Cor = "g" | "a" | "r" | "n";
// cor e texto pelo percentual MOSTRADO (inteiro): 99,8% aparece como "100%" e por isso é verde, igual em todas as telas
const pctMostrado = (r: number) => Math.round(r * 100);
export const cor = (r: number | null | undefined): Cor => (r == null ? "n" : pctMostrado(r) >= 100 ? "g" : pctMostrado(r) >= 85 ? "a" : "r");
export const rotuloRitmo = (r: number | null | undefined) =>
  ({ n: "sem meta", g: "no ritmo", a: "pouco abaixo", r: "abaixo do ritmo" })[cor(r)];

/** "2026-12-24" → Date ao meio-dia (evita virar o dia por fuso) */
export const dataDe = (iso: string) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)), 12);
export const isoDe = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** mesma regra de cockpit_dia_util no banco e do DailyGoalCard */
export function ehUtil(iso: string, cfg: ConfigDias) {
  const d = dataDe(iso), w = d.getDay();
  if (w === 6 && !cfg.sabado) return false;
  if (w === 0 && !cfg.domingo) return false;
  if (!cfg.feriados && isHoliday(d)) return false;
  return true;
}
function uteisNoMes(mesIso: string, cfg: ConfigDias) {
  const a = Number(mesIso.slice(0, 4)), m = Number(mesIso.slice(5, 7));
  const fim = new Date(a, m, 0).getDate();
  let n = 0;
  for (let d = 1; d <= fim; d++) if (ehUtil(`${mesIso.slice(0, 7)}-${String(d).padStart(2, "0")}`, cfg)) n++;
  return n;
}

export type Cockpit = ReturnType<typeof montar>;

/** junta tudo o que as telas usam */
export function montar(b: BrutoCockpit) {
  const hoje = dataDe(b.hoje);
  const du: DiasUteis = { ...b.dias };
  const k = calcMes(b, b.mes, {}, hoje, du);
  const s = serieRitmo(k.metaF, k.dias.map((d) => d.fat), b.mes, hoje, du);
  const emAndamento = k.emAndamento && du.restantes > 0;
  const ritmo = s && s.esperado > 0 ? s.vendido / s.esperado : null;
  const comMeta = k.pessoas.filter((p) => p.ranking && (p.metaF ?? 0) > 0);
  const abaixo = comMeta.filter((p) => cor(p.ritmo) === "r").sort((a, z) => (a.ritmo ?? 0) - (z.ritmo ?? 0));
  const eu = b.eu ? k.pessoas.find((p) => p.id === b.eu) ?? null : null;
  return { b, hoje, du, k, s, emAndamento, ritmo, comMeta, abaixo, eu, atraso: atrasoDado(b, hoje) };
}

/**
 * Com a ligação registrada (cockpit_fontes), vale a regra da vigia, calculada no banco: atrasado quando passou
 * 1 dia útil inteiro sem leitura boa, e os números valem até a última leitura boa. Dia sem venda não é atraso.
 * Sem ligação registrada (empresa ainda sem sistema ligado), segue a regra antiga: sem lançamento novo há mais
 * de 1 dia útil (26 horas em dia útil).
 */
export function atrasoDado(b: BrutoCockpit, agora = new Date()) {
  const vendas = (b.fontes ?? []).filter((f) => f.rotina === "vendas");
  if (vendas.length) {
    const desde = b.valem_ate ?? null;
    return { atrasado: vendas.some((f) => f.atrasada), semDado: !desde, desde, ligado: true };
  }
  if (!b.atualizado_em) return { atrasado: false, semDado: true, desde: null as string | null, ligado: false };
  const h = (Date.now() - new Date(b.atualizado_em).getTime()) / 36e5;
  const util = ehUtil(isoDe(agora), b.config);
  return { atrasado: h > 26 && util, semDado: false, desde: b.atualizado_em as string | null, ligado: false };
}

/** orçamentos parados de um vendedor (ou de todos), do maior pro menor. O vendedor já recebe só os dele. */
export const paradosDe = (b: BrutoCockpit, id?: string) =>
  (b.orcamentos ?? []).filter((o) => !id || o.vendedor === id).sort((a, z) => z.valor - a.valor);

/** números de um vendedor no formato dos números do time, para o semáforo e os quadros */
export function numerosPessoa(c: Cockpit, p: Pessoa) {
  const s = serieRitmo(p.metaF, diasDaPessoa(c.b, p.id, c.du.fim), c.b.mes, c.hoje, c.du);
  return { s, ritmo: s && s.esperado > 0 ? s.vendido / s.esperado : null };
}
export function diasDaPessoa(b: BrutoCockpit, id: string, fim: number) {
  const out = Array(fim).fill(0);
  const k = ym(b.mes);
  for (const [d, sp, f] of b.diario) if (sp === id && ym(d) === k) out[Number(d.slice(8, 10)) - 1] += f;
  return out;
}

/* ======================= 3 ações da semana (lista fixa de regras) ======================= */
export type Acao = { titulo: string; porque: string };
export function acoes(c: Cockpit): Acao[] {
  const L: Acao[] = [];
  const ord = [...c.comMeta].filter((p) => p.ritmo != null).sort((a, z) => (a.ritmo ?? 0) - (z.ritmo ?? 0));
  ord.filter((p) => (p.ritmo ?? 1) < 0.7).slice(0, 2).forEach((p) => L.push({
    titulo: `Sentar 15 minutos com ${primeiroNome(p.nome)} e abrir a lista de orçamentos`,
    porque: `Entrou porque ${primeiroNome(p.nome)} está em ${Math.round((p.ritmo ?? 0) * 100)}% do ritmo do mês, menos de 70%.`,
  }));
  // orçamentos parados: regra pronta, entra quando o dado existir (etapa 3)
  if (Array.isArray(c.b.orcamentos) && c.b.orcamentos.length)
    L.push({ titulo: "Retomar os orçamentos parados, do maior pro menor", porque: "Entrou porque há orçamento sem avanço há 7 dias ou mais." });
  if (c.ritmo != null && cor(c.ritmo) !== "g") L.push({ titulo: "Combinar com o time a meta de cada dia até o fim do mês", porque: "Entrou porque o mês está atrás do esperado." });
  else if (c.ritmo != null) L.push({ titulo: "Combinar com o time um segundo alvo pro mês", porque: "Entrou porque o mês está no ritmo ou acima dele." });
  const melhor = ord[ord.length - 1];
  if (melhor && (melhor.ritmo ?? 0) > 0)
    L.push({ titulo: `Pedir pra ${primeiroNome(melhor.nome)} contar ao time como fechou a melhor venda da semana`, porque: `Entrou porque ${primeiroNome(melhor.nome)} tem o melhor ritmo do time.` });
  L.push({ titulo: "Oferecer um item a mais nas vendas da semana", porque: "Entrou por ser a ação padrão quando nenhuma outra regra dispara." });
  return L.slice(0, 3);
}

/* ======================= leitura da semana ======================= */
/** semana fechada anterior (segunda a domingo) e a de antes, para comparar */
export function leituraSemana(c: Cockpit) {
  const { b } = c;
  const hoje = c.hoje;
  const dow = (hoje.getDay() + 6) % 7; // 0 = segunda
  const seg = new Date(hoje); seg.setDate(hoje.getDate() - dow - 7);
  const dom = new Date(seg); dom.setDate(seg.getDate() + 6);
  const segAnt = new Date(seg); segAnt.setDate(seg.getDate() - 7);
  const domAnt = new Date(seg); domAnt.setDate(seg.getDate() - 1);
  const [ini, fim, iniAnt, fimAnt] = [seg, dom, segAnt, domAnt].map(isoDe);

  // meta do vendedor no mês do dia; esperado da semana = meta ÷ dias úteis do mês, somado em cada dia útil da semana
  const totais = new Map<string, number>();
  const metaDe = (sp: string, iso: string) => b.metas.find((l) => ym(l[0]) === ym(iso) && l[1] === sp)?.[2] ?? null;
  const totalMes = (iso: string) => { const k = ym(iso); if (!totais.has(k)) totais.set(k, uteisNoMes(`${k}-01`, b.config)); return totais.get(k)!; };
  const dias: string[] = [];
  for (let d = new Date(seg); d <= dom; d.setDate(d.getDate() + 1)) dias.push(isoDe(d));
  const uteis = dias.filter((d) => ehUtil(d, b.config));

  const pessoas = b.pessoas.filter((p) => p.ranking).map((p) => {
    const fat = b.diario.filter((l) => l[1] === p.id && l[0] >= ini && l[0] <= fim).reduce((x, l) => x + l[2], 0);
    const vendas = b.diario.filter((l) => l[1] === p.id && l[0] >= ini && l[0] <= fim).reduce((x, l) => x + l[3], 0);
    let esp: number | null = null;
    for (const d of uteis) { const m = metaDe(p.id, d); if (m) esp = (esp ?? 0) + m / (totalMes(d) || 1); }
    return { id: p.id, nome: p.nome, fat, vendas, esp, pct: esp ? fat / esp : null };
  }).filter((p) => p.fat || p.esp).sort((a, z) => (z.pct ?? -1) - (a.pct ?? -1));

  const fat = b.diario.filter((l) => l[0] >= ini && l[0] <= fim).reduce((x, l) => x + l[2], 0);
  const vendas = b.diario.filter((l) => l[0] >= ini && l[0] <= fim).reduce((x, l) => x + l[3], 0);
  const fatAnt = b.diario.filter((l) => l[0] >= iniAnt && l[0] <= fimAnt).reduce((x, l) => x + l[2], 0);
  const esp = pessoas.reduce((x, p) => x + (p.esp ?? 0), 0) || null;
  // o diário vem do mês anterior em diante: no começo do mês a semana de antes pode cair fora
  const temAnt = iniAnt >= mesAntes(b.mes);
  return { ini, fim, fat, vendas, esp, pct: esp ? fat / esp : null, fatAnt: temAnt ? fatAnt : null, pessoas, diasUteis: uteis.length };
}
const mesAntes = (iso: string) => { const d = new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 2, 1); return isoDe(d); };

/* ======================= avisos ======================= */
/** pontos de atenção do Painel de KPIs, com a faixa do Cockpit (85%) no lugar da de 70% por vendedor */
export function pontosAtencao(c: Cockpit): Alerta[] {
  const base = alertas(c.b, c.k as Calc, new Date(), c.du).filter((a) => !(a.abre.view === "pessoa" && /% do ritmo$/.test(a.titulo)));
  const extra: Alerta[] = c.emAndamento ? c.abaixo.map((p) => ({
    gravidade: (p.ritmo ?? 0) < 0.7 ? "alta" : "media",
    titulo: `${primeiroNome(p.nome)} em ${Math.round((p.ritmo ?? 0) * 100)}% do ritmo`,
    detalhe: `abaixo de 85% do esperado até hoje`,
    abre: { view: "pessoa", id: p.id },
  })) : [];
  const ordem = { alta: 0, media: 1, baixa: 2 };
  return [...base, ...extra].sort((a, z) => ordem[a.gravidade] - ordem[z.gravidade]);
}

export const serieDoAno = (b: BrutoCockpit) => serieMeses(b);
