// grupo-relatorio-vendas: lança nos indicadores do Nexus o relatório diário que os vendedores mandam
// no grupo de WhatsApp da empresa (Fabrício, 01/12/2026: "os vendedores mandam as vendas no grupo todo
// dia, pode usar isso pra lançar os indicadores também no nexus"). Vale pra todo grupo marcado como
// "vendedores" e vinculado a uma empresa no registro do Marcelo (marcelo_groups).
//
// Cron a cada 15 min:
//   1. mensagens novas dos grupos de vendedores (marcelo_group_messages), só as que parecem relatório
//      e já têm 3 min (dá tempo de o vendedor corrigir);
//   2. a IA lê o relatório com a lista de indicadores da empresa e devolve vendedor, data e valores
//      (só o que casa com um indicador; campo em branco não vira zero);
//   3. grava em kpi_entries por vendedor e dia, marcado [GRUPO]. Relatório corrigido no mesmo dia
//      substitui o anterior. NUNCA passa por cima de lançamento manual nem mexe em indicador que já vem
//      de integração (ex.: Atendimentos da Trilobit, sincronizado do CRM da T-Novas);
//   4. vendedor que ainda não existe na empresa é cadastrado.
//   5. mensagem de gente da equipe UNV (consultor, gestão) é ignorada: não é vendedor do cliente.
// Log em grupo_relatorio_log (uma linha por mensagem), estado em grupo_relatorio_estado.
// Corpo: { dry?: true, company_id?: uuid, desde?: ISO } — dry só mostra o que lançaria.
//
// Cockpit do Diretor (etapa 4, 24/12/2026): grupo de empresa do Cockpit não passa pela IA. As mensagens são
// marcadas como lidas (o estado avança) e nada é lançado: no Cockpit o número vem do sistema de vendas.
import { createClient } from "@supabase/supabase-js";
import { empresasDoCockpit } from "../_cockpit/cockpit.ts";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const PARECE_RELATORIO = /(relat[oó]rio|contatos?\s+feitos|propostas?|vendas?\s+fechad|liga[cç][oõ]es|reuni[oõ]es\s+agendad|atendimentos|faturamento|vendi|fechei|update)/i;
const TAG = "[GRUPO] relatório do grupo de vendedores";
// NFKD: "𝒞licia" (letra estilizada do WhatsApp) vira "Clicia" e casa com o mesmo vendedor
const norm = (t: unknown) => String(t ?? "").normalize("NFKD").toLowerCase().replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const diaBR = (iso: string) => new Date(Date.parse(iso) - 3 * 3600000).toISOString().slice(0, 10);

