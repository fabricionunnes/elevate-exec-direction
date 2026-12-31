// Visão geral do digital (aba principal do CRM Comercial, pedido do Fabrício em 30/09/2026):
// da aquisição à receita em um só lugar. Usa os números que as outras abas já calculam
// (crm_visao_geral, crm_atendimento_dashboard, crm_investment_summary + gasto do discador) e
// compara com o período anterior de mesmo tamanho. Visual sóbrio: navy como cor única de
// destaque, tons de azul acinzentado pras séries, verde/vermelho só em variação e alerta.
import { Fragment, Suspense, lazy, useCallback, useEffect, useMemo, useState, type ReactNode, useRef } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SearchableSelect } from "@/components/crm/traffic/SearchableSelect";
import { Loader2, RefreshCw, Download, ArrowUpRight, ArrowDownRight, Minus, AlertTriangle, ChevronRight, Info, Globe2 } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis } from "recharts";
import { duracao } from "@/lib/exportXlsx";
import { toast } from "sonner";
import { carregarMalha, centroUF, corCalor, fundoEscuro, paleta, projetar, type MalhaUF, type PontoUF } from "./mapaCalor";
import { ClientesUfDialog, type FiltrosUf, type TipoListaUf } from "./ClientesUfDialog";
import { CRMCommissionCard } from "@/components/crm/CRMCommissionCard";
import { LeadsDaVisao, type BaseVisao } from "@/components/crm/indicators/leadsLista";
import { MenuLateral, SecaoAtendimento, SecoesSubmenus, gruposDoMenu } from "@/components/crm/indicators/visaoGeralSecoes";
import { n, pct, DOW, moeda, ExportarDialog, PeriodoFiltro, intervalo, intervaloCheio, SecaoVG, useStaffOptions, RodapeEscopo, expedienteTexto, DICA_TEMPO_UTIL, type BlocoDashboard, type Periodo, type PeriodoKey , SecoesVisiveisContext } from "./dashboardShared";
import { CK, COCKPIT_CSS, DetalheProvider, Nota, PagamentosLista, PainelIndicador, VendasLista, funilDeEvento, useDetalhe, useFatiaGrafico, useLinhaGenerica, usePontoGrafico, useVendasFinanceiro } from "./cockpit";
import { Skeleton } from "@/components/ui/skeleton";
import { SalesIndicatorsTab, type SecoesComercial } from "./SalesIndicatorsTab";
import { PreSalesIndicatorsTab, type SecoesPreVendas } from "./PreSalesIndicatorsTab";

// Paleta sóbria: uma cor de destaque e tons acinzentados
// As cores de destaque vêm de variáveis CSS: no tema escuro o navy fixo sumia
// no fundo (números e títulos ficavam invisíveis). Claro = navy da UNV; escuro
// = a mesma família de azul, clareada.
const NAVY = "var(--vg-navy)";
const NAVY_BG = "var(--vg-navy-bg)"; // fundo com texto branco em cima
const AZ = ["var(--vg-navy)", "var(--vg-az2)", "var(--vg-az3)", "var(--vg-az4)"];
// texto (títulos e números): no cockpit escuro é quase branco, e o laranja fica só de destaque
const TINTA = "var(--vg-tinta)";
const VG_CSS = `
:root{--vg-navy:#0D2B5E;--vg-navy-bg:#0D2B5E;--vg-navy-rgb:13,43,94;--vg-az2:#3B5B8C;--vg-az3:#7C93B8;--vg-az4:#B9C6DA;--vg-mapa-a:#F7F9FC;--vg-mapa-b:#EEF2F8;--vg-tinta:var(--vg-navy);--vg-verde:#16a34a;--vg-vermelho:#dc2626;--vg-cinza:#9CA3AF}
.dark{--vg-navy:#A9C3F2;--vg-navy-bg:#2F5296;--vg-navy-rgb:122,160,232;--vg-az2:#86A5DC;--vg-az3:#6384BD;--vg-az4:#46649A;--vg-mapa-a:#162033;--vg-mapa-b:#101827}
`;
const CINZA = "var(--vg-cinza)";
const VERDE = "var(--vg-verde)";
const VERMELHO = "var(--vg-vermelho)";
const tip = { fontSize: 12, borderRadius: 8, border: "1px solid hsl(var(--border))", background: "hsl(var(--popover))", color: "hsl(var(--popover-foreground))" };
const moedaCheia = (v: unknown) => n(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });
const inteiro = (v: unknown) => n(v).toLocaleString("pt-BR");
const diaCurto = (s: string) => { const [, m, d] = String(s).split("-"); return `${d}/${m}`; };
const SUDESTE = new Set(["SP", "RJ", "MG", "ES"]);

interface Props {
  staffId?: string | null;
  /** Fora da gestão, o painel fica travado no próprio usuário. */
  lockedStaffId?: string | null;
  /** Abre outra aba dos indicadores (detalhe por trás de um card). */
  onNavigate?: (tab: string) => void;
  staffRole?: string | null;
  /** Blocos da antiga aba Comercial: todos menos SDR. */
  mostrarComercial?: boolean;
  /** Blocos da antiga aba Pré vendas: todos menos closer. */
  mostrarPreVendas?: boolean;
  /** Rótulo do item de remuneração no menu lateral; null quando o papel não vê remuneração. */
  remuneracao?: string | null;
  isMaster?: boolean;
}

/** Exportação da Visão geral somada aos blocos de vendas. Fica num componente próprio pra a lista
 *  não ganhar identidade nova a cada render (o diálogo remarcaria tudo a cada clique). */
function ExportarJunto({ open, onOpenChange, base, extra, nomeArquivo }: { open: boolean; onOpenChange: (v: boolean) => void; base: BlocoDashboard[]; extra: BlocoDashboard[] | null; nomeArquivo: string }) {
  const blocos = useMemo(() => [...base, ...(extra || []).map((b) => ({ ...b, chave: `vendas_${b.chave}`, rotulo: `Vendas: ${b.rotulo}` }))], [base, extra]);
  return <ExportarDialog open={open} onOpenChange={onOpenChange} blocos={blocos} nomeArquivo={nomeArquivo} />;
}

interface Invest { meta: number; discador: number; outros: number; total: number; leads: number }

/** Mesmo rateio da seção Investimento e CAC da aba Vendas. */
function calcInvest(inv: any, dialerBrl: number, staffFiltrado: boolean): Invest {
  const leadsTotal = n(inv?.leads_total), leadsCloser = n(inv?.leads_closer);
  const fracao = staffFiltrado ? (leadsTotal > 0 ? leadsCloser / leadsTotal : 0) : 1;
  const porFunil = new Map<string, { total: number; closer: number }>();
  (inv?.leads_by_pipeline || []).forEach((r: any) => porFunil.set(String(r.pipeline_id), { total: n(r.total), closer: n(r.closer) }));
  let meta = 0;
  (inv?.meta_spend_by_pipeline || []).forEach((r: any) => {
    const spend = n(r.spend);
    if (!staffFiltrado) { meta += spend; return; }
    if (!r.pipeline_id) { meta += spend * fracao; return; }
    const f = porFunil.get(String(r.pipeline_id));
    meta += spend * (f && f.total > 0 ? f.closer / f.total : 0);
  });
  const discador = dialerBrl * fracao;
  const outros = n(inv?.manual_costs_total) * fracao;
  return { meta, discador, outros, total: meta + discador + outros, leads: staffFiltrado ? leadsCloser : leadsTotal };
}

function Bloco({ titulo, sub, children, acao, dica }: { titulo: string; sub?: string; children: ReactNode; acao?: ReactNode; dica?: string }) {
  return (
    <Card className="border-border/60 shadow-none min-w-0">
      <CardContent className="p-4">
        <div className="flex flex-wrap items-start gap-2 mb-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold" style={{ color: TINTA }} title={dica}>{titulo}</p>
            {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
          </div>
          {acao && <div className="ml-auto max-w-full min-w-0">{acao}</div>}
        </div>
        {children}
      </CardContent>
    </Card>
  );
}

/** Card fixo (sem comparação com o período anterior): meta, % atingido, projeção. O clique abre o detalhe. */
function KpiMeta({ label, valor, sub, cor, dica, onClick }: { label: string; valor: string; sub?: string; cor?: string; dica?: string; onClick?: () => void }) {
  const d = useDetalhe();
  const abrir = () => d.abrir({ titulo: label, conteudo: <PainelIndicador valor={valor} linhas={sub ? [["Detalhe", sub]] : undefined} explicacao={dica} acao={onClick ? { rotulo: "Ver onde isso aparece na tela", onClick } : null} /> });
  return (
    <button type="button" onClick={abrir} title={dica}
      className="text-left rounded-lg border border-border/60 bg-card p-3 transition-colors min-w-0 cursor-pointer">
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground leading-tight">{label}</p>
      <p className="text-lg font-semibold tabular-nums mt-1" style={{ color: cor || TINTA }}>{valor}</p>
      {sub && <p className="text-[11px] mt-0.5 text-muted-foreground leading-snug">{sub}</p>}
    </button>
  );
}

function SemDados({ motivo }: { motivo: string }) {
  return <p className="text-sm text-muted-foreground py-6 text-center" title={motivo}>sem dados <Info className="inline h-3 w-3 ml-0.5 opacity-60" /></p>;
}

/** Lista de leads dentro de um painel de detalhe (cada um abre o lead). */
function LeadsLista({ itens }: { itens: any[] }) {
  if (!itens?.length) return <Nota>Nada aqui.</Nota>;
  return (
    <div className="space-y-1.5">
      {itens.map((i: any) => (
        <Link key={i.id} to={`/crm/leads/${i.id}`} className="vg-linha" data-vg-clk="">
          <span className="flex-1 min-w-0 truncate"><span className="text-sm font-medium">{i.nome}</span>{i.sub && <span className="text-xs ml-1.5" style={{ color: CK.suave }}>{i.sub}</span>}</span>
          {i.dias != null && <span className="text-xs tabular-nums" style={{ color: CK.rosa }}>{i.dias}d</span>}
          {n(i.valor) > 0 && <span className="text-xs tabular-nums">{moeda(i.valor)}</span>}
          <ChevronRight className="h-3.5 w-3.5" style={{ color: CK.laranja }} />
        </Link>
      ))}
    </div>
  );
}

/** Card de KPI com variação vs período anterior. valor null = sem dados. O clique abre o painel
 *  do indicador: número, período anterior, variação, meta, como é calculado e, quando há, a lista. */
function KpiVar({ label, valor, anterior, formato, dica, onClick, inverso, meta, painel }: {
  label: string; valor: number | null; anterior: number | null; formato: (v: number) => string; dica: string;
  /** ação secundária do painel: levar até o bloco da tela onde o número é aberto */
  onClick?: () => void;
  /** menor é melhor (CPL, CAC, custo por reunião) */
  inverso?: boolean;
  /** meta do indicador, quando existe: uma linha a mais no cartão */
  meta?: { texto: string; cor: string } | null;
  /** conteúdo a mais no painel (lista de vendas, de pagamentos) */
  painel?: ReactNode;
}) {
  const d = useDetalhe();
  const temBase = valor != null && anterior != null && anterior !== 0;
  const delta = temBase ? ((valor as number) - (anterior as number)) / Math.abs(anterior as number) : null;
  const bom = delta == null ? null : inverso ? delta <= 0 : delta >= 0;
  const cor = delta == null || Math.abs(delta) < 0.005 ? CINZA : bom ? VERDE : VERMELHO;
  const Seta = delta == null || Math.abs(delta) < 0.005 ? Minus : delta > 0 ? ArrowUpRight : ArrowDownRight;
  const textoDelta = delta == null ? (anterior == null || valor == null ? "sem base anterior" : anterior === 0 ? "anterior era zero" : "") : `${delta > 0 ? "+" : ""}${(delta * 100).toFixed(0)}% vs anterior`;
  const abrir = () => d.abrir({
    titulo: label,
    conteudo: (
      <>
        <PainelIndicador valor={valor == null ? "sem dados" : formato(valor)}
          linhas={[["Período anterior", anterior == null ? "sem base" : formato(anterior)], ["Variação", <span style={{ color: cor }}>{textoDelta || "-"}</span>], ...(meta ? [["Meta", meta.texto] as [string, ReactNode]] : [])]}
          explicacao={dica} acao={onClick ? { rotulo: "Ver onde isso aparece na tela", onClick } : null} />
        {painel}
      </>
    ),
  });
  return (
    <button type="button" onClick={abrir} title={dica}
      className="text-left rounded-lg border border-border/60 bg-card p-3 transition-colors cursor-pointer min-w-0">
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground leading-tight">{label}</p>
      <p className="text-lg font-semibold tabular-nums mt-1" style={{ color: valor == null ? CINZA : TINTA }}>{valor == null ? "sem dados" : formato(valor)}</p>
      <p className="text-[11px] mt-0.5 flex items-center gap-1 tabular-nums" style={{ color: cor }}>
        <Seta className="h-3 w-3" />
        {textoDelta}
      </p>
      {meta && <p className="text-[11px] mt-0.5 tabular-nums leading-snug" style={{ color: meta.cor }}>{meta.texto}</p>}
    </button>
  );
}

// ------------------------------------------------------------------ Onde estão nossos clientes
// Mapa de calor por UF em 3D (Brasil extrudado, padrão) ou no globo (Mundo); sem WebGL cai num
// SVG 2D com a mesma malha e a mesma escala. O 3D e a malha do IBGE entram por import dinâmico.
const BrasilMapa3D = lazy(() => import("./BrasilMapa3D"));
const ClientesGlobo3D = lazy(() => import("./ClientesGlobo3D"));
type MetricaMapa = "clientes" | "leads";
const UFS = ["AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT", "PA", "PB", "PE", "PI", "PR", "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO"];

function temWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
  } catch { return false; }
}

