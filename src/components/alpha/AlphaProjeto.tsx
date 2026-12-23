// Projeto do UNV Mastermind Alpha: substitui os menus padrão do projeto por um conjunto único,
// 100% focado em lucro líquido (painel, planejamento, metas, DRE, fluxo de caixa, participação).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { supabase } from "@/integrations/supabase/client";
import "@/components/painel-controle/painel.css";
import "./alpha.css";
import type { DadosAlpha } from "./tipos";
import { resumir } from "./tipos";
import { EXTRAS_VAZIO, saude, type ExtrasAlpha } from "./analise";
import { DiagnosticoAlpha } from "./DiagnosticoAlpha";
import { SimuladorAlpha } from "./SimuladorAlpha";
import { FechamentoAlpha } from "./FechamentoAlpha";
import { NegociosAlpha } from "./NegociosAlpha";
import { MesaAlpha } from "./MesaAlpha";
import { PainelAlpha } from "./PainelAlpha";
import { PlanejamentoAlpha } from "./PlanejamentoAlpha";
import { MetasAlpha } from "./MetasAlpha";
import { DreAlpha } from "./DreAlpha";
import { DfcAlpha } from "./DfcAlpha";
import { ParticipacaoAlpha } from "./ParticipacaoAlpha";
import { LancamentosAlpha } from "./LancamentosAlpha";
import { CronogramaAlpha } from "./CronogramaAlpha";
import { EncontroMes, type RegistroEncontro } from "./EncontroMes";
import { AulasAlpha } from "./AulasAlpha";

export const ehProjetoAlpha = (p: { product_id?: string | null; product_name?: string | null } | null | undefined) =>
  !!p && (p.product_id === "mastermind-alpha" || p.product_name === "UNV Mastermind Alpha");

// Menu lateral em grupos: o resultado, o plano, o dinheiro do dono, a mesa e os dados.
const ABAS = [
  { k: "painel", nome: "Painel de controle", grupo: "Resultado" },
  { k: "diagnostico", nome: "Diagnóstico e plano de ação", grupo: "Resultado" },
  { k: "dre", nome: "DRE", grupo: "Resultado" },
  { k: "dfc", nome: "Fluxo de caixa", grupo: "Resultado" },
  { k: "planejamento", nome: "Planejamento", grupo: "Plano do ano" },
  { k: "metas", nome: "Metas", grupo: "Plano do ano" },
  { k: "simulador", nome: "Simulador de lucro", grupo: "Plano do ano" },
  { k: "participacao", nome: "Participação de lucro", grupo: "Seu dinheiro" },
  { k: "cronograma", nome: "Encontros do ano", grupo: "A mesa" },
  { k: "mesa", nome: "Membros e indicações", grupo: "A mesa" },
  { k: "negocios", nome: "Negócios da mesa", grupo: "A mesa" },
  { k: "lancamentos", nome: "Lançamentos", grupo: "Dados" },
  { k: "fechamento", nome: "Fechamento do mês", grupo: "Dados" },
  { k: "aulas", nome: "Aulas", grupo: "Aprenda" },
] as const;
const GRUPOS = Array.from(new Set(ABAS.map((a) => a.grupo)));
type Aba = (typeof ABAS)[number]["k"];

