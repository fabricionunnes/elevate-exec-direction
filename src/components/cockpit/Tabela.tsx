// Tabela do Cockpit: igual à do painel-controle (mesmas props), mas cada célula leva o nome da coluna
// em data-l. No celular (cockpit.css) cada linha vira um cartão com "coluna: valor", sem precisar
// arrastar para o lado. A tabela compartilhada do painel-controle fica como está.
import type { ReactNode } from "react";

type Col = { h: string; tl?: boolean };

export function Tabela({ cols, rows, hl, onRow, vazio }: {
  cols: (string | Col)[]; rows: ReactNode[][]; hl?: number; onRow?: (i: number) => void; vazio?: string;
}) {
  if (!rows.length) return <div className="empty">{vazio ?? "Sem dados para este filtro."}</div>;
  const cs: Col[] = cols.map((c) => (typeof c === "string" ? { h: c } : c));
  return (
    <div className="tw cp-tab">
      <table>
        <thead><tr>{cs.map((c, i) => <th key={i} className={c.tl ? "tl" : ""}>{c.h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={`${i === hl ? "hl" : ""} ${onRow ? "rw" : ""}`} onClick={onRow ? () => onRow(i) : undefined}>
              {r.map((c, j) => <td key={j} className={cs[j]?.tl ? "tl" : ""} data-l={cs[j]?.h ?? ""}>{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
