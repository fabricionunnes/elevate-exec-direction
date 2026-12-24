// Projeto do Cockpit do Diretor (etapa 2, 24/12/2026): substitui os menus padrão do projeto, no molde
// do Mastermind Alpha. Só leitura: nenhum campo para digitar. Os números vêm da RPC cockpit_painel,
// que decide no banco o que cada papel vê (dono e equipe: tudo; vendedor: só o dele e o % dos colegas).
// Nada aqui chama IA.
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { isCockpitDiretor } from "@/data/cockpitDiretor";
import { mesLabel } from "@/components/painel-controle/fmt";
import "@/components/painel-controle/painel.css";
import "@/components/alpha/alpha.css";
import "./cockpit.css";
import { montar, type BrutoCockpit } from "./modelo";
import {
  Avisos, DeOndeVem, Metas, MesAMes, MeuPainel, MeusParados, MinhaSemana, PainelDono, PessoaDono, Semana, Vendedores, dataLonga, textoOrigem,
  type Ctx, type LeituraRPC, type Origem,
} from "./telas";

export const ehProjetoCockpit = (p: { product_id?: string | null; product_name?: string | null } | null | undefined) =>
  !!p && isCockpitDiretor(p.product_id, p.product_name);

type Aba = { k: string; nome: string; grupo: string };
const ABAS_DONO: Aba[] = [
  { k: "painel", nome: "Painel", grupo: "Resultado" },
  { k: "vendedores", nome: "Vendedores", grupo: "Resultado" },
  { k: "meses", nome: "Mês a mês", grupo: "Resultado" },
  { k: "semana", nome: "Leitura da semana", grupo: "Rotina" },
  { k: "avisos", nome: "Avisos", grupo: "Rotina" },
  { k: "metas", nome: "Metas", grupo: "Dados" },
  { k: "fontes", nome: "De onde vem", grupo: "Dados" },
];
const ABAS_VENDEDOR: Aba[] = [
  { k: "meu", nome: "Meu painel", grupo: "Meu mês" },
  { k: "meusp", nome: "Orçamentos parados", grupo: "Meu mês" },
  { k: "minhasemana", nome: "Minha semana", grupo: "Meu mês" },
  { k: "fontes", nome: "De onde vem", grupo: "Dados" },
];