async function iaJson(prompt: string): Promise<any> {
  const ak = Deno.env.get("ANTHROPIC_API_KEY");
  let txt = "";
  if (ak) {
    try {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": ak, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
        body: JSON.stringify({ model: "claude-haiku-4-5", max_tokens: 700, messages: [{ role: "user", content: prompt }] }),
      });
      if (r.ok) { const d = await r.json(); txt = String(d?.content?.[0]?.text || ""); }
    } catch { /* tenta a OpenAI */ }
  }
  if (!txt && Deno.env.get("OPENAI_API_KEY")) {
    try {
      const r = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${Deno.env.get("OPENAI_API_KEY")}` },
        body: JSON.stringify({ model: "gpt-4o-mini", temperature: 0, response_format: { type: "json_object" }, messages: [{ role: "user", content: prompt }] }),
      });
      if (r.ok) { const d = await r.json(); txt = String(d?.choices?.[0]?.message?.content || ""); }
    } catch { /* sem IA */ }
  }
  try { return JSON.parse((txt.match(/\{[\s\S]*\}/) || [""])[0]); } catch { return null; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const body = await req.json().catch(() => ({}));
  const dry = body?.dry === true;
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const MURL = Deno.env.get("MARCELO_SUPABASE_URL") || "";
  const MKEY = Deno.env.get("MARCELO_SERVICE_KEY") || "";
  if (!MURL || !MKEY) return json({ ok: false, error: "sem acesso ao registro do Marcelo" }, 500);
  const H = { apikey: MKEY, Authorization: `Bearer ${MKEY}` };

  // grupos de vendedores com empresa
  let gq = `${MURL}/rest/v1/marcelo_groups?select=group_jid,group_name,company_id&group_type=eq.vendedores&company_id=not.is.null`;
  if (body?.company_id) gq += `&company_id=eq.${encodeURIComponent(body.company_id)}`;
  const gr = await fetch(gq, { headers: H });
  if (!gr.ok) return json({ ok: false, error: `grupos: ${gr.status}` }, 500);
  const grupos: any[] = await gr.json();
  if (!grupos.length) return json({ ok: true, grupos: 0 });

  // Equipe UNV (consultor, gestão) posta relatório e fechamento do mês nos grupos: NUNCA é vendedor do cliente
  // (Fabrício, 08/12/2026: a consultora Natállia virou "vendedora" em 8 empresas e o fechamento do mês
  // entrou como venda de um dia só). Casa pelos 8 últimos dígitos do telefone (com ou sem o 9) e pelo nome completo.
  const { data: equipe } = await supabase.from("onboarding_staff").select("name, phone");
  const fim8 = (t: unknown) => { const d = String(t ?? "").split("@")[0].replace(/\D/g, ""); return d.length >= 10 ? d.slice(-8) : ""; };
  const fonesEquipe = new Set((equipe || []).map((s: any) => fim8(s.phone)).filter(Boolean));
  const nomesEquipe = new Set((equipe || []).map((s: any) => norm(s.name)).filter((n: string) => n.includes(" ")));
  const daEquipe = (fone: unknown, ...nomes: unknown[]) =>
    (!!fim8(fone) && fonesEquipe.has(fim8(fone))) || nomes.some((n) => nomesEquipe.has(norm(n)));

  const { data: estados } = await supabase.from("grupo_relatorio_estado").select("group_jid, ultimo_ts").in("group_jid", grupos.map((g) => g.group_jid));
  const ultimoDe = new Map((estados || []).map((e: any) => [e.group_jid, e.ultimo_ts]));
  const padrao = body?.desde || new Date(Date.now() - 2 * 86400000).toISOString(); // 1ª leitura: 2 dias
  const limiteTs = new Date(Date.now() - 3 * 60000).toISOString();
  const saida: any[] = [];
  let chamadasIA = 0;
  const cockpit = await empresasDoCockpit(supabase);

  for (const g of grupos) {
    const desde = dry && body?.desde ? body.desde : (ultimoDe.get(g.group_jid) || padrao);
    const mr = await fetch(`${MURL}/rest/v1/marcelo_group_messages?select=group_jid,sender_jid,sender_name,message_text,message_id,msg_timestamp` +
      `&group_jid=eq.${encodeURIComponent(g.group_jid)}&msg_timestamp=gt.${encodeURIComponent(desde)}&msg_timestamp=lte.${encodeURIComponent(limiteTs)}&order=msg_timestamp.asc&limit=300`, { headers: H });
    if (!mr.ok) { saida.push({ grupo: g.group_name, erro: `mensagens ${mr.status}` }); continue; }
    const msgs: any[] = await mr.json();
    if (!msgs.length) continue;
    const candidatas = cockpit.has(g.company_id) ? [] : msgs.filter((m) => {
      const t = String(m.message_text || "");
      return t.length >= 25 && /\d/.test(t) && PARECE_RELATORIO.test(t) && !/^\(áudio\)/i.test(t.trim()) &&
        !daEquipe(m.sender_jid, m.sender_name);
    });

    let cortou = false;
    if (candidatas.length) {
      // indicadores da empresa; os que já vêm de integração ficam de fora
      const { data: kpis } = await supabase.from("company_kpis").select("id, name, kpi_type").eq("company_id", g.company_id).eq("is_active", true);
      const { data: integr } = await supabase.from("kpi_entries").select("kpi_id, observations").eq("company_id", g.company_id)
        .like("observations", "[%").gte("entry_date", new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 10)).limit(1000);
      const deIntegracao = new Set((integr || []).filter((e: any) => !String(e.observations).startsWith("[GRUPO]")).map((e: any) => e.kpi_id));
      const kpiLista = (kpis || []).filter((k: any) => !deIntegracao.has(k.id));
      const kpiIds = new Set(kpiLista.map((k: any) => k.id));
      const { data: vendedores } = await supabase.from("company_salespeople").select("id, name, is_active").eq("company_id", g.company_id);
      const vend = [...(vendedores || [])];

      for (const m of candidatas) {
        if (!kpiLista.length) break;
        const { data: ja } = await supabase.from("grupo_relatorio_log").select("id").eq("message_id", m.message_id).maybeSingle();
        if (ja && !dry) continue;
        if (chamadasIA >= 80) { cortou = true; break; } // teto por rodada: o resto fica pra próxima
        chamadasIA++;
        const prompt = `Mensagem enviada por "${m.sender_name || "?"}" no grupo de vendas da empresa ${g.group_name}, em ${diaBR(m.msg_timestamp)} (data de Brasília):\n"""\n${String(m.message_text).slice(0, 2500)}\n"""\n\n` +
          `Indicadores da empresa (id | nome | tipo):\n${kpiLista.map((k: any) => `${k.id} | ${k.name} | ${k.kpi_type === "monetary" ? "valor em reais" : "quantidade"}`).join("\n")}\n\n` +
          `Responda SOMENTE um JSON: {"relatorio": true|false, "pessoa": "nome de quem fez os números", "data": "YYYY-MM-DD", "valores": [{"kpi_id": "...", "valor": número}]}.\n` +
          `Regras: relatorio = true só se for o relatório ESTRUTURADO de resultado do dia de UMA pessoa (vendedor, SDR, pré-vendas), com campos e números dela (ex.: "Contatos feitos: 6"). Comentário solto, justificativa ("5 atenderam e 4 não consegui contato"), orientação de gestor, script, cobrança, conversa ou análise da equipe = false. ` +
          `pessoa: use o campo "Nome" do relatório; se não tiver, quem enviou. data: a data escrita no relatório (dd/mm/aa); se não tiver, a data de envio, EXCETO quando a pessoa diz que está retificando/corrigindo e mandou de manhã (antes de 12h): aí é o dia útil anterior. Hora do envio: ${new Date(Date.parse(m.msg_timestamp) - 3 * 3600000).toISOString().slice(11, 16)}. ` +
          `valores: só para indicador que corresponde CLARAMENTE a um campo do relatório (ex.: "Contatos feitos" -> Contatos; "Vendas fechadas: 2 | R$ 5.000" -> Vendas 2 e Faturamento 5000; "ligações" -> Ligações; "reuniões agendadas" -> Reuniões agendadas). ` +
          `Só junte campos de MESMO significado: "propostas pedidas" NÃO é "propostas enviadas", "empresas tocadas" pode ser Contatos, "atendimentos" só vai em Atendimentos. Campo em branco, "__", "-" ou sem número: NÃO inclua (não vira zero). Zero escrito ("0") inclua como 0. Não invente indicador, não some campos diferentes num mesmo indicador. Use SÓ o número escrito no próprio campo daquele indicador: nunca calcule, some ou deduza (ex.: "Contatos feitos: 5" e "4 ligações não atendidas" no comentário NÃO viram Ligações 9).`;
        const r = await iaJson(prompt);
        const valores = Array.isArray(r?.valores) ? r.valores.filter((v: any) => kpiIds.has(v?.kpi_id) && Number.isFinite(Number(v?.valor)) && Number(v.valor) >= 0) : [];
        const data = /^\d{4}-\d{2}-\d{2}$/.test(String(r?.data || "")) ? String(r.data) : diaBR(m.msg_timestamp);
        // data impossível (futuro ou mais de 10 dias antes da mensagem): usa a data de envio
        const dataOk = data <= diaBR(new Date().toISOString()) && Date.parse(diaBR(m.msg_timestamp)) - Date.parse(data) <= 10 * 86400000 ? data : diaBR(m.msg_timestamp);
        if (!r?.relatorio || !valores.length) {
          if (!dry) await supabase.from("grupo_relatorio_log").upsert({ group_jid: g.group_jid, company_id: g.company_id, message_id: m.message_id, vendedor: m.sender_name, data_ref: dataOk, ignorado: !r ? "IA sem resposta" : !r.relatorio ? "não é relatório" : "sem número que case com indicador" }, { onConflict: "message_id" });
          continue;
        }
        // vendedor: nome igual, depois primeiro nome único; senão cadastra
        const pessoa = String(r.pessoa || m.sender_name || "").trim().slice(0, 80) || "Equipe";
        if (daEquipe(null, pessoa)) {
          if (!dry) await supabase.from("grupo_relatorio_log").upsert({ group_jid: g.group_jid, company_id: g.company_id, message_id: m.message_id, vendedor: pessoa, data_ref: dataOk, ignorado: "pessoa da equipe UNV" }, { onConflict: "message_id" });
          continue;
        }
        const np = norm(pessoa), p1 = np.split(" ")[0];
        let sp: any = vend.find((v) => norm(v.name) === np) || null;
        if (!sp) { const porPrimeiro = vend.filter((v) => norm(v.name).split(" ")[0] === p1); if (porPrimeiro.length === 1) sp = porPrimeiro[0]; }
        if (!sp && norm(m.sender_name).split(" ")[0] && norm(m.sender_name).split(" ")[0] !== p1) {
          const s1 = norm(m.sender_name).split(" ")[0]; const porEnvio = vend.filter((v) => norm(v.name).split(" ")[0] === s1); if (porEnvio.length === 1) sp = porEnvio[0];
        }
        const nomeNovo = pessoa === pessoa.toUpperCase() && m.sender_name ? String(m.sender_name).trim() : pessoa; // "FERNANDO" -> nome do WhatsApp
        if (!sp) {
          if (dry) sp = { id: null, name: `${nomeNovo} (novo)` };
          else {
            const { data: novo, error } = await supabase.from("company_salespeople").insert({ company_id: g.company_id, name: nomeNovo, is_active: true }).select("id, name, is_active").single();
            if (error || !novo) { saida.push({ grupo: g.group_name, erro: `vendedor ${nomeNovo}: ${error?.message}` }); continue; }
            sp = novo; vend.push(novo);
          }
        }
        const lancados: any[] = [];
        for (const v of valores) {
          const k = kpiLista.find((x: any) => x.id === v.kpi_id);
          if (dry || !sp.id) { lancados.push({ kpi: k?.name, valor: Number(v.valor) }); continue; }
          const { data: ex } = await supabase.from("kpi_entries").select("id, observations").eq("salesperson_id", sp.id).eq("kpi_id", v.kpi_id).eq("entry_date", dataOk).maybeSingle();
          if (ex && !String(ex.observations || "").startsWith("[GRUPO]")) { lancados.push({ kpi: k?.name, pulado: "já tem lançamento manual" }); continue; }
          if (ex) await supabase.from("kpi_entries").update({ value: Number(v.valor), observations: TAG, updated_at: new Date().toISOString() }).eq("id", ex.id);
          else await supabase.from("kpi_entries").insert({ company_id: g.company_id, salesperson_id: sp.id, kpi_id: v.kpi_id, entry_date: dataOk, value: Number(v.valor), observations: TAG });
          lancados.push({ kpi: k?.name, valor: Number(v.valor) });
        }
        if (!dry) await supabase.from("grupo_relatorio_log").upsert({ group_jid: g.group_jid, company_id: g.company_id, message_id: m.message_id, vendedor: sp.name, data_ref: dataOk, lancados }, { onConflict: "message_id" });
        saida.push({ grupo: g.group_name, vendedor: sp.name, data: dataOk, lancados });
      }
    }
    if (!dry && !cortou) await supabase.from("grupo_relatorio_estado").upsert({ group_jid: g.group_jid, company_id: g.company_id, ultimo_ts: msgs[msgs.length - 1].msg_timestamp, atualizado_em: new Date().toISOString() }, { onConflict: "group_jid" });
  }
  return json({ ok: true, dry, grupos: grupos.length, chamadas_ia: chamadasIA, lancamentos: saida });
});