export function AlphaProjeto({ projectId, empresa, modo, onVoltar, onSair, onMenusEquipe }: {
  projectId: string; empresa?: string | null; modo: "staff" | "cliente";
  onVoltar?: () => void; onSair?: () => void; onMenusEquipe?: () => void;
}) {
  // Empresas do membro (11/12/2026): a principal + as que ele cadastrar. Trocar a empresa troca TODOS os menus,
  // porque cada empresa é um projeto Alpha próprio (tabelas por project_id).
  const chaveEmpresa = `alpha-empresa-${projectId}`;
  const [pid, setPid] = useState(projectId);
  const pidRef = useRef(pid);
  pidRef.current = pid;
  const [empresas, setEmpresas] = useState<{ project_id: string; empresa: string | null; principal: boolean }[]>([]);
  const [novaEmpresa, setNovaEmpresa] = useState<{ nome: string; cnpj: string } | null>(null);
  const [salvandoEmpresa, setSalvandoEmpresa] = useState(false);
  const [erroEmpresa, setErroEmpresa] = useState<string | null>(null);

  const carregarEmpresas = useCallback(async () => {
    const { data, error } = await (supabase as any).rpc("alpha_empresas", { p_project: projectId });
    if (error) { setEmpresas([]); return [] as any[]; }
    setEmpresas(data || []);
    return (data || []) as any[];
  }, [projectId]);

  const trocarEmpresa = (id: string) => {
    if (id === pid) return;
    setDados(null); setAnterior(null); setEncontros([]); setMesAberto(null); setErro(null);
    setPid(id);
    try { localStorage.setItem(chaveEmpresa, id); } catch { /* sem armazenamento local */ }
  };

  useEffect(() => {
    setPid(projectId);
    carregarEmpresas().then((lista) => {
      let salva: string | null = null;
      try { salva = localStorage.getItem(chaveEmpresa); } catch { /* sem armazenamento local */ }
      if (salva && salva !== projectId && lista.some((e: any) => e.project_id === salva)) trocarEmpresa(salva);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const criarEmpresa = async () => {
    if (!novaEmpresa) return;
    if (novaEmpresa.nome.trim().length < 2) { setErroEmpresa("Informe o nome da empresa."); return; }
    setSalvandoEmpresa(true); setErroEmpresa(null);
    const { data, error } = await (supabase as any).rpc("alpha_criar_empresa", { p_project: projectId, p_nome: novaEmpresa.nome.trim(), p_cnpj: novaEmpresa.cnpj.trim() || null });
    setSalvandoEmpresa(false);
    if (error) { setErroEmpresa(error.message || "Não foi possível cadastrar a empresa."); return; }
    setNovaEmpresa(null);
    await carregarEmpresas();
    if (data) trocarEmpresa(String(data));
  };

  const [ano, setAno] = useState(new Date().getFullYear());
  // empresa cujo ano de abertura já foi decidido: o painel só carrega depois disso
  const [anoDecididoPara, setAnoDecididoPara] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    (async () => {
      const atualAno = new Date().getFullYear();
      let abrir = atualAno;
      try {
        // quem entrou no fim do ano só tem plano no ano seguinte: abre direto nele, em vez de mostrar tudo zerado
        const { data } = await (supabase as any).from("alpha_plano_meses").select("ano")
          .eq("project_id", pid).in("ano", [atualAno, atualAno + 1]).gt("receita", 0);
        const comPlano = new Set((data ?? []).map((x: { ano: number }) => x.ano));
        if (!comPlano.has(atualAno) && comPlano.has(atualAno + 1)) abrir = atualAno + 1;
      } catch { /* sem resposta, fica no ano atual */ }
      if (!vivo) return;
      setAno(abrir);
      setAnoDecididoPara(pid);
    })();
    return () => { vivo = false; };
  }, [pid]);
  const [aba, setAba] = useState<Aba>(() => {
    const q = new URLSearchParams(window.location.hash.split("?")[1] || "").get("alpha");
    return (ABAS.some((a) => a.k === q) ? q : "painel") as Aba;
  });
  const [dados, setDados] = useState<DadosAlpha | null>(null);
  const [anterior, setAnterior] = useState<DadosAlpha | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [encontros, setEncontros] = useState<RegistroEncontro[]>([]);
  const [mesAberto, setMesAberto] = useState<number | null>(null);
  const [extras, setExtras] = useState<ExtrasAlpha>(EXTRAS_VAZIO);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    const rpc = (a: number) => (supabase as any).rpc("alpha_painel", { p_project: pid, p_ano: a });
    const db = supabase as any;
    const alvo = pid;
    const [r1, r0, enc, fech, acoes, negs, saltos, cob, proj, presTodas] = await Promise.all([
      rpc(ano), rpc(ano - 1),
      db.from("alpha_encontros").select("mes, data_presencial, data_online, presente_presencial, presente_online, onlines_presente, tarefas, ata").eq("project_id", pid).eq("ano", ano),
      // todos os anos: o ciclo de 12 meses de quem entrou no meio do ano cruza a virada
      db.from("alpha_fechamentos").select("ano, mes, fechado_em, observacao").eq("project_id", pid),
      db.from("alpha_acoes").select("id, ano, origem, texto, responsavel, prazo, impacto_mensal, status, created_at").eq("project_id", pid).eq("ano", ano).order("created_at", { ascending: false }),
      db.from("alpha_negocios").select("id, data, tipo, com_quem, descricao, valor, status").eq("project_id", pid).order("data", { ascending: false }).limit(500),
      db.from("alpha_saltos").select("ano, tipo, descricao, investimento_total, retorno_esperado, inicio").eq("project_id", pid),
      db.rpc("alpha_capital", { p_project: pid }),
      // início do contrato é o da empresa principal (a extra é ligada a ela e o cliente só enxerga a principal)
      db.from("onboarding_projects").select("created_at, contract_start_date").eq("id", projectId).maybeSingle(),
      db.from("alpha_encontros").select("ano, mes, presente_presencial, presente_online, onlines_presente").eq("project_id", pid),
    ]);
    if (pidRef.current !== alvo) return;
    const regs = enc.error ? [] : (enc.data as RegistroEncontro[]);
    setEncontros(regs);
    setExtras({
      fechamentos: fech.error ? [] : fech.data.filter((f: { ano: number }) => f.ano === ano),
      fechamentosTodos: fech.error ? [] : fech.data,
      presencasTodas: presTodas.error ? [] : presTodas.data,
      saltos: saltos.error ? [] : saltos.data,
      acoes: acoes.error ? [] : acoes.data, negocios: negs.error ? [] : negs.data, cobrancas: cob.error ? null : cob.data,
      // as tabelas novas ainda não existem no banco: as telas novas avisam em vez de quebrar
      pronto: !fech.error && !acoes.error && !negs.error,
      inicio: proj.error || !proj.data ? null : (proj.data.contract_start_date ?? proj.data.created_at ?? null),
    });
    if (r1.error) {
      setErro(r1.error.message?.includes("sem acesso") ? "Este painel é exclusivo do dono da empresa e do time da UNV." : r1.error.message);
      setDados(null);
    } else {
      setDados(r1.data as DadosAlpha);
      setAnterior(r0.error ? null : (r0.data as DadosAlpha));
    }
    setCarregando(false);
  }, [pid, ano, projectId]);

  useEffect(() => { if (anoDecididoPara === pid) carregar(); }, [carregar, anoDecididoPara, pid]);

  const resumo = useMemo(() => (dados ? resumir(dados, anterior) : null), [dados, anterior]);
  const anos = [ano - 1, ano, ano + 1].filter((a) => a >= 2024);
  const ir = (k: string) => { setAba(k as Aba); setMesAberto(null); window.scrollTo(0, 0); };
  const sd = useMemo(() => (dados && resumo ? saude(dados, resumo, extras) : null), [dados, resumo, extras]);
  const novas = ["diagnostico", "simulador", "fechamento", "negocios"];
  const atual = empresas.find((e) => e.project_id === pid);
  const nomeEmpresa = atual?.empresa || (pid === projectId ? empresa : null) || dados?.empresa || "Projeto";

  return (
    <div className="pc alpha">
      <div className="wrap">
        <div className="top">
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {onVoltar && <button type="button" className="al-btn" onClick={onVoltar} aria-label="Voltar">Voltar</button>}
            <div className="brand" style={{ cursor: "default" }}>
              <div className="lg">A</div>
              <div className="wm">{nomeEmpresa}<small>MASTERMIND ALPHA</small></div>
            </div>
          </div>
          <div className="ctl">
            {empresas.length > 0 && (
              <>
                <span>Empresa</span>
                <div style={{ minWidth: 200 }}>
                  <SearchableSelect
                    value={pid}
                    onValueChange={(v) => { if (v === "__nova__") { setNovaEmpresa({ nome: "", cnpj: "" }); setErroEmpresa(null); } else if (v) trocarEmpresa(v); }}
                    options={[
                      ...empresas.map((e) => ({ value: e.project_id, label: `${e.empresa || "Empresa"}${e.principal && empresas.length > 1 ? " (principal)" : ""}` })),
                      { value: "__nova__", label: "+ Cadastrar nova empresa" },
                    ]}
                    placeholder="Escolha a empresa"
                    emptyMessage="Nenhuma empresa com esse nome"
                    className="al-sel"
                  />
                </div>
              </>
            )}
            <span>Ano</span>
            <select className="al-sel" value={ano} onChange={(e) => setAno(Number(e.target.value))}>
              {anos.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
            <button type="button" className="al-btn" onClick={carregar} disabled={carregando}>{carregando ? "Atualizando..." : "Atualizar"}</button>
            {modo === "staff" && onMenusEquipe && <button type="button" className="al-btn" onClick={onMenusEquipe}>Menus da equipe UNV</button>}
            {onSair && <button type="button" className="al-btn" onClick={onSair}>Sair</button>}
          </div>
        </div>

        {novaEmpresa && (
          <div className="al-vazio" style={{ textAlign: "left", marginBottom: 14 }}>
            <strong>Cadastrar nova empresa</strong>
            <p style={{ margin: "6px 0 10px" }}>A empresa nova começa zerada, com as mesmas categorias da principal. Ao escolher ela no topo, todos os menus passam a mostrar e gravar só os dados dela.</p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <input className="al-in" style={{ minWidth: 240 }} placeholder="Nome da empresa" value={novaEmpresa.nome} autoFocus
                onChange={(e) => setNovaEmpresa({ ...novaEmpresa, nome: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") criarEmpresa(); }} />
              <input className="al-in" style={{ minWidth: 180 }} placeholder="CNPJ (opcional)" value={novaEmpresa.cnpj}
                onChange={(e) => setNovaEmpresa({ ...novaEmpresa, cnpj: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") criarEmpresa(); }} />
              <button type="button" className="al-btn pri" onClick={criarEmpresa} disabled={salvandoEmpresa}>{salvandoEmpresa ? "Cadastrando..." : "Cadastrar"}</button>
              <button type="button" className="al-btn" onClick={() => setNovaEmpresa(null)} disabled={salvandoEmpresa}>Cancelar</button>
            </div>
            {erroEmpresa && <p className="neg" style={{ marginTop: 8 }}>{erroEmpresa}</p>}
          </div>
        )}

        <div className="al-shell">
        <nav className="al-side" aria-label="Menu do projeto">
          <select className="al-sel al-side-sel" value={aba} aria-label="Ir para" onChange={(e) => ir(e.target.value)}>
            {GRUPOS.map((g) => <optgroup key={g} label={g}>{ABAS.filter((a) => a.grupo === g).map((a) => <option key={a.k} value={a.k}>{a.nome}</option>)}</optgroup>)}
          </select>
          <div className="al-side-lista">
            {GRUPOS.map((g) => (
              <div key={g} className="al-side-g">
                <div className="lbl">{g}</div>
                {ABAS.filter((a) => a.grupo === g).map((a) => (
                  <button type="button" key={a.k} className={`al-nav ${aba === a.k ? "on" : ""}`} aria-current={aba === a.k ? "page" : undefined} onClick={() => ir(a.k)}>{a.nome}</button>
                ))}
              </div>
            ))}
            {sd && (
              <button type="button" className="al-saude-mini" onClick={() => ir("painel")}>
                <div className="lbl">Saúde do sistema</div>
                <strong className={sd.nota >= 85 ? "pos" : sd.nota >= 60 ? "warn" : "neg"}>{sd.nota}%</strong>
                <div className="al-prog"><i className={sd.nota >= 85 ? "g" : sd.nota >= 60 ? "a" : "r"} style={{ width: `${sd.nota}%` }} /></div>
              </button>
            )}
          </div>
        </nav>
        <div className="al-main">
        {/* as aulas não dependem dos números da empresa: abrem mesmo sem dados carregados */}
        {aba === "aulas" && <AulasAlpha irPara={ir} />}
        {aba !== "aulas" && erro && <div className="al-vazio">{erro}</div>}
        {aba !== "aulas" && !erro && !dados && <div className="al-vazio">Carregando o painel...</div>}
        {!erro && dados && resumo && novas.includes(aba) && !extras.pronto && <div className="al-vazio">Esta área está sendo ativada. Atualize a página em alguns minutos.</div>}
        {aba !== "aulas" && !erro && dados && resumo && (!novas.includes(aba) || extras.pronto) && (
          <>
            {aba === "painel" && <PainelAlpha d={dados} anterior={anterior} r={resumo} irPara={ir} saude={extras.pronto ? sd : null}
              tarefasEncontro={(m) => encontros.find((x) => x.mes === m)?.tarefas ?? {}} onAbrirEncontro={(m) => { setAba("cronograma"); setMesAberto(m); }} />}
            {aba === "diagnostico" && <DiagnosticoAlpha d={dados} r={resumo} x={extras} projectId={pid} onSalvo={carregar} irPara={ir} />}
            {aba === "simulador" && <SimuladorAlpha d={dados} r={resumo} projectId={pid} onSalvo={carregar} />}
            {aba === "fechamento" && <FechamentoAlpha d={dados} x={extras} projectId={pid} onSalvo={carregar} irPara={ir} />}
            {aba === "negocios" && <NegociosAlpha x={extras} ano={dados.ano} projectId={pid} onSalvo={carregar} />}
            {aba === "mesa" && <MesaAlpha ano={dados.ano} projectId={pid} modo={modo} irPara={ir} />}
            {aba === "planejamento" && <PlanejamentoAlpha d={dados} anterior={anterior} projectId={pid} onSalvo={carregar} inicio={extras.inicio} />}
            {aba === "metas" && <MetasAlpha d={dados} projectId={pid} onSalvo={carregar} />}
            {aba === "dre" && <DreAlpha d={dados} />}
            {aba === "dfc" && <DfcAlpha d={dados} />}
            {aba === "participacao" && <ParticipacaoAlpha d={dados} projectId={pid} onSalvo={carregar} />}
            {aba === "lancamentos" && <LancamentosAlpha d={dados} projectId={pid} onSalvo={carregar} />}
            {aba === "cronograma" && mesAberto == null && <CronogramaAlpha d={dados} registros={encontros} onAbrir={setMesAberto} />}
            {aba === "cronograma" && mesAberto != null && (
              <EncontroMes d={dados} mes={mesAberto} projectId={pid} registro={encontros.find((r) => r.mes === mesAberto) ?? null}
                onVoltar={() => setMesAberto(null)} irPara={(k) => { setAba(k as Aba); setMesAberto(null); window.scrollTo(0, 0); }} onSalvo={carregar} />
            )}
          </>
        )}
        </div>
        </div>
      </div>
    </div>
  );
}
