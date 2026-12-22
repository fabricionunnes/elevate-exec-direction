import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Filter, Loader2, RefreshCw, Undo2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { isHoliday } from "@/lib/businessDays";
import { montarKpis2, prepararDados } from "./kpis2Motor";
import { IntegrationDialog } from "./IntegrationDialog";
import { KPIAnalysisTab } from "./KPIAnalysisTab";
import { KPIConfigurationTab } from "./KPIConfigurationTab";
import { SalespeopleTab } from "./SalespeopleTab";
import { UnitsTab } from "./UnitsTab";
import { TeamsTab } from "./TeamsTab";
import { SectorsTab } from "./SectorsTab";
import { GamificationPanel } from "../gamification/GamificationPanel";
import { EndomarketingPanel } from "../endomarketing/EndomarketingPanel";

// Metas & KPIs 2.0 (16/12/2026). Menu lateral agrupado no lugar das abas. As telas de resultado,
// análise e operação são desenhadas pelo kpis2Motor com os dados da RPC kpis2_dados; inteligência
// artificial, gamificação, campanhas e configuração reaproveitam os componentes que já existiam.

interface Props {
  companyId: string;
  projectId?: string;
  isStaff: boolean;
  /** equipe UNV ou admin: vê tudo */
  acessoTotal: boolean;
  podeEndomarketing: boolean;
  podeConfig: boolean;
  podeLancar: boolean;
  abaInicial?: string;
  onLancar: () => void;
  onClassico: () => void;
}

const MOTOR = new Set(["visao", "ritmo", "time", "indic", "evol", "padroes", "funil", "lanc", "gv"]);
// abas da versão clássica (vindas de link ou de outra tela) → tela equivalente na 2.0
const DE_ABA: Record<string, string> = {
  dashboard: "visao", analysis: "ia", gamification: "gamif", campaigns: "camp",
  salespeople: "vend", units: "unid", teams: "equipes", sectors: "setores", config: "cfg",
};
const TITULO: Record<string, string> = {
  ia: "Análise com IA", gamif: "Gamificação", camp: "Campanhas", cfg: "Indicadores e metas",
  vend: "Vendedores", unid: "Unidades", equipes: "Equipes", setores: "Setores",
};
const feriado = (iso: string) => isHoliday(new Date(iso + "T12:00:00"));

