// gatilhos-comerciais — avisos por EVENTO nos grupos (05/08/2026, pedido do Fabrício).
// Roda de hora em hora. Quatro gatilhos, cada um dispara UMA vez por ciclo:
//   meta_mes      → empresa cruzou 100% da meta do mês  (grupo de GESTÃO)
//   meta_individual → vendedor cruzou a própria meta      (grupo de VENDEDORES)
//   meta_risco    → dia 20+, projeção abaixo de 90%       (grupo de GESTÃO)
//   recorde       → melhor dia da história da empresa     (grupo de GESTÃO)
// Envia pela instância do MARCELO. Dedup em gatilho_comercial_log.
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const MARCELO_URL = Deno.env.get("MARCELO_REST_URL") || "https://kktocqnwlmmxjzgmnxgs.supabase.co";
const MARCELO_KEY = Deno.env.get("MARCELO_SERVICE_KEY") || "";
const supabase = createClient(SUPABASE_URL, SERVICE_KEY);

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type" };
const json = (p: unknown, s = 200) => new Response(JSON.stringify(p), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

const brl = (v: number) => "R$ " + Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (v: number) => `${Math.round(Number(v || 0))}%`;
const brToday = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const isStevo = (u: string) => (u || "").includes("stevo");

async function sendWhatsApp(jid: string, text: string): Promise<boolean> {
  let { data: inst } = await supabase.from("whatsapp_instances")
    .select("instance_name, api_url, api_key, provider_type")
    .eq("instance_name", "marceloalmeida").eq("status", "connected").maybeSingle();
  if (!inst) {
    const { data: fb } = await supabase.from("whatsapp_instances")
      .select("instance_name, api_url, api_key, provider_type").eq("status", "connected").eq("is_personal", false).limit(1).maybeSingle();
    inst = fb;
  }
  if (!inst?.api_url || !inst?.api_key) return false;
  const base = String(inst.api_url).replace(/\/manager\/?$/i, "").replace(/\/+$/g, "");
  const v2 = inst.provider_type === "manager_v2" || isStevo(base);
  const url = v2 ? `${base}/send/text` : `${base}/message/sendText/${inst.instance_name}`;
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { apikey: String(inst.api_key), "Content-Type": "application/json" },
      body: JSON.stringify({ number: jid, text }),
    });
    return r.ok;
  } catch { return false; }
}

/** Grupos do Marcelo (projeto separado) por company_id. */
async function grupos(): Promise<Map<string, { gestao?: string; vend?: string }>> {
  const out = new Map<string, { gestao?: string; vend?: string }>();
  if (!MARCELO_KEY) return out;
  try {
    const r = await fetch(`${MARCELO_URL}/rest/v1/marcelo_groups?select=company_id,group_jid,group_type,group_name&company_id=not.is.null`, {
      headers: { apikey: MARCELO_KEY, Authorization: `Bearer ${MARCELO_KEY}` },
    });
    if (!r.ok) return out;
    for (const g of await r.json()) {
      if (/cancelad|encerrad/i.test(g.group_name || "")) continue;
      const cur = out.get(g.company_id) || {};
      if (g.group_type === "gestao" && !cur.gestao) cur.gestao = g.group_jid;
      if (g.group_type === "vendedores" && !cur.vend) cur.vend = g.group_jid;
      out.set(g.company_id, cur);
    }
  } catch { /* sem grupos = não envia */ }
  return out;
}

async function jaDisparou(key: string): Promise<boolean> {
  const { data } = await supabase.from("gatilho_comercial_log").select("id").eq("dedup_key", key).maybeSingle();
  return !!data;
}
async function marcar(key: string, companyId: string, tipo: string, payload: string) {
  await supabase.from("gatilho_comercial_log").insert({ dedup_key: key, company_id: companyId, tipo, payload: payload.slice(0, 1500) });
}

// "1 dia útil" / "2 dias úteis" e "falta 1" / "faltam 2" (Fabrício, 29/10/2026: saiu "faltam 1 dias úteis")
const du = (n: number) => `${n} ${n === 1 ? "dia útil" : "dias úteis"}`;
const faltaDu = (n: number) => `${n === 1 ? "falta" : "faltam"} ${du(n)}`;

