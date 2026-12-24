// rdstation-reunioes: KPIs "Reunioes agendadas" e "Reunioes realizadas" da Brasil Importex,
// a partir das tarefas do tipo reuniao no RD Station.
// agendada = dia em que a tarefa foi criada; realizada = tarefa concluida, no dia da conclusao.
// A resposta traz so contagens.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const EMPRESA = "271b9fa4-a6e3-47d8-8fde-37b727b41f93";
const KPI_AG = "19cfcbb6-3339-4e96-b910-12fed37f3bb0";
const KPI_RE = "b6bb3083-0c4e-4047-904d-6525f0f7bb69";
const INICIO = "2026-12-01";
const TAG = "[RDSTATION-REUNIOES]";
const json = (b: unknown) => new Response(JSON.stringify(b), { headers: { "Content-Type": "application/json" } });
const norm = (s: string) => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const isoBR = (s: string) => new Date(new Date(s).getTime() - 3 * 3600000).toISOString().slice(0, 10);

Deno.serve(async () => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  try {
    const { data: token, error } = await db.rpc("rdstation_segredo", { p_nome: "rdstation_token_brasilimportex" });
    if (error || !token) throw new Error("token indisponível");
    const tk = String(token).trim();
    // deno-lint-ignore no-explicit-any
    const tarefas: any[] = [];
    let completo = false;
    for (let page = 1; page <= 100; page++) {
      const r = await fetch(`https://crm.rdstation.com/api/v1/tasks?${new URLSearchParams({ token: tk, page: String(page), limit: "200" })}`);
      if (!r.ok) throw new Error(`RD Station tasks ${r.status}`);
      const d = await r.json();
      tarefas.push(...(d.tasks || []));
      if (!d.has_more) { completo = true; break; }
    }
    // sem a lista inteira, não apaga o que já estava certo
    if (!completo) throw new Error("lista de tarefas incompleta");

    const { data: sellers, error: sErr } = await db.from("company_salespeople").select("id, name, unit_id, team_id, sector_id").eq("company_id", EMPRESA);
    if (sErr) throw new Error(`vendedoras: ${sErr.message}`);

    const soma = new Map<string, number>();
    let semVendedora = 0, agendadas = 0, realizadas = 0;
    for (const t of tarefas) {
      if (t.type !== "meeting") continue;
      // deno-lint-ignore no-explicit-any
      const nomes = (t.users || []).map((u: any) => norm(u.name).split(" ")[0]);
      const sp = (sellers || []).find((s) => nomes.includes(norm(s.name).split(" ")[0]));
      const eventos: [string, string | undefined][] = [[KPI_AG, t.created_at]];
      if (t.done) eventos.push([KPI_RE, t.done_date || t.date]);
      for (const [kpi, quando] of eventos) {
        if (!quando) continue;
        const dia = isoBR(quando);
        if (dia < INICIO) continue;
        if (!sp) { semVendedora++; continue; }
        if (kpi === KPI_AG) agendadas++; else realizadas++;
        const k = `${sp.id}|${kpi}|${dia}`;
        soma.set(k, (soma.get(k) || 0) + 1);
      }
    }
    const rows = [...soma].map(([k, value]) => {
      const [salesperson_id, kpi_id, entry_date] = k.split("|");
      const s = sellers!.find((x) => x.id === salesperson_id)!;
      return { company_id: EMPRESA, salesperson_id, kpi_id, entry_date, value, unit_id: s.unit_id, team_id: s.team_id, sector_id: s.sector_id, observations: `${TAG} tarefas de reunião no RD Station` };
    });
    const { error: dErr } = await db.from("kpi_entries").delete().eq("company_id", EMPRESA).in("kpi_id", [KPI_AG, KPI_RE]).like("observations", `${TAG}%`);
    if (dErr) throw new Error(`limpeza: ${dErr.message}`);
    if (rows.length) {
      // lançamento feito à mão no mesmo dia prevalece
      const { error: kErr } = await db.from("kpi_entries").upsert(rows, { onConflict: "salesperson_id,kpi_id,entry_date", ignoreDuplicates: true });
      if (kErr) throw new Error(`kpi: ${kErr.message}`);
    }
    return json({ ok: true, tarefas: tarefas.length, agendadas, realizadas, sem_vendedora: semVendedora, lancamentos: rows.length });
  } catch (e) {
    console.error("[rdstation-reunioes]", String((e as Error)?.message || e));
    return json({ ok: false, error: String((e as Error)?.message || e) });
  }
});