/** Fallback sem WebGL: os mesmos estados em SVG 2D, com a mesma escala de calor. */
function BrasilMapa2D({ malha, pontos, max, escuro, selecionado, onSelect, onHover }: {
  malha: MalhaUF; pontos: Map<string, PontoUF>; max: number; escuro: boolean; selecionado: string | null; onSelect: (uf: string) => void; onHover: (uf: string | null) => void;
}) {
  const p = paleta(escuro);
  const caminho = (pols: [number, number][][][]) => pols.map((pol) => pol.map((anel) =>
    anel.map(([lng, lat], i) => { const [x, y] = projetar(lng, lat); return `${i ? "L" : "M"}${(x * 100).toFixed(1)},${(-y * 100).toFixed(1)}`; }).join("") + "Z").join("")).join("");
  return (
    <svg viewBox="-112 -112 224 214" className="h-full w-full">
      {Object.keys(malha).map((uf) => {
        const v = pontos.get(uf)?.valor || 0;
        const cor = selecionado === uf ? p.destaque : corCalor(v, max, escuro);
        const c = centroUF(malha[uf]); const [cx, cy] = projetar(c.lng, c.lat);
        return (
          <g key={uf} style={{ cursor: "pointer" }} onMouseEnter={() => onHover(uf)} onMouseLeave={() => onHover(null)} onClick={() => onSelect(uf)}>
            <path d={caminho(malha[uf])} fill={cor} stroke={p.borda} strokeWidth={0.6} fillRule="evenodd" />
            {v > 0 && c.area > 9 && <text x={cx * 100} y={-cy * 100} textAnchor="middle" dominantBaseline="middle" fontSize={5.5} fontWeight={700} fill={fundoEscuro(cor) ? "#fff" : "#0D2B5E"} style={{ pointerEvents: "none" }}>{uf} {v}</text>}
          </g>
        );
      })}
    </svg>
  );
}

/** Onde estão nossos clientes: mapa de calor por UF. Métrica do toggle: clientes (ganho no CRM no histórico
 *  todo + carteira ativa) ou leads do período. Clique no estado ou na linha abre a lista real da UF. */
function MapaClientes({ estados, filtros, periodoTexto }: { estados: any[]; filtros: FiltrosUf; periodoTexto: string }) {
  const [metrica, setMetrica] = useState<MetricaMapa>("clientes");
  const [modo, setModo] = useState<"brasil" | "mundo">("brasil");
  const [resetTick, setResetTick] = useState(0);
  const [hoverUf, setHoverUf] = useState<string | null>(null);
  const [aberta, setAberta] = useState<{ uf: string; tipo: TipoListaUf } | null>(null);
  const [malha, setMalha] = useState<MalhaUF | null>(null);
  const escuro = true; // o cockpit é sempre escuro, seja qual for o tema do sistema
  const webgl = useMemo(() => temWebGL(), []);
  useEffect(() => { let vivo = true; carregarMalha().then((m) => { if (vivo) setMalha(m); }).catch(() => undefined); return () => { vivo = false; }; }, []);

  const pontos = useMemo(() => {
    const m = new Map<string, PontoUF>();
    UFS.forEach((uf) => m.set(uf, { uf, valor: 0, leads: 0, clientes: 0, ambos: 0, soCrm: 0, soCarteira: 0, receita: 0 }));
    estados.filter((e) => m.has(e.uf)).forEach((e) => m.set(e.uf, {
      uf: e.uf, valor: n(metrica === "clientes" ? e.clientes : e.leads), leads: n(e.leads), clientes: n(e.clientes), ambos: n(e.ambos), soCrm: n(e.so_crm), soCarteira: n(e.so_carteira), receita: n(e.receita),
    }));
    return m;
  }, [estados, metrica]);
  const lista = [...pontos.values()].filter((p) => p.clientes > 0 || p.leads > 0)
    .sort((a, b) => b.valor - a.valor || b.clientes - a.clientes || b.leads - a.leads);
  const max = Math.max(0, ...lista.map((p) => p.valor));
  const min = lista.filter((p) => p.valor > 0).reduce((m, p) => Math.min(m, p.valor), max);
  const semUf = estados.find((e) => e.uf === "Sem UF");
  const clientesComUf = lista.reduce((s, p) => s + p.clientes, 0);
  const leadsComUf = lista.reduce((s, p) => s + p.leads, 0);
  const sudesteClientes = lista.filter((p) => SUDESTE.has(p.uf)).reduce((s, p) => s + p.clientes, 0);
  const receitaTotal = lista.reduce((s, p) => s + p.receita, 0);
  const info = hoverUf ? pontos.get(hoverUf) || null : null;
  // composição sem dupla contagem: o lead ganho e a empresa em carteira que são o mesmo cliente contam uma vez
  const composicao = (p: { ambos: number; soCrm: number; soCarteira: number }) => `${inteiro(p.ambos)} no CRM e em carteira, ${inteiro(p.soCrm)} só no CRM, ${inteiro(p.soCarteira)} só em carteira`;
  const totais = lista.reduce((t, p) => ({ ambos: t.ambos + p.ambos, soCrm: t.soCrm + p.soCrm, soCarteira: t.soCarteira + p.soCarteira }), { ambos: n(semUf?.ambos), soCrm: n(semUf?.so_crm), soCarteira: n(semUf?.so_carteira) });
  const pal = paleta(escuro);
  const abrir = (uf: string) => setAberta({ uf, tipo: metrica });
  const ufAtiva = aberta?.uf ?? null;
  const carregando3d = <div className="h-full flex items-center justify-center text-xs text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin mr-2" />Montando o mapa...</div>;

  return (
    <Bloco titulo="Onde estão nossos clientes"
      sub={`${inteiro(clientesComUf + n(semUf?.clientes))} clientes: ${inteiro(clientesComUf)} com UF, ${pct(sudesteClientes, clientesComUf)} no Sudeste. ${inteiro(n(semUf?.clientes))} sem UF.`}
      dica={`Mapa de calor por estado. Cliente = lead com ganho no CRM Comercial no histórico todo (etapa de ganho ou venda registrada, fora de funis de evento) ou empresa ativa em carteira. Quando o lead ganho e a empresa são o mesmo cliente (vínculo por projeto, telefone ou e-mail), conta uma vez só. Hoje: ${composicao(totais)}. Leads = criados no período. Arraste pra girar, role pra aproximar, clique no estado pra ver a lista`}
      acao={(
        <div className="flex flex-wrap items-center justify-end gap-1">
          <div className="flex rounded-md border border-border/60 overflow-hidden mr-1 text-xs" title="O que pinta o mapa">
            <button type="button" className={`px-2 py-1 ${metrica === "clientes" ? "text-white" : "text-muted-foreground"}`} style={metrica === "clientes" ? { background: NAVY_BG } : undefined} onClick={() => setMetrica("clientes")}>Clientes</button>
            <button type="button" className={`px-2 py-1 ${metrica === "leads" ? "text-white" : "text-muted-foreground"}`} style={metrica === "leads" ? { background: NAVY_BG } : undefined} onClick={() => setMetrica("leads")}>Leads do período</button>
          </div>
          {webgl && (
            <>
              <Button variant={modo === "brasil" ? "default" : "outline"} size="sm" className="h-7 text-xs" onClick={() => { setModo("brasil"); setResetTick((t) => t + 1); }} title="Mapa 3D dos estados">Brasil</Button>
              <Button variant={modo === "mundo" ? "default" : "outline"} size="sm" className="h-7 text-xs gap-1" onClick={() => setModo("mundo")} title="Globo, com os estados do Brasil pintados na mesma escala"><Globe2 className="h-3 w-3" /> Mundo</Button>
            </>
          )}
        </div>
      )}>
      <div className="grid grid-cols-5 gap-3">
        <div className="col-span-3">
          <div className="relative rounded-lg border border-border/60 overflow-hidden" style={{ height: 320, background: "linear-gradient(180deg, var(--vg-mapa-a), var(--vg-mapa-b))" }}>
            {!malha ? carregando3d : webgl ? (
              <Suspense fallback={carregando3d}>
                {modo === "brasil"
                  ? <BrasilMapa3D malha={malha} pontos={pontos} max={max} escuro={escuro} selecionado={ufAtiva} onSelect={abrir} onHover={setHoverUf} resetTick={resetTick} />
                  : <ClientesGlobo3D malha={malha} pontos={pontos} max={max} escuro={escuro} selecionado={ufAtiva} onSelect={abrir} onHover={setHoverUf} />}
              </Suspense>
            ) : (
              <BrasilMapa2D malha={malha} pontos={pontos} max={max} escuro={escuro} selecionado={ufAtiva} onSelect={abrir} onHover={setHoverUf} />
            )}
            {info && (
              <div className="absolute left-2 top-2 rounded-md border bg-card/95 px-2.5 py-1.5 text-xs shadow-sm pointer-events-none">
                <p className="font-semibold" style={{ color: TINTA }}>{info.uf}</p>
                <p className="tabular-nums">{inteiro(info.clientes)} clientes</p>
                {info.clientes > 0 && <p className="tabular-nums text-muted-foreground">{composicao(info)}</p>}
                <p className="tabular-nums text-muted-foreground">{inteiro(info.leads)} leads no período{info.receita ? ` · faturamento ganho ${moeda(info.receita)}` : ""}</p>
                <p className="text-[10px] text-muted-foreground">clique pra ver a lista</p>
              </div>
            )}
          </div>
          {/* legenda da escala */}
          <div className="flex items-center gap-2 mt-1.5 text-[10px] text-muted-foreground tabular-nums" title="Escala de calor: quanto mais forte, mais do que está selecionado no toggle">
            <span>{metrica === "clientes" ? "Clientes" : "Leads do período"}:</span>
            <span>{max > 0 ? inteiro(min) : 0}</span>
            <span className="h-2 flex-1 max-w-[180px] rounded-full" style={{ background: `linear-gradient(90deg, ${pal.min}, ${pal.max})` }} />
            <span>{inteiro(max)}</span>
            <span className="inline-flex items-center gap-1 ml-2"><span className="h-2 w-3 rounded-sm" style={{ background: pal.vazio }} /> sem dado</span>
          </div>
        </div>
        <div className="col-span-2 overflow-auto max-h-[345px]">
          <table className="w-full text-xs">
            <thead className="text-muted-foreground sticky top-0 bg-card"><tr className="border-b">
              <th className="text-left font-medium py-1">UF</th>
              <th className="text-right font-medium" title="Ganhos no CRM e empresas em carteira, sem contar duas vezes o mesmo cliente">Clientes</th>
              <th className="text-right font-medium">%</th>
              <th className="text-right font-medium" title="Faturamento ganho (crm_sales) dos clientes da UF">Faturamento</th>
              <th className="text-right font-medium" title="Leads criados no período">Leads</th>
            </tr></thead>
            <tbody>
              {lista.map((p) => (
                <tr data-vg-clk="" key={p.uf} className={`border-b cursor-pointer hover:bg-muted/40 ${ufAtiva === p.uf || hoverUf === p.uf ? "bg-muted/60" : ""}`} onClick={() => abrir(p.uf)}
                  onMouseEnter={() => setHoverUf(p.uf)} onMouseLeave={() => setHoverUf(null)}
                  title={`${p.uf}: ${composicao(p)}. Clique pra ver a lista`}>
                  <td className="py-1 font-medium"><span className="inline-block h-2 w-2 rounded-sm mr-1.5 align-middle" style={{ background: corCalor(p.valor, max, escuro) }} />{p.uf}</td>
                  <td className="text-right tabular-nums font-semibold" style={{ color: p.clientes ? TINTA : undefined }}>{inteiro(p.clientes)}</td>
                  <td className="text-right tabular-nums text-muted-foreground">{pct(p.clientes, clientesComUf)}</td>
                  <td className="text-right tabular-nums">{p.receita ? moeda(p.receita) : "-"}</td>
                  <td className="text-right tabular-nums text-muted-foreground">{inteiro(p.leads)}</td>
                </tr>
              ))}
              {semUf && (n(semUf.clientes) > 0 || n(semUf.leads) > 0) && (
                <tr data-vg-clk="" className={`cursor-pointer hover:bg-muted/40 ${ufAtiva === "Sem UF" ? "bg-muted/60" : ""}`} onClick={() => abrir("Sem UF")} title="Cadastros sem estado. Clique pra ver quem são e corrigir">
                  <td className="py-1 font-medium text-muted-foreground">Sem UF</td>
                  <td className="text-right tabular-nums">{inteiro(semUf.clientes)}</td>
                  <td className="text-right text-muted-foreground">-</td>
                  <td className="text-right tabular-nums">{n(semUf.receita) ? moeda(semUf.receita) : "-"}</td>
                  <td className="text-right tabular-nums text-muted-foreground">{inteiro(semUf.leads)}</td>
                </tr>
              )}
            </tbody>
          </table>
          <p className="text-[10px] text-muted-foreground mt-1.5">Clientes: {composicao(totais)}.</p>
          <p className="text-[10px] text-muted-foreground">Leads do período: {inteiro(leadsComUf)} com UF, {inteiro(n(semUf?.leads))} sem UF. Faturamento ganho dos clientes com UF: {moeda(receitaTotal)}.</p>
        </div>
      </div>
      <ClientesUfDialog uf={aberta?.uf ?? null} tipo={aberta?.tipo ?? metrica} onTipo={(t) => setAberta((a) => (a ? { ...a, tipo: t } : a))} onClose={() => setAberta(null)} filtros={filtros} periodoTexto={periodoTexto} />
    </Bloco>
  );
}


