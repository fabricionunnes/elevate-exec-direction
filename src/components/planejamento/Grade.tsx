// Grade de 12 meses do Planejamento: planejado editável em cima, realizado do
// sistema embaixo. Toda conta é feita aqui, no estado, pra que editar um valor
// mexa no total e no resultado na hora, sem ida ao banco.
import { Fragment, useMemo } from "react";
import { brl, kfmt, num } from "@/components/painel-controle/fmt";
import { GRUPOS, type Linha, type Realizado, type Unidade } from "./tipos";

const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** Índices dos meses a exibir: ano sem dado desde janeiro não mostra zero falso. */
export const visiveis = (mesInicial: number) =>
  Array.from({ length: 12 - mesInicial + 1 }, (_, k) => mesInicial - 1 + k);

export type Visao = "ambos" | "planejado" | "realizado";

export const soma = (v: number[]) => v.reduce((a, b) => a + (Number(b) || 0), 0);

/** Fluxo soma os 12 meses; estoque mostra o saldo do último mês com valor. */
export function totalAno(v: (number | null)[], acumulacao: "soma" | "ultimo"): number | null {
  const xs = v.filter((x): x is number => x != null);
  if (!xs.length) return null;
  return acumulacao === "ultimo" ? xs[xs.length - 1] : xs.reduce((a, b) => a + b, 0);
}

/** Receita planejada de cada mês: base das linhas que são percentual dela. */
export const receitaPlanejadaMes = (linhas: Linha[]) =>
  Array.from({ length: 12 }, (_, i) =>
    linhas.filter((l) => l.grupo === "receita").reduce((a, l) => a + (Number(l.valores[i]) || 0), 0));

/** Planejado de uma linha, mês a mês. Linha com fórmula acompanha a receita. */
export const planejadoDe = (l: Linha, receitaMes: number[]) =>
  (l.formula === "pct_receita"
    ? receitaMes.map((r) => (r * (Number(l.formula_pct) || 0)) / 100)
    : l.valores.map((v) => Number(v) || 0));

/** Realizado de uma linha, mês a mês. Mês sem lançamento vem nulo, não zero. */
export function realizadoDa(l: Linha, rz: Realizado): (number | null)[] {
  const f = l.fonte ? rz[l.fonte] : undefined;
  return Array.from({ length: 12 }, (_, i) => {
    if (!f) return null;
    const v = f[String(i + 1)];
    return v == null ? null : Number(v);
  });
}

/** Quantidades penduradas em uma receita: vendas novas e quantos estão pagando. */
export const filhasDe = (l: Linha, linhas: Linha[]) =>
  l.grupo === "receita" && l.fonte
    ? linhas.filter((x) => x.sob_fonte === l.fonte).sort((a, b) => Number(!!b.venda) - Number(!!a.venda) || a.ordem - b.ordem)
    : [];

/** Já aparece abaixo de uma receita, então não se repete em Indicadores. */
export const ehFilha = (l: Linha, linhas: Linha[]) =>
  !!l.sob_fonte && linhas.some((x) => x.grupo === "receita" && x.fonte === l.sob_fonte);

/** O plano guarda fração de venda (6,15). Na tela é gente, então arredonda pelo
    acumulado: os meses somam exatamente o total do ano. */
export function inteiros(v: number[], acumulacao: "soma" | "ultimo"): number[] {
  if (acumulacao === "ultimo") return v.map((x) => Math.round(x));
  let ac = 0;
  return v.map((x) => { const antes = Math.round(ac); ac += x; return Math.round(ac) - antes; });
}

const fmtPor = (u: Unidade) => (v: number | null) =>
  v == null ? "-" : u === "brl" ? brl(v) : u === "pct" ? `${num(v)}%` : num(v, 0);

const fmtCurto = (u: Unidade) => (v: number | null) =>
  v == null ? "-" : u === "brl" ? kfmt(v) : num(v, 0);

