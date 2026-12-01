// meta-dezembro-respostas: avisa o Fabrício assim que um cliente responde, no grupo de gestão, a mensagem
// da meta de dezembro (enviada em 30/11/2026 às 20h30 pela instância Fabrício Nunnes).
// Fabrício, 30/11/2026: "quero que assim que responderem a meta, eu seja notificado de alguma forma".
//
// A cada 5 min (cron meta-dezembro-respostas), até 07/12:
//   1. pega os grupos que receberam a mensagem (grupo_msg_agendada, titulo 'Meta de dezembro 1/3 - ...');
//   2. lê as mensagens novas desses grupos no registro do Marcelo (marcelo_group_messages);
//   3. descarta quem é da UNV (telefones da equipe e números das instâncias, pelo participante do grupo);
//   4. espera a rajada terminar (2 min sem mensagem nova no grupo) e manda o lote do cliente pra IA, que
//      diz se fala de meta, folga ou período e resume;
//   5. se fala, ou se o cliente mandou áudio (a IA não ouve), avisa pela Central de Avisos (na hora).
// Estado por grupo em meta_dez_respostas (última mensagem já lida e o que foi avisado).
// Corpo: { dry?: true } simula sem avisar e sem marcar como lido.
import { createClient } from "@supabase/supabase-js";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const INICIO = new Date("2026-11-30T23:29:00Z"); // 20h29 de Brasília
const FIM = new Date("2026-12-08T03:00:00Z");    // fim de 07/12 em Brasília
const PERGUNTA = "Me passa a meta de vocês pra dezembro? Esse mês eu vou acompanhar de perto, junto com vocês, pra gente bater ela. E me conta uma coisa: vocês vão trabalhar o mês inteiro ou vão dar uma folga entre Natal e Réveillon? Esse período costuma ser bom ou fraco de venda pra vocês?";

const dig = (t: unknown) => String(t ?? "").replace(/\D/g, "");
/** variações de um telefone brasileiro: com e sem 55, com e sem o 9 */
function variacoes(t: unknown): string[] {
  let d = dig(t);
  if (!d) return [];
  if (!d.startsWith("55")) d = "55" + d;
  const out = new Set([d]);
  if (d.length === 13 && d[4] === "9") out.add(d.slice(0, 4) + d.slice(5));
  if (d.length === 12) out.add(d.slice(0, 4) + "9" + d.slice(4));
  return [...out];
}

