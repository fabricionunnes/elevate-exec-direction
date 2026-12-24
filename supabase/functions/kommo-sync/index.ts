// kommo-sync: preenche automaticamente os KPIs de clientes que usam o Kommo
// (ex-amoCRM). Mesma régua das outras integrações (Agendor/Bitrix/Datacrazy):
// conta FLUXO do funil — quantos leads entraram em cada etapa mapeada, no dia em
// que entraram, por vendedor (responsável do lead) — mais leads criados, ganhos
// (com valor) e perdidos. Grava o consolidado em kpi_entries com a tag [KOMMO].
//
// O Kommo guarda o histórico de mudança de etapa em /api/v4/events
// (lead_status_changed, lead_added), então não precisa de foto: cada rodada relê
// a janela inteira e SUBSTITUI os lançamentos dos KPIs sincronizados dos
// vendedores mapeados dentro da janela (Kommo é a fonte da verdade).
// Um lead conta uma vez por KPI dentro da janela (funil: quantos passaram).
//
// Config por empresa em kommo_sync_configs (subdomínio, secret do token de longa
// duração, kpi_map, user_overrides). Token nunca sai na resposta/log.
//
// Entradas:
//   { action: "ping", company_id }      → confere token (conta + usuários)
//   { action: "users", company_id }     → usuários do Kommo x vendedores do Nexus
//   { action: "pipelines", company_id } → funis e etapas (pra montar o kpi_map)
//   { action: "sync", company_id?, days?, since?, until?, dry_run? } → sincroniza (todas as
//        empresas habilitadas sem company_id — é o que o cron chama)
//
// Cockpit do Diretor (24/12/2026): no fim de cada rodada grava o status da ligação em
// cockpit_fontes (todas as empresas, com ou sem venda nova). Só para empresas com projeto do
// Cockpit em andamento, lê também os negócios em aberto com valor e grava em cockpit_orcamentos
// (sem nome do lead nem do comprador). Os KPIs importados não mudam.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type"
};
const TAG = "[KOMMO]";
const OBS = `${TAG} sync automático do Kommo`;
const WON = 142, LOST = 143;
function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      ...cors,
      "Content-Type": "application/json"
    }
  });
}
function norm(s) {
  return (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}
/** "Joselia | Consultora de Vendas" (Kommo) ↔ "Joselia" (Nexus) */ function matchByName(raw, list) {
  const target = norm(String(raw).split("|")[0]);
  if (!target) return null;
  const exact = list.filter((x)=>norm(x.name) === target);
  if (exact.length === 1) return exact[0];
  const tTok = target.split(" ").filter((t)=>t.length > 1);
  const contained = list.filter((x)=>{
    const tok = norm(x.name).split(" ").filter((t)=>t.length > 1);
    return tok.length > 0 && tok.every((t)=>tTok.includes(t));
  });
  if (contained.length === 1) return contained[0];
  const first = list.filter((x)=>norm(x.name).split(" ")[0] === tTok[0]);
  return first.length === 1 ? first[0] : null;
}
const brDate = (unix)=>new Date(unix * 1000 - 3 * 3600000).toISOString().slice(0, 10);
/** "Rosimara 12/09/26 (Gisele)" -> "Gisele"; pega o último parêntese, que é onde vai o vendedor */ function nameInParens(title) {
  const m = String(title || "").match(/\(([^()]{2,40})\)\s*$/) || String(title || "").match(/\(([^()]{2,40})\)/);
  return m ? m[1].trim() : null;
}
/** valor de um campo personalizado do lead (primeiro valor) */ function fieldValue(lead, fieldId) {
  const cf = (lead?.custom_fields_values || []).find((c)=>Number(c.field_id) === Number(fieldId));
  const v = cf?.values?.[0]?.value;
  return v === undefined || v === null ? null : String(v);
}
/** o lead passa no filtro de campo da regra? (sem filtro = passa) */ function matchField(lead, f) {
  if (!f) return true;
  const v = fieldValue(lead, f.id);
  if (!f.values?.length) return v !== null && v !== "";
  if (v === null) return false;
  return f.values.some((x)=>norm(x) === norm(v));
}
const sleep = (ms)=>new Promise((r)=>setTimeout(r, ms));
async function kommo(cfg, token, path, tries = 4) {
  const url = `https://${cfg.subdomain}.kommo.com${path}`;
  for(let i = 0; i < tries; i++){
    let resp;
    try {
      resp = await fetch(url, {
        headers: {
          Authorization: `Bearer ${token}`
        }
      });
    } catch (e) {
      // queda de conexão h2 no meio da paginação: espera e tenta de novo
      if (i === tries - 1) throw e;
      await sleep(1500 * (i + 1));
      continue;
    }
    if (resp.status === 204) return null;
    if (resp.status === 429) {
      await sleep(2000 * (i + 1));
      continue;
    }
    const text = await resp.text();
    if (!resp.ok) throw new Error(`Kommo ${resp.status} em ${path.split("?")[0]}: ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  }
  throw new Error(`Kommo: rate limit persistente em ${path.split("?")[0]}`);
}
/** pagina uma coleção do Kommo (limit até 250) */ async function kommoList(cfg, token, path, key, limit = 250, maxPages = 400) {
  const out = [];
  const sep = path.includes("?") ? "&" : "?";
  for(let page = 1; page <= maxPages; page++){
    const data = await kommo(cfg, token, `${path}${sep}limit=${limit}&page=${page}`);
    const rows = data?._embedded?.[key] || [];
    out.push(...rows);
    if (rows.length < limit) break;
    await sleep(150); // 7 req/s
  }
  return out;
}
async function loadConfigs(supabase, companyId) {
  let q = supabase.from("kommo_sync_configs").select("*");
  if (companyId) q = q.eq("company_id", companyId);
  const { data, error } = await q;
  if (error) throw new Error(`configs: ${error.message}`);
  return data || [];
}
function tokenFor(cfg) {
  const t = Deno.env.get(cfg.secret_name);
  if (!t) throw new Error(`secret ${cfg.secret_name} não configurado (${cfg.label || cfg.company_id})`);
  return t.trim();
}
/** status da ligação pro Cockpit; falha aqui nunca derruba a sync */ async function registrarFonte(supabase, companyId, rotina, ok, erro = null, detalhe = null) {
  try {
    const { error } = await supabase.rpc("cockpit_fonte_registrar", {
      p_company: companyId,
      p_sistema: "kommo",
      p_rotina: rotina,
      p_ok: ok,
      p_erro: erro ?? null,
      p_detalhe: detalhe ?? null
    });
    if (error) console.error("[kommo-sync] cockpit_fonte_registrar:", error.message);
  } catch (e) {
    console.error("[kommo-sync] cockpit_fonte_registrar:", String(e));
  }
}
/** Cockpit: negócios em aberto (todas as etapas que não são ganho/perdido, funis não arquivados) com valor.
 * Grava só id, vendedor, valor, etapa e datas; nome do lead e contato ficam de fora. */ async function orcamentosCockpit(supabase, cfg, token, sellerOfLead) {
  const p = await kommo(cfg, token, "/api/v4/leads/pipelines");
  const etapas = [];
  const nomeEtapa = new Map();
  for (const x of p?._embedded?.pipelines || []){
    if (x.is_archive) continue;
    for (const st of x._embedded?.statuses || []){
      if (Number(st.id) === WON || Number(st.id) === LOST) continue;
      etapas.push([
        Number(x.id),
        Number(st.id)
      ]);
      nomeEtapa.set(`${x.id}|${st.id}`, String(st.name || ""));
    }
  }
  const leads = [];
  // filtro por etapa em lotes, pra URL não ficar grande demais
  for(let i = 0; i < etapas.length; i += 40){
    const qs = etapas.slice(i, i + 40).map(([pid, sid], j)=>`filter[statuses][${j}][pipeline_id]=${pid}&filter[statuses][${j}][status_id]=${sid}`).join("&");
    leads.push(...await kommoList(cfg, token, `/api/v4/leads?${qs}`, "leads"));
  }
  const vistos = new Set();
  const itens = [];
  for (const l of leads){
    const id = String(l.id);
    if (vistos.has(id) || l.closed_at || !(Number(l.price) > 0)) continue;
    vistos.add(id);
    itens.push({
      id,
      salesperson_id: sellerOfLead(l).id || null,
      vendedor_externo: l.responsible_user_id ? String(l.responsible_user_id) : null,
      valor: Number(l.price) || 0,
      situacao: nomeEtapa.get(`${l.pipeline_id}|${l.status_id}`) || null,
      aberto: true,
      criado_em: l.created_at ? new Date(Number(l.created_at) * 1000).toISOString() : null,
      ultima_mudanca: l.updated_at ? new Date(Number(l.updated_at) * 1000).toISOString() : null
    });
  }
  const { data, error } = await supabase.rpc("cockpit_orcamentos_gravar", {
    p_company: cfg.company_id,
    p_sistema: "kommo",
    p_itens: itens,
    p_desde: null
  });
  if (error) throw new Error(`orçamentos: ${error.message}`);
  return {
    lidos: leads.length,
    com_valor: itens.length,
    ...data || {}
  };
}
async function syncCompany(supabase, cfg, opts) {
  const token = tokenFor(cfg);
  const t0 = Date.now();
  const sinceStr = opts.since || new Date(Date.now() - opts.days * 86400000).toISOString().slice(0, 10);
  const sinceUnix = Math.floor(new Date(`${sinceStr}T00:00:00-03:00`).getTime() / 1000);
  const untilStr = opts.until || null;
  const untilUnix = untilStr ? Math.floor(new Date(`${untilStr}T23:59:59-03:00`).getTime() / 1000) : null;
  const toQs = untilUnix ? `&filter[created_at][to]=${untilUnix}` : "";
  // 1) usuários e vendedores
  const users = await kommoList(cfg, token, "/api/v4/users", "users");
  const userName = new Map(users.map((u)=>[
      Number(u.id),
      String(u.name || u.email || u.id)
    ]));
  const { data: sellersData, error: sErr } = await supabase.from("company_salespeople").select("id, name, unit_id, team_id, sector_id").eq("company_id", cfg.company_id);
  if (sErr) throw new Error(`sellers: ${sErr.message}`);
  const sellers = sellersData || [];
  const spById = new Map(sellers.map((s)=>[
      s.id,
      s
    ]));
  const sellerOf = new Map();
  const resolveSeller = (uid)=>{
    if (sellerOf.has(uid)) return sellerOf.get(uid);
    let id = null;
    if (Object.prototype.hasOwnProperty.call(cfg.user_overrides || {}, String(uid))) id = cfg.user_overrides[String(uid)] || null;
    else id = matchByName(userName.get(uid) || "", sellers)?.id ?? null;
    sellerOf.set(uid, id);
    return id;
  };
  // quando o CRM tem contas compartilhadas e o vendedor de verdade vai escrito no
  // título do lead — "Rosimara 12/09/26 (Gisele)" — o responsável não serve.
  const byNameCache = new Map();
  const aliases = cfg.name_aliases || {};
  const resolveSellerByName = (title)=>{
    const raw = nameInParens(title);
    if (!raw) return null;
    const key = norm(raw);
    if (byNameCache.has(key)) return byNameCache.get(key);
    let id = null;
    if (Object.prototype.hasOwnProperty.call(aliases, key)) id = aliases[key] || null;
    else id = matchByName(raw, sellers)?.id ?? null;
    byNameCache.set(key, id);
    return id;
  };
  const usaNome = cfg.seller_source === "lead_name";
  /** vendedor do lead: nome no título quando configurado, senão o responsável */ const sellerOfLead = (lead)=>{
    if (usaNome) {
      const byName = resolveSellerByName(lead?.name || "");
      if (byName) return {
        id: byName,
        quem: nameInParens(lead?.name || "") || ""
      };
    }
    const uid = Number(lead?.responsible_user_id || 0);
    const id = uid ? resolveSeller(uid) : null;
    const quem = usaNome ? nameInParens(lead?.name || "") || "(sem nome no título)" : userName.get(uid) || (uid ? `id ${uid}` : "(sem responsável)");
    return {
      id,
      quem
    };
  };
  // 2) eventos na janela: mudança de etapa + lead criado
  const rules = cfg.kpi_map || [];
  const stageEvents = await kommoList(cfg, token, `/api/v4/events?filter[type]=lead_status_changed&filter[created_at][from]=${sinceUnix}${toQs}`, "events", 100);
  const needCreated = rules.some((r)=>r.kind === "created");
  const addedEvents = needCreated ? await kommoList(cfg, token, `/api/v4/events?filter[type]=lead_added&filter[created_at][from]=${sinceUnix}${toQs}`, "events", 100) : [];
  // tempo de resposta: 1ª mensagem que o lead mandou x 1ª resposta que saiu.
  // O robô responde na hora e mascara a demora do time, então "human" ignora o
  // que saiu por automação (created_by = 0).
  const replyRules = rules.filter((r)=>r.kind === "first_reply");
  const inMsgs = replyRules.length ? await kommoList(cfg, token, `/api/v4/events?filter[type]=incoming_chat_message&filter[created_at][from]=${sinceUnix}${toQs}`, "events", 100) : [];
  const outMsgs = replyRules.length ? await kommoList(cfg, token, `/api/v4/events?filter[type]=outgoing_chat_message&filter[created_at][from]=${sinceUnix}${toQs}`, "events", 100) : [];
  // 3) leads citados (responsável, valor, funil atual)
  const leadIds = [
    ...new Set([
      ...stageEvents,
      ...addedEvents,
      ...inMsgs,
      ...outMsgs
    ].map((e)=>Number(e.entity_id)))
  ];
  const leads = new Map();
  for(let i = 0; i < leadIds.length; i += 200){
    const lote = leadIds.slice(i, i + 200);
    const qs = lote.map((id)=>`filter[id][]=${id}`).join("&");
    const data = await kommo(cfg, token, `/api/v4/leads?${qs}&limit=250`);
    for (const l of data?._embedded?.leads || [])leads.set(Number(l.id), l);
    await sleep(150);
  }
  // 4) eventos → (kpi, vendedor, dia). Um lead conta uma vez por KPI na janela.
  const counted = new Set();
  const agg = new Map();
  const unmatched = new Map();
  const porKpi = {};
  const inWindow = (d)=>d >= sinceStr && (!untilStr || d <= untilStr);
  // 25/09/2026 (Elite Mega Hair): SDR agenda mas o lead fica com outra pessoa, então o
  // agendamento caía no nome errado. Com seller_source "event_author" (na config ou na
  // regra do KPI) o crédito vai pra quem EXECUTOU a ação. Ação feita por automação
  // (created_by = 0) ou autor sem cadastro cai no responsável, como antes.
  const credit = (leadId, rule, date, lead, autorUid)=>{
    const k = `${leadId}|${rule.kpi_id}`;
    if (counted.has(k) || !inWindow(date)) return;
    if (!matchField(lead, rule.field)) return;
    counted.add(k);
    const fonte = rule.seller_source || cfg.seller_source;
    let { id: spId, quem } = sellerOfLead(lead);
    if (fonte === "event_author" && Number(autorUid || 0) > 0) {
      const porAutor = resolveSeller(Number(autorUid));
      if (porAutor) {
        spId = porAutor;
        quem = userName.get(Number(autorUid)) || `id ${autorUid}`;
      }
    }
    if (!spId) {
      unmatched.set(quem, (unmatched.get(quem) || 0) + 1);
      return;
    }
    const val = rule.value === "price" ? Number(lead?.price) || 0 : 1;
    const key = `${rule.kpi_id}|${spId}|${date}`;
    const cur = agg.get(key) || {
      kpiId: rule.kpi_id,
      spId,
      date,
      value: 0
    };
    cur.value += val;
    agg.set(key, cur);
    const nm = rule.kpi_name || rule.kpi_id;
    const r = porKpi[nm] || {
      leads: 0,
      valor: 0
    };
    r.leads++;
    r.valor += val;
    porKpi[nm] = r;
  };
  for (const e of addedEvents){
    const lead = leads.get(Number(e.entity_id));
    if (!lead) continue;
    const date = brDate(Number(e.created_at));
    for (const rule of rules){
      if (rule.kind !== "created") continue;
      if (rule.pipelines?.length && !rule.pipelines.includes(Number(lead.pipeline_id))) continue;
      credit(Number(e.entity_id), rule, date, lead, e.created_by);
    }
  }
  // ordem cronológica pra "uma vez por KPI" pegar a primeira entrada
  stageEvents.sort((a, b)=>Number(a.created_at) - Number(b.created_at));
  for (const e of stageEvents){
    const lead = leads.get(Number(e.entity_id));
    if (!lead) continue;
    const after = e.value_after?.[0]?.lead_status;
    if (!after) continue;
    const pid = Number(after.pipeline_id), sid = Number(after.id);
    const date = brDate(Number(e.created_at));
    for (const rule of rules){
      if (rule.kind === "stage" && (rule.stages || []).some((s)=>Number(s.pipeline_id) === pid && Number(s.status_id) === sid)) credit(Number(e.entity_id), rule, date, lead, e.created_by);
      if (rule.kind === "won" && sid === WON && (!rule.pipelines?.length || rule.pipelines.includes(pid))) credit(Number(e.entity_id), rule, date, lead, e.created_by);
      if (rule.kind === "lost" && sid === LOST && (!rule.pipelines?.length || rule.pipelines.includes(pid))) credit(Number(e.entity_id), rule, date, lead, e.created_by);
    }
  }
  // tempo de resposta: por lead, 1ª mensagem recebida x 1ª resposta depois dela
  const tempos = [];
  if (replyRules.length) {
    const primeiraEntrada = new Map();
    for (const e of inMsgs){
      const id = Number(e.entity_id), t = Number(e.created_at);
      const atual = primeiraEntrada.get(id);
      if (atual === undefined || t < atual) primeiraEntrada.set(id, t);
    }
    const saidas = new Map();
    for (const e of outMsgs){
      const id = Number(e.entity_id);
      const arr = saidas.get(id) || [];
      arr.push({
        t: Number(e.created_at),
        bot: Number(e.created_by || 0) === 0
      });
      saidas.set(id, arr);
    }
    for (const [leadId, t0] of primeiraEntrada){
      const lead = leads.get(leadId);
      if (!lead) continue;
      for (const rule of replyRules){
        const humano = (rule.reply_by || "human") === "human";
        const cand = (saidas.get(leadId) || []).filter((x)=>x.t >= t0 && (!humano || !x.bot));
        if (!cand.length) continue;
        const minutos = (Math.min(...cand.map((x)=>x.t)) - t0) / 60;
        if (rule === replyRules[0]) tempos.push(minutos);
        if (minutos <= (rule.within_minutes ?? 10)) credit(leadId, rule, brDate(t0), lead);
      }
    }
    tempos.sort((a, b)=>a - b);
  }
  const tempoResposta = tempos.length ? {
    leads_com_conversa: tempos.length,
    mediana_min: Math.round(tempos[Math.floor(tempos.length / 2)]),
    dentro_do_alvo_pct: Math.round(tempos.filter((x)=>x <= (replyRules[0]?.within_minutes ?? 10)).length / tempos.length * 100)
  } : undefined;
  const resumo = {
    ok: true,
    empresa: cfg.label,
    since: sinceStr,
    until: untilStr,
    tempo_resposta: tempoResposta,
    eventos_etapa: stageEvents.length,
    leads_criados: addedEvents.length,
    leads_lidos: leads.size,
    por_kpi: porKpi,
    nao_mapeados: Object.fromEntries(unmatched),
    ms: Date.now() - t0
  };
  if (opts.dryRun) return {
    ...resumo,
    dry_run: true,
    grupos: agg.size
  };
  // 5) substitui: apaga os KPIs sincronizados dos vendedores mapeados na janela
  //    e grava o consolidado (em lote — janela grande tem centenas de grupos)
  const kpiIds = [
    ...new Set(rules.map((r)=>r.kpi_id))
  ];
  const mappedSellers = [
    ...new Set([
      ...sellerOf.values(),
      ...byNameCache.values()
    ].filter(Boolean))
  ];
  if (mappedSellers.length && kpiIds.length) {
    let del = supabase.from("kpi_entries").delete().eq("company_id", cfg.company_id).in("kpi_id", kpiIds).in("salesperson_id", mappedSellers).gte("entry_date", sinceStr);
    if (untilStr) del = del.lte("entry_date", untilStr);
    const { error } = await del;
    if (error) throw new Error(`delete: ${error.message}`);
  }
  const linhas = [
    ...agg.values()
  ].map((a)=>{
    const sp = spById.get(a.spId);
    return {
      company_id: cfg.company_id,
      kpi_id: a.kpiId,
      salesperson_id: a.spId,
      entry_date: a.date,
      value: a.value,
      unit_id: sp?.unit_id ?? null,
      team_id: sp?.team_id ?? null,
      sector_id: sp?.sector_id ?? null,
      observations: OBS
    };
  });
  let written = 0;
  for(let i = 0; i < linhas.length; i += 500){
    const lote = linhas.slice(i, i + 500);
    const { error } = await supabase.from("kpi_entries").upsert(lote, {
      onConflict: "salesperson_id,kpi_id,entry_date"
    });
    if (error) console.error("[kommo-sync] upsert:", error.message);
    else written += lote.length;
  }
  // Cockpit do Diretor: orçamentos em aberto (depois dos KPIs; erro aqui não desfaz a sync)
  let orcamentos;
  if (opts.cockpit) {
    try {
      orcamentos = await orcamentosCockpit(supabase, cfg, token, sellerOfLead);
      await registrarFonte(supabase, cfg.company_id, "orcamentos", true, null, orcamentos);
    } catch (e) {
      const msg = String(e?.message || e);
      console.error(`[kommo-sync] ${cfg.label} orçamentos:`, msg);
      orcamentos = {
        ok: false,
        error: msg
      };
      await registrarFonte(supabase, cfg.company_id, "orcamentos", false, msg);
    }
  }
  const result = {
    ...resumo,
    lancamentos_gravados: written,
    orcamentos,
    ms: Date.now() - t0
  };
  await supabase.from("kommo_sync_configs").update({
    last_run_at: new Date().toISOString(),
    last_result: result,
    updated_at: new Date().toISOString()
  }).eq("id", cfg.id);
  return result;
}
Deno.serve(async (req)=>{
  if (req.method === "OPTIONS") return new Response("ok", {
    headers: cors
  });
  const supabase = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
  try {
    const body = await req.json().catch(()=>({}));
    const action = String(body.action || "sync");
    const companyId = body.company_id || undefined;
    if (action === "ping" || action === "users" || action === "pipelines") {
      if (!companyId) return json({
        error: "company_id obrigatório"
      }, 400);
      const [cfg] = await loadConfigs(supabase, companyId);
      if (!cfg) return json({
        error: "empresa sem configuração em kommo_sync_configs"
      }, 404);
      const token = tokenFor(cfg);
      if (action === "ping") {
        const acc = await kommo(cfg, token, "/api/v4/account");
        return json({
          ok: true,
          empresa: cfg.label,
          conta: acc?.name,
          subdominio: acc?.subdomain
        });
      }
      if (action === "users") {
        const users = await kommoList(cfg, token, "/api/v4/users", "users");
        const { data: sellers } = await supabase.from("company_salespeople").select("id, name, unit_id, team_id, sector_id").eq("company_id", cfg.company_id);
        return json({
          ok: true,
          empresa: cfg.label,
          usuarios: users.map((u)=>{
            const ov = (cfg.user_overrides || {})[String(u.id)];
            const sp = ov !== undefined ? (sellers || []).find((s)=>s.id === ov) : matchByName(u.name, sellers || []);
            return {
              id: u.id,
              nome: u.name,
              email: u.email,
              ativo: u.rights?.is_active,
              vendedor_nexus: sp?.name || null,
              via: ov !== undefined ? "override" : sp ? "nome" : null
            };
          }),
          vendedores_nexus: (sellers || []).map((s)=>({
              id: s.id,
              nome: s.name
            }))
        });
      }
      const p = await kommo(cfg, token, "/api/v4/leads/pipelines");
      return json({
        ok: true,
        empresa: cfg.label,
        funis: (p?._embedded?.pipelines || []).map((x)=>({
            id: x.id,
            nome: x.name,
            principal: x.is_main,
            arquivado: x.is_archive,
            etapas: (x._embedded?.statuses || []).map((s)=>({
                id: s.id,
                nome: s.name,
                sort: s.sort
              }))
          }))
      });
    }
    const days = Math.min(Math.max(Number(body.days || 0) || 4, 1), 400);
    const dryRun = !!body.dry_run;
    const cfgs = (await loadConfigs(supabase, companyId)).filter((c)=>c.enabled || companyId);
    if (!cfgs.length) return json({
      ok: true,
      aviso: "nenhuma empresa habilitada"
    });
    const results = {};
    for (const cfg of cfgs){
      try {
        const { data: cockpit } = dryRun ? {
          data: false
        } : await supabase.rpc("cockpit_empresa_ativa", {
          p_company: cfg.company_id
        });
        const r = await syncCompany(supabase, cfg, {
          days,
          dryRun,
          since: body.since || undefined,
          until: body.until || undefined,
          cockpit: cockpit === true
        });
        results[cfg.label || cfg.company_id] = r;
        if (!dryRun) await registrarFonte(supabase, cfg.company_id, "vendas", true, null, {
          lancamentos_gravados: r.lancamentos_gravados
        });
      } catch (err) {
        const msg = String(err?.message || err);
        console.error(`[kommo-sync] ${cfg.label}:`, msg);
        results[cfg.label || cfg.company_id] = {
          ok: false,
          error: msg
        };
        if (!dryRun) await supabase.from("kommo_sync_configs").update({
          last_run_at: new Date().toISOString(),
          last_result: {
            ok: false,
            error: msg
          }
        }).eq("id", cfg.id);
        if (!dryRun) await registrarFonte(supabase, cfg.company_id, "vendas", false, msg);
      }
    }
    return json({
      ok: true,
      days,
      dry_run: dryRun,
      empresas: results
    });
  } catch (err) {
    console.error("[kommo-sync] erro:", err?.message || err);
    return json({
      error: String(err?.message || err)
    }, 500);
  }
});