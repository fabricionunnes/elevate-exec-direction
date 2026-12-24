// rdstation-sync: traz as vendas ganhas do RD Station CRM (API v1) pros KPIs
// "Vendas" e "Faturamento" do cliente, por vendedora e por dia de fechamento.
// Token no Vault (rdstation_token_*), lido só pela service_role.
// Empresas em rdstation_sync_configs (24/12/2026: antes a empresa era fixa no código).
// Entradas:
//   webhook do RD (body com event_name) → sincroniza na hora, em segundo plano
//   { action: "webhooks" }   → lista os avisos cadastrados no RD
//   { action: "setup" }      → cadastra no RD os avisos de negócio criado/atualizado
//   { days?, since?, until?, dry_run?, company_id? } → sincroniza (cron)
// No fim de cada rodada grava o status da ligação em cockpit_fontes (com ou sem venda nova).
// A resposta traz só contagens, nunca valores nem o token.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const TAG = "[RDSTATION]";
type Config = {
  id: string; label: string; company_id: string; secret: string;
  kpi_vendas: string; kpi_faturamento: string;
  // antes disso o CRM pode ter negócios antigos importados como ganhos (Brasil Importex: 04/11 e 09/11/2026)
  desde: string | null;
};

// deno-lint-ignore no-explicit-any
async function carregarConfigs(db: any, companyId?: string): Promise<Config[]> {
  let q = db.from("rdstation_sync_configs")
    .select("id, label, company_id, secret_name, kpi_vendas, kpi_faturamento, desde, enabled")
    .not("kpi_vendas", "is", null).not("kpi_faturamento", "is", null);
  q = companyId ? q.eq("company_id", companyId) : q.eq("enabled", true);
  const { data, error } = await q.order("created_at");
  if (error) throw new Error(`configs: ${error.message}`);
  // deno-lint-ignore no-explicit-any
  return (data || []).map((c: any) => ({
    id: c.id, label: c.label || c.company_id, company_id: c.company_id, secret: c.secret_name,
    kpi_vendas: c.kpi_vendas, kpi_faturamento: c.kpi_faturamento, desde: c.desde || null,
  }));
}

// status da ligação pro Cockpit (vigia e "até quando os números valem"); falha aqui nunca derruba a sync
// deno-lint-ignore no-explicit-any
async function registrarFonte(db: any, company: string, ok: boolean, erro?: string, detalhe?: unknown) {
  try {
    const { error } = await db.rpc("cockpit_fonte_registrar", {
      p_company: company, p_sistema: "rdstation", p_rotina: "vendas", p_ok: ok, p_erro: erro ?? null, p_detalhe: detalhe ?? null,
    });
    if (error) console.error("[rdstation-sync] cockpit_fonte_registrar:", error.message);
  } catch (e) { console.error("[rdstation-sync] cockpit_fonte_registrar:", String(e)); }
}

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const norm = (s: string) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const brDate = (iso: string) => new Date(new Date(iso).getTime() - 3 * 3600000).toISOString().slice(0, 10);

async function rd(path: string, token: string, params: Record<string, string> = {}, body?: unknown) {
  const qs = new URLSearchParams({ token, ...params });
  const r = await fetch(`https://crm.rdstation.com/api/v1/${path}?${qs}`, body
    ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
    : undefined);
  const text = await r.text();
  if (!r.ok) throw new Error(`RD Station ${r.status} em ${path}: ${text.split(token).join("***").slice(0, 300)}`);
  return JSON.parse(text);
}

// deno-lint-ignore no-explicit-any
async function tokenDe(db: any, cfg: Config): Promise<string> {
  const { data, error } = await db.rpc("rdstation_segredo", { p_nome: cfg.secret });
  if (error) throw new Error(`cofre: ${error.message}`);
  if (!data) throw new Error(`token ausente no cofre (${cfg.secret})`);
  return String(data).trim();
}