function VisaoGeralConteudo({ staffId, lockedStaffId, onNavigate, staffRole, mostrarComercial = true, mostrarPreVendas = true, remuneracao = null, isMaster = false }: Props) {
  // funis, tráfego, percurso, formulários e carteira são só da gestão, como nos submenus
  const gestao = staffRole === "master" || staffRole === "admin" || staffRole === "head_comercial";
  const detalhe = useDetalhe();
  const pontoGrafico = usePontoGrafico();
  const fatiaGrafico = useFatiaGrafico();
  const linhaGenerica = useLinhaGenerica();
  const [periodo, setPeriodo] = useState<Periodo>({ key: "mes" });
  const [funilSel, setFunilSel] = useState("all");
  const [funis, setFunis] = useState<{ id: string; name: string }[]>([]);
  const [origem, setOrigem] = useState("all");
  const [campanha, setCampanha] = useState("all");
  const [produto, setProduto] = useState("all");
  const [equipe, setEquipe] = useState<string>(lockedStaffId || "all");
  const [origens, setOrigens] = useState<{ id: string; name: string }[]>([]);
  const [produtos, setProdutos] = useState<{ id: string; name: string }[]>([]);
  const [dados, setDados] = useState<any>(null);
  const [atend, setAtend] = useState<any>(null);
  const [invest, setInvest] = useState<any>(null);
  const [investPrev, setInvestPrev] = useState<any>(null);
  const [dialer, setDialer] = useState<{ atual: number; anterior: number }>({ atual: 0, anterior: 0 });
  const [carregando, setCarregando] = useState(true);
  const [exportOpen, setExportOpen] = useState(false);
  // listas de leads (sem dono, parados) abrem num painel de detalhe, não mais num diálogo
  const setLista = useCallback((l: { titulo: string; sub?: string; itens: any[] }) => detalhe.abrir({ titulo: l.titulo, sub: l.sub, conteudo: <LeadsLista itens={l.itens} /> }), [detalhe]);
  const staff = useStaffOptions();
  // Rateio do investimento por pessoa: quando a equipe está filtrada OU quando o banco já recortou
  // (closer/sdr veem só o próprio, head só a equipe; a RPC devolve isso em escopo.mostrando).
  const escopo = dados?.escopo || invest?.escopo || null;
  const staffFiltrado = equipe !== "all" || (!!escopo && escopo.mostrando !== "tudo");

  useEffect(() => {
    supabase.from("crm_origins").select("id, name").eq("is_active", true).order("name").then(({ data }) => setOrigens((data || []) as any));
    (supabase as any).from("crm_pipelines").select("id, name").neq("is_active", false).order("name").then(({ data }: any) => setFunis((data || []) as any));
    supabase.from("onboarding_services").select("id, name").eq("is_active", true).order("name").then(({ data }) => setProdutos((data || []) as any));
  }, []);

  const carregar = useCallback(async () => {
    if (periodo.key === "custom" && (!periodo.from || !periodo.to)) return;
    setCarregando(true);
    const { from, to } = intervalo(periodo);
    const prevFrom = new Date(from.getTime() - (to.getTime() - from.getTime()));
    const filtros = { p_pipeline: funilSel === "all" ? null : funilSel, p_origin: origem === "all" ? null : origem, p_campaign: campanha === "all" ? null : campanha, p_product: produto === "all" ? null : produto, p_staff: equipe !== "all" ? equipe : null };
    const closer = equipe !== "all" ? equipe : null;
    const [vg, at, inv, invPrev] = await Promise.all([
      (supabase as any).rpc("crm_visao_geral", { p_from: from.toISOString(), p_to: to.toISOString(), ...filtros }),
      (supabase as any).rpc("crm_atendimento_dashboard", { p_from: from.toISOString(), p_to: to.toISOString(), p_atendente: closer, p_setor: null }),
      (supabase as any).rpc("crm_investment_summary", { p_from: from.toISOString(), p_to: new Date(to.getTime() - 1000).toISOString(), p_closer: closer }),
      (supabase as any).rpc("crm_investment_summary", { p_from: prevFrom.toISOString(), p_to: new Date(from.getTime() - 1000).toISOString(), p_closer: closer }),
    ]);
    if (vg.error) toast.error("Erro ao carregar a visão geral: " + vg.error.message);
    setDados(vg.data || null); setAtend(at.data || null); setInvest(inv.data || null); setInvestPrev(invPrev.data || null);
    setCarregando(false);
    // Gasto do discador (Twilio) nas duas janelas, mesma edge da aba Vendas. Sem bloquear a tela.
    try {
      const days = Math.min(370, Math.max(1, Math.ceil((Date.now() - prevFrom.getTime()) / 86400000) + 1));
      const { data: usage } = await supabase.functions.invoke("dialer-usage", { body: { days } });
      if (usage) {
        const recs: any[] = (usage as any).records || [];
        const rate = (usage as any).currency === "USD" ? n((usage as any).brlRate) : 1;
        const soma = (a: Date, b: Date) => {
          const ai = a.toISOString().slice(0, 10), bi = new Date(b.getTime() - 1000).toISOString().slice(0, 10);
          return recs.filter((r) => r.date >= ai && r.date <= bi).reduce((s, r) => s + n(r.spend), 0) * rate;
        };
        setDialer({ atual: soma(from, to), anterior: soma(prevFrom, from) });
      }
    } catch { /* sem custo do discador */ }
  }, [periodo, funilSel, origem, campanha, produto, equipe, staffFiltrado]);
  useEffect(() => { carregar(); }, [carregar]);

  const { texto } = intervalo(periodo);
  // filtros da tela, pro diálogo de lista por UF do mapa (mesmos parâmetros da RPC principal)
  const filtrosUf = useMemo<FiltrosUf>(() => {
    const { from, to } = intervalo(periodo);
    return { from: from.toISOString(), to: to.toISOString(), pipeline: funilSel === "all" ? null : funilSel, origin: origem === "all" ? null : origem, campaign: campanha === "all" ? null : campanha, product: produto === "all" ? null : produto, staff: equipe !== "all" ? equipe : null };
  }, [periodo, funilSel, origem, campanha, produto, equipe]);
  // Faturamento x receita (31/12/2026): receita é o que entrou de fato no Financeiro, com os mesmos
  // filtros do topo. A meta conta sobre ela.
  const finPeriodo = useMemo(() => { const i = intervalo(periodo); return { de: i.from, ate: new Date(i.to.getTime() - 1) }; }, [periodo]);
  const finVG = useVendasFinanceiro(finPeriodo.de, finPeriodo.ate);
  const fin = useMemo(() => {
    const passa = (x: { funil: string | null; pipeline_id: string | null; origin_id: string | null; meta_campaign_id: string | null; produto: string | null; closer_staff_id: string | null; sdr_staff_id: string | null }) =>
      !funilDeEvento(x.funil) && (funilSel === "all" || x.pipeline_id === funilSel) && (origem === "all" || x.origin_id === origem) && (campanha === "all" || x.meta_campaign_id === campanha)
      && (produto === "all" || x.produto === produto) && (equipe === "all" || x.closer_staff_id === equipe || x.sdr_staff_id === equipe);
    const vendas = finVG.vendas.filter(passa), pagamentos = finVG.pagamentos.filter(passa);
    return { vendas, pagamentos, recebido: pagamentos.reduce((t, p) => t + p.valor, 0), carregando: finVG.carregando };
  }, [finVG, funilSel, origem, campanha, produto, equipe]);
  // mesmos filtros da carga principal, para a lista por trás de cada gráfico
  const baseLista: BaseVisao = useMemo(() => {
    const { from, to } = intervalo(periodo.key === "custom" && (!periodo.from || !periodo.to) ? { key: "30" } : periodo);
    return { from: from.toISOString(), to: to.toISOString(), p_pipeline: funilSel === "all" ? null : funilSel, p_origin: origem === "all" ? null : origem,
      p_campaign: campanha === "all" ? null : campanha, p_product: produto === "all" ? null : produto, p_staff: equipe !== "all" ? equipe : null };
  }, [periodo, funilSel, origem, campanha, produto, equipe]);
  // clique num gráfico abre a lista que forma aquele ponto; sem dado para listar, cai no resumo do ponto
  const linhaDoGrafico = (st: any) => st?.activePayload?.[0]?.payload;
  const abrirEtapa = (st: any, ev?: any) => {
    const p = linhaDoGrafico(st); if (!p?.etapa) return pontoGrafico(st, ev);
    detalhe.abrir({ titulo: `${p.etapa} (${p.funil})`, sub: `Pipeline em aberto · ${inteiro(p.qtd)} oportunidades, ${moeda(p.valor)}`, conteudo: <LeadsDaVisao tipo="pipeline_etapa" a={p.etapa} b={p.funil} base={baseLista} /> });
  };
  const abrirSemana = (st: any, ev?: any) => {
    const p = linhaDoGrafico(st); if (!p?.semanaIso) return pontoGrafico(st, ev);
    detalhe.abrir({ titulo: `Leads da semana de ${p.semana}`, sub: `${inteiro(n(p.pagos) + n(p.organicos))} leads: ${inteiro(p.pagos)} pagos e ${inteiro(p.organicos)} orgânicos`, conteudo: <LeadsDaVisao tipo="semana" a={p.semanaIso} base={baseLista} /> });
  };
  const abrirOrigem = (dado: any, i?: number, ev?: any) => {
    const nome = dado?.payload?.nome ?? dado?.name; if (!nome) return fatiaGrafico(dado, i, ev);
    detalhe.abrir({ titulo: String(nome), sub: `Origem dos leads · ${inteiro(dado?.value ?? dado?.payload?.leads)} leads no período`, conteudo: <LeadsDaVisao tipo="origem" a={String(nome)} base={baseLista} /> });
  };
  const abrirCloser = (st: any, ev?: any) => {
    const p = linhaDoGrafico(st); if (!p?.id) return pontoGrafico(st, ev);
    detalhe.abrir({ titulo: p.nome, sub: `${inteiro(p.vendas)} vendas, ${moeda(p.receita)} de faturamento`, conteudo: <VendasLista vendas={fin.vendas.filter((v) => v.closer_staff_id === p.id)} vazio="Nenhuma venda deste consultor no período." /> });
  };
  const abrirCanal = (st: any, ev?: any) => {
    const p = linhaDoGrafico(st); if (!p) return pontoGrafico(st, ev);
    detalhe.abrir({ titulo: p.nome, sub: `${inteiro(p.vendas)} vendas, ${moeda(p.receita)} de faturamento`, conteudo: <VendasLista vendas={fin.vendas.filter((v) => (v.origin_id ?? null) === (p.id ?? null))} vazio="Nenhuma venda deste canal no período." /> });
  };
  const abrirDia = (st: any, ev?: any) => {
    const p = linhaDoGrafico(st); if (!p?.diaIso) return pontoGrafico(st, ev);
    const vendasDia = fin.vendas.filter((v) => v.sale_date === p.diaIso), pagosDia = fin.pagamentos.filter((x) => x.pago_em === p.diaIso);
    detalhe.abrir({ titulo: `Dia ${p.dia}`, sub: `Acumulado até o dia: faturamento ${moeda(n(p.receita))}, recebido ${moeda(n(p.recebido))}`, conteudo: (
      <>
        <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: CK.suave }}>Vendas fechadas no dia</p>
        <VendasLista vendas={vendasDia} vazio="Nenhuma venda fechada neste dia." />
        <p className="text-xs font-semibold uppercase tracking-wide pt-2" style={{ color: CK.suave }}>Pagamentos recebidos no dia</p>
        {pagosDia.length ? <PagamentosLista pagamentos={pagosDia} vendas={fin.vendas} /> : <Nota>Nenhum pagamento recebido neste dia.</Nota>}
      </>
    ) });
  };
  const A = dados?.atual || {}, B = dados?.anterior || {};
  const invA = useMemo(() => calcInvest(invest, dialer.atual, staffFiltrado), [invest, dialer.atual, staffFiltrado]);
  const invB = useMemo(() => calcInvest(investPrev, dialer.anterior, staffFiltrado), [investPrev, dialer.anterior, staffFiltrado]);
  const div = (a: number, b: number) => (b > 0 ? a / b : null);
  // Mídia do Meta no período (Fabrício, 30/11/2026: "mais métricas, como custo por clique"). Gasto, cliques
  // e impressões das campanhas; com uma campanha escolhida no filtro, só ela. Não é rateado por closer.
  const midia = (inv: any) => {
    const lista: any[] = (inv?.meta_campaigns || []).filter((c: any) => campanha === "all" || String(c.campaign_id) === campanha);
    return { gasto: lista.reduce((t, c) => t + n(c.spend), 0), cliques: lista.reduce((t, c) => t + n(c.clicks), 0), impressoes: lista.reduce((t, c) => t + n(c.impressions), 0) };
  };
  const mA = useMemo(() => midia(invest), [invest, campanha]); // eslint-disable-line react-hooks/exhaustive-deps
  const mB = useMemo(() => midia(investPrev), [investPrev, campanha]); // eslint-disable-line react-hooks/exhaustive-deps
  const kpis = useMemo(() => ({
    receita: [n(A.receita), n(B.receita)],
    vendas: [n(A.vendas), n(B.vendas)],
    leads: [n(A.leads), n(B.leads)],
    mql: [n(A.mql), n(B.mql)],
    sql: [n(A.sql), n(B.sql)],
    invest: [invest ? invA.total : null, investPrev ? invB.total : null],
    roas: [invest ? div(n(A.receita_pagos), invA.total) : null, investPrev ? div(n(B.receita_pagos), invB.total) : null],
    cpl: [invest ? div(invA.total, n(A.leads_pagos)) : null, investPrev ? div(invB.total, n(B.leads_pagos)) : null],
    conversao: [div(n(A.vendas), n(A.leads)), div(n(B.vendas), n(B.leads))],
    // Fabrício, 22/10/2026: conversão de vendas (fechamento) e de leads em reunião agendada/realizada
    convVendas: [div(n(A.vendas), n(A.realizados)), div(n(B.vendas), n(B.realizados))],
    convAgendada: [div(n(A.agendados), n(A.leads)), div(n(B.agendados), n(B.leads))],
    convRealizada: [div(n(A.realizados), n(A.leads)), div(n(B.realizados), n(B.leads))],
    ticket: [div(n(A.receita), n(A.vendas)), div(n(B.receita), n(B.vendas))],
    cac: [invest ? div(invA.total, n(A.vendas)) : null, investPrev ? div(invB.total, n(B.vendas)) : null],
    custoRealizada: [invest ? div(invA.total, n(A.realizados)) : null, investPrev ? div(invB.total, n(B.realizados)) : null],
    // mídia do Meta
    leadsPagos: [n(A.leads_pagos), n(B.leads_pagos)],
    impressoes: [invest ? mA.impressoes : null, investPrev ? mB.impressoes : null],
    cliques: [invest ? mA.cliques : null, investPrev ? mB.cliques : null],
    ctr: [invest ? div(mA.cliques, mA.impressoes) : null, investPrev ? div(mB.cliques, mB.impressoes) : null],
    cpc: [invest ? div(mA.gasto, mA.cliques) : null, investPrev ? div(mB.gasto, mB.cliques) : null],
    cpm: [invest ? div(mA.gasto * 1000, mA.impressoes) : null, investPrev ? div(mB.gasto * 1000, mB.impressoes) : null],
    cliqueLead: [invest ? div(n(A.leads_pagos), mA.cliques) : null, investPrev ? div(n(B.leads_pagos), mB.cliques) : null],
    // custo por etapa do funil
    custoMql: [invest ? div(invA.total, n(A.mql)) : null, investPrev ? div(invB.total, n(B.mql)) : null],
    custoSql: [invest ? div(invA.total, n(A.sql)) : null, investPrev ? div(invB.total, n(B.sql)) : null],
    custoAgendada: [invest ? div(invA.total, n(A.agendados)) : null, investPrev ? div(invB.total, n(B.agendados)) : null],
  }), [A, B, invA, invB, invest, investPrev, mA, mB]);

  // receita acumulada x meta pró-rata
  const metaProrata = n(dados?.meta?.prorata);
  // Projeção (03/11/2026, Fabrício: "métricas como meta, percentual atingido, projeção"):
  // ritmo médio por dia decorrido do período, esticado até o fim dele. Período já encerrado = receita.
  const projecao = useMemo(() => {
    const { from, to } = intervalo(periodo);
    const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
    const dias = Math.max(1, Math.round((to.getTime() - from.getTime()) / 86400000));
    const decorridos = Math.min(dias, Math.max(0, Math.round((Math.min(hoje.getTime() + 86400000, to.getTime()) - from.getTime()) / 86400000)));
    const receita = fin.recebido; // a meta conta sobre a receita recebida
    const fechado = decorridos >= dias;
    const valor = decorridos <= 0 ? 0 : fechado ? receita : (receita / decorridos) * dias;
    return { valor, dias, decorridos, fechado, porDia: decorridos > 0 ? receita / decorridos : 0 };
  }, [periodo, fin.recebido]);
  const receitaSerie = useMemo(() => {
    if (!dados) return [] as any[];
    const { from, to } = intervalo(periodo);
    const dias = Math.max(1, Math.round((to.getTime() - from.getTime()) / 86400000));
    const porDia = new Map<string, number>();
    (dados.receita_dia || []).forEach((r: any) => porDia.set(r.dia, n(r.receita)));
    const pagoDia = new Map<string, number>();
    fin.pagamentos.forEach((p) => pagoDia.set(p.pago_em, (pagoDia.get(p.pago_em) || 0) + p.valor));
    let acc = 0, accPago = 0;
    const hoje = new Date().toISOString().slice(0, 10);
    return Array.from({ length: dias }, (_, i) => {
      const d = new Date(from); d.setDate(d.getDate() + i);
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      acc += porDia.get(k) || 0;
      accPago += pagoDia.get(k) || 0;
      return { dia: diaCurto(k), diaIso: k, receita: k <= hoje ? acc : null, recebido: k <= hoje ? accPago : null, meta: metaProrata > 0 ? (metaProrata / dias) * (i + 1) : null };
    });
  }, [dados, periodo, metaProrata, fin.pagamentos]);

  const funil = dados?.funil || {};
  const etapasFunil = [
    { k: "leads", label: "Leads", v: n(funil.leads) }, { k: "contatados", label: "Contatados", v: n(funil.contatados) },
    { k: "qualificados", label: "Qualificados", v: n(funil.qualificados) }, { k: "agendados", label: "Agendados", v: n(funil.agendados) },
    { k: "realizados", label: "Realizados", v: n(funil.realizados) }, { k: "vendas", label: "Vendas", v: n(funil.vendas) },
  ];
  const origensLista: any[] = dados?.origens || [];
  const pagos = n(A.leads_pagos), leadsTot = n(A.leads);
  const estados: any[] = dados?.estados || [];
  const clientesComUf = estados.filter((e) => e.uf !== "Sem UF").reduce((s, e) => s + n(e.clientes), 0);

  const mapa = useMemo(() => {
    const m = new Map<string, number>(); let max = 0, pico = { dow: 0, hora: 0, v: 0 };
    for (const x of atend?.mapa_calor || []) { const v = n(x.n); m.set(`${x.dow}-${x.hora}`, v); if (v > max) { max = v; pico = { dow: n(x.dow), hora: n(x.hora), v }; } }
    return { m, max, pico };
  }, [atend]);
  const ak = atend?.kpis || {};
  const interacoes = n(A.msgs_wa) + n(A.msgs_ig) + n(A.ligacoes);
  // SLA de 5 min: principal em tempo útil (dentro do expediente), corrido ao lado
  const slaPct = n(ak.recebidas) > 0 ? n(ak.respondidas_5min_util ?? ak.respondidas_5min) / n(ak.recebidas) : null;
  const slaCorridoPct = n(ak.recebidas) > 0 ? n(ak.respondidas_5min) / n(ak.recebidas) : null;
  const SLA_META = 0.8;

  const campanhas = useMemo(() => {
    const spend = new Map<string, { nome: string; spend: number }>();
    (invest?.meta_campaigns || []).forEach((c: any) => spend.set(String(c.campaign_id), { nome: c.nome, spend: n(c.spend) }));
    const leads = new Map<string, any>((dados?.campanhas || []).map((c: any) => [String(c.campaign_id), c]));
    const ids = new Set([...spend.keys(), ...leads.keys()]);
    const rows = [...ids].map((id) => {
      const s = spend.get(id), l = leads.get(id);
      const gasto = s?.spend || 0, nl = n(l?.leads), rec = n(l?.receita);
      return { id, nome: s?.nome || l?.nome || id, gasto, leads: nl, vendas: n(l?.vendas), receita: rec, cpl: nl > 0 && gasto > 0 ? gasto / nl : null, roas: gasto > 0 ? rec / gasto : null };
    });
    return rows.sort((a, b) => b.gasto - a.gasto || b.leads - a.leads);
  }, [invest, dados]);
  const cplMedio = useMemo(() => { const c = campanhas.filter((c) => c.cpl != null); return c.length ? c.reduce((s, x) => s + (x.cpl as number), 0) / c.length : 0; }, [campanhas]);
  const leadsSemana = (dados?.leads_semana || []).map((s: any) => ({ semana: diaCurto(s.semana), semanaIso: s.semana, pagos: n(s.pagos), organicos: n(s.organicos) }));
  const sdrs: any[] = dados?.sdrs || [];
  const closers: any[] = dados?.closers || [];
  const comparecimento = n(A.realizados) + n(A.no_show) > 0 ? n(A.realizados) / (n(A.realizados) + n(A.no_show)) : null;
  const noShowPct = comparecimento == null ? null : 1 - comparecimento;
  const fechamento = div(n(A.vendas), n(A.realizados));
  const pipelineEtapas: any[] = dados?.pipeline_etapas || [];
  const receitaCanal = origensLista.filter((o) => n(o.receita) > 0).sort((a, b) => n(b.receita) - n(a.receita));

  // "sales" e "presales" eram abas; agora são seções desta tela, então o clique rola até elas.
  // Menu lateral (Fabrício, 31/12/2026): uma área por vez no lugar da página comprida e das abas do topo.
  const grupos = useMemo(() => gruposDoMenu({ gestao, comercial: mostrarComercial, preVendas: mostrarPreVendas, remuneracao }), [gestao, mostrarComercial, mostrarPreVendas, remuneracao]);
  const areas = useMemo(() => grupos.flatMap((g) => g.areas), [grupos]);
  const [areaSalva, setAreaSalva] = useState<string>(() => { try { return localStorage.getItem("vg-area") || "visao"; } catch { return "visao"; } });
  const area = areas.some((a) => a.chave === areaSalva) ? areaSalva : "visao";
  const topoRef = useRef<HTMLDivElement | null>(null);
  const mudarArea = useCallback((chave: string) => {
    setAreaSalva(chave);
    try { localStorage.setItem("vg-area", chave); } catch { /* sem armazenamento */ }
    // trocar de área nunca desce a página: só volta ao topo quem já tinha rolado para baixo
    let el: HTMLElement | null = topoRef.current;
    while (el) {
      if (el.scrollTop > 0) el.scrollTop = 0;
      el = el.parentElement;
    }
  }, []);
  const visiveis = useMemo(() => new Set(areas.find((a) => a.chave === area)?.secoes || []), [areas, area]);
  // filtros do topo: os de funil, origem, campanha, produto e equipe valem para os blocos de resultado;
  // Negócios, Atividades e Atendimento seguem só o período; as outras áreas têm filtro próprio
  const usaDados = ["visao", "vendas", "prevendas", "pipeline", "aquisicao"].includes(area);
  const usaPeriodo = usaDados || ["negocios", "atividades", "atendimento"].includes(area);
  const navegar = useCallback((tab: string) => {
    const mapa: Record<string, string> = { sales: "vendas", presales: "prevendas", traffic: "trafego", funnels: "funis", leadrevenue: "carteira" };
    const alvo = mapa[tab] || tab;
    if (areas.some((a) => a.chave === alvo)) mudarArea(alvo); else onNavigate?.(tab);
  }, [areas, mudarArea, onNavigate]);

  // Período pros blocos de vendas e pré-vendas (vai até o fim do mês/semana/trimestre em curso).
  // Intervalo livre pela metade não recarrega nada, igual à carga principal.
  const [periodoCheio, setPeriodoCheio] = useState(() => intervaloCheio(periodo));
  useEffect(() => {
    if (periodo.key === "custom" && (!periodo.from || !periodo.to)) return;
    setPeriodoCheio(intervaloCheio(periodo));
  }, [periodo]);
  // Fora da gestão cada lado já se trava sozinho (closer nas vendas, SDR na pré-venda), como era nas abas.
  const pessoa = !lockedStaffId && equipe !== "all" ? equipe : null;
  // Filtros que só a Visão geral entende: com eles ligados, a receita filtrada volta a aparecer
  // como indicador, porque o painel da meta continua mostrando o time inteiro.
  const filtroSoVG = funilSel !== "all" || origem !== "all" || campanha !== "all";
  const receitaVariacao = (() => {
    if (filtroSoVG || !dados) return null;
    const [atual, antes] = kpis.receita as [number | null, number | null];
    if (atual == null || antes == null || !antes) return null;
    const d = (atual - antes) / Math.abs(antes);
    const Seta = d >= 0 ? ArrowUpRight : ArrowDownRight;
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-xs font-medium tabular-nums">
        <Seta className="h-3 w-3" />{d >= 0 ? "+" : ""}{Math.round(d * 100)}% vs período anterior
      </span>
    );
  })();
  const leadsPorSdr: Record<string, number> | null = dados ? Object.fromEntries(sdrs.map((x) => [String(x.id), n(x.leads)])) : null;
  const comComercial = (fn: (s: SecoesComercial | null) => ReactNode): ReactNode =>
    mostrarComercial
      ? <SalesIndicatorsTab staffId={staffId} staffRole={staffRole} periodoExterno={periodoCheio} closerExterno={pessoa} produtoExterno={produto === "all" ? null : produto} receitaVariacao={receitaVariacao}>{fn}</SalesIndicatorsTab>
      : fn(null);
  const comPreVendas = (fn: (p: SecoesPreVendas | null) => ReactNode): ReactNode =>
    mostrarPreVendas
      ? <PreSalesIndicatorsTab staffId={staffId} staffRole={staffRole} periodoExterno={periodoCheio} sdrExterno={pessoa} funilExterno={funilSel === "all" ? null : funilSel} leadsPorSdr={leadsPorSdr}>{fn}</PreSalesIndicatorsTab>
      : fn(null);

  const atencao = useMemo(() => {
    if (!dados) return [] as { texto: string; detalhe: string; nivel: "alto" | "medio" | "ok"; onClick: () => void }[];
    const itens: { texto: string; detalhe: string; nivel: "alto" | "medio" | "ok"; onClick: () => void }[] = [];
    if (noShowPct != null) itens.push({ texto: `No-show em ${Math.round(noShowPct * 100)}% das reuniões`, detalhe: `${n(A.no_show)} não realizadas de ${n(A.realizados) + n(A.no_show)}`, nivel: noShowPct > 0.3 ? "alto" : noShowPct > 0.15 ? "medio" : "ok", onClick: () => navegar("presales") });
    if (atend) itens.push({ texto: `${inteiro(ak.aguardando)} atendimentos aguardando resposta`, detalhe: `meta: zero na fila. ${inteiro(ak.sem_resposta)} sem nenhuma resposta`, nivel: n(ak.aguardando) > 20 ? "alto" : n(ak.aguardando) > 0 ? "medio" : "ok", onClick: () => navegar("atendimento") });
    if (metaProrata > 0 && !mostrarComercial) { const falta = Math.max(0, metaProrata - fin.recebido); itens.push({ texto: falta > 0 ? `Faltam ${moeda(falta)} de receita pra meta do período` : "Meta do período batida", detalhe: `${moeda(fin.recebido)} recebidos de ${moeda(metaProrata)} (${pct(fin.recebido, metaProrata)})`, nivel: falta > metaProrata * 0.5 ? "alto" : falta > 0 ? "medio" : "ok", onClick: () => navegar("sales") }); }
    itens.push({ texto: `${inteiro(dados.leads_sem_dono_total)} leads do período sem dono`, detalhe: "abertos e sem responsável", nivel: n(dados.leads_sem_dono_total) > 10 ? "alto" : n(dados.leads_sem_dono_total) > 0 ? "medio" : "ok", onClick: () => setLista({ titulo: "Leads sem dono", sub: `${inteiro(dados.leads_sem_dono_total)} no total, os 30 mais recentes`, itens: dados.leads_sem_dono || [] }) });
    itens.push({ texto: `${inteiro(dados.leads_parados_total)} leads parados há mais de 7 dias na etapa`, detalhe: "base viva: abertos, criados nos últimos 120 dias", nivel: n(dados.leads_parados_total) > 50 ? "alto" : n(dados.leads_parados_total) > 0 ? "medio" : "ok", onClick: () => setLista({ titulo: "Leads parados na etapa", sub: `${inteiro(dados.leads_parados_total)} no total, os 30 de maior valor`, itens: dados.leads_parados || [] }) });
    const caras = campanhas.filter((c) => c.cpl != null && cplMedio > 0 && (c.cpl as number) > cplMedio * 1.3);
    if (campanhas.some((c) => c.cpl != null)) itens.push({ texto: caras.length ? `${caras.length} campanha(s) com CPL acima da média` : "Nenhuma campanha com CPL fora da média", detalhe: caras.length ? caras.map((c) => `${c.nome}: ${moedaCheia(c.cpl)}`).join(", ") : `CPL médio ${moedaCheia(cplMedio)}`, nivel: caras.length ? "medio" : "ok", onClick: () => navegar("traffic") });
    return itens;
  }, [dados, atend, ak, A, noShowPct, metaProrata, campanhas, cplMedio, navegar, mostrarComercial, fin.recebido, setLista]);

  const blocosExport = useMemo(() => {
    const kv = (k: keyof typeof kpis) => ({ atual: kpis[k][0] ?? "", anterior: kpis[k][1] ?? "" });
    return [
      { chave: "kpis", rotulo: "KPIs", linhas: dados ? Object.entries({ "Faturamento": kv("receita"), "Vendas": kv("vendas"), "Leads": kv("leads"), "Investimento": kv("invest"), "ROAS pago": kv("roas"), "CPL pago": kv("cpl"), "Conversao": kv("conversao"), "Leads em reuniao agendada": kv("convAgendada"), "Leads em reuniao realizada": kv("convRealizada"), "Conversao de vendas": kv("convVendas"), "Ticket medio": kv("ticket"), "CAC": kv("cac"), "Custo por reuniao realizada": kv("custoRealizada"), "Leads de midia paga": kv("leadsPagos"), "Impressoes": kv("impressoes"), "Cliques": kv("cliques"), "CTR": kv("ctr"), "Custo por clique": kv("cpc"), "CPM": kv("cpm"), "Clique em lead": kv("cliqueLead"), "Custo por MQL": kv("custoMql"), "Custo por SQL": kv("custoSql"), "Custo por reuniao agendada": kv("custoAgendada") }).map(([k, v]) => ({ Indicador: k, Periodo: texto, Atual: v.atual, Anterior: v.anterior })) : [] },
      { chave: "receita", rotulo: "Faturamento, receita e meta", linhas: receitaSerie.map((r) => ({ Dia: r.dia, "Faturamento acumulado": r.receita ?? "", "Receita recebida acumulada": r.recebido ?? "", "Meta acumulada": r.meta ?? "" })) },
      { chave: "funil", rotulo: "Funil", linhas: etapasFunil.map((e, i) => ({ Etapa: e.label, Quantidade: e.v, "Conversao da etapa anterior": i > 0 && etapasFunil[i - 1].v > 0 ? Number(((e.v / etapasFunil[i - 1].v) * 100).toFixed(1)) : "" })) },
      { chave: "origens", rotulo: "Origem dos leads", linhas: origensLista.map((o) => ({ Origem: o.nome, Grupo: o.grupo || "", "Midia paga": o.pago ? "sim" : "nao", Leads: n(o.leads), "%": leadsTot ? Number(((n(o.leads) / leadsTot) * 100).toFixed(1)) : "", Vendas: n(o.vendas), Faturamento: n(o.receita) })) },
      { chave: "estados", rotulo: "Clientes por estado", linhas: estados.map((e) => ({ UF: e.uf, Clientes: n(e.clientes), "%": clientesComUf ? Number(((n(e.clientes) / clientesComUf) * 100).toFixed(1)) : "", "No CRM e em carteira": n(e.ambos), "So ganho no CRM": n(e.so_crm), "So em carteira": n(e.so_carteira), "Faturamento ganho": n(e.receita), "Leads no periodo": n(e.leads) })) },
      { chave: "calor", rotulo: "Mapa de calor", linhas: (atend?.mapa_calor || []).map((x: any) => ({ "Dia da semana": DOW[n(x.dow)], Hora: `${String(x.hora).padStart(2, "0")}h`, "Mensagens recebidas": n(x.n) })) },
      { chave: "atendimento", rotulo: "Atendimento", linhas: atend ? [{ Interacoes: interacoes, WhatsApp: n(A.msgs_wa), Instagram: n(A.msgs_ig), Telefone: n(A.ligacoes), "1a resposta util (media)": duracao(ak.inicio_util_medio_s), "1a resposta corrida (media)": duracao(ak.inicio_medio_s), "SLA ate 5 min util %": slaPct != null ? Number((slaPct * 100).toFixed(1)) : "", "SLA ate 5 min corrido %": slaCorridoPct != null ? Number((slaCorridoPct * 100).toFixed(1)) : "", "Fora do expediente": n(ak.fora_expediente), "Horario de trabalho": expedienteTexto(atend?.expediente), Pendentes: n(ak.aguardando), "Sem resposta": n(ak.sem_resposta) }] : [] },
      { chave: "campanhas", rotulo: "Trafego e campanhas", linhas: campanhas.map((c) => ({ Campanha: c.nome, Midia: c.gasto, Leads: c.leads, CPL: c.cpl ?? "", Vendas: c.vendas, Faturamento: c.receita, ROAS: c.roas != null ? Number(c.roas.toFixed(2)) : "" })) },
      { chave: "semanas", rotulo: "Leads por semana", linhas: leadsSemana.map((s: any) => ({ Semana: s.semana, Pagos: s.pagos, Organicos: s.organicos })) },
      { chave: "sdrs", rotulo: "Pre-vendas", linhas: sdrs.map((s) => ({ SDR: s.nome, Leads: n(s.leads), Agendados: n(s.agendados), Realizados: n(s.realizados), "No-show": n(s.no_show) })) },
      { chave: "closers", rotulo: "Vendas por consultor", linhas: closers.map((c) => ({ Closer: c.nome, Vendas: n(c.vendas), Faturamento: n(c.receita), "Reunioes realizadas": n(c.realizados), "Fechamento %": n(c.realizados) ? Number(((n(c.vendas) / n(c.realizados)) * 100).toFixed(1)) : "" })) },
      { chave: "pipeline", rotulo: "Pipeline em aberto", linhas: pipelineEtapas.map((e) => ({ Funil: e.funil, Etapa: e.etapa, Oportunidades: n(e.qtd), "Com valor": n(e.com_valor), Valor: n(e.valor) })) },
      { chave: "atencao", rotulo: "Pontos de atencao", linhas: atencao.map((a) => ({ Ponto: a.texto, Detalhe: a.detalhe, Nivel: a.nivel })) },
    ];
  }, [dados, kpis, texto, receitaSerie, etapasFunil, origensLista, leadsTot, estados, clientesComUf, atend, interacoes, A, ak, slaPct, slaCorridoPct, campanhas, leadsSemana, sdrs, closers, pipelineEtapas, atencao]);

  const campanhasOpcoes = [{ value: "all", label: "Todas as campanhas" }, ...campanhas.map((c) => ({ value: c.id, label: c.nome }))];
  const vazio = !dados || (!n(A.leads) && !n(A.vendas) && !n(A.receita));

  return (
    <div className="vg-cockpit" onClick={linhaGenerica}>
      <style>{VG_CSS}{COCKPIT_CSS}</style>
    <div ref={topoRef} className="vg-tab vg-conteudo p-4 md:p-6 max-w-[1560px] mx-auto xl:flex xl:gap-5">
      <MenuLateral grupos={grupos} ativo={area} onChange={mudarArea} />
      <SecoesVisiveisContext.Provider value={visiveis}>
      <div className="flex-1 min-w-0 space-y-4 mt-3 xl:mt-0">
      <div className="flex flex-wrap items-start gap-2">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2.5" style={{ color: TINTA }}><span className="vg-ponto" />Resultado comercial</h2>
          <p className="text-xs text-muted-foreground">Da aquisição à receita, em um só lugar. {texto.charAt(0).toUpperCase() + texto.slice(1)}{dados?.periodo ? `, comparado com os ${n(dados.periodo.dias)} dias anteriores` : ""}.</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">Clique em qualquer número, linha ou gráfico para abrir o detalhe. Esc volta um nível.</p>
          {usaPeriodo && <div className="flex flex-wrap gap-1.5 mt-2.5">
            {([["hoje", "Hoje"], ["semana", "Semana"], ["mes", "Mês"], ["trimestre", "Trimestre"]] as [PeriodoKey, string][]).map(([k, r]) => (
              <button type="button" key={k} className="vg-chip" data-ativo={periodo.key === k ? "1" : undefined} onClick={() => setPeriodo({ key: k })}>{r}</button>
            ))}
          </div>}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {usaDados && <div className="w-[180px]"><SearchableSelect value={funilSel} onChange={setFunilSel} options={[{ value: "all", label: "Todos os funis" }, ...funis.map((f) => ({ value: f.id, label: f.name }))]} /></div>}
          {usaDados && <div className="w-[180px]"><SearchableSelect value={origem} onChange={setOrigem} options={[{ value: "all", label: "Todas as origens" }, ...origens.map((o) => ({ value: o.id, label: o.name }))]} /></div>}
          {usaDados && <div className="w-[260px] max-w-full"><SearchableSelect value={campanha} onChange={setCampanha} options={campanhasOpcoes} /></div>}
          {usaDados && <div className="w-[170px]"><SearchableSelect value={produto} onChange={setProduto} options={[{ value: "all", label: "Todos os produtos" }, ...produtos.map((p) => ({ value: p.name, label: p.name }))]} /></div>}
          {usaDados && !lockedStaffId && escopo?.mostrando !== "proprio" && <div className="w-[180px]"><SearchableSelect value={equipe} onChange={setEquipe} options={[{ value: "all", label: escopo?.mostrando === "equipe" ? "Toda a minha equipe" : "Toda a equipe" }, ...staff.map((s) => ({ value: s.id, label: s.name }))]} /></div>}
          {usaPeriodo && <PeriodoFiltro value={periodo} onChange={setPeriodo} />}
          {usaDados && <Button variant="outline" size="sm" className="gap-1.5" onClick={carregar} disabled={carregando}><RefreshCw className={`h-3.5 w-3.5 ${carregando ? "animate-spin" : ""}`} /> Atualizar</Button>}
          {usaDados && <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setExportOpen(true)} disabled={!dados}><Download className="h-3.5 w-3.5" /> Exportar</Button>}
        </div>
      </div>

      {(() => {
        // Só monta os blocos da Visão geral quando há dado (eles leem `dados` direto).
        const ok = !!dados && !vazio;
        const v0 = ok ? (
          <>
          {/* 0. Meta do período: meta, % atingido, projeção (03/11/2026) */}
          {(() => {
            const receita = fin.recebido;
            const esperadoAteHoje = metaProrata > 0 ? (metaProrata * projecao.decorridos) / projecao.dias : 0;
            const corAtingido = metaProrata <= 0 ? CINZA : receita >= metaProrata ? VERDE : esperadoAteHoje > 0 && receita < esperadoAteHoje * 0.7 ? VERMELHO : TINTA;
            const corProj = metaProrata <= 0 ? CINZA : projecao.valor >= metaProrata ? VERDE : projecao.valor < metaProrata * 0.7 ? VERMELHO : TINTA;
            return (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                <KpiMeta label="Meta do período" valor={metaProrata > 0 ? moeda(metaProrata) : "sem meta"}
                  sub={metaProrata > 0 ? `meta do mês ${moeda(dados?.meta?.mes_total)}, proporcional a ${projecao.dias} dia${projecao.dias === 1 ? "" : "s"}` : "nenhuma meta de Vendas cadastrada pros meses do período"}
                  dica="Soma das metas de Vendas do time nos meses do período, proporcional aos dias" onClick={() => navegar("sales")} />
                <KpiMeta label="% da meta atingido" valor={metaProrata > 0 ? pct(receita, metaProrata) : "-"} cor={corAtingido}
                  sub={metaProrata > 0 ? `${moeda(receita)} de ${moeda(metaProrata)}${esperadoAteHoje > 0 && !projecao.fechado ? ` · esperado até hoje ${moeda(esperadoAteHoje)}` : ""}` : ""}
                  dica="Receita recebida no período sobre a meta. Verde = meta batida; vermelho = abaixo de 70% do esperado até hoje" onClick={() => navegar("sales")} />
                <KpiMeta label="Projeção do período" valor={projecao.decorridos > 0 ? moeda(projecao.valor) : "-"} cor={corProj}
                  sub={projecao.fechado ? "período encerrado: igual à receita" : projecao.decorridos > 0 ? `${moeda(projecao.porDia)} por dia · ${projecao.decorridos} de ${projecao.dias} dias` : "o período ainda não começou"}
                  dica="Ritmo médio por dia decorrido, esticado até o fim do período" onClick={() => navegar("sales")} />
                <KpiMeta label="% projetado da meta" valor={metaProrata > 0 && projecao.decorridos > 0 ? pct(projecao.valor, metaProrata) : "-"} cor={corProj}
                  sub={metaProrata > 0 && projecao.decorridos > 0 ? (projecao.valor >= metaProrata ? `bate a meta com folga de ${moeda(projecao.valor - metaProrata)}` : `faltariam ${moeda(metaProrata - projecao.valor)} nesse ritmo`) : ""}
                  dica="Projeção do período sobre a meta" onClick={() => navegar("sales")} />
              </div>
            );
          })()}
          </>
        ) : null;
        // Metas de quantidade, ticket e conversão ficam dentro do próprio indicador (30/12/2026), em vez
        // de um segundo cartão repetindo o número. São as mesmas metas do CRM Comercial que valem pra comissão.
        const metasKpi = (() => {
          const M = dados?.meta || {};
          const vendas = n(A.vendas), realizados = n(A.realizados), receita = n(A.receita);
          const qtdProrata = n(M.qtd_prorata), metaTicket = n(M.ticket), metaConv = n(M.conversao) / 100;
          const ticket = vendas > 0 ? receita / vendas : 0;
          const conv = realizados > 0 ? vendas / realizados : 0;
          const umDec = (x: number) => x.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
          const pctDec = (x: number) => `${(x * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
          const dec = projecao.dias > 0 ? projecao.decorridos / projecao.dias : 1;
          const cor = (bateu: boolean, ruim: boolean) => (bateu ? VERDE : ruim ? VERMELHO : CINZA);
          return {
            vendas: qtdProrata > 0 ? { texto: `Meta ${umDec(qtdProrata)} no período · ${pct(vendas, qtdProrata)}`, cor: cor(vendas >= qtdProrata, dec > 0 && vendas < qtdProrata * dec * 0.7) } : null,
            ticket: metaTicket > 0 ? { texto: vendas > 0 ? `Meta ${moeda(metaTicket)} · ${pct(ticket, metaTicket)}` : `Meta ${moeda(metaTicket)}`, cor: vendas > 0 ? cor(ticket >= metaTicket, ticket < metaTicket * 0.7) : CINZA } : null,
            conv: metaConv > 0 ? { texto: realizados > 0 ? `Meta ${pctDec(metaConv)} · ${pct(conv, metaConv)}` : `Meta ${pctDec(metaConv)}`, cor: realizados > 0 ? cor(conv >= metaConv, conv < metaConv * 0.7) : CINZA } : null,
          };
        })();
        const kReceita = ok ? (
          <>
            <KpiVar label="Faturamento" valor={kpis.receita[0]} anterior={kpis.receita[1]} formato={moeda} dica="Total vendido no período: vendas ganhas (crm_sales), fora de funis de evento" onClick={() => navegar("sales")} painel={<VendasLista vendas={fin.vendas} />} />
            <KpiVar label="Receita recebida" valor={fin.carregando ? null : fin.recebido} anterior={null} formato={moeda} dica="O que entrou de fato no período: parcelas pagas no Financeiro das empresas que fecharam, pela data do pagamento. A meta conta sobre este número" painel={<PagamentosLista pagamentos={fin.pagamentos} vendas={fin.vendas} />} />
          </>
        ) : null;
        const kVendas = ok ? (
          <>
            <KpiVar label="Vendas" meta={metasKpi.vendas} valor={kpis.vendas[0]} anterior={kpis.vendas[1]} formato={inteiro} dica="Quantidade de vendas no período. Cada venda abre com as parcelas" painel={<VendasLista vendas={fin.vendas} />} />
            <KpiVar label="Ticket médio" meta={metasKpi.ticket} valor={kpis.ticket[0]} anterior={kpis.ticket[1]} formato={moeda} dica="Faturamento sobre quantidade de vendas" onClick={() => navegar("sales")} />
            <KpiVar label="Conversão de vendas" meta={metasKpi.conv} valor={kpis.convVendas[0]} anterior={kpis.convVendas[1]} formato={(v) => `${(v * 100).toFixed(1)}%`} dica={`Vendas (${inteiro(A.vendas)}) sobre reuniões realizadas (${inteiro(A.realizados)}): taxa de fechamento`} onClick={() => navegar("sales")} />
            <KpiVar label="Conversão de leads" valor={kpis.conversao[0]} anterior={kpis.conversao[1]} formato={(v) => `${(v * 100).toFixed(1)}%`} dica="Vendas sobre leads gerados no período" onClick={() => navegar("negocios")} />
            <KpiVar label="Leads gerados" valor={kpis.leads[0]} anterior={kpis.leads[1]} formato={inteiro} dica="Leads criados no período, fora das etapas que não contam (Pessoal, Fora do ICP)" onClick={() => navegar("negocios")} />
            <KpiVar label="MQL" valor={kpis.mql[0]} anterior={kpis.mql[1]} formato={inteiro} dica={`Leads do período que mostraram interesse ou foram qualificados: responderam no WhatsApp/Instagram, avançaram da etapa de entrada ou têm reunião (${kpis.leads[0] ? Math.round((kpis.mql[0] / kpis.leads[0]) * 100) : 0}% dos leads)`} onClick={() => navegar("negocios")} />
            <KpiVar label="SQL" valor={kpis.sql[0]} anterior={kpis.sql[1]} formato={inteiro} dica={`Leads do período aceitos pela venda: com reunião agendada ou realizada (${kpis.mql[0] ? Math.round((kpis.sql[0] / kpis.mql[0]) * 100) : 0}% dos MQL)`} onClick={() => navegar("presales")} />
            <KpiVar label="Leads em reunião agendada" valor={kpis.convAgendada[0]} anterior={kpis.convAgendada[1]} formato={(v) => `${(v * 100).toFixed(1)}%`} dica={`Reuniões agendadas (${inteiro(A.agendados)}) sobre leads gerados (${inteiro(A.leads)}) no período`} onClick={() => navegar("presales")} />
            <KpiVar label="Leads em reunião realizada" valor={kpis.convRealizada[0]} anterior={kpis.convRealizada[1]} formato={(v) => `${(v * 100).toFixed(1)}%`} dica={`Reuniões realizadas (${inteiro(A.realizados)}) sobre leads gerados (${inteiro(A.leads)}) no período`} onClick={() => navegar("presales")} />
          </>
        ) : null;
        const kMidia = ok ? (
          <>
            <KpiVar label="Investimento em mídia" valor={kpis.invest[0]} anterior={kpis.invest[1]} formato={moeda} dica={`Tráfego Meta ${moeda(invA.meta)} + discador ${moeda(invA.discador)} + outros custos ${moeda(invA.outros)}${staffFiltrado ? " (rateado por leads do closer)" : ""}`} onClick={() => navegar("sales")} inverso />
            <KpiVar label="ROAS pago" valor={kpis.roas[0]} anterior={kpis.roas[1]} formato={(v) => `${v.toFixed(2)}x`} dica={`Faturamento de leads de mídia paga (${moeda(A.receita_pagos)}) sobre o investimento`} onClick={() => navegar("traffic")} />
            <KpiVar label="CAC" valor={kpis.cac[0]} anterior={kpis.cac[1]} formato={moeda} dica="Investimento total sobre vendas" onClick={() => navegar("sales")} inverso />
            <KpiVar label="CPL pago" valor={kpis.cpl[0]} anterior={kpis.cpl[1]} formato={moedaCheia} dica={`Investimento sobre leads de mídia paga (${inteiro(A.leads_pagos)})`} onClick={() => navegar("traffic")} inverso />
            <KpiVar label="Leads de mídia paga" valor={kpis.leadsPagos[0]} anterior={kpis.leadsPagos[1]} formato={inteiro} dica="Leads do período que vieram de anúncio (campanha, anúncio ou clique identificado)" onClick={() => navegar("traffic")} />
            <KpiVar label="Custo por MQL" valor={kpis.custoMql[0]} anterior={kpis.custoMql[1]} formato={moedaCheia} dica={`Investimento sobre MQL (${inteiro(A.mql)})`} onClick={() => navegar("presales")} inverso />
            <KpiVar label="Custo por SQL" valor={kpis.custoSql[0]} anterior={kpis.custoSql[1]} formato={moedaCheia} dica={`Investimento sobre SQL (${inteiro(A.sql)})`} onClick={() => navegar("presales")} inverso />
            <KpiVar label="Custo / reunião agendada" valor={kpis.custoAgendada[0]} anterior={kpis.custoAgendada[1]} formato={moedaCheia} dica={`Investimento sobre reuniões agendadas (${inteiro(A.agendados)})`} onClick={() => navegar("presales")} inverso />
            <KpiVar label="Custo / reunião realizada" valor={kpis.custoRealizada[0]} anterior={kpis.custoRealizada[1]} formato={moeda} dica={`Investimento sobre reuniões realizadas (${inteiro(A.realizados)})`} onClick={() => navegar("sales")} inverso />
            <KpiVar label="Impressões" valor={kpis.impressoes[0]} anterior={kpis.impressoes[1]} formato={inteiro} dica={`Vezes que os anúncios do Meta apareceram no período${campanha !== "all" ? " (campanha filtrada)" : ""}. Não é rateado por closer.`} onClick={() => navegar("traffic")} />
            <KpiVar label="Cliques" valor={kpis.cliques[0]} anterior={kpis.cliques[1]} formato={inteiro} dica={`Cliques nos anúncios do Meta no período${campanha !== "all" ? " (campanha filtrada)" : ""}. Não é rateado por closer.`} onClick={() => navegar("traffic")} />
            <KpiVar label="CTR" valor={kpis.ctr[0]} anterior={kpis.ctr[1]} formato={(v) => `${(v * 100).toFixed(2)}%`} dica={`Cliques (${inteiro(mA.cliques)}) sobre impressões (${inteiro(mA.impressoes)})`} onClick={() => navegar("traffic")} />
            <KpiVar label="Custo por clique" valor={kpis.cpc[0]} anterior={kpis.cpc[1]} formato={moedaCheia} dica={`Gasto no Meta (${moeda(mA.gasto)}) sobre cliques (${inteiro(mA.cliques)})`} onClick={() => navegar("traffic")} inverso />
            <KpiVar label="CPM" valor={kpis.cpm[0]} anterior={kpis.cpm[1]} formato={moedaCheia} dica={`Custo por mil impressões: gasto no Meta (${moeda(mA.gasto)}) sobre impressões (${inteiro(mA.impressoes)})`} onClick={() => navegar("traffic")} inverso />
            <KpiVar label="Clique em lead" valor={kpis.cliqueLead[0]} anterior={kpis.cliqueLead[1]} formato={(v) => `${(v * 100).toFixed(2)}%`} dica={`Leads de mídia paga (${inteiro(A.leads_pagos)}) sobre cliques (${inteiro(mA.cliques)}): quanto do clique vira lead`} onClick={() => navegar("traffic")} />
          </>
        ) : null;
        const vReceita = ok ? (
          <>
              <Bloco titulo="Faturamento, receita e meta" sub="Faturamento e receita recebida acumulados no período contra a meta (pró-rata)" dica="Meta = soma das metas de Vendas do time nos meses do período, proporcional aos dias"
                acao={metaProrata > 0 ? <span className="text-xs font-semibold tabular-nums" style={{ color: fin.recebido >= metaProrata ? VERDE : TINTA }}>{pct(fin.recebido, metaProrata)} da meta em receita</span> : <span className="text-xs text-muted-foreground" title="Nenhuma meta de Vendas cadastrada pros meses do período">sem meta</span>}>
                {receitaSerie.length === 0 ? <SemDados motivo="Sem vendas no período" /> : (
                  <div style={{ height: 240 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart onClick={abrirDia} style={{ cursor: "pointer" }} data={receitaSerie} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.25} />
                        <XAxis dataKey="dia" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                        <YAxis tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} width={64} tickFormatter={(v) => moeda(v)} />
                        <RTooltip contentStyle={tip} formatter={(v: any) => moeda(v)} />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Line type="monotone" dataKey="receita" name="Faturamento" stroke={NAVY} strokeWidth={2.5} dot={false} connectNulls={false} />
                        <Line type="monotone" dataKey="recebido" name="Receita recebida" stroke={VERDE} strokeWidth={2.5} dot={false} connectNulls={false} />
                        {metaProrata > 0 && <Line type="monotone" dataKey="meta" name="Meta" stroke={CINZA} strokeWidth={1.5} strokeDasharray="6 4" dot={false} />}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </Bloco>
          </>
        ) : null;
        const vFunil = ok ? (
          <>
              <Bloco titulo="Funil comercial" sub="Conversão etapa a etapa" dica="Contatado = teve atividade, ligação ou mensagem enviada. Qualificado = passou da 1ª etapa ou tem reunião"
                acao={<span className="text-xs font-semibold tabular-nums" style={{ color: TINTA }}>{pct(n(funil.vendas), n(funil.leads))} total</span>}>
                <div className="space-y-1.5">
                  {etapasFunil.map((e, i) => {
                    const base = etapasFunil[0].v || 1;
                    const prev = i > 0 ? etapasFunil[i - 1].v : 0;
                    return (
                      <button type="button" key={e.k} className="w-full text-left group" onClick={() => detalhe.abrir({ titulo: e.label, sub: "Funil comercial", conteudo: <PainelIndicador valor={inteiro(e.v)}
                        linhas={[...(i > 0 ? [[`Conversão sobre ${etapasFunil[i - 1].label}`, pct(e.v, prev)] as [string, ReactNode]] : []), ["Sobre o total de leads", pct(e.v, base)]]}
                        explicacao="Contatado = teve atividade, ligação ou mensagem enviada. Qualificado = passou da 1ª etapa ou tem reunião. Cada etapa é contada sobre os leads do período."
                        acao={{ rotulo: "Ver os blocos dessa etapa", onClick: () => navegar(e.k === "vendas" ? "sales" : e.k === "agendados" || e.k === "realizados" ? "presales" : "negocios") }} /> })} title={`${e.label}: ${inteiro(e.v)}${i > 0 ? `, ${pct(e.v, prev)} da etapa anterior` : ""}`}>
                        <div className="flex items-center justify-between text-xs mb-0.5">
                          <span>{e.label}</span>
                          <span className="tabular-nums"><span className="font-semibold" style={{ color: TINTA }}>{inteiro(e.v)}</span>{i > 0 && <span className="text-muted-foreground ml-1.5">{pct(e.v, prev)}</span>}</span>
                        </div>
                        <div className="h-4 rounded-sm bg-muted overflow-hidden"><div className="h-full rounded-sm group-hover:opacity-80" style={{ width: `${Math.max(2, (e.v / base) * 100)}%`, background: AZ[Math.min(3, Math.floor(i / 2))] }} /></div>
                      </button>
                    );
                  })}
                </div>
              </Bloco>
          </>
        ) : null;
        const vOrigemMapa = ok ? (
          <>
          {/* 4. Origem + 5. Estados */}
          <div className="grid gap-3 lg:grid-cols-2">
            <Bloco titulo="Origem dos leads" sub={leadsTot ? `${pct(pagos, leadsTot)} dos leads vêm de mídia paga` : undefined} dica="Mídia paga = lead com campanha/lead da Meta, fbclid, utm_source, ou origem com tráfego no nome">
              {origensLista.length === 0 ? <SemDados motivo="Nenhum lead no período" /> : (
                <div className="grid grid-cols-5 gap-3 items-center">
                  <div className="col-span-2" style={{ height: 200 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie onClick={abrirOrigem} style={{ cursor: "pointer" }} data={origensLista.slice(0, 8)} dataKey="leads" nameKey="nome" innerRadius={48} outerRadius={80} paddingAngle={2} stroke="hsl(var(--background))" strokeWidth={2}>
                          {origensLista.slice(0, 8).map((_: any, i: number) => <Cell key={i} fill={i < 4 ? AZ[i] : CINZA} fillOpacity={i < 4 ? 1 : 1 - (i - 4) * 0.18} />)}
                        </Pie>
                        <RTooltip contentStyle={tip} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="col-span-3 overflow-auto max-h-[220px]">
                    <table className="w-full text-xs">
                      <thead className="text-muted-foreground"><tr className="border-b"><th className="text-left font-medium py-1">Origem</th><th className="text-right font-medium">Leads</th><th className="text-right font-medium">%</th><th className="text-right font-medium">Vendas</th></tr></thead>
                      <tbody>
                        {origensLista.map((o: any, i: number) => (
                          <tr data-vg-clk="" key={o.id || o.nome} className="border-b last:border-0 cursor-pointer hover:bg-muted/40" onClick={() => setOrigem(o.id || "all")} title="Filtrar por esta origem">
                            <td className="py-1"><span className="inline-block h-2 w-2 rounded-sm mr-1.5" style={{ background: i < 4 ? AZ[i] : CINZA }} />{o.nome}{o.pago && <span className="ml-1 text-[9px] uppercase text-muted-foreground">pago</span>}</td>
                            <td className="text-right tabular-nums">{inteiro(o.leads)}</td>
                            <td className="text-right tabular-nums text-muted-foreground">{pct(n(o.leads), leadsTot)}</td>
                            <td className="text-right tabular-nums">{inteiro(o.vendas)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </Bloco>
            <MapaClientes estados={estados} filtros={filtrosUf} periodoTexto={texto} />
          </div>
          </>
        ) : null;
        const vCalorAtend = ok ? (
          <>
          {/* Canais e meta de SLA. O mapa de calor, a espera e o tempo de resposta estão no painel completo logo abaixo. */}
          <div className="grid gap-3">
            <Bloco titulo="Interações por canal e meta de SLA" sub={`${inteiro(interacoes)} interações recebidas no período: mensagens de WhatsApp e Instagram mais ligações`} dica="Interações = mensagens recebidas (WhatsApp, Instagram) + ligações. A meta de SLA olha as conversas iniciadas no período, em tempo útil">
              {!atend ? <SemDados motivo="Painel de atendimento indisponível" /> : (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    {[{ l: "WhatsApp", v: n(A.msgs_wa) }, { l: "Instagram", v: n(A.msgs_ig) }, { l: "Telefone (discador)", v: n(A.ligacoes) }].map((c, i) => (
                      <div key={c.l} className="flex items-center gap-2 text-xs" title={`${c.l}: ${inteiro(c.v)} (${pct(c.v, interacoes)})`}>
                        <span className="w-[120px] shrink-0">{c.l}</span>
                        <div className="flex-1 h-2.5 rounded-full bg-muted overflow-hidden"><div className="h-full rounded-full" style={{ width: `${interacoes ? Math.max(1, (c.v / interacoes) * 100) : 0}%`, background: AZ[i] }} /></div>
                        <span className="w-[60px] text-right tabular-nums">{inteiro(c.v)}</span>
                      </div>
                    ))}
                    <p className="text-[10px] text-muted-foreground">E-mail: sem dados, o CRM não registra e-mails recebidos.</p>
                  </div>
                  <div title={`Meta de SLA: ${Math.round(SLA_META * 100)}% das conversas respondidas em até 5 minutos de tempo útil. Horário de trabalho: ${expedienteTexto(atend?.expediente)}`}>
                    <div className="flex items-center justify-between text-xs mb-1"><span>Meta de SLA (5 min, tempo útil)</span><span className="tabular-nums">{slaPct == null ? "-" : `${Math.round(slaPct * 100)}%`} de {Math.round(SLA_META * 100)}%{slaCorridoPct != null && <span className="text-muted-foreground"> · corrido {Math.round(slaCorridoPct * 100)}%</span>}</span></div>
                    <div className="h-2.5 rounded-full bg-muted overflow-hidden relative">
                      <div className="h-full rounded-full" style={{ width: `${Math.min(100, (slaPct || 0) * 100)}%`, background: slaPct != null && slaPct >= SLA_META ? VERDE : NAVY }} />
                      <div className="absolute top-0 h-full w-[2px]" style={{ left: `${SLA_META * 100}%`, background: CINZA }} />
                    </div>
                  </div>
                </div>
              )}
            </Bloco>
          </div>
          </>
        ) : null;
        const vTrafego = ok ? (
          <>
          {/* 8. Tráfego e campanhas */}
          <Bloco titulo="Tráfego e campanhas" sub={invest?.meta_last_sync ? `Meta sincronizado em ${new Date(invest.meta_last_sync).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : undefined} dica="Mídia = gasto das campanhas Meta no período. Leads e receita = leads criados com o id da campanha e as vendas deles"
            acao={<button type="button" className="text-xs text-primary hover:underline" onClick={() => navegar("traffic")}>ver Tráfego Pago</button>}>
            <div className="grid gap-3 lg:grid-cols-5">
              <div className="lg:col-span-3 overflow-auto max-h-[260px]">
                {campanhas.length === 0 ? <SemDados motivo="Nenhuma campanha com gasto ou lead no período" /> : (
                  <table className="w-full text-xs">
                    <thead className="text-muted-foreground sticky top-0 bg-card"><tr className="border-b"><th className="text-left font-medium py-1">Campanha</th><th className="text-right font-medium">Mídia</th><th className="text-right font-medium">Leads</th><th className="text-right font-medium">CPL</th><th className="text-right font-medium">Faturamento</th><th className="text-right font-medium">ROAS</th></tr></thead>
                    <tbody>
                      {campanhas.map((c) => (
                        <tr data-vg-clk="" key={c.id} className="border-b last:border-0 cursor-pointer hover:bg-muted/40" onClick={() => setCampanha(c.id)} title="Filtrar por esta campanha">
                          <td className="py-1 max-w-[260px] truncate">{c.nome}</td>
                          <td className="text-right tabular-nums">{c.gasto ? moedaCheia(c.gasto) : "-"}</td>
                          <td className="text-right tabular-nums">{inteiro(c.leads)}</td>
                          <td className="text-right tabular-nums" style={{ color: c.cpl != null && cplMedio > 0 && c.cpl > cplMedio * 1.3 ? VERMELHO : undefined }} title={c.cpl == null ? "sem leads ou sem gasto" : ""}>{c.cpl != null ? moedaCheia(c.cpl) : "-"}</td>
                          <td className="text-right tabular-nums">{c.receita ? moeda(c.receita) : "-"}</td>
                          <td className="text-right tabular-nums" title={c.roas == null ? "sem gasto" : ""}>{c.roas != null ? `${c.roas.toFixed(2)}x` : "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
              <div className="lg:col-span-2">
                <p className="text-xs text-muted-foreground mb-1">Leads por semana: pagos x orgânicos</p>
                {leadsSemana.length === 0 ? <SemDados motivo="Nenhum lead no período" /> : (
                  <div style={{ height: 220 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart onClick={abrirSemana} style={{ cursor: "pointer" }} data={leadsSemana} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.25} />
                        <XAxis dataKey="semana" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} />
                        <YAxis tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} />
                        <RTooltip contentStyle={tip} />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Bar dataKey="pagos" name="Pagos" stackId="a" fill={NAVY} />
                        <Bar dataKey="organicos" name="Orgânicos" stackId="a" fill={AZ[2]} radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>
          </Bloco>
          </>
        ) : null;
        const vPreVendas = ok ? (
          <>
            <Bloco titulo="Pré-vendas: desempenho" sub={`${inteiro(A.agendados)} agendamentos, comparecimento ${comparecimento == null ? "sem dados" : `${Math.round(comparecimento * 100)}%`}`} dica="Agendados, realizados e no-show creditados a quem agendou (crm_meeting_events). Leads = leads do período cujo dono ou SDR é a pessoa">
              {sdrs.length === 0 ? <SemDados motivo="Nenhum agendamento creditado no período" /> : (
                <div className="space-y-3">
                  <table className="w-full text-xs">
                    <thead className="text-muted-foreground"><tr className="border-b"><th className="text-left font-medium py-1">SDR</th><th className="text-right font-medium">Leads</th><th className="text-right font-medium">Agendados</th><th className="text-right font-medium">Realizados</th><th className="text-right font-medium">No-show</th></tr></thead>
                    <tbody>
                      {sdrs.map((s) => (
                        <tr key={s.id} className="border-b last:border-0"><td className="py-1">{s.nome}</td><td className="text-right tabular-nums">{inteiro(s.leads)}</td><td className="text-right tabular-nums font-semibold" style={{ color: TINTA }}>{inteiro(s.agendados)}</td><td className="text-right tabular-nums">{inteiro(s.realizados)}</td><td className="text-right tabular-nums" style={{ color: n(s.no_show) ? VERMELHO : undefined }}>{inteiro(s.no_show)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                  <div title={`${inteiro(A.no_show)} no-show em ${inteiro(n(A.realizados) + n(A.no_show))} reuniões com desfecho`}>
                    <div className="flex items-center justify-between text-xs mb-1"><span>No-show</span><span className="tabular-nums">{noShowPct == null ? "sem dados" : `${Math.round(noShowPct * 100)}%`}</span></div>
                    <div className="h-2.5 rounded-full bg-muted overflow-hidden"><div className="h-full rounded-full" style={{ width: `${(noShowPct || 0) * 100}%`, background: noShowPct != null && noShowPct > 0.3 ? VERMELHO : AZ[1] }} /></div>
                  </div>
                </div>
              )}
            </Bloco>
          </>
        ) : null;
        const vConsultor = ok ? (
          <>
            <Bloco titulo="Vendas por consultor" sub={`Fechamento sobre reuniões: ${fechamento == null ? "sem dados" : `${Math.round(fechamento * 100)}%`}`} dica="Vendas e receita por closer (crm_sales). Fechamento = vendas sobre reuniões realizadas">
              {closers.length === 0 ? <SemDados motivo="Nenhuma venda ou reunião realizada no período" /> : (
                <div style={{ height: Math.max(160, 30 + closers.length * 36) }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart onClick={abrirCloser} style={{ cursor: "pointer" }} data={closers.map((c) => ({ ...c, receita: n(c.receita), vendas: n(c.vendas) }))} layout="vertical" margin={{ top: 4, right: 60, left: 8, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} opacity={0.25} />
                      <XAxis type="number" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} tickFormatter={(v) => moeda(v)} />
                      <YAxis type="category" dataKey="nome" width={110} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} />
                      <RTooltip contentStyle={tip} formatter={(v: any, name: any, p: any) => [name === "Faturamento" ? `${moeda(v)} (${inteiro(p.payload.vendas)} vendas, ${inteiro(p.payload.realizados)} reuniões)` : v, name]} />
                      <Bar dataKey="receita" name="Faturamento" fill={NAVY} radius={[0, 4, 4, 0]} barSize={16} label={{ position: "right", fontSize: 11, fill: "hsl(var(--foreground))", formatter: (v: any) => moeda(v) }} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Bloco>
          </>
        ) : null;
        const vPipeline = ok ? (
          <>
            <Bloco titulo="Pipeline em aberto" sub={dados.pipeline_total ? `${inteiro(dados.pipeline_total.qtd)} oportunidades, ${moeda(dados.pipeline_total.valor)} (${inteiro(dados.pipeline_total.com_valor)} com valor)` : undefined} dica="Leads abertos em funis ativos, criados nos últimos 120 dias, agrupados por etapa. Os 12 maiores em valor"
              acao={<button type="button" className="text-xs text-primary hover:underline" onClick={() => navegar("negocios")}>ver Negócios</button>}>
              {pipelineEtapas.length === 0 ? <SemDados motivo="Nenhuma oportunidade em aberto com esses filtros" /> : (
                <div style={{ height: Math.max(180, 20 + pipelineEtapas.length * 26) }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart onClick={abrirEtapa} style={{ cursor: "pointer" }} data={pipelineEtapas.map((e) => ({ ...e, valor: n(e.valor), qtd: n(e.qtd), nome: `${e.etapa} (${e.funil})` }))} layout="vertical" margin={{ top: 4, right: 60, left: 8, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} opacity={0.25} />
                      <XAxis type="number" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} tickFormatter={(v) => moeda(v)} />
                      <YAxis type="category" dataKey="nome" width={150} tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} />
                      <RTooltip contentStyle={tip} formatter={(v: any, _n: any, p: any) => [`${moeda(v)}, ${inteiro(p.payload.qtd)} oportunidades`, "Valor"]} />
                      <Bar dataKey="valor" name="Valor" fill={AZ[1]} radius={[0, 4, 4, 0]} barSize={12} label={{ position: "right", fontSize: 10, fill: "hsl(var(--foreground))", formatter: (v: any) => moeda(v) }} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Bloco>
          </>
        ) : null;
        const vCanal = ok ? (
          <>
            <Bloco titulo="Faturamento por canal" sub="Faturamento ganho por origem do lead" dica="Vendas do período agrupadas pela origem do lead">
              {receitaCanal.length === 0 ? <SemDados motivo="Nenhuma venda no período" /> : (
                <div style={{ height: Math.max(160, 20 + receitaCanal.length * 32) }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart onClick={abrirCanal} style={{ cursor: "pointer" }} data={receitaCanal.map((o) => ({ id: o.id, nome: o.nome, receita: n(o.receita), vendas: n(o.vendas) }))} layout="vertical" margin={{ top: 4, right: 60, left: 8, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} opacity={0.25} />
                      <XAxis type="number" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} tickFormatter={(v) => moeda(v)} />
                      <YAxis type="category" dataKey="nome" width={130} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} />
                      <RTooltip contentStyle={tip} formatter={(v: any, _n: any, p: any) => [`${moeda(v)}, ${inteiro(p.payload.vendas)} vendas`, "Faturamento"]} />
                      <Bar dataKey="receita" name="Faturamento" fill={NAVY} radius={[0, 4, 4, 0]} barSize={14} label={{ position: "right", fontSize: 11, fill: "hsl(var(--foreground))", formatter: (v: any) => moeda(v) }} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Bloco>
          </>
        ) : null;
        const vAtencao = ok ? (
          <>
          {/* 13. Pontos de atenção */}
          <Bloco titulo="Pontos de atenção" sub="Calculado a partir dos números acima. Clique pra ir onde resolve" dica="Cada linha aponta pra aba ou lista onde o problema se resolve">
            <div className="divide-y">
              {atencao.map((a, i) => (
                <button key={i} type="button" onClick={a.onClick} className="w-full flex items-center gap-3 py-2 text-left hover:bg-muted/40 -mx-1 px-1 rounded">
                  <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: a.nivel === "alto" ? VERMELHO : a.nivel === "medio" ? "#d97706" : VERDE }} />
                  <span className="min-w-0 flex-1">
                    <span className="text-sm block truncate">{a.nivel !== "ok" && <AlertTriangle className="inline h-3.5 w-3.5 mr-1 -mt-0.5" style={{ color: a.nivel === "alto" ? VERMELHO : "#d97706" }} />}{a.texto}</span>
                    <span className="text-xs text-muted-foreground block truncate">{a.detalhe}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                </button>
              ))}
              {atencao.length === 0 && <p className="text-sm text-muted-foreground py-4 text-center">Nada pra sinalizar.</p>}
            </div>
          </Bloco>
          </>
        ) : null;
        const vRodape = ok ? (
          <>
          <RodapeEscopo escopo={escopo} />
          </>
        ) : null;
        const espera = (c?: { carregando: boolean } | null) => (c?.carregando ? <Skeleton className="h-32 rounded-lg" /> : null);
        const grade = "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2";
        // Regra da tela (Fabrício, 30/12/2026): um número aparece num lugar só. S = blocos de vendas,
        // P = blocos de pré-vendas (null quando o papel do usuário não enxerga aquele lado). Quando um
        // lado não existe, entra o bloco equivalente da própria Visão geral no lugar, nunca os dois.
        return comComercial((S) => comPreVendas((P) => (
          <>
            {!usaDados ? null : carregando && !dados ? (
              <div className="py-16 text-center text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin inline mr-2" />Carregando a visão geral...</div>
            ) : vazio ? (
              <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">Nenhum lead, venda ou receita no período com os filtros do topo.</CardContent></Card>
            ) : null}

            {(ok || S) && (
              <SecaoVG id="meta" titulo="Meta e resultado" sub="A meta do mês, o ritmo para bater e os números de venda do período." acoes={S?.estrategia ?? P?.estrategia}>
                {espera(S)}
                {S ? S.heroMeta : v0}
                {S && filtroSoVG && (
                  <p className="text-xs text-muted-foreground">O painel acima é a meta do time e não segue os filtros de funil, origem e campanha. A receita com esses filtros está no primeiro indicador abaixo.</p>
                )}
                {ok && <div className={grade}>{(!S || filtroSoVG) && kReceita}{kVendas}</div>}
              </SecaoVG>
            )}

            {(ok || S) && (
              <SecaoVG id="receita" titulo="Faturamento, receita e funil" sub="Evolução do faturamento e da receita recebida contra a meta, o funil etapa a etapa e de onde a venda veio.">
                {ok ? (
                  <div className="grid gap-3 lg:grid-cols-5">
                    <div className="lg:col-span-3 space-y-4">{S ? <>{espera(S)}{S.evolucao}</> : vReceita}</div>
                    <div className="lg:col-span-2">{vFunil}</div>
                  </div>
                ) : <>{espera(S)}{S?.evolucao}</>}
                <div className="grid gap-3 lg:grid-cols-2">{S?.receitaProduto}{vCanal}</div>
                {S?.termVision}
                {S?.quandoVende}
              </SecaoVG>
            )}

            {(ok || S) && (
              <SecaoVG id="vendas" titulo="Closers e vendas" sub="Desempenho de cada closer e cada venda do período." acoes={S ? <>{S.filtros}{S.importar}</> : undefined}>
                {espera(S)}
                {S ? S.tabelaClosers : vConsultor}
                {S?.acumulado}
                {S?.flags}
                {S?.vendasPeriodo}
              </SecaoVG>
            )}

            {(ok || P) && (
              <SecaoVG id="prevendas" titulo="Pré-vendas" sub="Agendamentos, reuniões, abordagem e desempenho dos SDRs." acoes={P ? <>{P.filtros}{P.importar}</> : undefined}>
                {espera(P)}
                {P?.resumoPre}
                {P?.detalhamento}
                {P?.metasProjecao}
                {P?.abordagem}
                {!ok && P?.funil3d}
                {P ? P.tabelaSdrs : vPreVendas}
                {P?.graficos}
                {P?.agendadasRealizadas}
                {!S && P?.vendasGeradas}
                {!S && P?.tabelaVendas}
              </SecaoVG>
            )}

            {(ok || S) && (
              <SecaoVG id="pipeline" titulo="Pipeline e forecast" sub="O que está em aberto e o que deve fechar.">
                {espera(S)}
                {S?.pipelineFuturo}
                {vPipeline}
                {S?.forecast}
              </SecaoVG>
            )}

            {(ok || S) && (
              <SecaoVG id="aquisicao" titulo="Aquisição, mídia e custo" sub="Quanto foi investido, o custo de cada etapa e de onde vêm os leads.">
                {ok && <div className={grade}>{kMidia}</div>}
                {espera(S)}
                {S?.custos}
                {vOrigemMapa}
                {S?.entradasFunil}
                {vTrafego}
                {S?.discador}
              </SecaoVG>
            )}

            <SecoesSubmenus periodo={periodo} staffId={staffId} lockedStaffId={lockedStaffId} gestao={gestao} />
            <SecaoAtendimento periodo={periodo} lockedStaffId={lockedStaffId} resumo={vCalorAtend} />

            {remuneracao && (
              <SecaoVG id="remuneracao" titulo={remuneracao} sub="Fixo, comissão e bônus do mês, pela regra de remuneração de cada um.">
                <CRMCommissionCard staffId={staffId} staffRole={staffRole ?? null} isMaster={!!isMaster} />
              </SecaoVG>
            )}
            {area === "visao" && vAtencao}
            {usaDados && vRodape}
            <ExportarJunto open={exportOpen} onOpenChange={setExportOpen} base={blocosExport} extra={S && !S.carregando ? S.blocosExport : null} nomeArquivo={`visao-geral-${periodo.key}`} />
          </>
        )));
      })()}
      </div>
      </SecoesVisiveisContext.Provider>
    </div>
    </div>
  );
}

/** Visão geral dentro do cockpit: o provedor guarda a pilha de painéis de detalhe (Esc volta um nível). */
export function VisaoGeralTab(props: Props) {
  return <DetalheProvider raiz="Visão geral"><VisaoGeralConteudo {...props} /></DetalheProvider>;
}
