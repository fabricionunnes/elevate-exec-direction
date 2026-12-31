import { useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RealRoasByAd } from "./RealRoasByAd";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  DollarSign, MousePointerClick, Eye, Users, TrendingDown, TrendingUp, Layers,
  Image as ImageIcon, Target, CalendarCheck, CalendarClock, Receipt,
  ShoppingCart, Banknote, Radar, AlertTriangle, CheckCircle2, Megaphone,
} from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip, CartesianGrid,
} from "recharts";
import type {
  CRMMetaCampaign, CRMMetaAdset, CRMMetaAd,
  CampaignPipelineLink, PipelineLeadCount, MeetingStat, AdLeadStat, TrackingDiagnostics,
} from "./useCRMTrafficData";
import { CRMTrafficCompare } from "./CRMTrafficCompare";
import { CRMCreativeEvolution } from "./CRMCreativeEvolution";

interface Props {
  campaigns: CRMMetaCampaign[];
  adsets: CRMMetaAdset[];
  ads: CRMMetaAd[];
  links: CampaignPipelineLink[];
  pipelines: { id: string; name: string }[];
  leadStats: PipelineLeadCount[];
  meetingStats?: MeetingStat[];
  adLeadStats?: AdLeadStat[];
  diagnostics?: TrackingDiagnostics;
}

const fmtBRL = (v: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v || 0);
const fmtInt = (v: number) => new Intl.NumberFormat("pt-BR").format(Math.round(v || 0));
const fmtPct = (v: number) => `${(v || 0).toFixed(2)}%`;
const safeDiv = (a: number, b: number) => (b > 0 ? a / b : 0);

