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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const body = await req.json().catch(() => ({}));
  const dry = body?.dry === true;
  const agora = new Date();
  if (!dry && (agora < INICIO || agora > FIM)) return json({ ok: true, fora_da_janela: true });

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

  const { data: estados } = await supabase.from("meta_dez_respostas").select("grupo_jid, ultimo_ts");
  if (!(dry && body?.teste)) for (const s of estados || []) if (s.ultimo_ts && s.ultimo_ts > (desde.get(s.grupo_jid) || "")) desde.set(s.grupo_jid, s.ultimo_ts);
  const maisAntigo = [...desde.values()].sort()[0];

  // mensagens novas dos grupos
  const jids = [...empresaDe.keys()];
  const url = `${MURL}/rest/v1/marcelo_group_messages?select=group_jid,sender_jid,sender_name,message_text,message_id,msg_timestamp` +
    `&group_jid=in.(${jids.map((j) => `"${j}"`).join(",")})&msg_timestamp=gt.${encodeURIComponent(maisAntigo)}&order=msg_timestamp.asc&limit=2000`;
  const r = await fetch(url, { headers: { apikey: MKEY, Authorization: `Bearer ${MKEY}` } });
  if (!r.ok) return json({ ok: false, error: `registro do Marcelo respondeu ${r.status}` }, 500);
  const msgs: any[] = (await r.json()).filter((m: any) => m.msg_timestamp > (desde.get(m.group_jid) || ""));
  if (!msgs.length) return json({ ok: true, novas: 0 });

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
    if (agora.getTime() - new Date(ultima.msg_timestamp).getTime() < 120_000) { resultado.push({ grupo: empresaDe.get(jid), espera: "rajada em andamento" }); continue; }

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

    let avisou = false; let analise: any = null;
    if (doCliente.length) {
      const temAudio = doCliente.some((m) => /^\[áudio\]$/i.test(String(m.message_text || "").trim()));
      const conversa = doCliente.map((m) => `${m.sender_name || "Cliente"}: ${m.message_text}`).join("\n");
      const prompt = `O diretor comercial perguntou no grupo de WhatsApp da empresa ${empresaDe.get(jid)}:\n"${PERGUNTA}"\n\nDepois disso o cliente escreveu:\n${conversa}\n\nResponda SOMENTE um JSON: {"relevante": true|false, "meta": "meta de dezembro que o cliente informou, com valor, ou vazio", "folga": "o que disse sobre trabalhar ou folgar entre Natal e Réveillon, ou vazio", "periodo": "o que disse sobre o período ser bom ou fraco de venda, ou vazio", "resumo": "uma frase curta"}.\nrelevante = true só se o cliente falou de meta de dezembro, de folga no fim do ano ou de como é o período de vendas. "[áudio]" e "[imagem]" são arquivos que você não vê.`;
      const t = await textoIA(prompt);
      try { analise = JSON.parse((t.match(/\{[\s\S]*\}/) || [t])[0]); } catch { analise = null; }
      const relevante = analise?.relevante === true;
      if (relevante || temAudio) {
        const quem = [...new Set(doCliente.map((m) => m.sender_name || "Cliente"))].join(", ");
        const linhas = [
          `*Meta de dezembro: ${empresaDe.get(jid)} respondeu*`,
          `Quem: ${quem}`,
          analise?.meta ? `Meta: ${analise.meta}` : null,
          analise?.folga ? `Fim de ano: ${analise.folga}` : null,
          analise?.periodo ? `Período: ${analise.periodo}` : null,
          !relevante && temAudio ? "Mandou áudio no grupo (não consigo ouvir): pode ser a resposta." : null,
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
        ...(avisou ? { avisado_em: new Date().toISOString(), ultima_analise: analise } : {}),
      }, { onConflict: "grupo_jid" });
    }
    resultado.push({ grupo: empresaDe.get(jid), mensagens: lista.length, do_cliente: doCliente.length, avisou, analise });
  }
  return json({ ok: true, dry, resultado });
});
