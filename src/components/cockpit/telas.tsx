// Telas do Cockpit do Diretor. Peças e tema do Painel de Controle (.pc, ui.tsx), moldura do Alpha.
// Telas do dono: Painel, Vendedores, Mês a mês, Leitura da semana, Avisos, Metas, De onde vem.
// Telas do vendedor: Meu painel, Orçamentos parados, De onde vem.
// Onde o dado ainda não existe (orçamentos, origem das vendas) a tela diz isso: a ingestão é a etapa 3.
import type { ReactNode } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Panel, St } from "@/components/painel-controle/ui";
import { Tabela } from "./Tabela";
import { brl, dataHoraBR, fp, kfmt, mesCurto, mesLabel, num, pct } from "@/components/painel-controle/fmt";
import { primeiroNome, type Pessoa } from "@/components/painel-kpis/modelo";
import {
  acoes, cor, dataDe, leituraSemana, numerosPessoa, pontosAtencao, rotuloRitmo, serieDoAno,
  type Cockpit,
} from "./modelo";

export type Origem = "fat" | "proj" | "vendas" | "ticket" | "abaixo" | "dia" | "parados" | "posicao";
export type Ctx = {
  c: Cockpit;
  ir: (aba: string, id?: string) => void;
  abrirOrigem: (o: Origem) => void;
  equipe: boolean;
};

const clsNum = (r: number | null | undefined) => ({ g: "pos", a: "warn", r: "neg", n: "nd" })[cor(r)];
const diaMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const fonteLinha = (c: Cockpit) => c.atraso.semDado ? "sem lançamento ainda" : `lido em ${dataHoraBR(c.b.atualizado_em)}`;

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
      <b>Números até {dataHoraBR(c.atraso.desde)}.</b> Nenhum lançamento novo chegou depois disso.
      {equipe ? " Verifique a ligação com o sistema de vendas da empresa." : " A UNV acompanha a leitura do sistema de vendas e verifica quando ela atrasa."}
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
          rows={ps.map((p) => [primeiroNome(p.nome), brl(p.fat), brl(p.metaF), <b key="r" className={clsNum(p.ritmo)}>{fp(p.ritmo)}</b>, brl(c.emAndamento ? p.projecao : p.fat), num(p.vendas, 0), brl(p.ticket), <span key="p" className="nd">-</span>])} />
        <div className="note">Clique no vendedor para ver o mês dele. A coluna de orçamentos parados se preenche quando o sistema de vendas for ligado.</div>
      </Panel>
      <Panel titulo="Orçamentos parados" sub="sem mudança há 7 dias ou mais">{VAZIO_ORCAMENTOS}</Panel>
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
      <Panel titulo="Orçamentos parados">{VAZIO_ORCAMENTOS}</Panel>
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

export function Semana({ x }: { x: Ctx }) {
  const { c } = x;
  if (c.b.mes.slice(0, 7) !== c.b.hoje.slice(0, 7))
    return <div className="al-vazio">A leitura da semana é sempre da última semana fechada. Volte para o mês atual no topo para vê-la.</div>;
  const w = leituraSemana(c);
  const v = w.fatAnt ? w.fat / w.fatAnt - 1 : null;
  return (
    <>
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
    t: "Dado não chegou", quando: "1 dia útil sem leitura, só pra equipe da UNV", i: true,
    hoje: c.atraso.atrasado ? "dispararia hoje" : "a leitura está em dia",
    msg: `${c.b.empresa}: o sistema de vendas não respondeu desde ${c.atraso.desde ? dataHoraBR(c.atraso.desde) : "[data]"}. Verificar a ligação. O cliente não recebe este aviso.`,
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
  const quando = at.semDado ? "-" : dataHoraBR(c.b.atualizado_em);
  const vendedor = c.b.papel === "vendedor";
  const linhas: ReactNode[][] = [
    ["Faturamento", "Lançamentos de faturamento", "soma das vendas fechadas no mês", quando, st],
    ["Projeção", "Conta do Cockpit", "média por dia útil vezes os dias úteis do mês", quando, st],
    ["Vendas", "Lançamentos de vendas", "quantidade de vendas fechadas", quando, st],
    ["Ticket médio", "Conta do Cockpit", "faturamento dividido pelas vendas", quando, st],
    [vendedor ? "Posição no time" : "Abaixo do ritmo", "Conta do Cockpit", vendedor ? "ritmo de cada vendedor; dos colegas, só o percentual" : "vendido abaixo de 85% do esperado até hoje", quando, st],
    ["Orçamentos parados", "Sistema de vendas", "em aberto e sem mudança há 7 dias ou mais", "-", <span key="o" className="st n">a ligar</span>],
    ["Meta do mês", "Cadastro da UNV", "definida com o dono antes do mês começar", "-", <span key="m" className="st g">em dia</span>],
  ];
  return (
    <>
      <Panel titulo="De onde vem cada número" sub={at.semDado ? "nenhum lançamento ainda" : `última leitura: ${dataHoraBR(c.b.atualizado_em)}`}>
        <Tabela cols={[{ h: "Número", tl: true }, { h: "Vem de", tl: true }, { h: "Como se calcula", tl: true }, "Atualizou", "Situação"]} rows={linhas} />
        <div className="note">Ritmo: vendido até hoje dividido pelo esperado até hoje (a meta vezes os dias úteis que já passaram, contando hoje, sobre os dias úteis do mês). Verde a partir de 100%, amarelo de 85% a 99%, vermelho abaixo de 85%.</div>
      </Panel>
      <AvisoAtraso c={c} equipe={x.equipe} />
      <Panel titulo="Ligação com o sistema de vendas">
        <div className="cp-vazio">
          <b>Ainda não ligada</b>
          Hoje os números vêm dos lançamentos que a UNV registra. Quando a UNV ligar o painel ao sistema de vendas da empresa, os
          lançamentos, os orçamentos e a origem de cada venda passam a chegar sozinhos, e esta tela mostra a hora de cada leitura.
        </div>
      </Panel>
      <Panel titulo="O que é lido do sistema da empresa">
        <div className="sub" style={{ fontSize: 13 }}>Só valor, data, situação e vendedor de cada venda ou orçamento. Nome, telefone e CPF do comprador ficam de fora. Ninguém digita número neste painel.</div>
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

export function MeusParados() {
  return <Panel titulo="Meus orçamentos parados" sub="comece pelo maior">{VAZIO_ORCAMENTOS}</Panel>;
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
    case "dia": return { titulo: "Falta por dia útil", vem: conta, como: s ? `${brl(s.falta)} que faltam, divididos por ${c.du.restantes} dias úteis. Este quadro fica no lugar dos orçamentos parados enquanto o sistema de vendas não for ligado.` : "Sem meta cadastrada para o mês." };
    case "parados": return { titulo: "Orçamentos parados", vem: "Sistema de vendas da empresa", como: "Orçamentos em aberto sem mudança há 7 dias ou mais." };
  }
}

export const dataLonga = (iso: string) => dataDe(iso).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
