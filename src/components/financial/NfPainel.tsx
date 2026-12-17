import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { ArrowRight, ChevronLeft, ChevronRight, Loader2, Pencil, RefreshCw } from "lucide-react";
import { NOTA_INVALIDA, brl, buscarTudo, carregarRecebimentosPeriodo, diaLocal, mesAtual, rotuloMes, somaMes } from "./NfConciliacao";

/**
 * Painel da NFS-e, primeira tela do menu (Fabrício, 17/12/2026): "quero um dashboard que vai ser a
 * primeira tela, pra mostrar o valor que emiti de NF, o valor que não emiti, o imposto a pagar".
 *
 * - NF emitida: notas emitidas no mês, pela data de emissão (canceladas e com erro ficam de fora).
 * - Sem NF: o que foi recebido no mês e não tem nota ligada (mesma regra da conferência).
 * - Imposto a pagar: notas emitidas no mês × alíquota informada. É estimativa; o valor oficial é o da guia.
 */

const MESES_HIST = 6;
/** até onde o filtro de mês volta */
const MESES_FILTRO = 36;
const HOMOLOGACAO = ["2", "homologacao", "homologação", "sandbox", "test", "teste"];

type MesDados = {
  recebidoV: number; recebidoN: number;
  comNfV: number; comNfN: number;
  semNfV: number; semNfN: number;
  emitidoV: number; emitidoN: number;
  pagSemNfV: number; pagSemNfN: number; pagN: number;
};
const vazio = (): MesDados => ({ recebidoV: 0, recebidoN: 0, comNfV: 0, comNfN: 0, semNfV: 0, semNfN: 0, emitidoV: 0, emitidoN: 0, pagSemNfV: 0, pagSemNfN: 0, pagN: 0 });
const pct = (v: number) => `${v.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}%`;
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** Guia do mês vence dia 20 do mês seguinte; em fim de semana passa pra segunda. */
function vencimentoGuia(mes: string) {
  const d = new Date(+mes.slice(0, 4), +mes.slice(5), 20);
  if (d.getDay() === 6) d.setDate(22);
  if (d.getDay() === 0) d.setDate(21);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function NfPainel({
  versao = 0,
  onVerRecebimentos,
  onVerPagamentos,
}: {
  versao?: number;
  onVerRecebimentos: (mes: string) => void;
  onVerPagamentos: (mes: string) => void;
}) {
  // Filtro por mês, abrindo sempre no mês atual (Fabrício, 17/12/2026).
  const [mes, setMes] = useState(mesAtual);
  /** último mês da janela carregada; só anda quando o mês escolhido sai dela */
  const [ancora, setAncora] = useState(mesAtual);
  const [carregadoAte, setCarregadoAte] = useState<string | null>(null);
  const [porMes, setPorMes] = useState<Record<string, MesDados>>({});
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [cfg, setCfg] = useState<{ id: string; aliquota: number | null; simples: boolean } | null>(null);
  const [editando, setEditando] = useState(false);
  const [aliqTxt, setAliqTxt] = useState("");
  const [salvando, setSalvando] = useState(false);
  const pedido = useRef(0);

  const hoje = mesAtual();
  const fimMes = ancora;
  const meses = useMemo(() => Array.from({ length: MESES_HIST }, (_, i) => somaMes(fimMes, -i)), [fimMes]);
  const iniMes = meses[meses.length - 1];
  const opcoesMes = useMemo(() => Array.from({ length: MESES_FILTRO }, (_, i) => {
    const m = somaMes(hoje, -i);
    return { value: m, label: i === 0 ? `${rotuloMes(m)} (mês atual)` : rotuloMes(m) };
  }), [hoje]);
  const maisAntigo = opcoesMes[opcoesMes.length - 1].value;
  const escolherMes = (m: string) => {
    if (!m || m > hoje || m < maisAntigo) return;
    setMes(m);
    if (m > ancora || m < somaMes(ancora, -(MESES_HIST - 1))) setAncora(m);
  };

  const carregar = useCallback(async () => {
    const n = ++pedido.current;
    setCarregando(true);
    setErro(null);
    try {
      const ini = `${iniMes}-01`;
      const fim = `${somaMes(fimMes, 1)}-01`;
      const [receb, notas, contas, conf] = await Promise.all([
        carregarRecebimentosPeriodo(ini, fim, "pago"),
        buscarTudo(() => (supabase as any).from("nfse_records")
          .select("id, status, environment, amount_cents, issued_at, created_at")
          .gte("created_at", `${somaMes(iniMes, -1)}-01T00:00:00-03:00`).order("created_at", { ascending: true })),
        buscarTudo(() => (supabase as any).from("financial_payables")
          .select("id, amount, paid_amount, paid_date, nf_path, nf_dispensada")
          .gte("paid_date", ini).lt("paid_date", fim).order("paid_date", { ascending: true })),
        (supabase as any).from("nfse_emitter_config")
          .select("id, op_simples_nacional, aliquota_imposto_estimada").limit(1).maybeSingle(),
      ]);
      if (n !== pedido.current) return;
      const m: Record<string, MesDados> = {};
      const de = (k?: string | null) => (k && k >= iniMes && k <= fimMes ? (m[k] ||= vazio()) : null);
      for (const r of receb) {
        const d = de(r.pagoEm?.slice(0, 7));
        if (!d) continue;
        const v = r.recebido ?? r.valor;
        d.recebidoV += v; d.recebidoN++;
        if (r.nota) { d.comNfV += v; d.comNfN++; } else { d.semNfV += v; d.semNfN++; }
      }
      for (const nf of notas) {
        if (NOTA_INVALIDA.includes(String(nf.status)) || HOMOLOGACAO.includes(String(nf.environment ?? "").toLowerCase())) continue;
        const d = de(diaLocal(nf.issued_at || nf.created_at)?.slice(0, 7));
        if (!d) continue;
        d.emitidoV += (nf.amount_cents || 0) / 100; d.emitidoN++;
      }
      for (const c of contas) {
        const d = de(String(c.paid_date || "").slice(0, 7));
        if (!d) continue;
        d.pagN++;
        if (!c.nf_path && !c.nf_dispensada) { d.pagSemNfN++; d.pagSemNfV += Number(c.paid_amount ?? c.amount) || 0; }
      }
      setPorMes(m);
      setCarregadoAte(fimMes);
      const c = conf?.data;
      setCfg(c ? { id: c.id, aliquota: c.aliquota_imposto_estimada != null ? Number(c.aliquota_imposto_estimada) : null, simples: String(c.op_simples_nacional) === "3" } : null);
    } catch (e: any) {
      console.error("[nf-painel]", e);
      if (n === pedido.current) setErro(e?.message || "Não consegui carregar.");
    } finally {
      if (n === pedido.current) setCarregando(false);
    }
  }, [iniMes, fimMes]);

  useEffect(() => { carregar(); }, [carregar, versao]);

  const salvarAliquota = async () => {
    const v = Number(aliqTxt.replace("%", "").replace(",", ".").trim());
    if (!aliqTxt.trim() || !isFinite(v) || v < 0 || v > 40) { toast.error("Informe a alíquota em %, entre 0 e 40. Ex.: 6 ou 11,2"); return; }
    if (!cfg) { toast.error("O emissor de NFS-e ainda não está configurado."); return; }
    setSalvando(true);
    const { data, error } = await (supabase as any).from("nfse_emitter_config")
      .update({ aliquota_imposto_estimada: v }).eq("id", cfg.id).select("id");
    setSalvando(false);
    if (error || !data?.length) { toast.error(error?.message || "Não consegui salvar: só administrador altera a alíquota."); return; }
    setCfg({ ...cfg, aliquota: v });
    setEditando(false);
    toast.success(`Alíquota de ${pct(v)} salva`);
  };

  const d = porMes[mes] || vazio();
  const aliq = cfg?.aliquota ?? null;
  const imposto = aliq != null ? (d.emitidoV * aliq) / 100 : null;
  const impostoFalta = aliq != null ? (d.semNfV * aliq) / 100 : null;
  const cobertura = d.recebidoV > 0 ? Math.round((d.comNfV / d.recebidoV) * 100) : 0;
  const nomeImposto = cfg?.simples ? "Simples Nacional (DAS)" : "Imposto";
  const nomeMes = rotuloMes(mes).split(" ")[0].toLowerCase();
  const primeira = carregadoAte !== ancora && !erro;

  const campoAliquota = (
    <form className="mt-2 flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); salvarAliquota(); }}>
      <div className="relative w-24">
        <Input
          autoFocus name="nf-aliquota" inputMode="decimal" autoComplete="off" value={aliqTxt}
          onChange={(e) => setAliqTxt(e.target.value)} placeholder="Ex.: 6" className="h-8 pr-6"
        />
        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">%</span>
      </div>
      <Button type="submit" size="sm" className="h-8" disabled={salvando}>
        {salvando && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />} Salvar
      </Button>
      {aliq != null && <Button type="button" variant="ghost" size="sm" className="h-8" onClick={() => setEditando(false)}>Cancelar</Button>}
    </form>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="icon" className="h-10 w-10 shrink-0" onClick={() => escolherMes(somaMes(mes, -1))} disabled={mes <= maisAntigo} title="Mês anterior">
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <SearchableSelect
          value={mes}
          onValueChange={escolherMes}
          options={opcoesMes}
          placeholder="Mês"
          className="h-10 min-w-0 flex-1 font-semibold sm:w-[250px] sm:flex-none"
        />
        <Button variant="outline" size="icon" className="h-10 w-10 shrink-0" onClick={() => escolherMes(somaMes(mes, 1))} disabled={mes >= hoje} title="Mês seguinte">
          <ChevronRight className="h-4 w-4" />
        </Button>
        {mes !== hoje && (
          <Button variant="ghost" size="sm" className="hidden h-10 sm:inline-flex" onClick={() => escolherMes(hoje)}>Mês atual</Button>
        )}
        <Button variant="outline" size="sm" className="h-10 sm:ml-auto" onClick={carregar} disabled={carregando}>
          <RefreshCw className={cn("mr-2 h-4 w-4", carregando && "animate-spin")} />
          Atualizar
        </Button>
      </div>

      {erro && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          Não consegui carregar. {erro}
        </div>
      )}

      {primeira ? (
        <div className="flex items-center justify-center rounded-xl border py-14 text-sm text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Carregando
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="rounded-xl border bg-card px-4 py-4">
              <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">NF emitida</div>
              <div className="mt-1.5 text-3xl font-bold leading-none tabular-nums text-emerald-600 dark:text-emerald-400">{brl(d.emitidoV)}</div>
              <div className="mt-2 text-xs text-muted-foreground">
                {d.emitidoN ? `${plural(d.emitidoN, "nota emitida", "notas emitidas")} em ${nomeMes}` : `Nenhuma nota emitida em ${nomeMes}`}
              </div>
            </div>

            <div className="rounded-xl border bg-card px-4 py-4">
              <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Sem NF emitida</div>
              <div className={cn("mt-1.5 text-3xl font-bold leading-none tabular-nums", d.semNfV > 0 && "text-[#F40505]")}>{brl(d.semNfV)}</div>
              <div className="mt-2 text-xs text-muted-foreground">
                {d.recebidoN
                  ? `${d.semNfN} de ${plural(d.recebidoN, "recebimento", "recebimentos")} de ${nomeMes} sem nota`
                  : `Nenhum recebimento em ${nomeMes}`}
              </div>
              {d.semNfN > 0 && (
                <Button variant="outline" size="sm" className="mt-3 h-8" onClick={() => onVerRecebimentos(mes)}>
                  Ver e emitir <ArrowRight className="ml-1 h-3.5 w-3.5" />
                </Button>
              )}
            </div>

            <div className="rounded-xl border border-[#082B48] bg-card px-4 py-4 shadow-[inset_0_-3px_0_#F40505] dark:border-white/40">
              <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Imposto a pagar</div>
              {aliq == null || editando ? (
                <>
                  <div className="mt-1.5 text-sm text-muted-foreground">
                    {aliq == null ? `Informe a alíquota do ${nomeImposto} pra eu calcular.` : `Alíquota do ${nomeImposto}`}
                  </div>
                  {campoAliquota}
                </>
              ) : (
                <>
                  <div className="mt-1.5 text-3xl font-bold leading-none tabular-nums">{brl(imposto || 0)}</div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                    <span>{pct(aliq)} sobre as notas emitidas · vence {vencimentoGuia(mes)}</span>
                    <button
                      type="button" onClick={() => { setAliqTxt(String(aliq).replace(".", ",")); setEditando(true); }}
                      className="inline-flex items-center gap-0.5 underline-offset-2 hover:text-foreground hover:underline"
                    >
                      <Pencil className="h-3 w-3" /> alterar
                    </button>
                  </div>
                  {(impostoFalta || 0) > 0 && (
                    <div className="mt-2 text-xs text-muted-foreground">
                      Emitindo o que falta, sobe <b className="text-foreground">{brl(impostoFalta || 0)}</b> e vai a <b className="text-foreground">{brl((imposto || 0) + (impostoFalta || 0))}</b>.
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
            <div className="rounded-xl border bg-card px-4 py-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-semibold">Recebido em {nomeMes}</span>
                <span className="text-sm font-semibold tabular-nums">{brl(d.recebidoV)}</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#F40505]/25" title={`${cobertura}% do valor recebido tem nota`}>
                <div className="h-full rounded-full bg-emerald-500" style={{ width: `${cobertura}%` }} />
              </div>
              <div className="mt-2 flex flex-wrap justify-between gap-x-4 text-xs text-muted-foreground">
                <span>Com nota: <b className="text-foreground">{brl(d.comNfV)}</b> ({cobertura}%)</span>
                <span>Sem nota: <b className="text-foreground">{brl(d.semNfV)}</b></span>
              </div>
            </div>
            <div className="flex flex-col justify-between gap-2 rounded-xl border bg-card px-4 py-3 sm:flex-row sm:items-center">
              <div>
                <div className="text-sm font-semibold">Pagamentos de {nomeMes} sem NF anexada</div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {d.pagN
                    ? <><b className="text-foreground">{d.pagSemNfN}</b> de {plural(d.pagN, "pagamento", "pagamentos")} · {brl(d.pagSemNfV)}</>
                    : `Nenhum pagamento em ${nomeMes}`}
                </div>
              </div>
              {d.pagSemNfN > 0 && (
                <Button variant="outline" size="sm" className="h-8 shrink-0 self-start sm:self-auto" onClick={() => onVerPagamentos(mes)}>
                  Anexar notas <ArrowRight className="ml-1 h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border bg-card">
            <div className="border-b px-4 py-2.5 text-sm font-semibold">
              {ancora === hoje ? `Últimos ${MESES_HIST} meses` : `${MESES_HIST} meses até ${rotuloMes(ancora).toLowerCase()}`}
            </div>
            <div className="hidden grid-cols-[1.1fr_1fr_1fr_1fr_1fr] gap-3 border-b px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground lg:grid">
              <span>Mês</span>
              <span className="text-right">Recebido</span>
              <span className="text-right">NF emitida</span>
              <span className="text-right">Sem NF</span>
              <span className="text-right">Imposto</span>
            </div>
            {meses.map((m) => {
              const x = porMes[m] || vazio();
              const celulas: [string, string, string][] = [
                ["Recebido", brl(x.recebidoV), ""],
                ["NF emitida", brl(x.emitidoV), x.emitidoV > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"],
                ["Sem NF", brl(x.semNfV), x.semNfV > 0 ? "text-[#F40505]" : "text-muted-foreground"],
                ["Imposto", aliq != null ? brl((x.emitidoV * aliq) / 100) : "–", ""],
              ];
              return (
                <button
                  key={m} type="button" onClick={() => escolherMes(m)}
                  className={cn(
                    "grid w-full grid-cols-2 gap-x-3 gap-y-1 border-b px-4 py-2.5 text-left text-sm transition-colors last:border-b-0 hover:bg-muted/40 lg:grid-cols-[1.1fr_1fr_1fr_1fr_1fr] lg:items-center",
                    m === mes && "bg-muted/50 shadow-[inset_3px_0_0_#F40505]",
                  )}
                >
                  <span className="col-span-2 font-semibold lg:col-span-1">{rotuloMes(m)}</span>
                  {celulas.map(([rot, val, cor]) => (
                    <span key={rot} className={cn("tabular-nums lg:text-right", cor)}>
                      <span className="mr-1.5 text-[11px] uppercase tracking-[0.06em] text-muted-foreground lg:hidden">{rot}</span>
                      {val}
                    </span>
                  ))}
                </button>
              );
            })}
          </div>

          <p className="text-xs text-muted-foreground">
            NF emitida soma as notas pela data de emissão. Sem NF é o que entrou no mês e não tem nota ligada, então os dois não precisam fechar com o recebido.
            Só entram notas emitidas aqui pelo Nexus. O imposto é estimativa pela alíquota informada; o valor oficial é o da guia calculada pela contabilidade.
          </p>
        </>
      )}
    </div>
  );
}
