// Peças comuns dos dashboards de Atendimento, Atividades e Negócios (benchmark Datacrazy,
// 30/09/2026): filtro de período (presets + intervalo livre), cards de KPI, moldura de
// gráfico, diálogo de exportação pra Excel e lista de staff pros filtros.
import { useEffect, useState, type ReactElement, type ReactNode, createContext, useContext } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SearchableSelect } from "@/components/crm/traffic/SearchableSelect";
import { CalendarIcon, ChevronDown, Download } from "lucide-react";
import { ResponsiveContainer } from "recharts";
import { endOfMonth, endOfQuarter, endOfWeek, format, startOfQuarter, startOfWeek } from "date-fns";
import { ptBR } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { exportarXlsx } from "@/lib/exportXlsx";
import { toast } from "sonner";
import { PainelIndicador, useDetalhe, clicavel } from "./cockpit";

// ---------------------------------------------------------------- visual da Visão geral
// (03/11/2026, Fabrício: "Comercial e Pré vendas no mesmo estilo da Visão geral, cores, design").
// Navy como cor única de destaque (variável CSS: no tema escuro clareia), tons de azul
// acinzentado pras séries, verde/vermelho só em variação e alerta. Mesmas regras do VisaoGeralTab.
export const VG_NAVY = "var(--vg-navy)";
export const VG_AZ = ["var(--vg-navy)", "var(--vg-az2)", "var(--vg-az3)", "var(--vg-az4)"];
/** mesmos tons em hex, pra SVG com gradiente (stop-color não aceita var()) */
export const VG_AZ_HEX = ["#0D2B5E", "#3B5B8C", "#7C93B8", "#B9C6DA"];
// texto (títulos e números): no tema claro é o próprio navy; no cockpit escuro vira quase branco
export const VG_TINTA = "var(--vg-tinta)";
export const VG_VERDE = "var(--vg-verde)";
export const VG_VERMELHO = "var(--vg-vermelho)";
export const VG_CINZA = "var(--vg-cinza)";
export const VG_CSS = `
:root{--vg-navy:#0D2B5E;--vg-navy-bg:#0D2B5E;--vg-navy-rgb:13,43,94;--vg-az2:#3B5B8C;--vg-az2-rgb:59,91,140;--vg-az3:#7C93B8;--vg-az4:#B9C6DA;--vg-mapa-a:#F7F9FC;--vg-mapa-b:#EEF2F8;--vg-tinta:var(--vg-navy);--vg-verde:#16a34a;--vg-vermelho:#dc2626;--vg-cinza:#9CA3AF}
.dark{--vg-navy:#A9C3F2;--vg-navy-bg:#2F5296;--vg-navy-rgb:122,160,232;--vg-az2:#86A5DC;--vg-az2-rgb:134,165,220;--vg-az3:#6384BD;--vg-az4:#46649A;--vg-mapa-a:#162033;--vg-mapa-b:#101827}
.vg-tab h3{color:var(--vg-tinta)}
`;

