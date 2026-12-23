// trilobit-erp-sync (22/12/2026): vendas do ERP Trilobit -> indicadores do Nexus.
//
// Pedido do Fabrício: "as vendas de novembro da Trilobit não constam no sistema" / "é mais fácil
// buscar a integração direto lá". As vendas da Trilobit ficam no Patron, que sincroniza toda
// madrugada com o ERP Trilobit (https://trilobit.meu-login.com/erp/, mesma estrutura do CRM T-Novas:
// api/api.php?action=<x>, Authorization: Bearer, cabeçalho X-Empresa).
//
// Regra: oportunidade (leads) em "Fechado Ganho" conta no dia de `fechadoEm`, no vendedor de
// `responsavel`, com o `valor`. Grava "Vendas" (quantidade) e "Faturamento" (soma) em kpi_entries,
// por vendedor e por dia, com a marca [ERP]. Responsável sem cadastro no Nexus cai em "Equipe".
// Lançamento [ERP] que deixou de existir no ERP (venda desfeita) é apagado.
//
// Config em erp_sync_configs (uma linha por empresa). Login pelos segredos do Vault, lidos pela RPC
// tnovas_segredo. Sessão guardada em token_cache. Não grava nada quando o ERP não mudou (assinatura).
//
// Chamada sem chave (cron): roda e devolve só o resumo de contagem.
// Chamada com a chave de serviço: aceita { dry_run, company_id, detalhe } e devolve os totais.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type" };
const TAG = "[ERP]";
const norm = (s: string) => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function sha(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

async function login(api: string, usuario: string, senha: string) {
  const r = await fetch(`${api}?action=login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ usuario, senha }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.token) throw new Error(`login recusado (${r.status}): ${j.erro ?? "sem token"}`);
  return String(j.token);
}

async function baixar(api: string, empresa: string, token: string) {
  const r = await fetch(`${api}?action=all`, { headers: { Authorization: `Bearer ${token}`, "X-Empresa": empresa } });
  if (r.status === 401) return null;
  if (!r.ok) throw new Error(`api ${r.status}`);
  return await r.json();
}

async function rodar(sb: any, row: any, dry: boolean) {
  const seg = async (n: string) => String((await sb.rpc("tnovas_segredo", { p_nome: n })).data ?? "").trim();
  let token: string | null = row.token_cache;
  let dados = token ? await baixar(row.api_base, row.empresa, token) : null;
  if (!dados) {
    const usuario = await seg(row.secret_user), senha = await seg(row.secret_pass);
    if (!usuario || !senha) throw new Error(`segredos ${row.secret_user}/${row.secret_pass} não cadastrados`);
    token = await login(row.api_base, usuario, senha);
    dados = await baixar(row.api_base, row.empresa, token);
    if (!dados) throw new Error("token novo recusado pela api");
    if (!dry) await sb.from("erp_sync_configs").update({ token_cache: token }).eq("id", row.id);
  }
  if (!Array.isArray(dados.leads)) throw new Error("resposta sem a lista de oportunidades");
  const inicio = String(row.start_date);
  const ganhos = dados.leads.filter((l: any) => l.estagio === row.estagio_ganho && typeof l.fechadoEm === "string" && /^\d{4}-\d{2}-\d{2}/.test(l.fechadoEm) && l.fechadoEm.slice(0, 10) >= inicio);

  // vendedores do Nexus
  const { data: vend, error: ev } = await sb.from("company_salespeople").select("id, name, created_at").eq("company_id", row.company_id).order("created_at", { ascending: true });
  if (ev) throw new Error(ev.message);
  const porNome = new Map<string, string>();
  for (const v of vend ?? []) porNome.set(norm(v.name), v.id); // nome repetido: vale o cadastro mais novo
  const over: Record<string, string> = row.seller_overrides ?? {};
  let equipe = (vend ?? []).find((v: any) => norm(v.name) === "equipe")?.id ?? null;
  const semCadastro = new Set<string>();
  const vendedorDe = async (nome: string) => {
    const alvo = over[nome] ?? nome;
    const id = porNome.get(norm(alvo));
    if (id) return id;
    semCadastro.add(nome);
    if (!equipe && !dry) {
      const { data: novo, error } = await sb.from("company_salespeople").insert({ company_id: row.company_id, name: "Equipe", is_active: true, exclude_from_ranking: true }).select("id").single();
      if (error) throw new Error(error.message);
      equipe = novo.id;
    }
    return equipe;
  };

  // soma por vendedor e dia
  const soma = new Map<string, { sp: string; dia: string; n: number; v: number }>();
  const porMes: Record<string, { vendas: number; faturamento: number }> = {};
  for (const l of ganhos) {
    const dia = l.fechadoEm.slice(0, 10), valor = Number(l.valor) || 0;
    const sp = await vendedorDe(String(l.responsavel ?? ""));
    const m = (porMes[dia.slice(0, 7)] = porMes[dia.slice(0, 7)] ?? { vendas: 0, faturamento: 0 });
    m.vendas += 1; m.faturamento = Math.round((m.faturamento + valor) * 100) / 100;
    if (!sp) continue;
    const k = `${sp}|${dia}`, a = soma.get(k) ?? { sp, dia, n: 0, v: 0 };
    a.n += 1; a.v = Math.round((a.v + valor) * 100) / 100; soma.set(k, a);
  }
  const linhas: any[] = [];
  const agora = new Date().toISOString();
  for (const a of [...soma.values()].sort((x, y) => (x.dia + x.sp < y.dia + y.sp ? -1 : 1))) {
    const obs = `${TAG} via ERP Trilobit (${a.n} ${a.n === 1 ? "pedido" : "pedidos"})`;
    linhas.push({ company_id: row.company_id, salesperson_id: a.sp, kpi_id: row.kpi_vendas, entry_date: a.dia, value: a.n, observations: obs, updated_at: agora });
    linhas.push({ company_id: row.company_id, salesperson_id: a.sp, kpi_id: row.kpi_faturamento, entry_date: a.dia, value: a.v, observations: obs, updated_at: agora });
  }
  const assinatura = await sha(JSON.stringify(linhas.map((l) => [l.salesperson_id, l.kpi_id, l.entry_date, l.value])));
  const resumo = { pedidos: ganhos.length, lancamentos: linhas.length, por_mes: porMes, sem_cadastro: [...semCadastro], assinatura };
  if (dry) return { ...resumo, dry_run: true };
  if (assinatura === row.ultima_assinatura) return { sem_mudanca: true, assinatura };

  for (let i = 0; i < linhas.length; i += 200) {
    const { error } = await sb.from("kpi_entries").upsert(linhas.slice(i, i + 200), { onConflict: "salesperson_id,kpi_id,entry_date" });
    if (error) throw new Error(error.message);
  }
  // apaga o [ERP] que não existe mais no ERP
  const vivos = new Set(linhas.map((l) => `${l.salesperson_id}|${l.kpi_id}|${l.entry_date}`));
  const { data: antigos, error: ea } = await sb.from("kpi_entries").select("id, salesperson_id, kpi_id, entry_date")
    .eq("company_id", row.company_id).gte("entry_date", inicio).like("observations", `${TAG}%`).limit(5000);
  if (ea) throw new Error(ea.message);
  const mortos = (antigos ?? []).filter((e: any) => !vivos.has(`${e.salesperson_id}|${e.kpi_id}|${e.entry_date}`)).map((e: any) => e.id);
  for (let i = 0; i < mortos.length; i += 100) await sb.from("kpi_entries").delete().in("id", mortos.slice(i, i + 100));
  return { ...resumo, gravados: linhas.length, apagados: mortos.length };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const chave = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const interno = (req.headers.get("authorization") ?? "") === `Bearer ${chave}`;
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, chave);
  const body = await req.json().catch(() => ({}));
  const dry = interno && !!body.dry_run;
  if (!interno && (body.dry_run || body.detalhe)) return json({ erro: "sem acesso" }, 401);

  let q = sb.from("erp_sync_configs").select("*").eq("enabled", true);
  if (body.company_id) q = q.eq("company_id", body.company_id);
  const { data: configs, error } = await q;
  if (error) return json({ erro: error.message }, 500);

  const saida: Record<string, unknown> = {};
  for (const row of configs ?? []) {
    try {
      const r: any = await rodar(sb, row, dry);
      saida[row.label] = interno ? r : { ok: true, sem_mudanca: !!r.sem_mudanca, gravados: r.gravados ?? 0, apagados: r.apagados ?? 0 };
      if (dry) continue;
      if (r.sem_mudanca) {
        const velho = !row.last_run_at || Date.now() - new Date(row.last_run_at).getTime() > 10 * 60 * 1000;
        if (velho || row.falhas_seguidas) await sb.from("erp_sync_configs").update({ last_run_at: new Date().toISOString(), falhas_seguidas: 0 }).eq("id", row.id);
      } else {
        await sb.from("erp_sync_configs").update({ last_run_at: new Date().toISOString(), last_result: r, falhas_seguidas: 0, ultima_assinatura: r.assinatura }).eq("id", row.id);
      }
    } catch (e) {
      const msg = String((e as Error).message ?? e);
      saida[row.label] = { erro: interno ? msg : "falhou" };
      if (!dry) await sb.from("erp_sync_configs").update({ last_run_at: new Date().toISOString(), last_result: { erro: msg }, falhas_seguidas: (row.falhas_seguidas ?? 0) + 1 }).eq("id", row.id);
    }
  }
  return json(saida);
});