function KPIsV2Tela({ companyId, projectId, isStaff, acessoTotal, podeEndomarketing, podeConfig, podeLancar, abaInicial, onLancar, onClassico }: Props) {
  const [tela, setTela] = useState<string>(() => DE_ABA[abaInicial || ""] || "visao");
  const [dados, setDados] = useState<any>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [unidade, setUnidade] = useState("none");
  const [time, setTime] = useState("none");
  const [setor, setSetor] = useState("none");
  const [pessoa, setPessoa] = useState("none");
  const [info, setInfo] = useState<{ alertas: number; funil: boolean }>({ alertas: 0, funil: false });
  const caixa = useRef<HTMLDivElement>(null);
  const motor = useRef<any>(null);
  const guardado = useRef<{ mes?: string; main?: string }>({});
  const telaDoMotor = useRef<string>("");
  const pedido = useRef(0);
  const ehMotor = MOTOR.has(tela);
  const verConfig = acessoTotal || podeConfig;

  const carregar = useCallback(async () => {
    const n = ++pedido.current;
    setCarregando(true);
    setErro(null);
    // o histórico mensal de vendas (antes e depois da UNV) vem do cadastro que o painel clássico já usa
    const [{ data, error }, hist] = await Promise.all([
      (supabase as any).rpc("kpis2_dados", { p_company: companyId, p_meses: 6 }),
      (supabase as any).from("company_sales_history").select("month_year, revenue, sales_count, is_pre_unv, target_revenue").eq("company_id", companyId).order("month_year", { ascending: true }),
    ]);
    if (n !== pedido.current) return;
    if (hist?.error) console.error("[kpis2] histórico", hist.error);
    if (data && typeof data === "object") (data as any).historico = hist?.data || [];
    if (error || !data) {
      console.error("[kpis2] carregar", error);
      setErro("Não consegui carregar os indicadores desta empresa.");
    } else setDados(data);
    setCarregando(false);
  }, [companyId]);

  useEffect(() => {
    setDados(null);
    setUnidade("none");
    setTime("none");
    setSetor("none");
    setPessoa("none");
    guardado.current = {};
    carregar();
  }, [carregar]);

  useEffect(() => {
    if (abaInicial && DE_ABA[abaInicial]) setTela(DE_ABA[abaInicial]);
  }, [abaInicial]);

  // Filtros (Fabrício, 17/12/2026: "tem que ter filtro por vendedor, equipe, unidade, etc").
  // Cada lista só oferece o que existe dentro do recorte de cima; filtro sem opção não aparece.
  const unidades: any[] = dados?.unidades || [];
  const times: any[] = useMemo(
    () => (dados?.times || []).filter((t: any) => unidade === "none" || !t.unidade || t.unidade === unidade),
    [dados, unidade],
  );
  const { setores, pessoas } = useMemo(() => {
    const comLanc = new Set((dados?.diario || []).map((r: any) => r[1]));
    const base = (dados?.pessoas || []).filter(
      (p: any) =>
        (p.ativo || comLanc.has(p.id)) &&
        (unidade === "none" || p.unidade === unidade) &&
        (time === "none" || p.time === time),
    );
    const usados = new Set(base.map((p: any) => p.setor).filter(Boolean));
    return {
      setores: (dados?.setores || []).filter((x: any) => usados.has(x.id)),
      pessoas: base.filter((p: any) => setor === "none" || p.setor === setor),
    };
  }, [dados, unidade, time, setor]);
  const nomeDe = (l: any[], id: string) => (id === "none" ? "" : l.find((x: any) => x.id === id)?.nome || "");
  const rotulo = [nomeDe(unidades, unidade), nomeDe(times, time), nomeDe(setores, setor), nomeDe(pessoas, pessoa)]
    .filter(Boolean)
    .join(" · ");
  const temFiltro = unidades.length > 1 || times.length > 1 || setores.length > 1 || pessoas.length > 1;
  const filtroAtivo = unidade !== "none" || time !== "none" || setor !== "none" || pessoa !== "none";

  // monta o motor quando há dados e a tela é dele; desmonta ao sair pra uma tela de componente
  useEffect(() => {
    const el = caixa.current;
    if (!el || !dados || !ehMotor) return;
    const D = prepararDados(dados, {
      feriado,
      unidade: unidade === "none" ? null : unidade,
      time: time === "none" ? null : time,
      setor: setor === "none" ? null : setor,
      pessoa: pessoa === "none" ? null : pessoa,
      rotulo,
    });
    telaDoMotor.current = tela;
    const m = montarKpis2(el, D, {
      inicial: { tela, ...guardado.current },
      onLancar: podeLancar ? onLancar : undefined,
      onTela: (t: string, i: any) => {
        telaDoMotor.current = t;
        guardado.current = { mes: i.mes, main: i.main };
        setInfo((a) => (a.alertas === i.alertas && a.funil === i.funil ? a : { alertas: i.alertas, funil: i.funil }));
        setTela((a) => (MOTOR.has(a) && a !== t ? t : a));
      },
    });
    motor.current = m;
    const obs = new MutationObserver(() => m.render());
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      obs.disconnect();
      m.destruir();
      motor.current = null;
    };
    // a troca de tela dentro do motor é tratada no efeito abaixo, sem remontar
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dados, unidade, time, setor, pessoa, ehMotor, podeLancar]);

  useEffect(() => {
    if (ehMotor && motor.current && telaDoMotor.current !== tela) {
      telaDoMotor.current = tela;
      motor.current.ir(tela);
    }
  }, [tela, ehMotor]);


  const grupos = useMemo(() => {
    const g: { nome: string; itens: { id: string; nome: string; aviso?: number }[] }[] = [
      { nome: "Resultado", itens: [
        { id: "visao", nome: "Visão geral", aviso: info.alertas },
        { id: "ritmo", nome: "Ritmo da meta" },
        { id: "time", nome: "Time comercial" },
        { id: "indic", nome: "Indicadores" },
      ] },
      { nome: "Análise", itens: [
        { id: "evol", nome: "Evolução" },
        { id: "padroes", nome: "Padrões de venda" },
        ...(info.funil ? [{ id: "funil", nome: "Funil e conversão" }] : []),
        ...(acessoTotal ? [{ id: "ia", nome: "Análise com IA" }] : []),
      ] },
      { nome: "Operação", itens: [
        { id: "lanc", nome: "Lançamentos" },
        { id: "gv", nome: "Gestão à vista" },
        ...(podeEndomarketing ? [{ id: "gamif", nome: "Gamificação" }, { id: "camp", nome: "Campanhas" }] : []),
      ] },
    ];
    if (verConfig) g.push({ nome: "Configuração", itens: [
      { id: "cfg", nome: "Indicadores e metas" },
      { id: "vend", nome: "Vendedores" },
      { id: "unid", nome: "Unidades" },
      { id: "equipes", nome: "Equipes" },
      { id: "setores", nome: "Setores" },
    ] });
    return g;
  }, [info, acessoTotal, podeEndomarketing, verConfig]);

  // tela pedida que este usuário não pode ver cai na visão geral
  const permitidas = useMemo(() => new Set(grupos.flatMap((g) => g.itens.map((i) => i.id))), [grupos]);
  useEffect(() => {
    if (tela !== "funil" && !permitidas.has(tela)) setTela("visao");
  }, [tela, permitidas]);

  const ir = (id: string) => {
    // voltando de uma tela de cadastro, os números podem ter mudado
    if (MOTOR.has(id) && !ehMotor) carregar();
    setTela(id);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-lg font-semibold sm:text-xl">
            Metas &amp; KPIs
            <span className="rounded bg-[#F40505] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">2.0</span>
          </h2>
          <p className="text-xs text-muted-foreground sm:text-sm">Resultado, ritmo da meta e time comercial num lugar só</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" className="h-9 gap-2" onClick={carregar} disabled={carregando} title="Buscar os lançamentos mais recentes">
            <RefreshCw className={cn("h-4 w-4", carregando && "animate-spin")} />
            <span className="hidden sm:inline">Atualizar</span>
          </Button>
          {acessoTotal && <IntegrationDialog companyId={companyId} />}
          <Button variant="ghost" size="sm" className="h-9 gap-2 text-muted-foreground" onClick={onClassico}>
            <Undo2 className="h-4 w-4" />
            Versão clássica
          </Button>
        </div>
      </div>

      {ehMotor && temFiltro && (
        <div className="flex flex-col gap-2 rounded-xl border bg-card px-3 py-2.5 sm:flex-row sm:flex-wrap sm:items-center">
          <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            <Filter className="h-3.5 w-3.5" />
            Filtrar
          </span>
          <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 sm:flex sm:flex-wrap">
            {unidades.length > 1 && (
              <SearchableSelect
                value={unidade}
                onValueChange={(v) => { setUnidade(v || "none"); setTime("none"); setSetor("none"); setPessoa("none"); }}
                options={unidades.map((u) => ({ value: u.id, label: u.nome }))}
                allowNone
                noneLabel="Todas as unidades"
                placeholder="Todas as unidades"
                className={cn("h-9 sm:w-[190px]", unidade !== "none" && "border-[#082B48] font-semibold dark:border-white/60")}
              />
            )}
            {times.length > 1 && (
              <SearchableSelect
                value={time}
                onValueChange={(v) => { setTime(v || "none"); setSetor("none"); setPessoa("none"); }}
                options={times.map((t) => ({ value: t.id, label: t.nome }))}
                allowNone
                noneLabel="Todas as equipes"
                placeholder="Todas as equipes"
                className={cn("h-9 sm:w-[190px]", time !== "none" && "border-[#082B48] font-semibold dark:border-white/60")}
              />
            )}
            {setores.length > 1 && (
              <SearchableSelect
                value={setor}
                onValueChange={(v) => { setSetor(v || "none"); setPessoa("none"); }}
                options={setores.map((x: any) => ({ value: x.id, label: x.nome }))}
                allowNone
                noneLabel="Todos os setores"
                placeholder="Todos os setores"
                className={cn("h-9 sm:w-[190px]", setor !== "none" && "border-[#082B48] font-semibold dark:border-white/60")}
              />
            )}
            {pessoas.length > 1 && (
              <SearchableSelect
                value={pessoa}
                onValueChange={(v) => setPessoa(v || "none")}
                options={pessoas.map((p: any) => ({ value: p.id, label: p.nome, hint: p.ativo ? undefined : "inativo" }))}
                allowNone
                noneLabel="Todos os vendedores"
                placeholder="Todos os vendedores"
                className={cn("h-9 sm:w-[210px]", pessoa !== "none" && "border-[#082B48] font-semibold dark:border-white/60")}
              />
            )}
          </div>
          {filtroAtivo && (
            <Button
              variant="ghost"
              size="sm"
              className="h-9 gap-1.5 self-start text-muted-foreground sm:self-auto"
              onClick={() => { setUnidade("none"); setTime("none"); setSetor("none"); setPessoa("none"); }}
            >
              <X className="h-3.5 w-3.5" />
              Limpar
            </Button>
          )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[212px_minmax(0,1fr)] lg:gap-6">
        {/* menu lateral agrupado no computador; no celular vira um seletor pesquisável */}
        <nav className="hidden self-start rounded-xl border bg-card p-2 lg:sticky lg:top-4 lg:block">
          {grupos.map((g) => (
            <div key={g.nome} className="mb-1">
              <div className="px-2.5 pb-1 pt-3 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{g.nome}</div>
              {g.itens.map((i) => (
                <button
                  key={i.id}
                  type="button"
                  onClick={() => ir(i.id)}
                  className={cn(
                    "flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm transition-colors",
                    tela === i.id
                      ? "bg-[#082B48] font-semibold text-white shadow-[inset_3px_0_0_#F40505] dark:bg-white/10"
                      : "text-foreground/80 hover:bg-muted",
                  )}
                >
                  <span className="truncate">{i.nome}</span>
                  {!!i.aviso && <span className="ml-2 rounded-full bg-[#F40505] px-1.5 text-[10px] font-bold leading-4 text-white">{i.aviso}</span>}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="lg:hidden">
          <SearchableSelect
            value={tela}
            onValueChange={(v) => v && v !== "none" && ir(v)}
            options={grupos.flatMap((g) => g.itens.map((i) => ({ value: i.id, label: i.nome, hint: g.nome })))}
            placeholder="Escolha a tela"
            className="h-10"
          />
        </div>

        <div className="min-w-0">
          {ehMotor ? (
            <>
              {erro && (
                <div className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
                  {erro}
                  <div className="mt-3 flex gap-2">
                    <Button size="sm" variant="outline" onClick={carregar}>Tentar de novo</Button>
                    <Button size="sm" variant="ghost" onClick={onClassico}>Abrir a versão clássica</Button>
                  </div>
                </div>
              )}
              {!erro && !dados && (
                <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed py-20 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Carregando os indicadores...
                </div>
              )}
              {/* a div de dentro é do motor (ele põe classe e atributos nela); a de fora é do React */}
              <div className={cn(!dados || erro ? "hidden" : "", carregando && dados ? "opacity-60 transition-opacity" : "")}>
                <div ref={caixa} />
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <h3 className="text-base font-semibold">{TITULO[tela]}</h3>
              {tela === "ia" && acessoTotal && <KPIAnalysisTab companyId={companyId} projectId={projectId} />}
              {tela === "gamif" && podeEndomarketing && <GamificationPanel companyId={companyId} projectId={projectId || ""} isAdmin={true} />}
              {tela === "camp" && podeEndomarketing && <EndomarketingPanel companyId={companyId} projectId={projectId || ""} isAdmin={true} />}
              {tela === "cfg" && verConfig && <KPIConfigurationTab companyId={companyId} isAdmin={verConfig} isClient={!isStaff} />}
              {tela === "vend" && verConfig && <SalespeopleTab companyId={companyId} isAdmin={true} />}
              {tela === "unid" && verConfig && <UnitsTab companyId={companyId} isAdmin={true} />}
              {tela === "equipes" && verConfig && <TeamsTab companyId={companyId} isAdmin={true} />}
              {tela === "setores" && verConfig && <SectorsTab companyId={companyId} isAdmin={true} />}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Se a 2.0 quebrar ao abrir, a pessoa não fica sem painel: volta sozinha pra versão clássica.
class Protecao extends Component<{ onFalha: () => void; children: ReactNode }, { falhou: boolean }> {
  state = { falhou: false };
  static getDerivedStateFromError() {
    return { falhou: true };
  }
  componentDidCatch(e: unknown) {
    console.error("[kpis2] falha ao abrir, voltando pra versão clássica", e);
    this.props.onFalha();
  }
  render() {
    return this.state.falhou ? null : this.props.children;
  }
}

export function KPIsV2(props: Props) {
  return (
    <Protecao onFalha={props.onClassico}>
      <KPIsV2Tela {...props} />
    </Protecao>
  );
}