export function Grade({ linhas, realizado, visao, editando, mesAtual, anoCorrente, mesInicial = 1, onValor, onDetalhe }: {
  linhas: Linha[];
  realizado: Realizado;
  visao: Visao;
  editando: boolean;
  /** 0 a 11; -1 quando o ano exibido não é o corrente */
  mesAtual: number;
  anoCorrente: boolean;
  /** primeiro mês com dado */
  mesInicial?: number;
  onValor: (id: string, mes: number, valor: number) => void;
  onDetalhe: (l: Linha) => void;
}) {
  const porGrupo = useMemo(() => GRUPOS.map((g) => ({
    ...g,
    itens: linhas.filter((l) => l.grupo === g.k && !ehFilha(l, linhas)).sort((a, b) => a.ordem - b.ordem || a.linha.localeCompare(b.linha)),
  })).filter((g) => g.itens.length > 0), [linhas]);

  // subtotal de um grupo, mês a mês
  const totalGrupo = (itens: Linha[], fn: (l: Linha) => (number | null)[]) =>
    Array.from({ length: 12 }, (_, i) => {
      const vs = itens.map((l) => fn(l)[i]).filter((v): v is number => v != null);
      return vs.length ? vs.reduce((a, b) => a + b, 0) : null;
    });

  const receitaMes = useMemo(() => receitaPlanejadaMes(linhas), [linhas]);
  const planDe = (l: Linha) => planejadoDe(l, receitaMes);
  const rzDe = (l: Linha) => realizadoDa(l, realizado);

  // resultado = receita − custo − reserva; indicador fica de fora
  const resultado = (fn: (l: Linha) => (number | null)[]) =>
    Array.from({ length: 12 }, (_, i) => {
      let t: number | null = null;
      for (const g of porGrupo) {
        if (g.sinal === 0) continue;
        for (const l of g.itens) {
          const v = fn(l)[i];
          if (v == null) continue;
          t = (t ?? 0) + v * g.sinal;
        }
      }
      return t;
    });

  const mostraPlan = visao !== "realizado";
  const mostraRz = visao !== "planejado";

  const celula = (l: Linha, i: number) => {
    const p = planDe(l)[i];
    const derivada = l.formula != null;
    const r = rzDe(l)[i];
    const fmt = fmtCurto(l.unidade);
    // custo acima do planejado é ruim; receita acima é bom
    const sinal = l.grupo === "receita" || l.grupo === "indicador" ? 1 : -1;
    const cls = r == null ? "vazio" : (r - p) * sinal >= 0 ? "ok" : "ruim";
    return (
      <td key={i} className={anoCorrente && i === mesAtual ? "hoje" : undefined}>
        {mostraPlan && (editando && !derivada ? (
          <input
            className="pl-cel"
            type="number"
            step="any"
            value={Number.isFinite(p) ? p : 0}
            onChange={(e) => onValor(l.id, i, Number(e.target.value))}
            aria-label={`${l.linha}, ${MES[i]}`}
          />
        ) : derivada ? <i className="pl-der">{fmt(p)}</i> : fmt(p))}
        {mostraRz && <span className={`pl-rz ${cls}`}>{fmt(r)}</span>}
      </td>
    );
  };

  const corQtd = (p: number, r: number | null) => (r == null ? "vazio" : r >= p ? "ok" : "ruim");

  // quantidade logo abaixo da receita a que pertence
  const linhaQtd = (l: Linha) => {
    const p = inteiros(planDe(l), l.acumulacao);
    const r = rzDe(l);
    const temR = mostraRz && l.fonte != null;
    if (!mostraPlan && !temR) return null;
    return (
      <tr key={l.id} className="qtd">
        <td className="nome">
          <button type="button" className="lk" onClick={() => onDetalhe(l)} title={l.observacao ?? undefined}>{l.linha}</button>
        </td>
        {visiveis(mesInicial).map((i) => (editando ? celula(l, i) : (
          <td key={i} className={anoCorrente && i === mesAtual ? "hoje" : undefined}>
            {mostraPlan && num(p[i], 0)}
            {temR && <span className={`pl-rz ${corQtd(p[i], r[i])}`}>{num(r[i], 0)}</span>}
          </td>
        )))}
        <td className="tot">
          {mostraPlan && num(totalAno(p, l.acumulacao), 0)}
          {temR && <span className="pl-rz">{num(totalAno(r, l.acumulacao), 0)}</span>}
        </td>
      </tr>
    );
  };

  // todas as vendas novas do mês, de todos os produtos
  const vendas = linhas.filter((l) => l.venda && ehFilha(l, linhas));
  const vendasMes = totalGrupo(vendas, (l) => inteiros(planDe(l), "soma")).map((v) => v ?? 0);
  const vendasRz = totalGrupo(vendas, rzDe);

  const linhaSoma = (nome: string, plan: (number | null)[], rz: (number | null)[], u: Unidade, cls: string) => {
    const fmt = fmtCurto(u);
    const fmtT = fmtPor(u);
    const somaN = (v: (number | null)[]) => {
      const xs = v.filter((x): x is number => x != null);
      return xs.length ? xs.reduce((a, b) => a + b, 0) : null;
    };
    return (
      <tr className={cls}>
        <td className="nome"><b>{nome}</b></td>
        {visiveis(mesInicial).map((i) => (
          <td key={i} className={anoCorrente && i === mesAtual ? "hoje" : undefined}>
            {mostraPlan && fmt(plan[i])}
            {mostraRz && <span className="pl-rz">{fmt(rz[i])}</span>}
          </td>
        ))}
        <td className="tot">
          {mostraPlan && fmtT(somaN(plan))}
          {mostraRz && <span className="pl-rz">{fmtT(somaN(rz))}</span>}
        </td>
      </tr>
    );
  };

  return (
    <div className="pl-rolagem">
      <table className="pl-grade">
        <thead>
          <tr>
            <th className="nome">Linha</th>
            {visiveis(mesInicial).map((i) => <th key={i} className={anoCorrente && i === mesAtual ? "hoje" : undefined}>{MES[i]}</th>)}
            <th className="tot">Ano</th>
          </tr>
        </thead>
        <tbody>
          {porGrupo.map((g) => (
            <Fragment key={g.k}>
              <tr className="gr"><td className="nome" colSpan={visiveis(mesInicial).length + 2}>{g.nome}</td></tr>
              {g.itens.map((l) => {
                const fmtT = fmtPor(l.unidade);
                return (
                  <Fragment key={l.id}>
                  <tr>
                    <td className="nome">
                      <button type="button" className="lk" onClick={() => onDetalhe(l)} title={l.observacao ?? undefined}>
                        {l.linha}
                      </button>
                      {l.formula === "pct_receita"
                        ? <small>acompanha a receita: {num(l.formula_pct, 2)}% dela</small>
                        : !l.fonte && <small>só no plano, o sistema não tem essa conta</small>}
                    </td>
                    {visiveis(mesInicial).map((i) => celula(l, i))}
                    <td className="tot">
                      {mostraPlan && fmtT(totalAno(planDe(l), l.acumulacao))}
                      {mostraRz && <span className="pl-rz">{fmtT(totalAno(rzDe(l), l.acumulacao))}</span>}
                    </td>
                  </tr>
                  {filhasDe(l, linhas).map(linhaQtd)}
                  </Fragment>
                );
              })}
              {g.k !== "indicador" && g.k !== "distribuicao" && linhaSoma(
                `Total de ${g.nome.toLowerCase()}`,
                totalGrupo(g.itens, planDe),
                totalGrupo(g.itens, rzDe),
                "brl",
                "som",
              )}
              {g.k === "receita" && vendas.length > 0 && (
                <tr className="qtd tv">
                  <td className="nome">Total de vendas novas no mês</td>
                  {visiveis(mesInicial).map((i) => (
                    <td key={i} className={anoCorrente && i === mesAtual ? "hoje" : undefined}>
                      {mostraPlan && num(vendasMes[i], 0)}
                      {mostraRz && <span className={`pl-rz ${corQtd(vendasMes[i], vendasRz[i])}`}>{num(vendasRz[i], 0)}</span>}
                    </td>
                  ))}
                  <td className="tot">
                    {mostraPlan && num(soma(vendasMes), 0)}
                    {mostraRz && <span className="pl-rz">{num(totalAno(vendasRz, "soma"), 0)}</span>}
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
          {linhaSoma("Resultado, depois das reservas", resultado(planDe), resultado(rzDe), "brl", "res")}
        </tbody>
      </table>
    </div>
  );
}
