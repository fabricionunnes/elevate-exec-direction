// Menu Aulas do Mastermind Alpha (23/12/2026): uma aula por tela do painel, com passo a passo,
// o que é cada detalhe e os cuidados. O progresso (aulas concluídas) fica salvo no navegador.
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AULAS, capaDaAula, linkDaAula, videoDaAula, type Aula } from "./aulas";

const CHAVE = "alpha-aulas-vistas";

function lerVistas(): string[] {
  try { return JSON.parse(localStorage.getItem(CHAVE) || "[]"); } catch { return []; }
}

export function AulasAlpha({ irPara }: { irPara: (k: string) => void }) {
  const [aberta, setAberta] = useState<string>(AULAS[0].k);
  const [vistas, setVistas] = useState<string[]>(lerVistas);
  useEffect(() => { try { localStorage.setItem(CHAVE, JSON.stringify(vistas)); } catch { /* sem armazenamento local */ } }, [vistas]);

  const grupos = useMemo(() => Array.from(new Set(AULAS.map((a) => a.grupo))), []);
  const idx = AULAS.findIndex((a) => a.k === aberta);
  const aula: Aula = AULAS[idx] ?? AULAS[0];
  const feita = vistas.includes(aula.k);
  const pct = Math.round((vistas.filter((v) => AULAS.some((a) => a.k === v)).length / AULAS.length) * 100);

  const abrir = (k: string) => { setAberta(k); window.scrollTo(0, 0); };
  const copiarLink = async () => {
    const url = linkDaAula(aula.k);
    try { await navigator.clipboard.writeText(url); toast.success("Link da aula copiado"); }
    catch { window.prompt("Copie o link da aula:", url); }
  };
  const alternarFeita = () => setVistas((v) => (feita ? v.filter((x) => x !== aula.k) : [...v, aula.k]));
  const concluirEProxima = () => {
    if (!feita) setVistas((v) => [...v, aula.k]);
    if (idx < AULAS.length - 1) abrir(AULAS[idx + 1].k);
  };

  return (
    <div className="al-aulas">
      <div className="al-aviso">
        {AULAS.length} aulas em vídeo, uma para cada tela do painel. Assista na ordem, começando por “Como o painel funciona”. Embaixo de cada vídeo fica o passo a passo por escrito e um botão que leva direto à tela para você praticar.
      </div>

      <div className="al-aulas-grid">
        <aside className="al-aulas-lista" aria-label="Lista de aulas">
          <div className="al-aulas-prog">
            <div className="lbl">Seu progresso</div>
            <strong>{pct}%</strong>
            <div className="al-prog"><i className={pct >= 100 ? "g" : ""} style={{ width: `${pct}%` }} /></div>
          </div>
          {grupos.map((g) => (
            <div key={g} className="al-side-g">
              <div className="lbl">{g}</div>
              {AULAS.filter((a) => a.grupo === g).map((a) => {
                const n = AULAS.indexOf(a) + 1;
                const ok = vistas.includes(a.k);
                return (
                  <button type="button" key={a.k} className={`al-nav al-aula-item ${aberta === a.k ? "on" : ""}`} aria-current={aberta === a.k ? "true" : undefined} onClick={() => abrir(a.k)}>
                    <span className={`al-aula-n ${ok ? "ok" : ""}`}>{ok ? "✓" : n}</span>
                    <span>{a.titulo}<small>vídeo · {a.minutos} min</small></span>
                  </button>
                );
              })}
            </div>
          ))}
        </aside>

        <article className="p al-aula-cont">
          <div className="al-aula-cab">
            <span className="lbl">Aula {idx + 1} de {AULAS.length} · {aula.grupo} · {aula.minutos} min</span>
            <h2>{aula.titulo}</h2>
            <p>{aula.resumo}</p>
            <div className="al-aula-link">
              <span>Link desta aula para mandar ao cliente</span>
              <input className="al-in" readOnly value={linkDaAula(aula.k)} onFocus={(e) => e.currentTarget.select()} aria-label="Link desta aula" />
              <button type="button" className="al-btn pri" onClick={copiarLink}>Copiar link</button>
            </div>
          </div>

          <video
            key={aula.k}
            className="al-aula-video"
            controls
            playsInline
            preload="metadata"
            poster={capaDaAula(aula.k)}
            src={videoDaAula(aula.k)}
            onEnded={() => { if (!vistas.includes(aula.k)) setVistas((v) => [...v, aula.k]); }}
            style={{ width: "100%", aspectRatio: "16 / 9", background: "#0A0A0A", border: "1px solid var(--line)", borderRadius: 8 }}
          />

          <section>
            <h3>Passo a passo</h3>
            <ol className="al-aula-passos">
              {aula.passos.map((p) => <li key={p}>{p}</li>)}
            </ol>
          </section>

          <section>
            <h3>O que é cada detalhe da tela</h3>
            <dl className="al-aula-det">
              {aula.detalhes.map((d) => (
                <div key={d.rotulo}>
                  <dt>{d.rotulo}</dt>
                  <dd>{d.texto}</dd>
                </div>
              ))}
            </dl>
          </section>

          {aula.cuidados && aula.cuidados.length > 0 && (
            <section>
              <h3>Cuidados</h3>
              <ul className="al-aula-cuid">
                {aula.cuidados.map((c) => <li key={c}>{c}</li>)}
              </ul>
            </section>
          )}

          {aula.dica && <div className="al-aviso al-aula-dica"><b>Dica: </b>{aula.dica}</div>}

          <div className="al-aula-acoes">
            {aula.tela && <button type="button" className="al-btn pri" onClick={() => irPara(aula.tela!)}>Abrir esta tela para praticar</button>}
            <button type="button" className="al-btn" onClick={alternarFeita}>{feita ? "Marcar como não vista" : "Marcar como vista"}</button>
            {idx > 0 && <button type="button" className="al-btn" onClick={() => abrir(AULAS[idx - 1].k)}>Aula anterior</button>}
            {idx < AULAS.length - 1 && <button type="button" className="al-btn" onClick={concluirEProxima}>Concluir e ir para a próxima</button>}
          </div>
        </article>
      </div>
    </div>
  );
}