const ultimos13 = (hoje: string) => {
  const a = Number(hoje.slice(0, 4)), m = Number(hoje.slice(5, 7)) - 1;
  return Array.from({ length: 13 }, (_, i) => {
    const d = new Date(a, m - i, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
  });
};

export function CockpitProjeto({ projectId, empresa, modo, onVoltar, onSair, onMenusEquipe }: {
  projectId: string; empresa?: string | null; modo: "staff" | "cliente";
  onVoltar?: () => void; onSair?: () => void; onMenusEquipe?: () => void;
}) {
  const [mes, setMes] = useState<string | null>(null);
  const [b, setB] = useState<BrutoCockpit | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [aba, setAba] = useState<string>("");
  const [pessoa, setPessoa] = useState<string | null>(null);
  const [origem, setOrigem] = useState<Origem | null>(null);
  const [leitura, setLeitura] = useState<LeituraRPC | null | undefined>(undefined);

  const carregar = useCallback(async () => {
    setCarregando(true);
    const { data, error } = await (supabase as any).rpc("cockpit_painel", { p_project: projectId, p_mes: mes ? mes.slice(0, 7) : null });
    setCarregando(false);
    if (error) {
      const m = String(error.message || "");
      setErro(/sem acesso/.test(m) ? "Este painel é do dono da empresa, dos vendedores dela e do time da UNV." : /Could not find|does not exist/.test(m) ? "O painel está sendo ativado. Atualize a página em alguns minutos." : m);
      setB(null);
      return;
    }
    setErro(null);
    setB(data as BrutoCockpit);
  }, [projectId, mes]);

  useEffect(() => { carregar(); }, [carregar]);
  // recarrega sozinho a cada 5 minutos: o painel é preenchido pelo sistema, não por quem olha
  useEffect(() => { const id = window.setInterval(carregar, 5 * 60 * 1000); return () => window.clearInterval(id); }, [carregar]);

  // leitura da semana gravada no banco (etapa 4): lida só quando a tela da semana abre
  const precisaLeitura = aba === "semana" || aba === "minhasemana";
  useEffect(() => {
    if (!precisaLeitura || leitura !== undefined) return;
    let vivo = true;
    (supabase as any).rpc("cockpit_leitura_semana", { p_project: projectId }).then(({ data, error }: any) => {
      if (vivo) setLeitura(error ? null : (data as LeituraRPC));
    });
    return () => { vivo = false; };
  }, [precisaLeitura, leitura, projectId]);

  const abas = b?.papel === "vendedor" ? ABAS_VENDEDOR : ABAS_DONO;
  const grupos = Array.from(new Set(abas.map((a) => a.grupo)));
  const abaAtual = abas.some((a) => a.k === aba) || (aba === "pessoa" && b?.papel === "dono") ? aba : abas[0].k;
  const c = useMemo(() => (b ? montar(b) : null), [b]);
  const ir = (k: string, id?: string) => { setAba(k); setPessoa(id ?? null); setOrigem(null); window.scrollTo(0, 0); };
  const ctx: Ctx | null = c ? { c, ir, abrirOrigem: setOrigem, equipe: modo === "staff" } : null;
  const meses = b ? ultimos13(b.hoje) : [];
  const nome = b?.empresa || empresa || "Empresa";
  const sel = abaAtual === "pessoa" ? "vendedores" : abaAtual;
  const orig = c && origem ? textoOrigem(c, origem) : null;

  return (
    <div className="pc alpha cockpit">
      <div className="wrap">
        <div className="top">
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {onVoltar && <button type="button" className="al-btn" onClick={onVoltar} aria-label="Voltar">Voltar</button>}
            <div className="brand" style={{ cursor: "default" }}>
              <div className="lg">CD</div>
              <div className="wm">{nome}<small>COCKPIT DO DIRETOR{b?.papel === "vendedor" && c?.eu ? ` · ${c.eu.nome.toUpperCase()}` : ""}</small></div>
            </div>
          </div>
          <div className="ctl">
            {b && <span>{dataLonga(b.hoje)}</span>}
            {b && (
              <>
                <span>Mês</span>
                <select className="al-sel" value={b.mes} onChange={(e) => setMes(e.target.value)} aria-label="Mês">
                  {meses.map((m) => <option key={m} value={m}>{mesLabel(m)}</option>)}
                </select>
              </>
            )}
            <button type="button" className="al-btn" onClick={carregar} disabled={carregando}>{carregando ? "Atualizando..." : "Atualizar"}</button>
            {modo === "staff" && onMenusEquipe && <button type="button" className="al-btn" onClick={onMenusEquipe}>Menus da equipe UNV</button>}
            {onSair && <button type="button" className="al-btn" onClick={onSair}>Sair</button>}
          </div>
        </div>

        <div className="al-shell">
          <nav className="al-side" aria-label="Menu do Cockpit">
            <select className="al-sel al-side-sel" value={sel} aria-label="Ir para" onChange={(e) => ir(e.target.value)}>
              {grupos.map((g) => <optgroup key={g} label={g}>{abas.filter((a) => a.grupo === g).map((a) => <option key={a.k} value={a.k}>{a.nome}</option>)}</optgroup>)}
            </select>
            <div className="al-side-lista">
              {grupos.map((g) => (
                <div key={g} className="al-side-g">
                  <div className="lbl">{g}</div>
                  {abas.filter((a) => a.grupo === g).map((a) => (
                    <button type="button" key={a.k} className={`al-nav ${sel === a.k ? "on" : ""}`} aria-current={sel === a.k ? "page" : undefined} onClick={() => ir(a.k)}>{a.nome}</button>
                  ))}
                </div>
              ))}
            </div>
          </nav>
          <div className="al-main">
            {erro && <div className="al-vazio">{erro}</div>}
            {!erro && !ctx && <div className="al-vazio">Carregando o painel...</div>}
            {!erro && ctx && (
              <>
                {abaAtual === "painel" && <PainelDono x={ctx} />}
                {abaAtual === "vendedores" && <Vendedores x={ctx} />}
                {abaAtual === "pessoa" && pessoa && <PessoaDono x={ctx} id={pessoa} />}
                {abaAtual === "meses" && <MesAMes x={ctx} />}
                {abaAtual === "semana" && (leitura === undefined ? <div className="al-vazio">Carregando a leitura da semana...</div> : <Semana x={ctx} l={leitura} />)}
                {abaAtual === "avisos" && <Avisos x={ctx} />}
                {abaAtual === "metas" && <Metas x={ctx} />}
                {abaAtual === "fontes" && <DeOndeVem x={ctx} />}
                {abaAtual === "meu" && <MeuPainel x={ctx} />}
                {abaAtual === "meusp" && <MeusParados x={ctx} />}
                {abaAtual === "minhasemana" && (leitura === undefined ? <div className="al-vazio">Carregando a leitura da semana...</div> : <MinhaSemana l={leitura} />)}
                <div className="foot">Nenhum campo pra digitar: as vendas vêm do sistema da empresa e a meta do mês é cadastrada pela UNV.</div>
              </>
            )}
          </div>
        </div>
      </div>

      {orig && (
        <div className="cp-modal" role="dialog" aria-modal="true" aria-labelledby="cp-orig-t" onClick={(e) => { if (e.target === e.currentTarget) setOrigem(null); }}
          onKeyDown={(e) => { if (e.key === "Escape") setOrigem(null); }}>
          <div>
            <h2 id="cp-orig-t">{orig.titulo}</h2>
            <dl style={{ margin: 0 }}>
              <dt>De onde vem</dt><dd>{orig.vem}</dd>
              <dt>Como se chega nele</dt><dd>{orig.como}</dd>
              <dt>{c?.atraso.ligado ? "Valem até" : "Quando atualizou"}</dt><dd>{c?.atraso.semDado ? (c.atraso.ligado ? "Nenhuma leitura boa do sistema ainda" : "Nenhum lançamento ainda") : c?.atraso.desde ? new Date(c.atraso.desde).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "-"}</dd>
            </dl>
            <button type="button" className="al-btn" autoFocus onClick={() => setOrigem(null)}>Fechar</button>
          </div>
        </div>
      )}
    </div>
  );
}
