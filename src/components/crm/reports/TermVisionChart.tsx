// Curto, médio e longo prazo: faturamento de cada mês contra a média dos 3 meses anteriores (QTR),
// do ano (YTD) e dos 12 meses anteriores (MAT). Visual no padrão do painel novo do CRM
// (Fabrício, 31/12/2026: "quero modernizar ele pra não destoar tanto do novo dashboard").
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { format, subMonths, startOfMonth, endOfMonth } from "date-fns";
import { ptBR } from "date-fns/locale";
import { parseDateLocal } from "@/lib/dateUtils";
import { Campos, CK, VendasLista, brl, ckTip, useDetalhe, useVendasFinanceiro } from "@/components/crm/indicators/cockpit";

/** Vendas fechadas no mês clicado, cada uma abrindo com as parcelas. */
function VendasDoMes({ mes, ponto }: { mes: string; ponto: ChartDataPoint }) {
  const [ini, fim] = useMemo(() => { const [a, m] = mes.split("-").map(Number); return [new Date(a, m - 1, 1), new Date(a, m, 0)] as const; }, [mes]);
  const fin = useVendasFinanceiro(ini, fim);
  return (
    <>
      <Campos itens={[["Faturamento do mês", brl(ponto.revenue)], ["Média de 3 meses", brl(ponto.qtr)], ["Média do ano", brl(ponto.ytd)], ["Média de 12 meses", brl(ponto.mat)]]} />
      {fin.carregando ? <p className="text-sm py-6 text-center" style={{ color: CK.suave }}>Carregando as vendas...</p>
        : fin.erro ? <p className="text-sm py-6 text-center" style={{ color: CK.rosa }}>Não consegui ler as vendas: {fin.erro}</p>
        : <VendasLista vendas={fin.vendas} vazio="Nenhuma venda fechada neste mês." />}
    </>
  );
}

interface ChartDataPoint {
  month: string;
  monthLabel: string;
  shortLabel: string;
  revenue: number;
  qtr: number;
  ytd: number;
  mat: number;
}

interface TermVisionChartProps {
  className?: string;
}

