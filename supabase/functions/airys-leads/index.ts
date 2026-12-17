// Conta os leads novos do Airys por vendedora e por dia e grava no KPI "Atendimentos".
// Lead novo = primeira conversa do contato. Só faz GET no Airys. Roda pelo cron airys-leads-30min;
// não exige usuário porque apenas recalcula a partir da origem e devolve contagens.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const TAG = "[AIRYS-LEADS]";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function airys(base: string, token: string, path: string) {
  const r = await fetch(`${base}${path}`, { headers: { api_access_token: token }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`Airys respondeu ${r.status}`);
  return await r.json();
}

const diaSP = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const chave = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

async function contar(cfg: any) {
  const { data: kpi } = await db.from("company_kpis").select("id").eq("company_id", cfg.company_id)
    .eq("name", "Atendimentos").eq("is_active", true).maybeSingle();
  if (!kpi) return { erro: "sem KPI Atendimentos" };

  const { data: recente } = await db.from("kpi_entries").select("id").eq("kpi_id", kpi.id)
    .like("observations", `${TAG}%`).gt("created_at", new Date(Date.now() - 10 * 60000).toISOString()).limit(1);
  if (recente?.length) return { pulado: "atualizado há menos de 10 minutos" };

  const { data: token } = await db.rpc("airys_segredo", { p_nome: cfg.secret_name });
  if (!token) return { erro: "sem chave" };
  const conta = Number((await airys(cfg.base_url, token, "/api/v1/profile")).account_id);

  // Nos 3 primeiros dias do mês ainda fecha o mês anterior.
  const inicio = diaSP(Date.now() - 3 * 86400000).slice(0, 8) + "01";
  const corte = Date.parse(`${inicio}T00:00:00-03:00`) / 1000;

  const conversas: any[] = [];
  let completo = false;
  for (let page = 1; page <= 100 && !completo; page++) {
    const r = await airys(cfg.base_url, token,
      `/api/v1/accounts/${conta}/conversations?status=all&assignee_type=all&page=${page}`);
    const lote = r?.data?.payload ?? [];
    conversas.push(...lote);
    // a lista vem da atividade mais recente pra mais antiga
    completo = lote.length < 25 || lote.every((c: any) => (c.last_activity_at ?? c.timestamp ?? 0) < corte);
  }
  if (!completo || !conversas.length) return { erro: "lista incompleta", lidas: conversas.length };

  const primeira = new Map<number, any>();
  for (const c of conversas) {
    const contato = c.meta?.sender?.id ?? -c.id;
    const atual = primeira.get(contato);
    if (!atual || c.created_at < atual.created_at) primeira.set(contato, c);
  }

  const { data: vendedores } = await db.from("company_salespeople").select("id, name")
    .eq("company_id", cfg.company_id).eq("is_active", true);
  const porNome = new Map((vendedores ?? []).map((v: any) => [chave(v.name), v]));

  const soma = new Map<string, number>();
  const porVendedora: Record<string, number> = {};
  const porDia: Record<string, number> = {};
  const semVendedora: Record<string, number> = {};
  for (const c of primeira.values()) {
    if (!c.created_at || c.created_at < corte) continue;
    const dia = diaSP(c.created_at * 1000);
    porDia[dia] = (porDia[dia] ?? 0) + 1;
    const nome = c.meta?.assignee?.name ?? "sem responsável";
    const v: any = porNome.get(chave(nome));
    if (!v) { semVendedora[nome] = (semVendedora[nome] ?? 0) + 1; continue; }
    porVendedora[v.name] = (porVendedora[v.name] ?? 0) + 1;
    soma.set(`${v.id}|${dia}`, (soma.get(`${v.id}|${dia}`) ?? 0) + 1);
  }

  const apagar = await db.from("kpi_entries").delete().eq("kpi_id", kpi.id)
    .like("observations", `${TAG}%`).gte("entry_date", inicio);
  if (apagar.error) throw apagar.error;
  const linhas = [...soma].map(([k, value]) => {
    const [salesperson_id, entry_date] = k.split("|");
    return { company_id: cfg.company_id, kpi_id: kpi.id, salesperson_id, entry_date, value, observations: `${TAG} leads novos` };
  });
  // lançamento feito à mão no mesmo dia tem prioridade
  if (linhas.length) {
    const { error } = await db.from("kpi_entries")
      .upsert(linhas, { onConflict: "salesperson_id,kpi_id,entry_date", ignoreDuplicates: true });
    if (error) throw error;
  }
  return { desde: inicio, lidas: conversas.length, porVendedora, semVendedora, porDia };
}

Deno.serve(async () => {
  const { data: contas, error } = await db.from("airys_contas").select("company_id, base_url, secret_name").eq("ativo", true);
  if (error) return json({ error: error.message }, 500);
  const resumo = [];
  for (const cfg of contas ?? []) {
    try {
      resumo.push(await contar(cfg));
    } catch (e) {
      console.error("airys-leads", cfg.company_id, String((e as any)?.message ?? e));
      resumo.push({ erro: String((e as any)?.message ?? e) });
    }
  }
  return json({ contas: resumo });
});