/** Moldura de seção da Visão geral: título navy, subtítulo discreto, sem fundo colorido. */
export function BlocoVG({ titulo, sub, children, acao, dica, className }: { titulo: string; sub?: string; children: ReactNode; acao?: ReactNode; dica?: string; className?: string }) {
  return (
    <Card className={cn("border-border/60 shadow-none min-w-0", className)}>
      <CardContent className="p-4">
        <div className="flex flex-wrap items-start gap-2 mb-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold" style={{ color: VG_TINTA }} title={dica}>{titulo}</p>
            {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
          </div>
          {acao && <div className="ml-auto max-w-full min-w-0">{acao}</div>}
        </div>
        {children}
      </CardContent>
    </Card>
  );
}

/** Seção da Visão geral: agrupa os blocos por assunto. Abre e fecha no título (a escolha fica
 *  guardada no navegador); fechada, os blocos continuam montados, só escondidos. */
/** Seções visíveis na área escolhida no menu lateral da Visão geral. Sem provedor, todas aparecem. */
export const SecoesVisiveisContext = createContext<Set<string> | null>(null);

export function SecaoVG({ id, titulo, sub, acoes, children }: { id: string; titulo: string; sub?: string; acoes?: ReactNode; children: ReactNode }) {
  const visiveis = useContext(SecoesVisiveisContext);
  const chave = `vg-secao-${id}`;
  const [aberta, setAberta] = useState<boolean>(() => { try { return localStorage.getItem(chave) !== "0"; } catch { return true; } });
  const alternar = () => setAberta((a) => { try { localStorage.setItem(chave, a ? "0" : "1"); } catch { /* sem armazenamento */ } return !a; });
  if (visiveis && !visiveis.has(id)) return null;
  return (
    <section id={chave} className="scroll-mt-4 pt-3">
      <div className="flex flex-wrap items-center gap-2 border-b border-border/60 pb-2 mb-3">
        <button type="button" onClick={alternar} aria-expanded={aberta} className="flex items-start gap-2 text-left min-w-0">
          <ChevronDown className={cn("h-4 w-4 mt-1 shrink-0 transition-transform", !aberta && "-rotate-90")} style={{ color: VG_NAVY }} />
          <span className="min-w-0">
            <span className="block text-base font-bold leading-tight" style={{ color: VG_TINTA }}>{titulo}</span>
            {sub && <span className="block text-xs text-muted-foreground">{sub}</span>}
          </span>
        </button>
        {acoes && aberta && <div className="ml-auto flex flex-wrap items-center gap-2">{acoes}</div>}
      </div>
      <div className={cn("space-y-4", !aberta && "hidden")}>{children}</div>
    </section>
  );
}

/** Card de número da Visão geral: rótulo em caixa alta, valor navy. Vermelho/verde só pra alerta. */
export function KpiVG({ label, valor, sub, cor, dica, onClick, big }: { label: string; valor: string | number; sub?: string; cor?: string; dica?: string; onClick?: () => void; big?: boolean }) {
  // dentro do cockpit todo cartão abre o próprio detalhe; fora dele só clica o que tem ação
  const d = useDetalhe();
  const abrir = onClick || (d.ativo ? () => d.abrir({ titulo: label, conteudo: <PainelIndicador valor={valor} linhas={sub ? [["Detalhe", sub]] : undefined} explicacao={dica} /> }) : undefined);
  const Tag: any = abrir ? "button" : "div";
  return (
    <Tag type={abrir ? "button" : undefined} onClick={abrir} title={dica || sub}
      className={cn("text-left rounded-lg border border-border/60 bg-card p-3 transition-colors min-w-0", abrir ? "hover:border-[#FF8A3D]/50 cursor-pointer" : "")}>
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground leading-tight">{label}{abrir ? " ›" : ""}</p>
      <p className={cn("font-semibold tabular-nums mt-1", big ? "text-2xl" : "text-lg")} style={{ color: cor || VG_TINTA }}>{valor}</p>
      {sub && <p className="text-[11px] mt-0.5 text-muted-foreground leading-snug">{sub}</p>}
    </Tag>
  );
}

export const C = { azul: "#2a78d6", verde: "#1baf7a", violeta: "#4a3aa7", amarelo: "#eda100", vermelho: "#d4321c", laranja: "#eb6834", cinza: "#6b7280" };
export const SERIES = [C.azul, C.verde, C.violeta, C.amarelo, C.laranja, "#e87ba4", "#008300", "#666"];
export const tipStyle = { fontSize: 12, borderRadius: 8, border: "1px solid hsl(var(--border))", background: "hsl(var(--popover))", color: "hsl(var(--popover-foreground))" };
export const n = (v: unknown) => Number(v || 0);
export const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "-");
export const diaCurto = (s: string) => { const [, m, d] = String(s).split("-"); return `${d}/${m}`; };
export const DOW = ["", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
export const moeda = (v: unknown) => n(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
export const dataHora = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "-";

// ------------------------------------------------------------------ período
export type PeriodoKey = "hoje" | "ontem" | "semana" | "semana_passada" | "7" | "30" | "90" | "mes" | "mes_passado" | "trimestre" | "custom";
export const PERIODOS: { value: PeriodoKey; label: string }[] = [
  { value: "hoje", label: "Hoje" }, { value: "ontem", label: "Ontem" },
  // semana e trimestre vieram do filtro da antiga aba Comercial (30/12/2026)
  { value: "semana", label: "Esta semana" }, { value: "semana_passada", label: "Semana passada" },
  { value: "7", label: "Últimos 7 dias" }, { value: "30", label: "Últimos 30 dias" }, { value: "90", label: "Últimos 90 dias" },
  { value: "mes", label: "Este mês" }, { value: "mes_passado", label: "Mês passado" }, { value: "trimestre", label: "Este trimestre" },
  { value: "custom", label: "Intervalo" },
];

export interface Periodo { key: PeriodoKey; from?: Date; to?: Date }

/** Intervalo [from, to) e o texto que aparece no título. */
export function intervalo(p: Periodo): { from: Date; to: Date; texto: string } {
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const amanha = new Date(hoje); amanha.setDate(amanha.getDate() + 1);
  if (p.key === "custom") {
    const from = p.from ? new Date(p.from) : new Date(hoje.getTime() - 29 * 86400000);
    from.setHours(0, 0, 0, 0);
    const to = p.to ? new Date(p.to) : hoje;
    to.setHours(0, 0, 0, 0); to.setDate(to.getDate() + 1);
    return { from, to, texto: `${format(from, "dd/MM/yy")} a ${format(new Date(to.getTime() - 1), "dd/MM/yy")}` };
  }
  // hoje e ontem comparam com o dia anterior (a janela "anterior" tem o mesmo tamanho: 1 dia)
  if (p.key === "hoje") return { from: hoje, to: amanha, texto: "hoje" };
  if (p.key === "ontem") { const ontem = new Date(hoje); ontem.setDate(ontem.getDate() - 1); return { from: ontem, to: hoje, texto: "ontem" }; }
  if (p.key === "semana") return { from: startOfWeek(hoje, { locale: ptBR }), to: amanha, texto: "esta semana" };
  if (p.key === "semana_passada") { const ini = startOfWeek(hoje, { locale: ptBR }); const antes = new Date(ini); antes.setDate(antes.getDate() - 7); return { from: antes, to: ini, texto: "semana passada" }; }
  if (p.key === "trimestre") return { from: startOfQuarter(hoje), to: amanha, texto: "este trimestre" };
  if (p.key === "mes") return { from: new Date(hoje.getFullYear(), hoje.getMonth(), 1), to: amanha, texto: "este mês" };
  if (p.key === "mes_passado") return { from: new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1), to: new Date(hoje.getFullYear(), hoje.getMonth(), 1), texto: "mês passado" };
  const from = new Date(hoje); from.setDate(from.getDate() - (Number(p.key) - 1));
  return { from, to: amanha, texto: `últimos ${p.key} dias` };
}

/** Mesmo período, mas indo até o último instante dele (fim da semana, do mês ou do trimestre em
 *  curso). É a régua das antigas abas Comercial e Pré vendas: reunião marcada pra depois de hoje,
 *  dentro do mês, conta como agendada. */
export function intervaloCheio(p: Periodo): { start: Date; end: Date } {
  const { from, to } = intervalo(p);
  if (p.key === "mes") return { start: from, end: endOfMonth(from) };
  if (p.key === "semana") return { start: from, end: endOfWeek(from, { locale: ptBR }) };
  if (p.key === "trimestre") return { start: from, end: endOfQuarter(from) };
  return { start: from, end: new Date(to.getTime() - 1) };
}

/** Seletor de período: presets pesquisáveis e, no "Intervalo", dois calendários. */
export function PeriodoFiltro({ value, onChange }: { value: Periodo; onChange: (p: Periodo) => void }) {
  const Dia = ({ d, label, onPick }: { d?: Date; label: string; onPick: (d?: Date) => void }) => (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className={cn("h-9 w-[118px] justify-start text-left text-xs", !d && "text-muted-foreground")}>
          <CalendarIcon className="mr-1.5 h-3.5 w-3.5" />
          {d ? format(d, "dd/MM/yy") : label}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0"><Calendar mode="single" selected={d} onSelect={onPick} initialFocus locale={ptBR} /></PopoverContent>
    </Popover>
  );
  return (
    <div className="flex items-center gap-2">
      <div className="w-[160px]"><SearchableSelect value={value.key} onChange={(v) => onChange({ ...value, key: v as PeriodoKey })} options={PERIODOS} /></div>
      {value.key === "custom" && (
        <>
          <Dia d={value.from} label="De" onPick={(d) => onChange({ ...value, from: d })} />
          <Dia d={value.to} label="Até" onPick={(d) => onChange({ ...value, to: d })} />
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ visual
/** `painel`: o que abre ao clicar no cartão dentro do cockpit (a lista por trás do número). Sem ele, abre o resumo do indicador. */
export function Kpi({ label, valor, sub, cor, destaque, dica, painel }: { label: string; valor: string; sub?: string; cor: string; destaque?: boolean; dica?: string; painel?: ReactNode }) {
  const d = useDetalhe();
  const clique = d.ativo ? clicavel(() => d.abrir({ titulo: label, sub: painel ? sub : undefined, conteudo: painel || <PainelIndicador valor={valor} linhas={sub ? [["Detalhe", sub]] : undefined} explicacao={dica} /> })) : {};
  return (
    <Card className="overflow-hidden relative" title={dica} {...clique}>
      <div className="absolute inset-x-0 top-0 h-1" style={{ background: `linear-gradient(90deg, ${cor}, ${cor}55)` }} />
      <CardContent className="p-3 pt-4">
        <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className={`font-semibold ${destaque ? "text-2xl" : "text-xl"}`} style={{ color: cor }}>{valor}</p>
        {sub && <p className="text-[11px] text-muted-foreground mt-0.5">{sub}</p>}
      </CardContent>
    </Card>
  );
}

export function Grafico({ titulo, subtitulo, children, altura = 260 }: { titulo: string; subtitulo?: string; children: ReactElement; altura?: number }) {
  return (
    <Card>
      <CardContent className="p-4">
        <p className="text-sm font-medium">{titulo}</p>
        {subtitulo && <p className="text-xs text-muted-foreground mb-2">{subtitulo}</p>}
        <div style={{ height: altura }} className="mt-2">
          <ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}

// ------------------------------------------------------------------ exportação
export interface BlocoDashboard { chave: string; rotulo: string; linhas: Record<string, unknown>[] }

/** Diálogo de exportação: escolhe os blocos que vão pra planilha (um por aba). */
export function ExportarDialog({ open, onOpenChange, blocos, nomeArquivo }: {
  open: boolean; onOpenChange: (v: boolean) => void; nomeArquivo: string; blocos: BlocoDashboard[];
}) {
  const [sel, setSel] = useState<string[]>([]);
  useEffect(() => { if (open) setSel(blocos.filter((b) => b.linhas.length).map((b) => b.chave)); }, [open, blocos]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Exportar pra Excel</DialogTitle>
          <DialogDescription>Escolha o que vai na planilha. Cada bloco vira uma aba.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <button type="button" className="text-xs text-primary underline" onClick={() => setSel(sel.length === blocos.length ? [] : blocos.map((b) => b.chave))}>
            {sel.length === blocos.length ? "Limpar" : "Marcar todos"}
          </button>
          {blocos.map((b) => (
            <label key={b.chave} className="flex items-center gap-2 text-sm cursor-pointer">
              <Checkbox checked={sel.includes(b.chave)} onCheckedChange={(v) => setSel(v ? [...sel, b.chave] : sel.filter((x) => x !== b.chave))} />
              <span className="flex-1">{b.rotulo}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{b.linhas.length} linha(s)</span>
            </label>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button disabled={!sel.length} onClick={() => {
            exportarXlsx(nomeArquivo, blocos.filter((b) => sel.includes(b.chave)).map((b) => ({ aba: b.rotulo, linhas: b.linhas })));
            toast.success("Planilha gerada");
            onOpenChange(false);
          }}><Download className="h-4 w-4 mr-1.5" /> Exportar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ staff
export interface StaffOpcao { id: string; name: string; role: string | null }

/** Staff ativo da UNV, pra filtros de atendente/responsável/dono. */
export function useStaffOptions() {
  const [staff, setStaff] = useState<StaffOpcao[]>([]);
  useEffect(() => {
    let vivo = true;
    supabase.from("onboarding_staff").select("id, name, role").eq("is_active", true).order("name")
      .then(({ data }) => { if (vivo) setStaff((data || []) as StaffOpcao[]); });
    return () => { vivo = false; };
  }, []);
  return staff;
}

const DIAS_SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** Texto do expediente que a RPC devolve em `expediente` (null = padrão da função no banco). */
export function expedienteTexto(expediente?: { weekday: number; is_open: boolean; open: string; close: string }[] | null): string {
  if (!expediente || !expediente.length) return "padrão seg a sex, 08h às 18h";
  const abertos = expediente.filter((d) => d.is_open && d.open < d.close);
  if (!abertos.length) return "nenhum dia aberto cadastrado";
  // agrupa dias seguidos com o mesmo horário: "seg a sex 08:00 às 18:00, sáb 08:00 às 12:00"
  const grupos: { de: number; ate: number; h: string }[] = [];
  abertos.sort((a, b) => a.weekday - b.weekday).forEach((d) => {
    const h = `${d.open} às ${d.close}`;
    const g = grupos[grupos.length - 1];
    if (g && g.h === h && g.ate === d.weekday - 1) g.ate = d.weekday; else grupos.push({ de: d.weekday, ate: d.weekday, h });
  });
  return grupos.map((g) => `${g.de === g.ate ? DIAS_SEMANA[g.de] : `${DIAS_SEMANA[g.de]} a ${DIAS_SEMANA[g.ate]}`} ${g.h}`).join(", ");
}

/** Explicação padrão da diferença entre tempo útil e corrido (tooltips). */
export const DICA_TEMPO_UTIL = "Tempo útil conta só os segundos dentro do horário de trabalho (mensagem que chega às 22h e é respondida às 08:03 do dia útil seguinte = 3 min). Tempo corrido conta o relógio inteiro, noite e fim de semana incluídos.";

/** Rodapé do recorte por papel que as RPCs devolvem em `escopo` (closer/sdr: só o próprio; head: a equipe). */
export function RodapeEscopo({ escopo }: { escopo?: { mostrando?: string; nome?: string } | null }) {
  if (!escopo || escopo.mostrando === "tudo" || !escopo.mostrando) return null;
  return (
    <p className="text-[11px] text-muted-foreground border-t pt-2">
      {escopo.mostrando === "equipe" ? "Mostrando a sua equipe." : "Mostrando só os seus dados."} O recorte é feito no banco pelo seu papel.
    </p>
  );
}

/** Cabeçalho de coluna ordenável das tabelas dos dashboards. */
export function ThOrdenavel({ label, chave, sort, onSort, alinhar = "left" }: {
  label: string; chave: string; sort: { key: string; dir: "asc" | "desc" }; onSort: (k: string) => void; alinhar?: "left" | "right";
}) {
  const ativo = sort.key === chave;
  return (
    <th className={`font-medium py-1.5 cursor-pointer select-none whitespace-nowrap ${alinhar === "right" ? "text-right" : "text-left"} ${ativo ? "text-foreground" : ""}`}
      onClick={() => onSort(chave)} title="Clique pra ordenar">
      {label}{ativo ? (sort.dir === "asc" ? " ↑" : " ↓") : ""}
    </th>
  );
}