export const TermVisionChart = ({ className }: TermVisionChartProps) => {
  const d = useDetalhe();
  const [loading, setLoading] = useState(true);
  const [chartData, setChartData] = useState<ChartDataPoint[]>([]);
  const [kpis, setKpis] = useState({
    qtr: 0,
    ytd: 0,
    mat: 0,
    currentMonth: 0,
    qtrVsYtd: 0,
    ytdVsMat: 0,
    currentVsQtr: 0,
  });

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const now = new Date();
      const currentYear = now.getFullYear();
      const currentMonth = now.getMonth();
      
      // Get data for the last 24 months to calculate MAT properly
      const startDate = subMonths(startOfMonth(now), 24);
      const endDate = endOfMonth(now);
      
      // Fetch all sales data - use pagination to get all records
      let allSalesData: Array<{ sale_date: string; revenue_value: number | null; billing_value: number | null }> = [];
      let from = 0;
      const pageSize = 1000;
      let hasMore = true;
      
      while (hasMore) {
        const { data: salesData, error } = await supabase
          .from("crm_sales")
          .select("sale_date, revenue_value, billing_value")
          .gte("sale_date", format(startDate, "yyyy-MM-dd"))
          .lte("sale_date", format(endDate, "yyyy-MM-dd"))
          .range(from, from + pageSize - 1);
        
        if (error) {
          console.error("Error fetching sales data:", error);
          break;
        }
        
        if (salesData && salesData.length > 0) {
          allSalesData = [...allSalesData, ...salesData];
          from += pageSize;
          hasMore = salesData.length === pageSize;
        } else {
          hasMore = false;
        }
      }
      
      
      // Group by month
      const monthlyRevenue: Record<string, number> = {};
      
      allSalesData.forEach(sale => {
        const saleDate = parseDateLocal(sale.sale_date);
        const monthKey = format(saleDate, "yyyy-MM");
        const value = Number(sale.revenue_value) || Number(sale.billing_value) || 0;
        monthlyRevenue[monthKey] = (monthlyRevenue[monthKey] || 0) + value;
      });
      

      // Build chart data for the last 12 months
      const data: ChartDataPoint[] = [];
      
      for (let i = 11; i >= 0; i--) {
        const monthDate = subMonths(now, i);
        const monthKey = format(monthDate, "yyyy-MM");
        const monthLabel = format(monthDate, "MMMM", { locale: ptBR });
        const shortLabel = format(monthDate, "MMM", { locale: ptBR }).replace(".", "");
        const revenue = monthlyRevenue[monthKey] || 0;
        
        // Calculate rolling QTR AVERAGE (last 3 months EXCLUDING current)
        // Ex: if current is Feb 2026, QTR = average of Nov 2025, Dec 2025, Jan 2026
        let qtrSum = 0;
        let qtrCount = 0;
        for (let j = 1; j <= 3; j++) {
          const qtrMonthKey = format(subMonths(monthDate, j), "yyyy-MM");
          const qtrValue = monthlyRevenue[qtrMonthKey] || 0;
          qtrSum += qtrValue;
          if (qtrValue > 0) qtrCount++;
        }
        const qtrAvg = qtrCount > 0 ? qtrSum / 3 : 0;
        
        // Calculate YTD AVERAGE (from January to previous month of current year)
        // Ex: if current is Feb 2026, YTD = average of Jan 2026
        const yearOfMonth = monthDate.getFullYear();
        const monthOfYear = monthDate.getMonth();
        let ytdSum = 0;
        let ytdMonthsCount = 0;
        for (let m = 0; m < monthOfYear; m++) {
          const ytdMonthKey = format(new Date(yearOfMonth, m, 1), "yyyy-MM");
          ytdSum += monthlyRevenue[ytdMonthKey] || 0;
          ytdMonthsCount++;
        }
        const ytdAvg = ytdMonthsCount > 0 ? ytdSum / ytdMonthsCount : 0;
        
        // Calculate rolling MAT AVERAGE (last 12 months EXCLUDING current)
        // Ex: if current is Feb 2026, MAT = average of Feb 2025 to Jan 2026
        let matSum = 0;
        for (let j = 1; j <= 12; j++) {
          const matMonthKey = format(subMonths(monthDate, j), "yyyy-MM");
          matSum += monthlyRevenue[matMonthKey] || 0;
        }
        const matAvg = matSum / 12;
        
        data.push({
          month: monthKey,
          monthLabel: monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1),
          shortLabel: shortLabel.charAt(0).toUpperCase() + shortLabel.slice(1),
          revenue,
          qtr: qtrAvg,
          ytd: ytdAvg,
          mat: matAvg,
        });
      }
      
      setChartData(data);
      
      // Get current KPI values (from the last data point)
      const lastDataPoint = data[data.length - 1];
      const currentQtr = lastDataPoint?.qtr || 0;
      const currentYtd = lastDataPoint?.ytd || 0;
      const currentMat = lastDataPoint?.mat || 0;
      const currentMonthRevenue = lastDataPoint?.revenue || 0;
      
      // Calculate variations
      const qtrVsYtd = currentYtd > 0 ? ((currentQtr - currentYtd) / currentYtd) * 100 : 0;
      const ytdVsMat = currentMat > 0 ? ((currentYtd - currentMat) / currentMat) * 100 : 0;
      const currentVsQtr = currentQtr > 0 ? ((currentMonthRevenue - currentQtr) / currentQtr) * 100 : 0;
      
      setKpis({
        qtr: currentQtr,
        ytd: currentYtd,
        mat: currentMat,
        currentMonth: currentMonthRevenue,
        qtrVsYtd,
        ytdVsMat,
        currentVsQtr,
      });
      
    } catch (error) {
      console.error("Error loading term vision data:", error);
    } finally {
      setLoading(false);
    }
  };

  const formatCurrency = (value: number) => {
    if (value >= 1000000) {
      return `R$ ${(value / 1000000).toFixed(1)} mi`;
    }
    if (value >= 1000) {
      return `R$ ${Math.round(value / 1000)} mil`;
    }
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
      minimumFractionDigits: 0,
    }).format(value);
  };

  const formatAxisValue = (value: number) => {
    if (value >= 1000000) {
      return `${(value / 1000000).toFixed(0)}mi`;
    }
    if (value >= 1000) {
      return `${Math.round(value / 1000)}k`;
    }
    return value.toString();
  };

  const SERIES = [
    { chave: "revenue", nome: "Faturamento do mês", cor: CK.laranja },
    { chave: "qtr", nome: "Média de 3 meses", cor: CK.azul },
    { chave: "ytd", nome: "Média do ano", cor: CK.violeta },
    { chave: "mat", nome: "Média de 12 meses", cor: CK.agua },
  ] as const;

  const Variacao = ({ value, contra }: { value: number; contra: string }) => {
    const neutro = Math.abs(value) < 0.1;
    const cor = neutro ? CK.suave : value > 0 ? CK.verde : CK.rosa;
    return (
      <p className="text-[11px] mt-1 leading-snug" style={{ color: CK.suave }}>
        <span className="font-semibold tabular-nums" style={{ color: cor }}>{neutro ? "igual" : `${value > 0 ? "▲" : "▼"} ${Math.abs(value).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`}</span> {contra}
      </p>
    );
  };

  if (loading) {
    return (
      <div className={`vg-bloco p-4 ${className || ""}`}>
        <p className="text-sm py-16 text-center" style={{ color: CK.suave }}>Carregando o histórico de vendas...</p>
      </div>
    );
  }

  const blocos = [
    { ...SERIES[0], valor: kpis.currentMonth, extra: <Variacao value={kpis.currentVsQtr} contra="contra a média de 3 meses" /> },
    { ...SERIES[1], valor: kpis.qtr, extra: <Variacao value={kpis.qtrVsYtd} contra="contra a média do ano" /> },
    { ...SERIES[2], valor: kpis.ytd, extra: <Variacao value={kpis.ytdVsMat} contra="contra a média de 12 meses" /> },
    { ...SERIES[3], valor: kpis.mat, extra: <p className="text-[11px] mt-1 leading-snug" style={{ color: CK.suave }}>base de comparação do longo prazo</p> },
  ];
  const ultimo = chartData.length - 1;
  const abrirMes = (st: any) => {
    const p: ChartDataPoint | undefined = st?.activePayload?.[0]?.payload;
    if (!p || !d.ativo) return;
    d.abrir({ titulo: `${p.monthLabel} de ${p.month.slice(0, 4)}`, sub: "Curto, médio e longo prazo", conteudo: <VendasDoMes mes={p.month} ponto={p} /> });
  };

  return (
    <div className={`vg-bloco p-4 ${className || ""}`}>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold" style={{ color: CK.tinta }}>Curto, médio e longo prazo</p>
          <p className="text-xs" style={{ color: CK.suave }}>Faturamento de cada mês contra a média dos 3 meses anteriores, do ano e dos 12 meses anteriores. Clique no mês para ver as vendas.</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {SERIES.map((x) => (
            <span key={x.chave} className="inline-flex items-center gap-1.5 text-[11px]" style={{ color: CK.suave }}>
              <span className="h-2 w-2 rounded-full" style={{ background: x.cor }} />{x.nome}
            </span>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 mt-3">
        {blocos.map((b) => (
          <div key={b.chave} className="vg-bloco p-3 min-w-0">
            <p className="vg-rotulo flex items-center gap-1.5"><span className="h-2 w-2 rounded-full shrink-0" style={{ background: b.cor }} />{b.nome}</p>
            <p className="text-xl font-semibold tabular-nums mt-1" style={{ color: CK.tinta }}>{brl(b.valor)}</p>
            {b.extra}
          </div>
        ))}
      </div>

      <div className="h-[300px] sm:h-[340px] mt-3">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData} margin={{ top: 22, right: 26, left: 0, bottom: 0 }} onClick={abrirMes} style={{ cursor: d.ativo ? "pointer" : undefined }}>
            <defs>
              <linearGradient id="gradTermFat" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={CK.laranja} stopOpacity={0.32} />
                <stop offset="70%" stopColor={CK.laranja} stopOpacity={0.05} />
                <stop offset="100%" stopColor={CK.laranja} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="rgba(255,255,255,.07)" />
            <XAxis dataKey="shortLabel" tick={{ fontSize: 11, fill: CK.suave }} interval={0} axisLine={false} tickLine={false} />
            <YAxis tickFormatter={formatAxisValue} tick={{ fontSize: 10, fill: CK.suave }} width={44} axisLine={false} tickLine={false} />
            <Tooltip
              contentStyle={ckTip}
              cursor={{ stroke: "rgba(255,255,255,.18)" }}
              formatter={(value: number, name: string) => [brl(value), SERIES.find((x) => x.chave === name)?.nome || name]}
              labelFormatter={(label, payload) => (payload && payload[0] ? `${payload[0].payload.monthLabel} de ${String(payload[0].payload.month).slice(0, 4)}` : label)}
            />
            <Line type="monotoneX" dataKey="mat" name="mat" stroke={CK.agua} strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: "#12141B", strokeWidth: 2 }} />
            <Line type="monotoneX" dataKey="ytd" name="ytd" stroke={CK.violeta} strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: "#12141B", strokeWidth: 2 }} />
            <Line type="monotoneX" dataKey="qtr" name="qtr" stroke={CK.azul} strokeWidth={2} dot={false} activeDot={{ r: 4, stroke: "#12141B", strokeWidth: 2 }} />
            <Area
              type="monotoneX" dataKey="revenue" name="revenue" stroke={CK.laranja} strokeWidth={2.5} strokeLinecap="round" fill="url(#gradTermFat)"
              dot={{ fill: CK.laranja, stroke: "#12141B", strokeWidth: 2, r: 4 }}
              activeDot={{ r: 6, stroke: "#12141B", strokeWidth: 2 }}
              label={({ x, y, value, index }: any) => (index === ultimo ? (
                <text x={x} y={y - 12} fill={CK.tinta} fontSize={11} fontWeight={600} textAnchor="end">{formatCurrency(value)}</text>
              ) : <g />)}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};