function diasUteis(y: number, m: number, ateDia: number | null, sab: boolean, dom: boolean) {
  let n = 0;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  for (let d = 1; d <= Math.min(ateDia ?? last, last); d++) {
    const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (wd === 0 && !dom) continue;
    if (wd === 6 && !sab) continue;
    n++;
  }
  return n;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const body = await req.json().catch(() => ({} as Record<string, unknown>));
  const dry = body.dry_run === true;
  const filtro = String(body.company || "").toLowerCase();
  const today = brToday();
  const [y, m] = today.split("-").map(Number);
  const ym = today.slice(0, 7);
  const ini = `${ym}-01`;
  const diaHoje = Number(today.slice(8, 10));
  const disparos: string[] = [];

  try {
    const gp = await grupos();
    const { data: companies } = await supabase.from("onboarding_companies")
      .select("id, name").eq("status", "active").neq("is_simulator", true);

    for (const c of companies || []) {
      if (filtro && !c.name.toLowerCase().includes(filtro)) continue;
      const g = gp.get(c.id);
      if (!g?.gestao && !g?.vend) continue;

      const { data: kpis } = await supabase.from("company_kpis")
        .select("id, name, kpi_type, is_main_goal").eq("company_id", c.id).eq("is_active", true);
      const fatIds = (kpis || []).filter((k) => k.kpi_type === "monetary" && (k.is_main_goal || /faturamento|receita/i.test(k.name))).map((k) => k.id);
      if (!fatIds.length) continue;

      const { data: alvos } = await supabase.from("kpi_monthly_targets")
        .select("target_value, salesperson_id").eq("company_id", c.id).eq("month_year", ym)
        .in("kpi_id", fatIds).eq("level_order", 1);
      const metaPorVend = new Map<string, number>();
      let metaEmpresa = 0;
      for (const t of alvos || []) {
        const v = Number(t.target_value || 0);
        if (t.salesperson_id) metaPorVend.set(t.salesperson_id, (metaPorVend.get(t.salesperson_id) || 0) + v);
        else metaEmpresa += v;
      }
      if (metaEmpresa <= 0) metaEmpresa = [...metaPorVend.values()].reduce((a, b) => a + b, 0);

      const { data: ents } = await supabase.from("kpi_entries")
        .select("entry_date, value, salesperson_id").eq("company_id", c.id).in("kpi_id", fatIds)
        .gte("entry_date", ini).lte("entry_date", today).order("id").limit(20000);
      const realizado = (ents || []).reduce((s, e) => s + Number(e.value || 0), 0);
      if (realizado <= 0) continue;

      const porVend = new Map<string, number>();
      const porDia = new Map<string, number>();
      for (const e of ents || []) {
        const v = Number(e.value || 0);
        if (e.salesperson_id) porVend.set(e.salesperson_id, (porVend.get(e.salesperson_id) || 0) + v);
        porDia.set(e.entry_date, (porDia.get(e.entry_date) || 0) + v);
      }
      const { data: people } = await supabase.from("company_salespeople")
        .select("id, name, is_active").eq("company_id", c.id);
      const nome = new Map((people || []).map((p) => [p.id, String(p.name || "").trim()]));
      const ativo = new Map((people || []).map((p) => [p.id, p.is_active !== false]));

      const { data: ds } = await supabase.from("company_daily_goal_settings")
        .select("include_saturday, include_sunday").eq("company_id", c.id).maybeSingle();
      const sab = ds ? ds.include_saturday : true, dom = ds ? ds.include_sunday : false;
      const duCorridos = diasUteis(y, m, diaHoje, sab, dom);
      const duTotal = diasUteis(y, m, null, sab, dom);
      const duRest = Math.max(duTotal - duCorridos, 0);

      // ── 1. META DA EMPRESA BATIDA ──
      if (metaEmpresa > 0 && realizado >= metaEmpresa && g.gestao) {
        const key = `meta_mes:${c.id}:${ym}`;
        if (!(await jaDisparou(key))) {
          const topId = [...porVend.entries()].sort((a, b) => b[1] - a[1])[0];
          const top = topId ? nome.get(topId[0]) : null;
          const sobra = realizado - metaEmpresa;
          const L = [
            `🏆 *META DO MÊS BATIDA — ${c.name}*`,
            ``,
            `${brl(realizado)} de ${brl(metaEmpresa)} — ${pct(realizado / metaEmpresa * 100)} da meta.`,
            duRest > 0 ? `E ainda ${faltaDu(duRest)} pra fechar o mês.` : `Fechamento do mês.`,
          ];
          if (top) L.push(`Quem mais puxou: ${top.split(" ")[0]} (${brl(topId![1])}).`);
          if (duRest > 0) {
            const ritmo = realizado / Math.max(duCorridos, 1);
            L.push("", `*Agora o jogo é outro:* mantendo o ritmo de ${brl(ritmo)}/dia, o mês fecha em ${brl(realizado + ritmo * duRest)} — ${pct((realizado + ritmo * duRest) / metaEmpresa * 100)} da meta.`);
            L.push(`Meta batida no meio do mês vira relaxamento se ninguém repactuar o alvo. Qual número vocês querem fechar?`);
          } else {
            L.push("", `Fecharam ${brl(sobra)} acima. Bora manter o padrão no mês que vem.`);
          }
          const msg = L.join("\n");
          if (!dry) { if (await sendWhatsApp(g.gestao, msg)) await marcar(key, c.id, "meta_mes", msg); }
          disparos.push(`${c.name}: META BATIDA`);
        }
      }

      // ── 2. META INDIVIDUAL BATIDA (grupo de vendedores) ──
      if (g.vend) {
        for (const [spId, metaSp] of metaPorVend) {
          if (!(metaSp > 0) || ativo.get(spId) === false) continue;
          const feito = porVend.get(spId) || 0;
          if (feito < metaSp) continue;
          const key = `meta_ind:${spId}:${ym}`;
          if (await jaDisparou(key)) continue;
          const primeiro = (nome.get(spId) || "").split(" ")[0] || "Vendedor";
          const msg = `⭐ *${primeiro} bateu a meta do mês!*\n\n${pct(feito / metaSp * 100)} da meta individual` +
            (duRest > 0 ? ` — e ainda ${faltaDu(duRest)}.` : `.`) +
            `\n\nQuem é o próximo?`;
          if (!dry) { if (await sendWhatsApp(g.vend, msg)) await marcar(key, c.id, "meta_individual", msg); }
          disparos.push(`${c.name}: meta individual ${primeiro}`);
        }
      }

      // ── 3. META EM RISCO (dia 20+, projeção < 90%) ──
      if (metaEmpresa > 0 && diaHoje >= 20 && duRest > 0 && g.gestao) {
        const ritmo = realizado / Math.max(duCorridos, 1);
        const proj = ritmo * duTotal;
        const atingProj = proj / metaEmpresa * 100;
        if (atingProj < 90 && realizado < metaEmpresa) {
          const key = `meta_risco:${c.id}:${ym}`;
          if (!(await jaDisparou(key))) {
            const falta = metaEmpresa - realizado;
            const precisa = falta / duRest;
            const subir = ritmo > 0 ? ((precisa / ritmo) - 1) * 100 : 0;
            const msg = [
              `⚠️ *Meta do mês em risco — ${c.name}*`,
              ``,
              `Realizado: ${brl(realizado)} de ${brl(metaEmpresa)} (${pct(realizado / metaEmpresa * 100)})`,
              `No ritmo atual o mês fecha em ${brl(proj)} — ${pct(atingProj)} da meta.`,
              ``,
              `Faltam ${brl(falta)} em ${du(duRest)}: ${brl(precisa)}/dia, ${pct(subir)} acima do ritmo de hoje.`,
              subir > 50
                ? `Nessa altura do mês, esforço extra não fecha esse gap. Precisa de ação nova: reativação de base, campanha relâmpago ou repactuação da meta.`
                : `Dá pra virar, mas só com foco nos próximos dias — cada dia perdido aumenta o que sobra pro final.`,
            ].join("\n");
            if (!dry) { if (await sendWhatsApp(g.gestao, msg)) await marcar(key, c.id, "meta_risco", msg); }
            disparos.push(`${c.name}: META EM RISCO`);
          }
        }
      }

      // ── 4. RECORDE: melhor dia da história ──
      const hojeValor = porDia.get(today) || 0;
      if (hojeValor > 0 && g.gestao) {
        const { data: hist } = await supabase.from("kpi_entries")
          .select("entry_date, value").eq("company_id", c.id).in("kpi_id", fatIds)
          .lt("entry_date", today).order("id").limit(20000);
        const antes = new Map<string, number>();
        for (const e of hist || []) antes.set(e.entry_date, (antes.get(e.entry_date) || 0) + Number(e.value || 0));
        const recordeAnterior = Math.max(0, ...antes.values());
        // exige base histórica pra não celebrar o 2º dia de uso do sistema
        if (antes.size >= 20 && hojeValor > recordeAnterior) {
          const key = `recorde_dia:${c.id}:${today}`;
          if (!(await jaDisparou(key))) {
            const msg = [
              `🚀 *Melhor dia da história — ${c.name}*`,
              ``,
              `Hoje: ${brl(hojeValor)}`,
              `Recorde anterior: ${brl(recordeAnterior)} (+${pct((hojeValor / recordeAnterior - 1) * 100)})`,
              ``,
              `O que foi feito diferente hoje? Vale mapear e repetir — recorde que ninguém entende não vira processo.`,
            ].join("\n");
            if (!dry) { if (await sendWhatsApp(g.gestao, msg)) await marcar(key, c.id, "recorde", msg); }
            disparos.push(`${c.name}: RECORDE ${brl(hojeValor)}`);
          }
        }
      }
    }
    return json({ ok: true, dry_run: dry, today, disparos });
  } catch (e) {
    return json({ error: String(e).slice(0, 400) }, 500);
  }
});
