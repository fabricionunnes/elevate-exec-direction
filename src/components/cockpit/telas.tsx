// Telas do Cockpit do Diretor. Peças e tema do Painel de Controle (.pc, ui.tsx), moldura do Alpha.
// Telas do dono: Painel, Vendedores, Mês a mês, Leitura da semana, Avisos, Metas, De onde vem.
// Telas do vendedor: Meu painel, Orçamentos parados, Minha semana, De onde vem.
// Etapa 3: orçamentos parados e as ligações com o sistema de vendas (até quando os números valem).
// Etapa 4: a Leitura da semana vem da tabela cockpit_leituras_semana (gerada no banco segunda às 8h, por regra,
// com as ações da lista fixa cockpit_acoes). Sem leitura gravada ainda, a tela mostra a prévia calculada aqui.
// Onde o dado ainda não existe (empresa sem sistema ligado, origem das vendas) a tela diz isso.
import type { ReactNode } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Panel, St } from "@/components/painel-controle/ui";
import { Tabela } from "./Tabela";
import { brl, dataHoraBR, fp, kfmt, mesCurto, mesLabel, num, pct } from "@/components/painel-controle/fmt";
import { primeiroNome, type Pessoa } from "@/components/painel-kpis/modelo";
import {
  acoes, cor, dataDe, leituraSemana, nomeRotina, nomeSistema, numerosPessoa, paradosDe, pontosAtencao, rotuloRitmo, serieDoAno,
  type Cockpit, type Orcamento,
} from "./modelo";

export type Origem = "fat" | "proj" | "vendas" | "ticket" | "abaixo" | "dia" | "parados" | "posicao";
/** resposta da RPC cockpit_leitura_semana (o vendedor recebe só o dele e o % dos colegas) */
export type LeituraPessoa = { id?: string; nome: string; fat?: number; vendas?: number; esp?: number | null; pct: number | null; pct_ant?: number | null };
export type LeituraAcao = { codigo: string; texto: string; porque: string; vendedor: string | null };
export type LeituraRPC = {
  papel: "dono" | "vendedor";
  eu: string | null;
  semanas: string[];
  leitura: null | {
    semana_ini: string; semana_fim: string; gerada_em: string; enviado_em?: string | null; texto: string | null;
    acoes: LeituraAcao[];
    dados: {
      semana: { ini: string; fim: string; dias_uteis: number; fat?: number; vendas?: number; esp?: number | null; pct?: number | null };
      anterior?: { ini: string; fim: string; fat: number; pct: number | null; variacao: number | null };
      mes?: { fat: number; meta: number | null; pct_meta: number | null; ritmo: number | null; por_dia: number | null; dias_restantes: number };
      pessoas: LeituraPessoa[];
      atrasado?: boolean;
      valem_ate?: string | null;
    };
  };
};

export type Ctx = {
  c: Cockpit;
  ir: (aba: string, id?: string) => void;
  abrirOrigem: (o: Origem) => void;
  equipe: boolean;
};

const clsNum = (r: number | null | undefined) => ({ g: "pos", a: "warn", r: "neg", n: "nd" })[cor(r)];
const diaMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const fonteLinha = (c: Cockpit) => c.atraso.semDado ? (c.atraso.ligado ? "sem leitura boa ainda" : "sem lançamento ainda") : `lido em ${dataHoraBR(c.atraso.desde)}`;

/* ======================= peças ======================= */
function Semaforo({ ritmo, s, eu, emAndamento }: { ritmo: number | null; s: Cockpit["s"]; eu?: boolean; emAndamento: boolean }) {
  if (!s) return (
    <div className="al-sem cp-sem">
      <div className="bola" />
      <div><b>{eu ? "Sua meta do mês ainda não foi cadastrada" : "A meta do mês ainda não foi cadastrada"}</b><p>A UNV cadastra a meta informada pelo dono. Sem ela, o painel mostra o vendido, mas não o ritmo.</p></div>
      <div className="num">do esperado até aqui<strong>-</strong></div>
    </div>
  );
  const x = cor(ritmo);
  const quem = eu ? "Você está" : "O mês está";
  const titulo = !emAndamento
    ? (s.vendido >= s.meta ? `${eu ? "Você bateu" : "O mês bateu"} a meta` : `${eu ? "Você fechou" : "O mês fechou"} em ${fp(s.pctMeta)} da meta`)
    : x === "g" ? `${quem} no ritmo da meta` : x === "a" ? `${quem} um pouco abaixo do ritmo` : `${quem} abaixo do ritmo da meta`;
  const texto = !emAndamento
    ? `Vendido ${brl(s.vendido)} de ${brl(s.meta)}.`
    : s.dif >= 0
      ? `Vendido ${brl(s.dif)} acima do esperado até aqui. Mantendo assim, ${eu ? "você fecha" : "o mês fecha"} em ${brl(s.projecao)}.`
      : `Faltam ${brl(s.falta)} em ${s.du.restantes} dias úteis: ${brl(s.porDiaRestante)} por dia. Hoje a média é ${brl(s.ritmoDia)}.`;
  return (
    <div className={`al-sem cp-sem ${emAndamento ? x : cor(s.pctMeta)}`}>
      <div className="bola" />
      <div><b>{titulo}</b><p>{texto}</p></div>
      <div className="num">{emAndamento ? "do esperado até aqui" : "da meta do mês"}<strong>{fp(emAndamento ? ritmo : s.pctMeta)}</strong></div>
    </div>
  );
}

function AvisoAtraso({ c, equipe }: { c: Cockpit; equipe: boolean }) {
  if (!c.atraso.atrasado) return null;
  return (
    <div className="cp-aviso">
      <b>Números valem até {dataHoraBR(c.atraso.desde)}.</b>{" "}
      {c.atraso.ligado ? "O sistema de vendas não foi lido depois disso." : "Nenhum lançamento novo chegou depois disso."}
      {equipe ? " Verifique a ligação com o sistema de vendas da empresa." : " A UNV já foi avisada e está verificando a leitura do sistema de vendas."}
    </div>
  );
}