// deno-lint-ignore no-explicit-any
async function sync(db: any, cfg: Config, since: string, until: string, dry: boolean) {
  if (cfg.desde && since < cfg.desde) since = cfg.desde;
  const token = await tokenDe(db, cfg);
  const { data: sellers, error: sErr } = await db.from("company_salespeople")
    .select("id, name, unit_id, team_id, sector_id").eq("company_id", cfg.company_id);
  if (sErr) throw new Error(`vendedoras: ${sErr.message}`);
  const byFirst = (n: string) => (sellers || []).find((s: { name: string }) => norm(s.name).split(" ")[0] === norm(n).split(" ")[0]);

  // deno-lint-ignore no-explicit-any
  const deals: any[] = [];
  for (let page = 1; page <= 100; page++) {
    const d = await rd("deals", token, {
      win: "true", closed_at_period: "true",
      start_date: `${since}T00:00:00`, end_date: `${until}T23:59:59`,
      page: String(page), limit: "200",
    });
    deals.push(...(d.deals || []));
    if (!d.has_more) break;
  }

  const agg = new Map<string, { sp: string; kpi: string; date: string; value: number }>();
  const add = (sp: string, kpi: string, date: string, v: number) => {
    const k = `${sp}|${kpi}|${date}`;
    const c = agg.get(k) || { sp, kpi, date, value: 0 };
    c.value = Math.round((c.value + v) * 100) / 100;
    agg.set(k, c);
  };
  const semVendedora = new Set<string>();
  const vistos = new Set<string>();
  let contados = 0, semValor = 0;
  for (const deal of deals) {
    const id = String(deal.id || deal._id);
    if (vistos.has(id)) continue;
    vistos.add(id);
    if (deal.win !== true || !deal.closed_at) continue;
    const date = brDate(deal.closed_at);
    if (date < since || date > until) continue;
    const sp = byFirst(deal.user?.name || "");
    if (!sp) { semVendedora.add(deal.user?.name || "(sem responsável)"); continue; }
    const valor = Number(deal.amount_total) || 0;
    if (!valor) semValor++;
    contados++;
    add(sp.id, cfg.kpi_vendas, date, 1);
    add(sp.id, cfg.kpi_faturamento, date, valor);
  }
  const resumo = { ok: true, since, until, ganhos_lidos: deals.length, ganhos_contados: contados, sem_valor: semValor, responsaveis_nao_mapeados: [...semVendedora] };
  if (dry) return { ...resumo, dry_run: true };

  // o CRM é a fonte: apaga só o que este sync gravou na janela e regrava
  const { error: dErr } = await db.from("kpi_entries").delete().eq("company_id", cfg.company_id)
    .like("observations", "[RDSTATION]%").gte("entry_date", since).lte("entry_date", until);
  if (dErr) throw new Error(`limpeza: ${dErr.message}`);
  const rows = [...agg.values()].map((a) => {
    const s = (sellers || []).find((x: { id: string }) => x.id === a.sp);
    return {
      company_id: cfg.company_id, kpi_id: a.kpi, salesperson_id: a.sp, entry_date: a.date, value: a.value,
      unit_id: s?.unit_id ?? null, team_id: s?.team_id ?? null, sector_id: s?.sector_id ?? null,
      observations: `${TAG} sync automático do RD Station`,
    };
  });
  if (rows.length) {
    const { error } = await db.from("kpi_entries").upsert(rows, { onConflict: "salesperson_id,kpi_id,entry_date" });
    if (error) throw new Error(`gravação: ${error.message}`);
  }
  return { ...resumo, lancamentos: rows.length };
}

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({}));
  const data = /^\d{4}-\d{2}-\d{2}$/;
  const days = Math.min(Math.max(Number(body.days) || 45, 1), 400);
  const until = data.test(body.until) ? body.until : brDate(new Date().toISOString());
  const since = data.test(body.since) ? body.since : brDate(new Date(Date.now() - days * 86400000).toISOString());

  const rodar = async () => {
    const results: Record<string, unknown> = {};
    let configs: Config[];
    try {
      configs = await carregarConfigs(db, typeof body.company_id === "string" ? body.company_id : undefined);
    } catch (e) {
      const msg = String((e as Error)?.message || e);
      console.error(`[rdstation-sync] ${msg}`);
      return { ok: false, error: msg };
    }
    for (const cfg of configs) {
      try {
        if (body.action === "webhooks" || body.action === "setup") {
          const token = await tokenDe(db, cfg);
          const lista = await rd("webhooks", token);
          // deno-lint-ignore no-explicit-any
          const atuais: any[] = Array.isArray(lista) ? lista : (lista.webhooks || []);
          const url = `${Deno.env.get("SUPABASE_URL")}/functions/v1/rdstation-sync`;
          const criados: string[] = [];
          const erros: string[] = [];
          if (body.action === "setup") {
            for (const event_type of ["crm_deal_created", "crm_deal_updated"]) {
              if (atuais.some((w) => w.url === url && w.event_type === event_type)) continue;
              try {
                await rd("webhooks", token, {}, {
                  entity_type: "deal", event_type, url, http_method: "POST",
                  auth_header: "Authorization", auth_key: req.headers.get("authorization"),
                });
                criados.push(event_type);
              } catch (e) { erros.push(String((e as Error).message).replace(/Bearer [\w.\-]+/g, "Bearer ***")); }
            }
          }
          results[cfg.label] = { ok: !erros.length, ja_existiam: atuais.map((w) => ({ event_type: w.event_type, nosso: w.url === url })), criados, erros };
        } else {
          const r = await sync(db, cfg, since, until, !!body.dry_run);
          results[cfg.label] = r;
          if (!body.dry_run) {
            await registrarFonte(db, cfg.company_id, true, undefined, { ganhos_contados: r.ganhos_contados, lancamentos: (r as { lancamentos?: number }).lancamentos ?? 0 });
            await db.from("rdstation_sync_configs").update({ last_run_at: new Date().toISOString(), last_result: r, updated_at: new Date().toISOString() }).eq("id", cfg.id);
          }
        }
      } catch (e) {
        const msg = String((e as Error)?.message || e);
        console.error(`[rdstation-sync] ${cfg.label}: ${msg}`);
        results[cfg.label] = { ok: false, error: msg };
        if (!body.dry_run && body.action !== "webhooks" && body.action !== "setup") {
          await registrarFonte(db, cfg.company_id, false, msg);
          await db.from("rdstation_sync_configs").update({ last_run_at: new Date().toISOString(), last_result: { ok: false, error: msg } }).eq("id", cfg.id);
        }
      }
    }
    console.log("[rdstation-sync]", body.event_name || body.action || "cron", JSON.stringify(results).slice(0, 500));
    return results;
  };

  // aviso do RD: responde na hora e sincroniza em segundo plano
  if (body.event_name) {
    const p = rodar();
    // deno-lint-ignore no-explicit-any
    const rt = (globalThis as any).EdgeRuntime;
    if (rt?.waitUntil) rt.waitUntil(p); else await p;
    return json({ ok: true });
  }
  return json({ empresas: await rodar() });
});