async function textoIA(prompt: string): Promise<string> {
  const ak = Deno.env.get("ANTHROPIC_API_KEY");
  if (ak) {
    try {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": ak, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
        body: JSON.stringify({ model: "claude-haiku-4-5", max_tokens: 500, messages: [{ role: "user", content: prompt }] }),
      });
      if (r.ok) { const d = await r.json(); const t = String(d?.content?.[0]?.text || "").trim(); if (t) return t; }
    } catch { /* cai no OpenAI */ }
  }
  const ok = Deno.env.get("OPENAI_API_KEY");
  if (!ok) return "";
  try {
    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${ok}` },
      body: JSON.stringify({ model: "gpt-4o", max_tokens: 500, temperature: 0, response_format: { type: "json_object" }, messages: [{ role: "user", content: prompt }] }),
    });
    if (!r.ok) return "";
    const d = await r.json();
    return String(d?.choices?.[0]?.message?.content || "").trim();
  } catch { return ""; }
}

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Sobe o áudio num link temporário e transcreve no Whisper do Cloudflare (worker unv-transcricao). "" se não der. */
async function transcreverCloudflare(bytes: Uint8Array, mime: string, id: string): Promise<string> {
  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    let base = Deno.env.get("CF_TRANSCRIBE_URL") || "", secret = Deno.env.get("CF_TRANSCRIBE_SECRET") || "";
    if (!base || !secret) {
      const [u, k] = await Promise.all([sb.rpc("app_secret_get", { p_key: "cf_transcribe_url" }), sb.rpc("app_secret_get", { p_key: "cf_transcribe_secret" })]);
      base = base || String(u.data || ""); secret = secret || String(k.data || "");
    }
    if (!base || !secret) { falhasAudio.push("cloudflare não configurada"); return ""; }
    const caminho = `tmp-transcricao/${id.replace(/[^A-Za-z0-9_-]/g, "")}-${Date.now()}.ogg`;
    const up = await sb.storage.from("whatsapp-media").upload(caminho, bytes, { contentType: mime, upsert: true });
    if (up.error) { falhasAudio.push(`upload ${up.error.message}`); return ""; }
    try {
      const { data: s } = await sb.storage.from("whatsapp-media").createSignedUrl(caminho, 600);
      if (!s?.signedUrl) { falhasAudio.push("sem link assinado"); return ""; }
      const r = await fetch(base, { method: "POST", headers: { "Content-Type": "application/json", "x-secret": secret }, body: JSON.stringify({ url: s.signedUrl, language: "pt" }), signal: AbortSignal.timeout(90000) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.error) { falhasAudio.push(`cloudflare ${r.status} ${String(j.error || "").slice(0, 120)}`); return ""; }
      return String(j.text || "").trim();
    } finally {
      await sb.storage.from("whatsapp-media").remove([caminho]).catch(() => {});
    }
  } catch (e) { falhasAudio.push(`cloudflare erro ${String(e).slice(0, 120)}`); return ""; }
}

/** Baixa o áudio do grupo pela instância que mandou a pergunta (ela também está no grupo) e transcreve no OpenAI. "" se não der. */
const falhasAudio: string[] = [];
async function transcrever(m: any, jid: string, inst: any): Promise<string> {
  const EV = String(inst?.api_url || "").replace(/\/+$/, "");
  const EK = String(inst?.api_key || "");
  const EI = String(inst?.instance_name || "");
  const OK = Deno.env.get("OPENAI_API_KEY") || "";
  if (!EV || !EK || !m.message_id) { falhasAudio.push(`config: ev=${!!EV} ek=${!!EK} id=${!!m.message_id}`); return ""; }
  try {
    const r = await fetch(`${EV}/chat/getBase64FromMediaMessage/${EI}`, {
      method: "POST", headers: { apikey: EK, "Content-Type": "application/json" },
      body: JSON.stringify({ message: { key: { id: m.message_id, remoteJid: jid, fromMe: false, participant: m.sender_jid } }, convertToMp4: false }),
    });
    if (!r.ok) { falhasAudio.push(`evolution ${r.status} ${(await r.text()).slice(0, 200)}`); return ""; }
    const d = await r.json();
    if (!d?.base64) { falhasAudio.push(`evolution sem base64 ${JSON.stringify(d).slice(0, 150)}`); return ""; }
    const bytes = Uint8Array.from(atob(d.base64), (c) => c.charCodeAt(0));
    // 1º Whisper no Cloudflare (mesmo do agente, cobrado na fatura): a OpenAI é pré-paga e zerou em
    // 01/12/2026, aí o áudio da meta da Trilobit ficou "conteúdo desconhecido" e a meta não entrou.
    const cf = await transcreverCloudflare(bytes, d.mimetype || "audio/ogg", String(m.message_id));
    if (cf) return cf;
    if (!OK) { falhasAudio.push("sem cloudflare e sem openai"); return ""; }
    const fd = new FormData();
    fd.append("file", new Blob([bytes], { type: d.mimetype || "audio/ogg" }), "audio.ogg");
    fd.append("model", "whisper-1"); fd.append("language", "pt");
    const t = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${OK}` }, body: fd });
    if (!t.ok) { falhasAudio.push(`openai ${t.status} ${(await t.text()).slice(0, 200)}`); return ""; }
    return String((await t.json())?.text || "").trim();
  } catch (e) { falhasAudio.push(`erro ${String(e).slice(0, 150)}`); return ""; }
}

/** Lança a meta de dezembro da empresa no indicador principal em reais. Não passa por cima de meta
 *  cadastrada por outra pessoa: só atualiza a que esta função mesma lançou. */
