// Página de uma aula do painel do Mastermind Alpha (23/12/2026), com link próprio para mandar ao cliente.
// Só abre para quem está logado: sem sessão, vai para o login e volta para a aula depois de entrar.
// Endereço: /#/alpha/aula/<chave da aula>.
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import "@/components/painel-controle/painel.css";
import "@/components/alpha/alpha.css";
import { AULAS, capaDaAula, videoDaAula } from "@/components/alpha/aulas";

export default function AulaAlphaPublicaPage() {
  const { k } = useParams();
  const idx = Math.max(0, AULAS.findIndex((a) => a.k === k));
  const aula = AULAS[idx];
  const ant = AULAS[idx - 1];
  const prox = AULAS[idx + 1];
  const navigate = useNavigate();
  const [logado, setLogado] = useState(false);

  useEffect(() => {
    let vivo = true;
    supabase.auth.getUser().then(({ data, error }) => {
      if (!vivo) return;
      if (error || !data.user) navigate(`/onboarding-tasks/login?redirect=${encodeURIComponent(`/alpha/aula/${aula.k}`)}`, { replace: true });
      else setLogado(true);
    });
    return () => { vivo = false; };
  }, [aula.k, navigate]);

  useEffect(() => {
    document.title = `Aula ${idx + 1}: ${aula.titulo} · Mastermind Alpha`;
    window.scrollTo(0, 0);
  }, [idx, aula.titulo]);

  if (!logado) return <div className="pc alpha" style={{ minHeight: "100vh" }} />;

  return (
    <div className="pc alpha" style={{ minHeight: "100vh", padding: "28px 18px 60px" }}>
      <div style={{ maxWidth: 960, margin: "0 auto", display: "grid", gap: 18 }}>
        <header style={{ borderBottom: "1px solid var(--gold)", paddingBottom: 12 }}>
          <div className="lbl" style={{ color: "var(--gold)" }}>Mastermind Alpha · aulas do painel</div>
        </header>

        <article className="p al-aula-cont">
          <div className="al-aula-cab">
            <span className="lbl">Aula {idx + 1} de {AULAS.length} · {aula.grupo} · {aula.minutos} min</span>
            <h2>{aula.titulo}</h2>
            <p>{aula.resumo}</p>
          </div>

          <video
            key={aula.k}
            controls
            playsInline
            preload="metadata"
            poster={capaDaAula(aula.k)}
            src={videoDaAula(aula.k)}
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
            {ant && <Link className="al-btn" to={`/alpha/aula/${ant.k}`}>Aula anterior</Link>}
            {prox && <Link className="al-btn pri" to={`/alpha/aula/${prox.k}`}>Próxima aula: {prox.titulo}</Link>}
          </div>
        </article>

        <nav className="p" aria-label="Todas as aulas">
          <div className="h"><b>Todas as aulas</b></div>
          <ol style={{ margin: 0, paddingLeft: 22, display: "grid", gap: 6 }}>
            {AULAS.map((a) => (
              <li key={a.k}>
                {a.k === aula.k ? <b>{a.titulo}</b> : <Link to={`/alpha/aula/${a.k}`} style={{ color: "inherit" }}>{a.titulo}</Link>}
                <small style={{ color: "var(--mute)" }}> · {a.minutos} min</small>
              </li>
            ))}
          </ol>
        </nav>
      </div>
    </div>
  );
}