export const CRMTrafficDashboard = ({
  campaigns, adsets, ads, links, pipelines, leadStats, meetingStats = [],
  adLeadStats = [], diagnostics,
}: Props) => {
  const crmLeadTotals = useMemo(() => leadStats.reduce(
    (acc, stat) => {
      acc.total += stat.total;
      acc.won += stat.won;
      acc.won_value += stat.won_value;
      return acc;
    },
    { total: 0, won: 0, won_value: 0 },
  ), [leadStats]);

  // Totais gerais
  const totals = useMemo(() => {
    const t = campaigns.reduce(
      (acc, c) => {
        acc.spend += Number(c.spend || 0);
        acc.impressions += Number(c.impressions || 0);
        acc.clicks += Number(c.clicks || 0);
        acc.leads += Number(c.leads || 0);
        acc.conversions += Number(c.conversions || 0);
        acc.conversion_value += Number(c.conversion_value || 0);
        return acc;
      },
      { spend: 0, impressions: 0, clicks: 0, leads: 0, conversions: 0, conversion_value: 0 },
    );
    return {
      ...t,
      ctr: safeDiv(t.clicks, t.impressions) * 100,
      cpc: safeDiv(t.spend, t.clicks),
      cpm: safeDiv(t.spend, t.impressions) * 1000,
      cpl: safeDiv(t.spend, crmLeadTotals.total || t.leads),
      cac: safeDiv(t.spend, t.conversions),
      roas: safeDiv(t.conversion_value, t.spend),
    };
  }, [campaigns, crmLeadTotals.total]);

  // Por funil: somar gasto das campanhas vinculadas (com peso); leads/reuniões via stats por utm_campaign
  const perPipeline = useMemo(() => {
    // Agrega campanhas por campaign_id (há múltiplas linhas: 1 por dia)
    const campMap = new Map<string, { spend: number; leads: number }>();
    for (const c of campaigns) {
      const cur = campMap.get(c.campaign_id) || { spend: 0, leads: 0 };
      cur.spend += Number(c.spend || 0);
      cur.leads += Number(c.leads || 0);
      campMap.set(c.campaign_id, cur);
    }
    const pipeMap = new Map(pipelines.map((p) => [p.id, p.name]));

    // Pipelines permitidos: apenas os vinculados a alguma campanha presente no filtro atual
    const allowedPipelineIds = new Set(
      links.filter((l) => campMap.has(l.campaign_id)).map((l) => l.pipeline_id),
    );

    type Row = {
      pipeline_id: string; pipeline_name: string;
      spend: number; leads_meta: number; leads_crm: number;
      won: number; won_value: number;
      meetings_scheduled: number; meetings_realized: number;
    };
    const map = new Map<string, Row>();

    const empty = (id: string): Row => ({
      pipeline_id: id,
      pipeline_name: pipeMap.get(id) || "—",
      spend: 0, leads_meta: 0, leads_crm: 0, won: 0, won_value: 0,
      meetings_scheduled: 0, meetings_realized: 0,
    });

    for (const link of links) {
      const camp = campMap.get(link.campaign_id);
      if (!camp) continue;
      const w = Number(link.weight || 1);
      const cur = map.get(link.pipeline_id) || empty(link.pipeline_id);
      cur.spend += Number(camp.spend || 0) * w;
      cur.leads_meta += Number(camp.leads || 0) * w;
      map.set(link.pipeline_id, cur);
    }

    for (const stat of leadStats) {
      if (!allowedPipelineIds.has(stat.pipeline_id)) continue;
      const cur = map.get(stat.pipeline_id) || empty(stat.pipeline_id);
      cur.leads_crm += stat.total;
      cur.won += stat.won;
      cur.won_value += stat.won_value;
      map.set(stat.pipeline_id, cur);
    }

    for (const ms of meetingStats) {
      if (!allowedPipelineIds.has(ms.pipeline_id)) continue;
      const cur = map.get(ms.pipeline_id) || empty(ms.pipeline_id);
      cur.meetings_scheduled += ms.scheduled;
      cur.meetings_realized += ms.realized;
      map.set(ms.pipeline_id, cur);
    }

    return Array.from(map.values()).map((r) => ({
      ...r,
      cpl: safeDiv(r.spend, r.leads_crm || r.leads_meta),
      cac: safeDiv(r.spend, r.won),
      roas: safeDiv(r.won_value, r.spend),
      cost_per_scheduled: safeDiv(r.spend, r.meetings_scheduled),
      cost_per_realized: safeDiv(r.spend, r.meetings_realized),
    })).sort((a, b) => b.spend - a.spend);
  }, [campaigns, links, pipelines, leadStats, meetingStats]);

  const meetingTotals = useMemo(() => {
    const sched = perPipeline.reduce((s, r) => s + r.meetings_scheduled, 0);
    const real = perPipeline.reduce((s, r) => s + r.meetings_realized, 0);
    return {
      scheduled: sched,
      realized: real,
      cost_per_scheduled: safeDiv(totals.spend, sched),
      cost_per_realized: safeDiv(totals.spend, real),
    };
  }, [perPipeline, totals.spend]);

  // CAC e ROAS gerais a partir das vendas/receita do CRM (somatório por funil)
  const crmTotals = useMemo(() => {
    const won = perPipeline.reduce((s, r) => s + r.won, 0);
    const wonValue = perPipeline.reduce((s, r) => s + r.won_value, 0);
    return {
      won,
      won_value: wonValue,
      cac: safeDiv(totals.spend, won),
      roas: safeDiv(wonValue, totals.spend),
      ticket_medio: safeDiv(wonValue, won),
    };
  }, [perPipeline, totals.spend]);

  // Top campanhas / criativos por gasto
  const topCampaigns = [...campaigns].sort((a, b) => Number(b.spend) - Number(a.spend)).slice(0, 10);
  const topAds = [...ads].sort((a, b) => Number(b.spend) - Number(a.spend)).slice(0, 12);

  // Atribuição direta por anúncio (via meta_ad_id no lead)
  const perAd = useMemo(() => {
    type Row = {
      meta_ad_id: string; ad_name: string; campaign_name: string;
      spend: number; leads: number; won: number; won_value: number;
    };
    const adMeta = new Map<string, { name: string; campaign_name: string; spend: number }>();
    for (const a of ads) {
      const cur = adMeta.get(a.ad_id) || { name: a.ad_name || a.ad_id, campaign_name: a.campaign_name || "", spend: 0 };
      cur.spend += Number(a.spend || 0);
      adMeta.set(a.ad_id, cur);
    }
    const rowMap = new Map<string, Row>();
    for (const s of adLeadStats) {
      const meta = adMeta.get(s.meta_ad_id);
      const cur = rowMap.get(s.meta_ad_id) || {
        meta_ad_id: s.meta_ad_id,
        ad_name: meta?.name || s.meta_ad_id,
        campaign_name: meta?.campaign_name || "",
        spend: meta?.spend || 0,
        leads: 0, won: 0, won_value: 0,
      };
      cur.leads += s.total;
      cur.won += s.won;
      cur.won_value += s.won_value;
      rowMap.set(s.meta_ad_id, cur);
    }
    return Array.from(rowMap.values())
      .map((r) => ({
        ...r,
        cpl: safeDiv(r.spend, r.leads),
        cac: safeDiv(r.spend, r.won),
        roas: safeDiv(r.won_value, r.spend),
      }))
      .sort((a, b) => b.leads - a.leads);
  }, [adLeadStats, ads]);

  // Diagnóstico de cobertura
  const diag = diagnostics;
  const coverageAd = diag && diag.total_leads > 0 ? (diag.with_ad_id / diag.total_leads) * 100 : 0;
  const coverageCampaign = diag && diag.total_leads > 0 ? (diag.with_campaign_id / diag.total_leads) * 100 : 0;
  const coverageUtm = diag && diag.total_leads > 0 ? (diag.with_any_utm / diag.total_leads) * 100 : 0;
  const coverageStatus = coverageAd >= 70 ? "good" : coverageAd >= 30 ? "warn" : "bad";

  return (
    <div className="space-y-6">
      {/* KPIs gerais */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-3">
        <KPI icon={DollarSign} label="Investimento" value={fmtBRL(totals.spend)} gradient="from-blue-500 to-indigo-600" />
        <KPI icon={Eye} label="Impressões" value={fmtInt(totals.impressions)} gradient="from-violet-500 to-purple-600" />
        <KPI icon={MousePointerClick} label="Cliques" value={fmtInt(totals.clicks)} gradient="from-cyan-500 to-sky-600" />
        <KPI icon={Users} label="Leads (CRM atual)" value={fmtInt(crmLeadTotals.total)} gradient="from-emerald-500 to-green-600" hint={`${fmtInt(totals.leads)} leads Meta`} />
        <KPI icon={TrendingDown} label="CPL" value={fmtBRL(totals.cpl)} gradient="from-amber-500 to-orange-600" hint="Custo por Lead" />
        <KPI icon={CalendarClock} label="Custo / Reun. Agendada" value={fmtBRL(meetingTotals.cost_per_scheduled)} gradient="from-sky-500 to-blue-600" hint={`${fmtInt(meetingTotals.scheduled)} agendadas`} />
        <KPI icon={CalendarCheck} label="Custo / Reun. Realizada" value={fmtBRL(meetingTotals.cost_per_realized)} gradient="from-teal-500 to-cyan-600" hint={`${fmtInt(meetingTotals.realized)} realizadas`} />
        <KPI icon={ShoppingCart} label="Vendas" value={fmtInt(crmTotals.won)} gradient="from-emerald-500 to-teal-600" hint="Vendas no período" />
        <KPI icon={Banknote} label="Faturamento" value={fmtBRL(crmTotals.won_value)} gradient="from-green-500 to-emerald-600" hint="Total vendido" />
        <KPI icon={Target} label="CAC" value={fmtBRL(crmTotals.cac)} gradient="from-rose-500 to-red-600" hint={`${fmtInt(crmTotals.won)} vendas`} />
        <KPI icon={Receipt} label="Ticket Médio" value={fmtBRL(crmTotals.ticket_medio)} gradient="from-indigo-500 to-purple-600" hint={fmtBRL(crmTotals.won_value)} />
        <KPI icon={TrendingUp} label="ROAS" value={`${(crmTotals.roas || 0).toFixed(2)}x`} gradient="from-green-500 to-emerald-600" />
        <KPI icon={MousePointerClick} label="CTR" value={fmtPct(totals.ctr)} gradient="from-fuchsia-500 to-pink-600" />
      </div>

      {/* Diagnóstico de Rastreamento */}
      {diag && (
        <Card className="overflow-hidden border-border/40 shadow-lg">
          <div className={`h-1 bg-gradient-to-r ${
            coverageStatus === "good" ? "from-emerald-500 to-green-600"
            : coverageStatus === "warn" ? "from-amber-500 to-orange-600"
            : "from-rose-500 to-red-600"
          }`} />
          <CardHeader className="pb-3 bg-gradient-to-br from-muted/40 to-transparent">
            <CardTitle className="flex items-center gap-2.5 text-base">
              <div className={`p-1.5 rounded-lg shadow-md bg-gradient-to-br ${
                coverageStatus === "good" ? "from-emerald-500 to-green-600"
                : coverageStatus === "warn" ? "from-amber-500 to-orange-600"
                : "from-rose-500 to-red-600"
              }`}>
                <Radar className="h-4 w-4 text-white" />
              </div>
              Diagnóstico de Rastreamento
              {coverageStatus === "good" ? (
                <Badge className="ml-2 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-0">
                  <CheckCircle2 className="h-3 w-3 mr-1" /> Saudável
                </Badge>
              ) : (
                <Badge className={`ml-2 border-0 ${
                  coverageStatus === "warn"
                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
                    : "bg-rose-500/15 text-rose-700 dark:text-rose-400"
                }`}>
                  <AlertTriangle className="h-3 w-3 mr-1" />
                  {coverageStatus === "warn" ? "Cobertura parcial" : "Cobertura baixa"}
                </Badge>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4 space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <DiagStat label="Total de Leads" value={fmtInt(diag.total_leads)} />
              <DiagStat label="Com ID do Anúncio" value={fmtInt(diag.with_ad_id)} hint={fmtPct(coverageAd)} />
              <DiagStat label="Com ID da Campanha" value={fmtInt(diag.with_campaign_id)} hint={fmtPct(coverageCampaign)} />
              <DiagStat label="Com UTM" value={fmtInt(diag.with_any_utm)} hint={fmtPct(coverageUtm)} />
              <DiagStat label="Anúncios únicos rastreados" value={fmtInt(diag.unique_ads_tracked)} />
              <DiagStat label="Campanhas únicas rastreadas" value={fmtInt(diag.unique_campaigns_tracked)} />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">Cobertura de atribuição direta (meta_ad_id)</span>
                <span className="font-semibold tabular-nums">{fmtPct(coverageAd)}</span>
              </div>
              <Progress value={coverageAd} className="h-2" />
            </div>
            {coverageStatus !== "good" && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs space-y-1">
                <p className="font-semibold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5" /> Como melhorar a cobertura
                </p>
                <p className="text-muted-foreground">
                  Configure os <strong>Parâmetros de URL</strong> em todos os seus anúncios no Meta Ads:
                </p>
                <code className="block mt-1 p-2 rounded bg-muted/60 text-[10px] break-all">
                  utm_source=facebook&utm_medium=paid&utm_campaign={"{{campaign.name}}"}&utm_content={"{{ad.name}}"}&utm_term={"{{adset.name}}"}&meta_campaign_id={"{{campaign.id}}"}&meta_adset_id={"{{adset.id}}"}&meta_ad_id={"{{ad.id}}"}
                </code>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Métricas por Funil — destaque */}
      <Card className="overflow-hidden border-border/40 shadow-lg">
        <div className="h-1 bg-gradient-to-r from-blue-500 via-violet-500 to-pink-500" />
        <CardHeader className="pb-3 bg-gradient-to-br from-muted/40 to-transparent">
          <CardTitle className="flex items-center gap-2.5 text-base">
            <div className="p-1.5 rounded-lg bg-gradient-to-br from-blue-500 to-violet-600 shadow-md">
              <Target className="h-4 w-4 text-white" />
            </div>
            Custo por Funil
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-4">
          {perPipeline.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">
              Vincule campanhas a funis para visualizar o custo por funil.
            </p>
          ) : (
            <div className="overflow-auto rounded-lg border border-border/40">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gradient-to-r from-muted/60 to-muted/20 text-xs text-muted-foreground">
                    <th className="text-left py-2.5 px-3 font-semibold">Funil</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Investido</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Leads (CRM)</th>
                    <th className="text-right py-2.5 px-3 font-semibold">CPL</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Reun. Agend.</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Custo / Agend.</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Reun. Real.</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Custo / Real.</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Vendas</th>
                    <th className="text-right py-2.5 px-3 font-semibold">CAC</th>
                    <th className="text-right py-2.5 px-3 font-semibold">ROAS</th>
                  </tr>
                </thead>
                <tbody>
                  {perPipeline.map((r, idx) => (
                    <tr
                      key={r.pipeline_id}
                      className={`border-t border-border/40 hover:bg-gradient-to-r hover:from-blue-500/5 hover:to-violet-500/5 transition-colors ${idx % 2 === 0 ? "bg-muted/10" : ""}`}
                    >
                      <td className="py-2.5 px-3 font-semibold">{r.pipeline_name}</td>
                      <td className="text-right py-2.5 px-3 tabular-nums">{fmtBRL(r.spend)}</td>
                      <td className="text-right py-2.5 px-3 tabular-nums">{fmtInt(r.leads_crm)}</td>
                      <td className="text-right py-2.5 px-3 font-semibold tabular-nums text-amber-600 dark:text-amber-400">{fmtBRL(r.cpl)}</td>
                      <td className="text-right py-2.5 px-3 tabular-nums">{fmtInt(r.meetings_scheduled)}</td>
                      <td className="text-right py-2.5 px-3 font-semibold tabular-nums text-sky-600 dark:text-sky-400">{fmtBRL(r.cost_per_scheduled)}</td>
                      <td className="text-right py-2.5 px-3 tabular-nums">{fmtInt(r.meetings_realized)}</td>
                      <td className="text-right py-2.5 px-3 font-semibold tabular-nums text-teal-600 dark:text-teal-400">{fmtBRL(r.cost_per_realized)}</td>
                      <td className="text-right py-2.5 px-3 tabular-nums">{fmtInt(r.won)}</td>
                      <td className="text-right py-2.5 px-3 font-semibold tabular-nums text-rose-600 dark:text-rose-400">{fmtBRL(r.cac)}</td>
                      <td className="text-right py-2.5 px-3">
                        <Badge
                          className={`tabular-nums border-0 ${
                            r.roas >= 1
                              ? "bg-gradient-to-r from-emerald-500 to-green-600 text-white"
                              : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {r.roas.toFixed(2)}x
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Comparativo de Performance (Funis × Campanhas) */}
      <CRMTrafficCompare
        campaigns={campaigns}
        links={links}
        pipelines={pipelines}
        leadStats={leadStats}
        meetingStats={meetingStats}
      />

      {/* Drill-down */}
      <Tabs defaultValue="roasreal" className="w-full">
        <TabsList className="bg-muted/40 backdrop-blur-sm flex-wrap h-auto">
          <TabsTrigger value="roasreal" className="gap-1.5 data-[state=active]:bg-gradient-to-br data-[state=active]:from-amber-500 data-[state=active]:to-red-600 data-[state=active]:text-white data-[state=active]:shadow-md">
            ROAS real
          </TabsTrigger>
          <TabsTrigger value="campaigns" className="gap-1.5 data-[state=active]:bg-gradient-to-br data-[state=active]:from-blue-500 data-[state=active]:to-violet-600 data-[state=active]:text-white data-[state=active]:shadow-md">
            <Layers className="h-3.5 w-3.5" /> Campanhas
          </TabsTrigger>
          <TabsTrigger value="adsets" className="gap-1.5 data-[state=active]:bg-gradient-to-br data-[state=active]:from-cyan-500 data-[state=active]:to-blue-600 data-[state=active]:text-white data-[state=active]:shadow-md">
            <Layers className="h-3.5 w-3.5" /> Conjuntos
          </TabsTrigger>
          <TabsTrigger value="creatives" className="gap-1.5 data-[state=active]:bg-gradient-to-br data-[state=active]:from-fuchsia-500 data-[state=active]:to-pink-600 data-[state=active]:text-white data-[state=active]:shadow-md">
            <ImageIcon className="h-3.5 w-3.5" /> Criativos
          </TabsTrigger>
          <TabsTrigger value="byad" className="gap-1.5 data-[state=active]:bg-gradient-to-br data-[state=active]:from-emerald-500 data-[state=active]:to-teal-600 data-[state=active]:text-white data-[state=active]:shadow-md">
            <Megaphone className="h-3.5 w-3.5" /> Por Anúncio (Direto)
          </TabsTrigger>
        </TabsList>

        <TabsContent value="roasreal" className="mt-4">
          <RealRoasByAd />
        </TabsContent>

        <TabsContent value="campaigns" className="mt-4">
          <Card className="overflow-hidden border-border/40 shadow-md">
            <div className="h-1 bg-gradient-to-r from-blue-500 to-violet-600" />
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-gradient-to-br from-blue-500 to-violet-600 shadow-md">
                  <Layers className="h-4 w-4 text-white" />
                </div>
                Top Campanhas por Investimento
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="h-72 mb-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={topCampaigns.slice(0, 8).map(c => ({
                    name: (c.campaign_name || "").slice(0, 24),
                    spend: Number(c.spend), leads: Number(c.leads),
                  }))}>
                    <defs>
                      <linearGradient id="spendGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#3b82f6" stopOpacity={1} />
                        <stop offset="100%" stopColor="#8b5cf6" stopOpacity={0.8} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} angle={-25} textAnchor="end" height={70} stroke="hsl(var(--muted-foreground))" />
                    <YAxis tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
                    <Tooltip
                      formatter={(v: any, k: string) => k === "spend" ? fmtBRL(Number(v)) : fmtInt(Number(v))}
                      contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: 8 }}
                    />
                    <Bar dataKey="spend" fill="url(#spendGradient)" name="Investido" radius={[8, 8, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <CampaignTable campaigns={topCampaigns} />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="adsets" className="mt-4">
          <Card className="overflow-hidden border-border/40 shadow-md">
            <div className="h-1 bg-gradient-to-r from-cyan-500 to-blue-600" />
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-gradient-to-br from-cyan-500 to-blue-600 shadow-md">
                  <Layers className="h-4 w-4 text-white" />
                </div>
                Conjuntos de Anúncios
              </CardTitle>
            </CardHeader>
            <CardContent>
              <AdsetTable adsets={adsets.slice(0, 30)} />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="creatives" className="mt-4">
          <Card className="overflow-hidden border-border/40 shadow-md">
            <div className="h-1 bg-gradient-to-r from-fuchsia-500 to-pink-600" />
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-gradient-to-br from-fuchsia-500 to-pink-600 shadow-md">
                  <ImageIcon className="h-4 w-4 text-white" />
                </div>
                Top Criativos
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {topAds.map((ad) => {
                  const cpl = safeDiv(Number(ad.spend), Number(ad.leads));
                  const cac = safeDiv(Number(ad.spend), Number(ad.conversions));
                  return (
                    <div key={ad.id} className="group rounded-xl border border-border/40 overflow-hidden bg-card hover:shadow-xl hover:-translate-y-0.5 transition-all duration-300">
                      <div className="aspect-video bg-gradient-to-br from-muted to-muted/40 overflow-hidden flex items-center justify-center relative">
                        {ad.creative_thumbnail_url ? (
                          <img src={ad.creative_thumbnail_url} alt={ad.ad_name || ""} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                        ) : (
                          <ImageIcon className="h-10 w-10 text-muted-foreground/40" />
                        )}
                      </div>
                      <div className="p-3 space-y-2">
                        <p className="text-sm font-semibold truncate">{ad.ad_name}</p>
                        <p className="text-[10px] text-muted-foreground truncate">{ad.campaign_name}</p>
                        <div className="grid grid-cols-3 gap-1 text-[10px]">
                          <Mini label="Gasto" value={fmtBRL(Number(ad.spend))} />
                          <Mini label="CPL" value={fmtBRL(cpl)} />
                          <Mini label="CAC" value={fmtBRL(cac)} />
                          <Mini label="Cliques" value={fmtInt(Number(ad.clicks))} />
                          <Mini label="CTR" value={fmtPct(Number(ad.ctr))} />
                          <Mini label="Leads" value={fmtInt(Number(ad.leads))} />
                        </div>
                      </div>
                    </div>
                  );
                })}
                {topAds.length === 0 && (
                  <p className="text-sm text-muted-foreground col-span-full text-center py-6">
                    Nenhum criativo sincronizado ainda.
                  </p>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="byad" className="mt-4">
          <Card className="overflow-hidden border-border/40 shadow-md">
            <div className="h-1 bg-gradient-to-r from-emerald-500 to-teal-600" />
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 shadow-md">
                  <Megaphone className="h-4 w-4 text-white" />
                </div>
                Atribuição direta por Anúncio
                <Badge variant="outline" className="ml-2 text-[10px]">
                  via meta_ad_id
                </Badge>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {perAd.length === 0 ? (
                <div className="text-center py-8 space-y-2">
                  <p className="text-sm text-muted-foreground">
                    Nenhum lead com <code className="text-xs bg-muted px-1 rounded">meta_ad_id</code> ainda.
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Configure os Parâmetros de URL nos seus anúncios do Meta Ads para começar a rastrear.
                  </p>
                </div>
              ) : (
                <div className="overflow-auto rounded-lg border border-border/40">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-gradient-to-r from-muted/60 to-muted/20 text-xs text-muted-foreground">
                        <th className="text-left py-2.5 px-3 font-semibold">Anúncio</th>
                        <th className="text-left py-2.5 px-3 font-semibold">Campanha</th>
                        <th className="text-right py-2.5 px-3 font-semibold">Investido</th>
                        <th className="text-right py-2.5 px-3 font-semibold">Leads</th>
                        <th className="text-right py-2.5 px-3 font-semibold">CPL</th>
                        <th className="text-right py-2.5 px-3 font-semibold">Vendas</th>
                        <th className="text-right py-2.5 px-3 font-semibold">CAC</th>
                        <th className="text-right py-2.5 px-3 font-semibold">Receita</th>
                        <th className="text-right py-2.5 px-3 font-semibold">ROAS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {perAd.map((r, idx) => (
                        <tr key={r.meta_ad_id} className={`border-t border-border/40 hover:bg-emerald-500/5 transition-colors ${idx % 2 === 0 ? "bg-muted/10" : ""}`}>
                          <td className="py-2.5 px-3 font-semibold max-w-[260px] truncate" title={r.ad_name}>{r.ad_name}</td>
                          <td className="py-2.5 px-3 text-muted-foreground max-w-[200px] truncate" title={r.campaign_name}>{r.campaign_name || "—"}</td>
                          <td className="text-right py-2.5 px-3 tabular-nums">{fmtBRL(r.spend)}</td>
                          <td className="text-right py-2.5 px-3 tabular-nums">{fmtInt(r.leads)}</td>
                          <td className="text-right py-2.5 px-3 tabular-nums font-semibold text-amber-600 dark:text-amber-400">{fmtBRL(r.cpl)}</td>
                          <td className="text-right py-2.5 px-3 tabular-nums">{fmtInt(r.won)}</td>
                          <td className="text-right py-2.5 px-3 tabular-nums font-semibold text-rose-600 dark:text-rose-400">{fmtBRL(r.cac)}</td>
                          <td className="text-right py-2.5 px-3 tabular-nums">{fmtBRL(r.won_value)}</td>
                          <td className="text-right py-2.5 px-3">
                            <Badge className={`tabular-nums border-0 ${r.roas >= 1 ? "bg-gradient-to-r from-emerald-500 to-green-600 text-white" : "bg-muted text-muted-foreground"}`}>
                              {r.roas.toFixed(2)}x
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Evolução dia a dia do criativo selecionado (CPM/CPL/CTR/Frequência) */}
          <CRMCreativeEvolution ads={ads} />
        </TabsContent>
      </Tabs>
    </div>
  );
};

const KPI = ({
  icon: Icon, label, value, gradient, hint,
}: { icon: any; label: string; value: string; gradient: string; hint?: string }) => (
  <Card className="overflow-hidden border-border/40 group hover:shadow-xl hover:-translate-y-0.5 transition-all duration-300 relative">
    {/* Glow gradiente atrás */}
    <div className={`absolute inset-0 opacity-[0.03] group-hover:opacity-[0.07] transition-opacity bg-gradient-to-br ${gradient}`} />
    {/* Barra de cor no topo */}
    <div className={`h-1 bg-gradient-to-r ${gradient}`} />
    <CardContent className="p-4 relative">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold truncate">{label}</p>
          <p className="text-xl font-bold mt-1.5 tabular-nums truncate">{value}</p>
          {hint && <p className="text-[10px] text-muted-foreground mt-0.5 truncate">{hint}</p>}
        </div>
        <div className={`p-2 rounded-lg bg-gradient-to-br ${gradient} shadow-md shrink-0 group-hover:scale-110 transition-transform`}>
          <Icon className="h-4 w-4 text-white" />
        </div>
      </div>
    </CardContent>
  </Card>
);

const DiagStat = ({ label, value, hint }: { label: string; value: string; hint?: string }) => (
  <div className="rounded-lg border border-border/40 bg-muted/20 p-3">
    <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold truncate">{label}</p>
    <p className="text-lg font-bold mt-1 tabular-nums truncate">{value}</p>
    {hint && <p className="text-[10px] text-muted-foreground mt-0.5 tabular-nums">{hint}</p>}
  </div>
);

const Mini = ({ label, value }: { label: string; value: string }) => (
  <div className="bg-muted/40 rounded p-1.5">
    <p className="text-muted-foreground">{label}</p>
    <p className="font-semibold truncate">{value}</p>
  </div>
);

const CampaignTable = ({ campaigns }: { campaigns: CRMMetaCampaign[] }) => (
  <div className="overflow-auto">
    <table className="w-full text-xs">
      <thead>
        <tr className="border-b text-muted-foreground">
          <th className="text-left py-2 px-2">Campanha</th>
          <th className="text-right py-2 px-2">Status</th>
          <th className="text-right py-2 px-2">Gasto</th>
          <th className="text-right py-2 px-2">Impr.</th>
          <th className="text-right py-2 px-2">Cliques</th>
          <th className="text-right py-2 px-2">CTR</th>
          <th className="text-right py-2 px-2">CPC</th>
          <th className="text-right py-2 px-2">Leads</th>
          <th className="text-right py-2 px-2">CPL</th>
        </tr>
      </thead>
      <tbody>
        {campaigns.map((c) => {
          const cpl = safeDiv(Number(c.spend), Number(c.leads));
          return (
            <tr key={c.id} className="border-b border-border/40 hover:bg-muted/30">
              <td className="py-2 px-2 max-w-xs truncate">{c.campaign_name}</td>
              <td className="text-right py-2 px-2">
                <Badge variant={c.status === "ACTIVE" ? "default" : "secondary"} className="text-[9px]">
                  {c.status}
                </Badge>
              </td>
              <td className="text-right py-2 px-2 font-semibold">{fmtBRL(Number(c.spend))}</td>
              <td className="text-right py-2 px-2">{fmtInt(Number(c.impressions))}</td>
              <td className="text-right py-2 px-2">{fmtInt(Number(c.clicks))}</td>
              <td className="text-right py-2 px-2">{fmtPct(Number(c.ctr))}</td>
              <td className="text-right py-2 px-2">{fmtBRL(Number(c.cpc))}</td>
              <td className="text-right py-2 px-2">{fmtInt(Number(c.leads))}</td>
              <td className="text-right py-2 px-2 font-semibold">{fmtBRL(cpl)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  </div>
);

const AdsetTable = ({ adsets }: { adsets: CRMMetaAdset[] }) => (
  <div className="overflow-auto">
    <table className="w-full text-xs">
      <thead>
        <tr className="border-b text-muted-foreground">
          <th className="text-left py-2 px-2">Conjunto</th>
          <th className="text-left py-2 px-2">Campanha</th>
          <th className="text-right py-2 px-2">Gasto</th>
          <th className="text-right py-2 px-2">Cliques</th>
          <th className="text-right py-2 px-2">CTR</th>
          <th className="text-right py-2 px-2">CPC</th>
          <th className="text-right py-2 px-2">Leads</th>
          <th className="text-right py-2 px-2">CPL</th>
        </tr>
      </thead>
      <tbody>
        {adsets.map((a) => {
          const cpl = safeDiv(Number(a.spend), Number(a.leads));
          return (
            <tr key={a.id} className="border-b border-border/40 hover:bg-muted/30">
              <td className="py-2 px-2 max-w-[180px] truncate">{a.adset_name}</td>
              <td className="py-2 px-2 max-w-[180px] truncate text-muted-foreground">{a.campaign_name}</td>
              <td className="text-right py-2 px-2 font-semibold">{fmtBRL(Number(a.spend))}</td>
              <td className="text-right py-2 px-2">{fmtInt(Number(a.clicks))}</td>
              <td className="text-right py-2 px-2">{fmtPct(Number(a.ctr))}</td>
              <td className="text-right py-2 px-2">{fmtBRL(Number(a.cpc))}</td>
              <td className="text-right py-2 px-2">{fmtInt(Number(a.leads))}</td>
              <td className="text-right py-2 px-2 font-semibold">{fmtBRL(cpl)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  </div>
);