async function lancarMeta(supabase: any, companyId: string, valor: number, jaLancada: string | null) {
  const { data: kpis } = await supabase.from("company_kpis").select("id, name, kpi_type, is_main_goal, sort_order")
    .eq("company_id", companyId).eq("is_active", true).order("sort_order");
  const reais = (kpis || []).filter((k: any) => k.kpi_type === "monetary");
  const kpi = reais.find((k: any) => k.is_main_goal && /fatur/i.test(k.name)) || reais.find((k: any) => k.is_main_goal)
    || reais.find((k: any) => /fatur/i.test(k.name)) || reais.find((k: any) => /venda|receita/i.test(k.name));
  if (!kpi) return { lancou: false, motivo: "a empresa não tem indicador em reais cadastrado" };
  const { data: existe } = await supabase.from("kpi_monthly_targets").select("id, target_value")
    .eq("kpi_id", kpi.id).eq("month_year", "2026-12").eq("level_name", "Meta")
    .is("salesperson_id", null).is("unit_id", null).is("team_id", null).is("sector_id", null).maybeSingle();
  if (existe && existe.id !== jaLancada) {
    return { lancou: false, kpi, motivo: `já existe meta de dezembro cadastrada no sistema (${brl(Number(existe.target_value))}); não substituí` };
  }
  if (existe) {
    await supabase.from("kpi_monthly_targets").update({ target_value: valor, updated_at: new Date().toISOString() }).eq("id", existe.id);
    return { lancou: true, kpi, targetId: existe.id, atualizou: true };
  }
  const { data: novo, error } = await supabase.from("kpi_monthly_targets").insert({
    company_id: companyId, kpi_id: kpi.id, month_year: "2026-12", target_value: valor, level_name: "Meta", level_order: 1,
  }).select("id").single();
  if (error) return { lancou: false, kpi, motivo: `erro ao gravar: ${error.message}` };
  return { lancou: true, kpi, targetId: novo.id };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const body = await req.json().catch(() => ({}));
  const dry = body?.dry === true;
  // reprocessar: relê tudo desde o envio, sem esperar rajada e sem mandar aviso (lança as metas)
  const reprocessar = body?.reprocessar === true;
  const agora = new Date();
  if (!dry && !reprocessar && (agora < INICIO || agora > FIM)) return json({ ok: true, fora_da_janela: true });

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const MURL = Deno.env.get("MARCELO_SUPABASE_URL") || "";
  const MKEY = Deno.env.get("MARCELO_SERVICE_KEY") || "";
  if (!MURL || !MKEY) return json({ ok: false, error: "sem acesso ao registro do Marcelo" }, 500);

  // grupos que receberam a mensagem (em simulação dá pra apontar um grupo e um horário: { dry, teste: { grupo_jid, empresa, desde } })
  let { data: envios } = await supabase.from("grupo_msg_agendada")
    .select("grupo_jid, titulo, enviado_em, instance_id").like("titulo", "Meta de dezembro 1/3 - %").eq("status", "enviada");
  if (dry && body?.teste?.grupo_jid) {
    envios = [{ grupo_jid: body.teste.grupo_jid, titulo: `Meta de dezembro 1/3 - ${body.teste.empresa || "teste"}`, enviado_em: body.teste.desde, instance_id: "2bd0ee05-accb-4d85-b3a4-f48047ef54f5" }];
  }
  if (!envios?.length) return json({ ok: true, grupos: 0 });
  const empresaDe = new Map<string, string>(); const desde = new Map<string, string>();
  for (const e of envios) { empresaDe.set(e.grupo_jid, String(e.titulo).replace("Meta de dezembro 1/3 - ", "")); desde.set(e.grupo_jid, e.enviado_em); }

  const { data: estados } = await supabase.from("meta_dez_respostas").select("grupo_jid, ultimo_ts, meta_target_id");
  const lancadaDe = new Map<string, string | null>((estados || []).map((e: any) => [e.grupo_jid, e.meta_target_id || null]));
  if (!(dry && body?.teste) && !reprocessar) for (const s of estados || []) if (s.ultimo_ts && s.ultimo_ts > (desde.get(s.grupo_jid) || "")) desde.set(s.grupo_jid, s.ultimo_ts);
  const maisAntigo = [...desde.values()].sort()[0];

  // mensagens novas dos grupos
  const jids = [...empresaDe.keys()];
  const url = `${MURL}/rest/v1/marcelo_group_messages?select=group_jid,sender_jid,sender_name,message_text,message_id,msg_timestamp` +
    `&group_jid=in.(${jids.map((j) => `"${j}"`).join(",")})&msg_timestamp=gt.${encodeURIComponent(maisAntigo)}&order=msg_timestamp.asc&limit=2000`;
  const r = await fetch(url, { headers: { apikey: MKEY, Authorization: `Bearer ${MKEY}` } });
  if (!r.ok) return json({ ok: false, error: `registro do Marcelo respondeu ${r.status}` }, 500);
  const msgs: any[] = (await r.json()).filter((m: any) => m.msg_timestamp > (desde.get(m.group_jid) || ""));
  if (!msgs.length) return json({ ok: true, novas: 0 });
  const empresaIdDe = new Map<string, string>();
  try {
    const gr = await fetch(`${MURL}/rest/v1/marcelo_groups?select=group_jid,company_id&group_jid=in.(${jids.map((j) => `"${j}"`).join(",")})`, { headers: { apikey: MKEY, Authorization: `Bearer ${MKEY}` } });
    for (const g of (await gr.json()) || []) if (g.company_id) empresaIdDe.set(g.group_jid, g.company_id);
  } catch { /* sem vínculo: avisa sem lançar */ }

  // quem é da UNV: telefones da equipe e números das instâncias
  const unv = new Set<string>();
  const [{ data: staff }, { data: insts }] = await Promise.all([
    supabase.from("onboarding_staff").select("phone").eq("is_active", true),
    supabase.from("whatsapp_instances").select("phone_number"),
  ]);
  for (const s of staff || []) variacoes(s.phone).forEach((v) => unv.add(v));
  for (const i of insts || []) variacoes(i.phone_number).forEach((v) => unv.add(v));
  const { data: inst } = await supabase.from("whatsapp_instances").select("instance_name, api_url, api_key").eq("id", envios[0].instance_id).maybeSingle();

  const porGrupo = new Map<string, any[]>();
  for (const m of msgs) porGrupo.set(m.group_jid, [...(porGrupo.get(m.group_jid) || []), m]);

  const resultado: any[] = [];
  for (const [jid, lista] of porGrupo) {
    const ultima = lista[lista.length - 1];
    if (!reprocessar && agora.getTime() - new Date(ultima.msg_timestamp).getTime() < 120_000) { resultado.push({ grupo: empresaDe.get(jid), espera: "rajada em andamento" }); continue; }

    // participante (identificador do grupo) -> telefone
    const tel = new Map<string, string>();
    if (inst?.api_url) {
      try {
        const pr = await fetch(`${String(inst.api_url).replace(/\/+$/, "")}/group/participants/${inst.instance_name}?groupJid=${encodeURIComponent(jid)}`, { headers: { apikey: inst.api_key } });
        const pj = await pr.json();
        for (const p of (pj?.participants || pj || [])) { if (p?.id) tel.set(String(p.id), dig(String(p.phoneNumber || "").split("@")[0])); }
      } catch { /* sem participantes: trata todos como cliente, menos nomes da equipe */ }
    }
    const daUnv = (m: any) => { const t = tel.get(String(m.sender_jid)) || dig(String(m.sender_jid).split("@")[0]); return variacoes(t).some((v) => unv.has(v)); };
    const doCliente = lista.filter((m) => !daUnv(m));

    let avisou = false; let analise: any = null; let lanc: any = null; let valorLancado = 0;
    if (doCliente.length) {
      // áudio do cliente: transcreve pra IA ler (Luiz da Trilobit, 30/11/2026)
      for (const m of doCliente) {
        if (/^\[áudio\]$/i.test(String(m.message_text || "").trim())) {
          const tx = await transcrever(m, jid, inst);
          if (tx) m.message_text = `(áudio) ${tx}`;
        }
      }
      const temAudio = doCliente.some((m) => /^\[áudio\]$/i.test(String(m.message_text || "").trim()));
      const conversa = doCliente.map((m) => `${m.sender_name || "Cliente"}: ${m.message_text}`).join("\n");
      const prompt = `O diretor comercial perguntou no grupo de WhatsApp da empresa ${empresaDe.get(jid)}:\n"${PERGUNTA}"\n\nDepois disso o cliente escreveu:\n${conversa}\n\nResponda SOMENTE um JSON: {"relevante": true|false, "meta": "meta de dezembro que o cliente informou, com valor, ou vazio", "meta_valor": número em reais da meta de dezembro da empresa (ex.: 150161.5) ou null, "meta_certa": true|false, "folga": "o que disse sobre trabalhar ou folgar entre Natal e Réveillon, ou vazio", "periodo": "o que disse sobre o período ser bom ou fraco de venda, ou vazio", "resumo": "uma frase curta"}.\nrelevante = true só se o cliente falou de meta de dezembro, de folga no fim do ano ou de como é o período de vendas. meta_valor só quando for UM valor em reais da meta da empresa no mês (não de vendedor, não em quantidade); meta_certa = false se o cliente hesitou, deu faixa ("entre 100 e 150"), disse "talvez" ou "acho". "(áudio)" é a transcrição de um áudio do cliente; "[áudio]" e "[imagem]" são arquivos que você não vê.`;
      const t = await textoIA(prompt);
      try { analise = JSON.parse((t.match(/\{[\s\S]*\}/) || [t])[0]); } catch { analise = null; }
      const relevante = analise?.relevante === true;
      // lança a meta quando é um valor claro em reais
      const valor = Number(analise?.meta_valor);
      valorLancado = valor;
      const companyId = empresaIdDe.get(jid);
      if (relevante && analise?.meta_certa === true && Number.isFinite(valor) && valor > 0) {
        if (!companyId) lanc = { lancou: false, motivo: "grupo sem empresa vinculada" };
        else if (dry) lanc = { lancou: false, motivo: "simulação" };
        else lanc = await lancarMeta(supabase, companyId, valor, lancadaDe.get(jid) || null);
      } else if (relevante && analise?.meta) {
        lanc = { lancou: false, motivo: "a meta não veio como um valor claro em reais" };
      }
      if ((relevante || temAudio) && !reprocessar) {
        const quem = [...new Set(doCliente.map((m) => m.sender_name || "Cliente"))].join(", ");
        const linhas = [
          `*Meta de dezembro: ${empresaDe.get(jid)} respondeu*`,
          `Quem: ${quem}`,
          analise?.meta ? `Meta: ${analise.meta}` : null,
          analise?.folga ? `Fim de ano: ${analise.folga}` : null,
          analise?.periodo ? `Período: ${analise.periodo}` : null,
          !relevante && temAudio ? "Mandou áudio no grupo (não consegui transcrever): pode ser a resposta." : null,
          lanc?.lancou ? `${lanc.atualizou ? "Atualizei" : "Lancei"} no sistema: ${brl(valor)} como meta de dezembro (${lanc.kpi.name}).` : null,
          lanc && !lanc.lancou ? `Não lancei no sistema: ${lanc.motivo}.` : null,
          "",
          "O que escreveram:",
          ...doCliente.slice(-6).map((m) => `"${String(m.message_text || "").slice(0, 300)}"`),
        ].filter((l) => l !== null);
        if (!dry) {
          await supabase.rpc("aviso_enviar", { p_tipo: "meta_dezembro_resposta", p_texto: linhas.join("\n"), p_titulo: "Cliente respondeu a meta de dezembro", p_origem: "nexus", p_nivel_padrao: "hora" });
        }
        avisou = true;
      }
    }
    if (!dry) {
      await supabase.from("meta_dez_respostas").upsert({
        grupo_jid: jid, empresa: empresaDe.get(jid), ultimo_ts: ultima.msg_timestamp, atualizado_em: new Date().toISOString(),
        ...(avisou ? { avisado_em: new Date().toISOString() } : {}),
        ...(analise?.relevante ? { ultima_analise: analise } : {}),
        ...(empresaIdDe.get(jid) ? { company_id: empresaIdDe.get(jid) } : {}),
        ...(lanc?.lancou ? { meta_lancada: valorLancado, kpi_id: lanc.kpi.id, meta_target_id: lanc.targetId, lancado_em: new Date().toISOString() } : {}),
      }, { onConflict: "grupo_jid" });
    }
    resultado.push({ grupo: empresaDe.get(jid), mensagens: lista.length, do_cliente: doCliente.length, avisou, analise, lancamento: lanc ? { lancou: lanc.lancou, motivo: lanc.motivo, kpi: lanc.kpi?.name } : null });
  }
  return json({ ok: true, dry, resultado, ...(falhasAudio.length ? { falhas_audio: falhasAudio } : {}) });
});