function Quadro({ label, valor, sub, onClick, main, cls, rodape }: { label: string; valor: string; sub?: ReactNode; onClick?: () => void; main?: boolean; cls?: string; rodape: string }) {
  return (
    <button type="button" className={`p go cp-tile ${main ? "main" : ""}`} onClick={onClick}>
      <div className="lbl">{label}</div>
      <div className={`val ${valor === "-" ? "nd" : ""} ${cls ?? ""}`}>{valor}</div>
      <div className="sub">{sub}</div>
      <div className="cp-orig"><span className={`dot ${rodape.startsWith("sem") ? "" : "g"}`} />{rodape}</div>
    </button>
  );
}

function GraficoRitmo({ titulo, s, sub }: { titulo: string; s: Cockpit["s"]; sub?: string }) {
  if (!s) return <Panel titulo={titulo} sub={sub}><div className="empty">Sem meta cadastrada para este mês, então não há linha de meta para comparar.</div></Panel>;
  const emAndamento = s.du.corte > 0 && s.du.restantes > 0;
  let acum = s.vendido;
  const dados = s.dias.map((x) => {
    if (s.ritmoDia != null && x.d > s.du.corte && x.util) acum += s.ritmoDia;
    const proj = emAndamento && s.ritmoDia != null && x.d >= s.du.corte ? Math.round(acum) : null;
    return { d: String(x.d).padStart(2, "0"), meta: Math.round(x.meta), real: x.real == null ? null : Math.round(x.real), proj };
  });
  return (
    <Panel titulo={titulo} sub={sub}>
      <ResponsiveContainer width="100%" height={240}>
        <ComposedChart data={dados} margin={{ top: 10, right: 12, left: -8, bottom: 0 }}>
          <defs><linearGradient id="cpArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#3F5F9E" stopOpacity={0.55} /><stop offset="100%" stopColor="#3F5F9E" stopOpacity={0.04} /></linearGradient></defs>
          <CartesianGrid stroke="#262626" vertical={false} />
          <XAxis dataKey="d" tick={{ fill: "#8E8B84", fontSize: 10 }} axisLine={false} tickLine={false} interval={4} />
          <YAxis tick={{ fill: "#8E8B84", fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={(v) => kfmt(v)} />
          <Tooltip contentStyle={{ background: "#181818", border: "1px solid #2C2C2C", fontSize: 12 }} labelFormatter={(l) => `Dia ${l}`}
            formatter={(v: unknown, n: unknown) => [v == null ? "-" : brl(Number(v)), n === "real" ? "Vendido acumulado" : n === "proj" ? "Projeção no ritmo atual" : "Meta acumulada"]} />
          <Line type="stepAfter" dataKey="meta" stroke="#8E8B84" strokeDasharray="6 5" strokeWidth={2} dot={false} />
          <Area type="monotone" dataKey="real" stroke="#7FA2E8" strokeWidth={2.5} fill="url(#cpArea)" connectNulls={false} />
          <Line type="monotone" dataKey="proj" stroke="#F2B544" strokeDasharray="2 4" strokeWidth={2} dot={false} connectNulls={false} />
        </ComposedChart>
      </ResponsiveContainer>
      <div className="note">Linha azul: vendido. Tracejada cinza: meta acumulada por dia útil.{emAndamento && s.projecao != null ? ` Pontilhada amarela: projeção se o ritmo de hoje continuar, fechando em ${brl(s.projecao)}.` : ""}</div>
    </Panel>
  );
}

function ListaVendedores({ c, ir }: { c: Cockpit; ir: Ctx["ir"] }) {
  const ps = [...c.comMeta].sort((a, z) => (z.ritmo ?? -1) - (a.ritmo ?? -1));
  if (!ps.length) return <div className="empty">Nenhum vendedor com meta neste mês.</div>;
  return (
    <>
      {ps.map((p) => (
        <button type="button" key={p.id} className="cp-vd" onClick={() => ir("pessoa", p.id)}>
          <div><b>{primeiroNome(p.nome)}</b><span className={clsNum(p.ritmo)}>{fp(p.ritmo)}, {rotuloRitmo(p.ritmo)}</span></div>
          <div className="al-prog"><i className={cor(p.ritmo)} style={{ width: `${Math.min(pct(p.fat, p.metaF) ?? 0, 1) * 100}%` }} /></div>
          <div><small>{brl(p.fat)} de {brl(p.metaF)}</small><small>{num(p.vendas, 0)} vendas</small></div>
        </button>
      ))}
    </>
  );
}

function BarrasMeses({ c }: { c: Cockpit }) {
  const serie = serieDoAno(c.b).slice(-6);
  const mx = Math.max(...serie.map((m) => Math.max(m.fat ?? 0, m.meta ?? 0)), 1);
  return (
    <div className="cp-meses">
      {serie.map((m) => (
        <div key={m.mes} className={m.mes.slice(0, 7) === c.b.mes.slice(0, 7) ? "at" : ""} title={`${mesLabel(m.mes)}: ${brl(m.fat)}${m.meta ? ` de ${brl(m.meta)}` : ""}`}>
          <div className="z">
            <i style={{ height: `${((m.fat ?? 0) / mx) * 100}%` }} />
            {m.meta ? <u style={{ bottom: `${(m.meta / mx) * 100}%` }} /> : null}
          </div>
          <b>{m.fat == null ? "-" : kfmt(m.fat)}</b>{mesCurto(m.mes)}
        </div>
      ))}
    </div>
  );
}

function Acoes({ c }: { c: Cockpit }) {
  return (
    <ol className="cp-acoes">
      {acoes(c).map((a, i) => <li key={i}><div><b>{a.titulo}</b><small>{a.porque}</small></div></li>)}
    </ol>
  );
}

const VAZIO_ORCAMENTOS = (
  <div className="cp-vazio">
    <b>Ainda sem orçamentos no painel</b>
    Os orçamentos em aberto entram quando a UNV ligar o painel ao sistema de vendas da empresa. A partir daí, aparece aqui
    cada orçamento sem mudança há 7 dias ou mais, do maior pro menor.
  </div>
);

const dataCurta = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : "-");

/** lista de orçamentos parados. Sem nome do comprador: o número é o do sistema de vendas, pra achar o orçamento lá. */
function ListaParados({ c, id, comVendedor }: { c: Cockpit; id?: string; comVendedor?: boolean }) {
  if (!Array.isArray(c.b.orcamentos)) return VAZIO_ORCAMENTOS;
  const lista = paradosDe(c.b, id);
  if (!lista.length) return <div className="empty">Nenhum orçamento parado há 7 dias ou mais. Bom sinal.</div>;
  const nome = (o: Orcamento) => c.k.pessoas.find((p) => p.id === o.vendedor)?.nome;
  const total = lista.reduce((x, o) => x + o.valor, 0);
  return (
    <>
      <Tabela cols={[{ h: "Orçamento", tl: true }, ...(comVendedor ? [{ h: "Vendedor", tl: true }] : []), "Valor", { h: "Situação", tl: true }, "Última mudança", "Parado há"]}
        rows={lista.map((o) => [
          `${nomeSistema(o.sistema)} nº ${o.id}`,
          ...(comVendedor ? [o.vendedor ? primeiroNome(nome(o) ?? "-") : <span key="v" className="nd">sem vendedor</span>] : []),
          brl(o.valor), o.situacao ?? "-", dataCurta(o.ultima_mudanca),
          <b key="d" className={o.dias >= 15 ? "neg" : "warn"}>{o.dias} dias</b>,
        ])} />
      <div className="note">{num(lista.length, 0)} orçamentos somando {brl(total)}. Comece pelo maior. O número é o do orçamento no sistema de vendas; nome e contato do comprador não vêm pro painel.</div>
    </>
  );
}

/* ======================= dono ======================= */
export function PainelDono({ x }: { x: Ctx }) {
  const { c, ir, abrirOrigem, equipe } = x;
  const { k, s } = c;
  const rod = fonteLinha(c);
  return (
    <>
      <Semaforo ritmo={c.ritmo} s={s} emAndamento={c.emAndamento} />
      <AvisoAtraso c={c} equipe={equipe} />
      <div className="grid k6">
        <Quadro main label="Faturamento do mês" valor={brl(k.fat)} sub={k.metaF ? `${fp(k.pctF)} da meta de ${brl(k.metaF)}` : "sem meta cadastrada"} onClick={() => abrirOrigem("fat")} rodape={rod} />
        <Quadro label="Projeção do mês" valor={c.emAndamento ? brl(s?.projecao ?? null) : brl(k.fat)} cls={clsNum(pct(s?.projecao, k.metaF))}
          sub={s ? `${fp(pct(c.emAndamento ? s.projecao : k.fat, k.metaF))} da meta no ritmo atual` : "sem meta para comparar"} onClick={() => abrirOrigem("proj")} rodape={rod} />
        <Quadro label="Vendas" valor={num(k.vendas, 0)} sub={c.du.passados ? `${num(k.vendas / c.du.passados, 1)} por dia útil` : undefined} onClick={() => abrirOrigem("vendas")} rodape={rod} />
        <Quadro label="Ticket médio" valor={brl(k.ticket)} sub={k.ant.vendas ? `${(k.ticket ?? 0) >= k.ant.fat / k.ant.vendas ? "acima" : "abaixo"} do mês anterior (${brl(k.ant.fat / k.ant.vendas)})` : "sem mês anterior para comparar"} onClick={() => abrirOrigem("ticket")} rodape={rod} />
        <Quadro label="Vendedores abaixo do ritmo" valor={c.comMeta.length ? `${c.abaixo.length} de ${c.comMeta.length}` : "-"}
          sub={!c.comMeta.length ? "nenhum vendedor com meta" : c.abaixo.length ? c.abaixo.map((p) => `${primeiroNome(p.nome)} ${fp(p.ritmo)}`).join(", ") : "todos dentro do ritmo"} onClick={() => abrirOrigem("abaixo")} rodape={rod} />
        {/* sexto quadro: orçamentos parados quando o dado existir (etapa 3); até lá, falta por dia útil */}
        {Array.isArray(c.b.orcamentos)
          ? <Quadro label="Orçamentos parados" valor={num(c.b.orcamentos.length, 0)} sub="sem mudança há 7 dias ou mais" onClick={() => abrirOrigem("parados")} rodape={rod} />
          : <Quadro label="Falta por dia útil" valor={c.emAndamento && s ? brl(s.porDiaRestante) : "-"} sub={c.emAndamento && s ? `${brl(s.falta)} em ${c.du.restantes} dias úteis` : s ? (s.falta ? `ficou faltando ${brl(s.falta)}` : "meta batida") : "sem meta cadastrada"} onClick={() => abrirOrigem("dia")} rodape={rod} />}
      </div>
      <div className="grid r2">
        <GraficoRitmo titulo="Vendido contra a meta" s={s} sub={`acumulado de ${mesLabel(c.b.mes)}`} />
        <Panel titulo="3 ações desta semana" sub="tiradas de uma lista fixa de regras"><Acoes c={c} /></Panel>
      </div>
      <div className="grid r2">
        <Panel titulo="Faturamento mês a mês" sub="barra: vendido. Tracejado: meta" onClick={() => ir("meses")}><BarrasMeses c={c} /></Panel>
        <Panel titulo="Vendedores" sub="ritmo de cada um"><ListaVendedores c={c} ir={ir} /></Panel>
      </div>
    </>
  );
}

export function Vendedores({ x }: { x: Ctx }) {
  const { c, ir } = x;
  const ps = [...c.k.pessoas].sort((a, z) => (z.ritmo ?? -1) - (a.ritmo ?? -1) || z.fat - a.fat);
  return (
    <>
      <Panel titulo="Vendedores" sub={`${mesLabel(c.b.mes)}, do melhor ritmo pro pior`}>
        <Tabela cols={[{ h: "Vendedor", tl: true }, "Vendido", "Meta", "Ritmo", "Projeção", "Vendas", "Ticket", "Parados"]}
          onRow={(i) => ir("pessoa", ps[i].id)}
          vazio="Nenhum vendedor cadastrado ainda."
          rows={ps.map((p) => [primeiroNome(p.nome), brl(p.fat), brl(p.metaF), <b key="r" className={clsNum(p.ritmo)}>{fp(p.ritmo)}</b>, brl(c.emAndamento ? p.projecao : p.fat), num(p.vendas, 0), brl(p.ticket),
            Array.isArray(c.b.orcamentos) ? num(paradosDe(c.b, p.id).length, 0) : <span key="p" className="nd">-</span>])} />
        <div className="note">Clique no vendedor para ver o mês dele.{Array.isArray(c.b.orcamentos) ? " Parados: orçamentos em aberto sem mudança há 7 dias ou mais." : " A coluna de orçamentos parados se preenche quando o sistema de vendas for ligado."}</div>
      </Panel>
      <Panel titulo="Orçamentos parados" sub="sem mudança há 7 dias ou mais, do maior pro menor"><ListaParados c={c} comVendedor /></Panel>
    </>
  );
}

export function PessoaDono({ x, id }: { x: Ctx; id: string }) {
  const { c, ir } = x;
  const p = c.k.pessoas.find((q) => q.id === id);
  if (!p) return <div className="al-vazio">Vendedor não encontrado neste mês.</div>;
  const n = numerosPessoa(c, p);
  return (
    <>
      <div><button type="button" className="al-btn" onClick={() => ir("vendedores")}>Voltar</button></div>
      <Panel titulo={p.nome} sub={mesLabel(c.b.mes)}>
        <div className="sub">{brl(p.fat)} de {brl(p.metaF)}{c.emAndamento && p.projecao != null ? `, projeção de ${brl(p.projecao)}` : ""}. {num(p.vendas, 0)} vendas, ticket médio de {brl(p.ticket)}.</div>
      </Panel>
      <Semaforo ritmo={n.ritmo} s={n.s} emAndamento={c.emAndamento} />
      <GraficoRitmo titulo={`${primeiroNome(p.nome)}: vendido contra a meta`} s={n.s} />
      <Panel titulo="Orçamentos parados" sub="sem mudança há 7 dias ou mais"><ListaParados c={c} id={p.id} /></Panel>
    </>
  );
}

export function MesAMes({ x }: { x: Ctx }) {
  const { c } = x;
  const serie = serieDoAno(c.b).filter((m) => m.fat != null || m.meta != null).reverse();
  return (
    <>
      <Panel titulo="Faturamento mês a mês" sub="barra: vendido. Tracejado: meta"><BarrasMeses c={c} /></Panel>
      <Panel titulo="Os últimos 13 meses">
        <Tabela cols={[{ h: "Mês", tl: true }, "Vendido", "Vendas", "Meta", "Atingido"]} vazio="Ainda não há lançamentos."
          rows={serie.map((m) => [
            `${mesLabel(m.mes)}${m.mes.slice(0, 7) === c.b.hoje.slice(0, 7) ? ", em andamento" : ""}`,
            brl(m.fat), num(m.vendas, 0), brl(m.meta), <b key="a" className={clsNum(pct(m.fat, m.meta))}>{fp(pct(m.fat, m.meta))}</b>,
          ])} />
      </Panel>
    </>
  );
}

function AcoesGravadas({ acoes: lista, vazio }: { acoes: LeituraAcao[]; vazio: string }) {
  if (!lista.length) return <div className="empty">{vazio}</div>;
  return (
    <ol className="cp-acoes">
      {lista.map((a) => <li key={`${a.codigo}-${a.vendedor ?? ""}`}><div><b>{a.texto}</b><small>{a.porque}</small></div></li>)}
    </ol>
  );
}

const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** leitura gravada no banco (dono) */
function SemanaGravada({ l, equipe }: { l: NonNullable<LeituraRPC["leitura"]>; equipe: boolean }) {
  const { semana: w, anterior: a, mes: m, pessoas } = l.dados;
  const v = a?.variacao ?? null;
  return (
    <>
      <Panel titulo={`Leitura da semana de ${diaMes(w.ini)} a ${diaMes(w.fim)}`} sub={`semana fechada, de segunda a domingo · gerada em ${dataHora(l.gerada_em)}`}>
        <p className="cp-texto">
          O time vendeu <b>{brl(w.fat ?? 0)}</b> em {num(w.vendas ?? 0, 0)} vendas
          {w.pct != null ? <>, {fp(w.pct)} do que a semana pedia</> : null}.
          {v != null ? ` Foi ${fp(Math.abs(v))} ${v >= 0 ? "a mais" : "a menos"} que na semana anterior (${brl(a?.fat ?? 0)}).` : ""}
          {w.dias_uteis === 0 ? " A semana não teve dia útil pela configuração da empresa." : ""}
        </p>
        {m && (
          <p className="cp-texto" style={{ marginTop: 8 }}>
            {m.meta ? <>No mês, {brl(m.fat)} de {brl(m.meta)} ({fp(m.pct_meta)} da meta), {fp(m.ritmo)} do ritmo esperado.{m.fat < m.meta && m.dias_restantes > 0 ? ` Pra bater a meta: ${brl(m.por_dia)} por dia útil nos ${m.dias_restantes} que faltam.` : ""}</> : <>No mês, {brl(m.fat)}. Sem meta cadastrada pra comparar.</>}
          </p>
        )}
        {l.dados.atrasado && <div className="cp-aviso" style={{ marginTop: 10 }}><b>Leitura atrasada.</b> O sistema de vendas atrasou: os números da semana podem estar incompletos.</div>}
      </Panel>
      <div className="grid r2">
        <Panel titulo="Quem puxou e quem ficou pra trás" sub={`semana de ${diaMes(w.ini)} a ${diaMes(w.fim)}`}>
          <Tabela cols={[{ h: "Vendedor", tl: true }, "Vendido", "Pedia", "Atingido", "Semana anterior"]} vazio="Sem lançamentos nesta semana."
            rows={[...pessoas].sort((x1, x2) => (x2.pct ?? -1) - (x1.pct ?? -1)).map((p) => [
              p.nome, brl(p.fat ?? 0), brl(p.esp ?? null), <b key="a" className={clsNum(p.pct)}>{fp(p.pct)}</b>, fp(p.pct_ant ?? null),
            ])} />
          <div className="note">"Pedia" é a meta do mês do vendedor dividida pelos dias úteis do mês, somada nos dias úteis da semana.</div>
        </Panel>
        <Panel titulo="3 ações pra esta semana" sub="tiradas da lista fixa, pela regra que acendeu cada uma">
          <AcoesGravadas acoes={l.acoes} vazio="Nenhuma ação nesta leitura." />
        </Panel>
      </div>
      {equipe && l.texto && (
        <Panel titulo="Mensagem pro grupo de gestão" sub={l.enviado_em ? `enviada em ${dataHora(l.enviado_em)}` : "ainda não enviada: o envio da leitura começa desligado até a aprovação do texto"}>
          <div className="cp-wa">{l.texto}</div>
        </Panel>
      )}
    </>
  );
}

export function Semana({ x, l }: { x: Ctx; l?: LeituraRPC | null }) {
  const { c } = x;
  if (l?.leitura) return <SemanaGravada l={l.leitura} equipe={x.equipe} />;
  if (c.b.mes.slice(0, 7) !== c.b.hoje.slice(0, 7))
    return <div className="al-vazio">A leitura da semana é sempre da última semana fechada. Volte para o mês atual no topo para vê-la.</div>;
  const w = leituraSemana(c);
  const v = w.fatAnt ? w.fat / w.fatAnt - 1 : null;
  return (
    <>
      <div className="cp-aviso" style={{ marginBottom: 12 }}><b>Prévia.</b> A leitura oficial da semana sai toda segunda às 8h e fica guardada aqui. Até a primeira sair, esta é a conta feita com os números de agora.</div>
      <Panel titulo={`Leitura da semana de ${diaMes(w.ini)} a ${diaMes(w.fim)}`} sub="semana fechada, de segunda a domingo">
        <p className="cp-texto">
          O time vendeu <b>{brl(w.fat)}</b> em {num(w.vendas, 0)} vendas
          {w.pct != null ? <>, {fp(w.pct)} do que a semana pedia</> : null}.
          {v != null ? ` Foi ${fp(Math.abs(v))} ${v >= 0 ? "a mais" : "a menos"} que na semana anterior.` : ""}
          {w.diasUteis === 0 ? " A semana não teve dia útil pela configuração da empresa." : ""}
        </p>
      </Panel>
      <div className="grid r2">
        <Panel titulo="Quem puxou e quem ficou pra trás" sub={`semana de ${diaMes(w.ini)} a ${diaMes(w.fim)}`}>
          <Tabela cols={[{ h: "Vendedor", tl: true }, "Vendido", "Pedia", "Atingido"]} vazio="Sem lançamentos nesta semana."
            rows={w.pessoas.map((p) => [primeiroNome(p.nome), brl(p.fat), brl(p.esp), <b key="a" className={clsNum(p.pct)}>{fp(p.pct)}</b>])} />
          <div className="note">"Pedia" é a meta do mês do vendedor dividida pelos dias úteis do mês, somada nos dias úteis da semana.</div>
        </Panel>
        <Panel titulo="3 ações pra esta semana" sub="tiradas da lista pronta"><Acoes c={c} /></Panel>
      </div>
    </>
  );
}

/** vendedor: os próprios números da semana, só o % dos colegas e as ações que são sobre ele */
export function MinhaSemana({ l }: { l?: LeituraRPC | null }) {
  const r = l?.leitura;
  if (!r) return <div className="al-vazio">A leitura da semana sai toda segunda às 8h. Assim que a primeira sair, ela aparece aqui.</div>;
  const w = r.dados.semana;
  const eu = r.dados.pessoas.find((p) => p.id && p.id === l?.eu);
  const todos = [...r.dados.pessoas].sort((a, z) => (z.pct ?? -1) - (a.pct ?? -1));
  return (
    <>
      <Panel titulo={`Minha semana de ${diaMes(w.ini)} a ${diaMes(w.fim)}`} sub="semana fechada, de segunda a domingo">
        {eu ? (
          <p className="cp-texto">
            Você vendeu <b>{brl(eu.fat ?? 0)}</b> em {num(eu.vendas ?? 0, 0)} vendas
            {eu.pct != null ? <>, {fp(eu.pct)} do que a semana pedia ({brl(eu.esp ?? null)})</> : null}.
            {eu.pct_ant != null ? ` Na semana anterior: ${fp(eu.pct_ant)}.` : ""}
          </p>
        ) : <div className="empty">Sem venda nem meta sua nesta semana.</div>}
        {r.dados.atrasado && <div className="cp-aviso" style={{ marginTop: 10 }}><b>Leitura atrasada.</b> Os números da semana podem estar incompletos.</div>}
      </Panel>
      <div className="grid r2">
        <Panel titulo="O time na semana" sub="só o percentual de cada um">
          {todos.length ? todos.map((q, i) => (
            <div className="cp-pos" key={i}>
              <div><span>{i + 1}º {q.id && q.id === l?.eu ? <b>Você</b> : q.nome}</span><b className={clsNum(q.pct)}>{fp(q.pct)}</b></div>
              <div className="al-prog"><i className={cor(q.pct)} style={{ width: `${Math.min(q.pct ?? 0, 1) * 100}%` }} /></div>
            </div>
          )) : <div className="empty">Ninguém com meta nesta semana.</div>}
          <div className="note">O valor em reais dos colegas não aparece aqui.</div>
        </Panel>
        <Panel titulo="Minhas ações da semana" sub="da lista fixa do Cockpit">
          <AcoesGravadas acoes={r.acoes} vazio="Nenhuma ação sobre você nesta semana." />
        </Panel>
      </div>
    </>
  );
}

export function Avisos({ x }: { x: Ctx }) {
  const { c, ir, equipe } = x;
  const { k, s } = c;
  const hojeD = c.du.corte;
  const dia = hojeD ? k.dias[hojeD - 1] : null;
  const pts = pontosAtencao(c);
  const batidas = c.comMeta.filter((p) => p.metaF && p.fat >= p.metaF);
  const dataHoje = `${c.b.hoje.slice(8, 10)}/${c.b.hoje.slice(5, 7)}`;
  const projPct = s ? pct(s.projecao, s.meta) : null;
  const A: { t: string; quando: string; msg: string; i?: boolean; hoje: string }[] = [
    {
      t: "Resumo do dia", quando: "todo dia útil às 19h30, no grupo de gestão",
      hoje: c.atraso.atrasado ? "hoje não sai: sem dado novo, ele espera a leitura voltar" : "sai hoje",
      msg: `Boa noite. Números de hoje, ${dataHoje}:\n\nVendido hoje: ${brl(dia?.fat ?? 0)} em ${num(dia?.vendas ?? 0, 0)} vendas\nNo mês: ${brl(k.fat)}${k.metaF ? ` de ${brl(k.metaF)} (${fp(k.pctF)})` : ""}${s && c.emAndamento ? `\nPra bater a meta: ${brl(s.porDiaRestante)} por dia útil` : ""}\n${c.abaixo.length ? `Abaixo do ritmo: ${c.abaixo.map((p) => `${primeiroNome(p.nome)} (${fp(p.ritmo)})`).join(", ")}` : "Todos dentro do ritmo"}`,
    },
    {
      t: "Meta em risco", quando: "do dia 20 em diante, se a projeção ficar abaixo de 90% da meta, no grupo de gestão",
      hoje: s && c.emAndamento && hojeD >= 20 && (projPct ?? 1) < 0.9 ? "dispararia hoje" : "não dispara hoje",
      msg: s ? `Meta do mês em risco.\n\nNo ritmo atual o mês fecha em ${brl(s.projecao)}, ${fp(projPct)} da meta. Faltam ${brl(s.falta)} em ${c.du.restantes} dias úteis: ${brl(s.porDiaRestante)} por dia.` : "Sem meta cadastrada, este aviso não tem com o que comparar.",
    },
    {
      t: "Meta individual batida", quando: "na hora em que acontece, pro grupo de vendedores",
      hoje: batidas.length ? `já aconteceu com ${batidas.map((p) => primeiroNome(p.nome)).join(", ")}` : "ninguém bateu ainda",
      msg: batidas.length
        ? `${primeiroNome(batidas[0].nome)} bateu a meta do mês.\n\n${fp(pct(batidas[0].fat, batidas[0].metaF))} da meta individual${c.du.restantes ? `, e ainda faltam ${c.du.restantes} dias úteis` : ""}.\n\nQuem é o próximo?`
        : "[Nome] bateu a meta do mês.\n\n[%] da meta individual, e ainda faltam [n] dias úteis.\n\nQuem é o próximo?",
    },
  ];
  if (equipe) A.push({
    t: "Dado não chegou", quando: "de segunda a sábado às 9h10, quando passa 1 dia útil inteiro sem leitura boa, só pra equipe da UNV (Central de Avisos)", i: true,
    hoje: c.atraso.atrasado ? "dispararia hoje" : "a leitura está em dia",
    msg: `${c.b.empresa}: o sistema de vendas não respondeu desde ${c.atraso.desde ? dataHoraBR(c.atraso.desde) : "[data]"}. Passou 1 dia útil inteiro sem leitura boa. Verificar a ligação. O cliente não recebe este aviso.`,
  });
  return (
    <>
      <Panel titulo="Pontos de atenção agora" sub="regras fixas, sem IA">
        {pts.length ? pts.map((a, i) => (
          <button type="button" key={i} className={`ai ${a.gravidade}`} onClick={() => ir(a.abre.view === "pessoa" && a.abre.id ? "pessoa" : a.abre.view === "fontes" ? "fontes" : "painel", a.abre.id)}>
            <div><b>{a.titulo}</b><em>{a.detalhe}</em></div>
          </button>
        )) : <div className="empty">Nada pedindo atenção agora.</div>}
      </Panel>
      <Panel titulo="Avisos no WhatsApp" sub="texto fixo, só os números mudam">
        <div className="sub">Prévia com os números de hoje. O envio pelo WhatsApp é ligado pela UNV junto com a ligação do sistema de vendas da empresa.</div>
      </Panel>
      <div className="grid g2">
        {A.map((a) => (
          <div className="p" key={a.t}>
            <div className="h"><b>{a.t}</b><span>{a.hoje}</span></div>
            <div className="sub">{a.quando}</div>
            <div className={`cp-wa ${a.i ? "i" : ""}`}>{a.msg}</div>
          </div>
        ))}
      </div>
    </>
  );
}

export function Metas({ x }: { x: Ctx }) {
  const { c } = x;
  const { k } = c;
  const falta = (meta: number | null, fat: number) => (meta ? Math.max(meta - fat, 0) : null);
  const porDia = (v: number | null) => (v != null && c.emAndamento && c.du.restantes ? v / c.du.restantes : null);
  const fEmp = falta(k.metaF, k.fat);
  return (
    <Panel titulo={`Metas de ${mesLabel(c.b.mes)}`} sub="cadastradas pela UNV, só leitura">
      <Tabela cols={[{ h: "Meta", tl: true }, "Valor", "Vendido", "Falta", "Falta por dia útil"]} vazio="Nenhuma meta cadastrada para este mês."
        rows={[
          ...(k.metaF ? [["Empresa", brl(k.metaF), brl(k.fat), brl(fEmp), brl(porDia(fEmp))] as ReactNode[]] : []),
          ...k.pessoas.filter((p) => p.metaF).map((p) => { const f = falta(p.metaF, p.fat); return [primeiroNome(p.nome), brl(p.metaF), brl(p.fat), brl(f), brl(porDia(f))]; }),
        ]} />
      <div className="note">{c.du.total} dias úteis no mês pela configuração da empresa{c.b.config.sabado ? ", com sábado" : ""}{c.b.config.domingo ? ", com domingo" : ""}{c.b.config.feriados ? ", contando feriados" : ", sem feriados"}. A meta é a da empresa cadastrada com o dono; para mudar, fale com a UNV.</div>
    </Panel>
  );
}

/* ======================= de onde vem (dono e vendedor) ======================= */
export function DeOndeVem({ x }: { x: Ctx }) {
  const { c } = x;
  const at = c.atraso;
  const st = at.semDado ? <span className="st n">sem dado</span> : <St ok={!at.atrasado} warn tg="em dia" tw="atrasado" />;
  const quando = at.semDado ? "-" : dataHoraBR(at.desde);
  const fontes = c.b.fontes ?? [];
  const fOrc = fontes.find((f) => f.rotina === "orcamentos");
  const stOrc = !fOrc ? <span key="o" className="st n">a ligar</span>
    : !fOrc.ultima_leitura_boa ? <span key="o" className="st n">sem leitura boa</span>
    : <St key="o" ok={!fOrc.atrasada} warn tg="em dia" tw="atrasado" />;
  const vendedor = c.b.papel === "vendedor";
  const linhas: ReactNode[][] = [
    ["Faturamento", "Lançamentos de faturamento", "soma das vendas fechadas no mês", quando, st],
    ["Projeção", "Conta do Cockpit", "média por dia útil vezes os dias úteis do mês", quando, st],
    ["Vendas", "Lançamentos de vendas", "quantidade de vendas fechadas", quando, st],
    ["Ticket médio", "Conta do Cockpit", "faturamento dividido pelas vendas", quando, st],
    [vendedor ? "Posição no time" : "Abaixo do ritmo", "Conta do Cockpit", vendedor ? "ritmo de cada vendedor; dos colegas, só o percentual" : "vendido abaixo de 85% do esperado até hoje", quando, st],
    ["Orçamentos parados", fOrc ? `${nomeSistema(fOrc.sistema)} (orçamentos em aberto)` : "Sistema de vendas", "em aberto e sem mudança há 7 dias ou mais", fOrc?.ultima_leitura_boa ? dataHoraBR(fOrc.ultima_leitura_boa) : "-", stOrc],
    ["Meta do mês", "Cadastro da UNV", "definida com o dono antes do mês começar", "-", <span key="m" className="st g">em dia</span>],
  ];
  return (
    <>
      <Panel titulo="De onde vem cada número" sub={at.semDado ? (at.ligado ? "nenhuma leitura boa ainda" : "nenhum lançamento ainda") : `os números valem até ${dataHoraBR(at.desde)}`}>
        <Tabela cols={[{ h: "Número", tl: true }, { h: "Vem de", tl: true }, { h: "Como se calcula", tl: true }, "Atualizou", "Situação"]} rows={linhas} />
        <div className="note">Ritmo: vendido até hoje dividido pelo esperado até hoje (a meta vezes os dias úteis que já passaram, contando hoje, sobre os dias úteis do mês). Verde a partir de 100%, amarelo de 85% a 99%, vermelho abaixo de 85%.</div>
      </Panel>
      <AvisoAtraso c={c} equipe={x.equipe} />
      <Panel titulo="Ligação com o sistema de vendas" sub={fontes.length ? "cada rodada fica registrada, com ou sem venda nova" : undefined}>
        {fontes.length ? (
          <>
            <Tabela cols={[{ h: "Sistema", tl: true }, { h: "O que lê", tl: true }, "Última tentativa", "Última leitura boa", "Situação", ...(x.equipe ? [{ h: "Erro", tl: true }] : [])]}
              rows={fontes.map((f) => [
                nomeSistema(f.sistema), nomeRotina(f.rotina), dataHoraBR(f.ultima_tentativa), f.ultima_leitura_boa ? dataHoraBR(f.ultima_leitura_boa) : "-",
                !f.ultima_leitura_boa ? <span key="s" className="st n">sem leitura boa</span> : <St key="s" ok={!f.atrasada} warn tg="em dia" tw="atrasado" />,
                ...(x.equipe ? [f.erro ? <span key="e" className="neg">{f.erro}</span> : <span key="e" className="nd">-</span>] : []),
              ])} />
            <div className="note">O sistema é lido várias vezes por dia. Um dia sem venda continua aparecendo como leitura boa; "atrasado" é quando passa 1 dia útil inteiro sem conseguir ler o sistema. Aí a UNV é avisada e os números do painel valem até a última leitura boa.</div>
          </>
        ) : (
          <div className="cp-vazio">
            <b>Ainda não ligada</b>
            Hoje os números vêm dos lançamentos que a UNV registra. Quando a UNV ligar o painel ao sistema de vendas da empresa, os
            lançamentos e os orçamentos passam a chegar sozinhos, e esta tela mostra a hora de cada leitura.
          </div>
        )}
      </Panel>
      <Panel titulo="O que é lido do sistema da empresa">
        <div className="sub" style={{ fontSize: 13 }}>Só valor, data, situação e vendedor de cada venda ou orçamento, e o número do orçamento no sistema. Nome, telefone, e-mail e CPF do comprador ficam de fora. Ninguém digita número neste painel.</div>
      </Panel>
    </>
  );
}

/* ======================= vendedor ======================= */
export function MeuPainel({ x }: { x: Ctx }) {
  const { c, abrirOrigem } = x;
  const p = c.eu;
  if (!p) return <div className="al-vazio">Seu cadastro de vendedor não tem lançamentos neste mês.</div>;
  const n = numerosPessoa(c, p);
  const rod = fonteLinha(c);
  const colegas = c.b.colegas ?? [];
  const pos = colegas.findIndex((q) => q.eu);
  return (
    <>
      <Semaforo ritmo={n.ritmo} s={n.s} eu emAndamento={c.emAndamento} />
      <AvisoAtraso c={c} equipe={false} />
      <div className="grid k6">
        <Quadro main label="Meu faturamento no mês" valor={brl(p.fat)} sub={p.metaF ? `${fp(p.pctF)} da meta de ${brl(p.metaF)}` : "sem meta cadastrada"} onClick={() => abrirOrigem("fat")} rodape={rod} />
        <Quadro label="Projeção do mês" valor={brl(c.emAndamento ? p.projecao : p.fat)} cls={clsNum(pct(p.projecao, p.metaF))}
          sub={p.metaF ? `${fp(pct(c.emAndamento ? p.projecao : p.fat, p.metaF))} da meta no ritmo atual` : "sem meta para comparar"} onClick={() => abrirOrigem("proj")} rodape={rod} />
        <Quadro label="Vendas" valor={num(p.vendas, 0)} sub={c.du.passados ? `${num(p.vendas / c.du.passados, 1)} por dia útil` : undefined} onClick={() => abrirOrigem("vendas")} rodape={rod} />
        <Quadro label="Ticket médio" valor={brl(p.ticket)} sub={p.antV ? `mês anterior até o mesmo dia: ${brl(p.antF / p.antV)}` : "sem mês anterior para comparar"} onClick={() => abrirOrigem("ticket")} rodape={rod} />
        <Quadro label="Posição no time" valor={pos >= 0 ? `${pos + 1}º de ${colegas.length}` : "-"} sub={pos >= 0 ? "pelo ritmo de cada um" : "sem meta no mês"} onClick={() => abrirOrigem("posicao")} rodape={rod} />
        <Quadro label="Falta por dia útil" valor={c.emAndamento && n.s ? brl(n.s.porDiaRestante) : "-"} sub={n.s ? (c.emAndamento ? `${brl(n.s.falta)} em ${c.du.restantes} dias úteis` : n.s.falta ? `ficou faltando ${brl(n.s.falta)}` : "meta batida") : "sem meta cadastrada"} onClick={() => abrirOrigem("dia")} rodape={rod} />
      </div>
      <div className="grid r2">
        <GraficoRitmo titulo="Meu vendido contra a minha meta" s={n.s} sub={`acumulado de ${mesLabel(c.b.mes)}`} />
        <Panel titulo="Posição no time" sub="pelo ritmo de cada um">
          {colegas.length ? colegas.map((q, i) => (
            <div className="cp-pos" key={i}>
              <div><span>{i + 1}º {q.eu ? <b>Você</b> : primeiroNome(q.nome)}</span><b className={clsNum(q.ritmo)}>{fp(q.ritmo)}</b></div>
              <div className="al-prog"><i className={cor(q.ritmo)} style={{ width: `${Math.min(q.ritmo ?? 0, 1) * 100}%` }} /></div>
            </div>
          )) : <div className="empty">Ninguém com meta neste mês.</div>}
          <div className="note">O valor em reais dos colegas não aparece aqui: só o ritmo de cada um.</div>
        </Panel>
      </div>
    </>
  );
}

export function MeusParados({ x }: { x: Ctx }) {
  return <Panel titulo="Meus orçamentos parados" sub="sem mudança há 7 dias ou mais, comece pelo maior"><ListaParados c={x.c} id={x.c.b.eu ?? undefined} /></Panel>;
}

/* ======================= de onde vem cada quadro (janela) ======================= */
export function textoOrigem(c: Cockpit, o: Origem): { titulo: string; vem: string; como: string } {
  const vendedor = c.b.papel === "vendedor";
  const p: Pessoa | null = vendedor ? c.eu : null;
  const fat = p ? p.fat : c.k.fat, vendas = p ? p.vendas : c.k.vendas;
  const s = p ? numerosPessoa(c, p).s : c.s;
  const conta = "Conta do Cockpit, com os lançamentos do mês e a meta cadastrada pela UNV";
  const lanc = "Lançamentos de faturamento e vendas da empresa";
  switch (o) {
    case "fat": return { titulo: vendedor ? "Meu faturamento no mês" : "Faturamento do mês", vem: lanc, como: `Soma das ${num(vendas, 0)} vendas lançadas no mês até a última leitura: ${brl(fat)}.` };
    case "proj": return { titulo: "Projeção do mês", vem: conta, como: c.du.passados ? `${brl(fat)} em ${c.du.passados} dias úteis dá ${brl(fat / c.du.passados)} por dia. Vezes os ${c.du.total} dias úteis do mês: ${brl((fat / c.du.passados) * c.du.total)}.` : "Ainda não passou nenhum dia útil no mês." };
    case "vendas": return { titulo: "Vendas", vem: lanc, como: `${num(vendas, 0)} vendas lançadas no mês.` };
    case "ticket": return { titulo: "Ticket médio", vem: conta, como: vendas ? `${brl(fat)} dividido por ${num(vendas, 0)} vendas: ${brl(fat / vendas)}.` : "Sem vendas no mês ainda." };
    case "abaixo": return { titulo: "Vendedores abaixo do ritmo", vem: conta, como: `O esperado de cada um até aqui é a meta dele vezes ${c.du.passados} de ${c.du.total} dias úteis. Entra na conta quem vendeu menos de 85% disso.` };
    case "posicao": return { titulo: "Posição no time", vem: conta, como: "Os vendedores com meta no mês, do maior ritmo pro menor. Dos colegas você vê só o percentual, nunca o valor." };
    case "dia": return { titulo: "Falta por dia útil", vem: conta, como: s ? `${brl(s.falta)} que faltam, divididos por ${c.du.restantes} dias úteis.${vendedor ? "" : " Este quadro fica no lugar dos orçamentos parados enquanto os orçamentos do sistema de vendas não forem ligados."}` : "Sem meta cadastrada para o mês." };
    case "parados": {
      const l = paradosDe(c.b, p?.id);
      const f = (c.b.fontes ?? []).find((x) => x.rotina === "orcamentos");
      return {
        titulo: "Orçamentos parados",
        vem: f ? `${nomeSistema(f.sistema)}, orçamentos em aberto` : "Sistema de vendas da empresa",
        como: `Orçamentos em aberto sem mudança há 7 dias ou mais: ${num(l.length, 0)}, somando ${brl(l.reduce((x, o) => x + o.valor, 0))}. ${vendedor ? "A lista está em Orçamentos parados." : "A lista completa está em Vendedores."}`,
      };
    }
  }
}

export const dataLonga = (iso: string) => dataDe(iso).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
