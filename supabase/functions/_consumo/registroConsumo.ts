// Registro de consumo de IA (Fabrício, 24/12/2026): em 1 e 2/12 a conta da Anthropic gastou US$ 42,87 e o
// Nexus não tinha como mostrar onde. Toda chamada a Anthropic, OpenAI (inclui Whisper) e Gemini feita pelas
// edge functions vira uma linha em ai_usage_log: função, provedor, modelo, tokens (ou segundos de áudio),
// custo estimado em US$, empresa/conversa quando houver, e data (created_at).
//
// Regras:
//   - NUNCA quebra a função: tudo em try/catch, nada lança, nada é aguardado por quem chama.
//   - A gravação vai com EdgeRuntime.waitUntil: a resposta sai na hora e o isolate só termina depois de gravar.
//     Sem isso o fetch "solto" morria quando a função respondia, e parte das linhas se perdia.
//   - Mesmo formato que já existia em ai_usage_log (fn, model, input_tokens, output_tokens, cache_read_tokens,
//     cache_write_tokens, meta). Provedor, custo, empresa, conversa e áudio vão dentro de meta.
//
// Fica fora de _shared de propósito: mexer em _shared republica todas as funções que importam de lá
// (as de assinatura eletrônica), e elas não têm nada a ver com isto.

export type Provedor = "anthropic" | "openai" | "gemini";

export interface Consumo {
  fn: string;
  modelo: string | null | undefined;
  provedor?: Provedor | string | null;
  entrada?: number | null;
  saida?: number | null;
  cacheLido?: number | null;
  cacheGravado?: number | null;
  /** Whisper: duração do áudio em segundos, quando a OpenAI informa */
  audioSegundos?: number | null;
  /** Whisper: tamanho do arquivo, pra estimar a duração quando a OpenAI não informa */
  audioBytes?: number | null;
  audioTipo?: string | null;
  /** busca na web feita pela IA (Anthropic cobra à parte) */
  buscasWeb?: number | null;
  empresaId?: string | null;
  conversaId?: string | null;
  meta?: Record<string, unknown> | null;
}

// PREÇOS ESTIMADOS em US$ por 1 milhão de tokens (tabela pública consultada em 24/12/2026).
// É estimativa: não considera desconto, lote, plano gratuito do Gemini nem câmbio. Cache: leitura e
// gravação seguem a regra de cada provedor (Anthropic: lê a 10% e grava a 125% da entrada).
// Modelo que não está aqui grava os tokens normalmente, só fica sem custo (custo_usd_estimado = null).
type Preco = { entrada: number; saida: number; cacheLido: number; cacheGravado: number };
const anth = (entrada: number, saida: number): Preco => ({ entrada, saida, cacheLido: entrada * 0.1, cacheGravado: entrada * 1.25 });
export const PRECOS: Record<string, Preco> = {
  "claude-opus-5-6": anth(4, 20),
  "claude-opus-5-5": anth(4, 20),
  "claude-opus-5": anth(5, 25),
  "claude-opus-4-8": anth(5, 25),
  "claude-opus-4-7": anth(5, 25),
  "claude-opus-4-6": anth(5, 25),
  "claude-sonnet-5-6": anth(2, 10),
  "claude-sonnet-5-5": anth(2, 10),
  "claude-sonnet-5": anth(2, 10),
  "claude-sonnet-4-6": anth(3, 15),
  "claude-sonnet-4-5": anth(3, 15),
  "claude-haiku-5-5": anth(0.1, 0.5),
  "claude-haiku-4-5": anth(1, 5),
  // OpenAI: leitura de cache pela metade; não cobra gravação
  "gpt-4o": { entrada: 2.5, saida: 10, cacheLido: 1.25, cacheGravado: 0 },
  "gpt-4o-mini": { entrada: 0.15, saida: 0.6, cacheLido: 0.075, cacheGravado: 0 },
  // Gemini: no plano gratuito não cobra; o valor é o do plano pago, pra saber quanto custaria
  "gemini-3.8-flash": { entrada: 0.3, saida: 2.5, cacheLido: 0.075, cacheGravado: 0 },
  "gemini-2.5-flash": { entrada: 0.3, saida: 2.5, cacheLido: 0.075, cacheGravado: 0 },
};
/** Whisper: US$ por minuto de áudio (estimativa) */
export const PRECO_WHISPER_MINUTO = 0.006;
/** Busca na web da Anthropic: US$ por busca (US$ 10 a cada mil, estimativa) */
export const PRECO_BUSCA_WEB = 0.01;

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** "claude-haiku-4-5-20251001" -> "claude-haiku-4-5"; "models/gemini-3.8-flash" -> "gemini-3.8-flash" */
export function normalizarModelo(modelo: unknown): string {
  return String(modelo ?? "").trim().toLowerCase().replace(/^models\//, "").replace(/-\d{8}$/, "");
}

export function provedorDoModelo(modelo: unknown): Provedor | null {
  const m = normalizarModelo(modelo);
  if (m.startsWith("claude")) return "anthropic";
  if (m.startsWith("gemini")) return "gemini";
  if (m.startsWith("gpt") || m.startsWith("whisper") || /^o\d/.test(m)) return "openai";
  return null;
}

/** Duração do áudio: a informada pela OpenAI; sem ela, estimada pelo tamanho só em ogg/opus (WhatsApp, ~16 kbit/s). */
export function segundosDeAudio(c: Consumo): { segundos: number | null; estimado: boolean } {
  if (num(c.audioSegundos)) return { segundos: num(c.audioSegundos), estimado: false };
  const tipo = String(c.audioTipo ?? "").toLowerCase();
  if (num(c.audioBytes) && (tipo.includes("ogg") || tipo.includes("opus"))) {
    return { segundos: Math.round(num(c.audioBytes) / 2000), estimado: true };
  }
  return { segundos: null, estimado: false };
}

/** Custo estimado em US$ (6 casas). null quando não dá pra estimar (modelo sem preço, áudio sem duração). */
export function custoEstimadoUSD(c: Consumo): number | null {
  try {
    const m = normalizarModelo(c.modelo);
    let custo: number | null = null;
    if (m.startsWith("whisper")) {
      const { segundos } = segundosDeAudio(c);
      custo = segundos == null ? null : (segundos / 60) * PRECO_WHISPER_MINUTO;
    } else {
      const p = PRECOS[m];
      if (p) {
        // OpenAI e Gemini contam o cache DENTRO de prompt_tokens; a Anthropic conta à parte
        const prov = c.provedor || provedorDoModelo(m);
        const entrada = prov === "anthropic" ? num(c.entrada) : Math.max(0, num(c.entrada) - num(c.cacheLido));
        custo = (entrada * p.entrada + num(c.saida) * p.saida + num(c.cacheLido) * p.cacheLido + num(c.cacheGravado) * p.cacheGravado) / 1_000_000;
      }
    }
    if (num(c.buscasWeb)) custo = (custo ?? 0) + num(c.buscasWeb) * PRECO_BUSCA_WEB;
    return custo == null ? null : Math.round(custo * 1_000_000) / 1_000_000;
  } catch {
    return null;
  }
}

/** Monta a linha no formato de ai_usage_log. Exportada pra teste. */
export function montarLinha(c: Consumo) {
  const audio = segundosDeAudio(c);
  const provedor = c.provedor || provedorDoModelo(c.modelo) || null;
  const meta: Record<string, unknown> = { ...(c.meta || {}) };
  meta.provedor = provedor;
  meta.custo_usd_estimado = custoEstimadoUSD(c);
  if (c.empresaId) meta.empresa_id = c.empresaId;
  if (c.conversaId) meta.conversa_id = c.conversaId;
  if (audio.segundos != null) {
    meta.audio_segundos = audio.segundos;
    if (audio.estimado) meta.audio_segundos_estimado = true;
  }
  if (num(c.audioBytes)) meta.audio_bytes = num(c.audioBytes);
  if (num(c.buscasWeb)) meta.buscas_web = num(c.buscasWeb);
  return {
    fn: String(c.fn || "?").slice(0, 120),
    model: c.modelo ? String(c.modelo).slice(0, 120) : null,
    input_tokens: Math.round(num(c.entrada)),
    output_tokens: Math.round(num(c.saida)),
    cache_read_tokens: Math.round(num(c.cacheLido)),
    cache_write_tokens: Math.round(num(c.cacheGravado)),
    meta,
  };
}

/** Grava a linha. Nunca lança e nunca precisa de await: quem chama segue na hora. */
export function registrarConsumo(c: Consumo): void {
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const chave = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !chave) return;
    const linha = montarLinha(c);
    const p = fetch(`${url}/rest/v1/ai_usage_log`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: chave, Authorization: `Bearer ${chave}`, Prefer: "return=minimal" },
      body: JSON.stringify(linha),
      signal: AbortSignal.timeout(8000),
    }).then((r) => {
      if (!r.ok) r.text().then((t) => console.error("[registro-consumo] não gravou", r.status, t.slice(0, 200)), () => {});
    }, (e) => console.error("[registro-consumo] falha ao gravar", String(e?.message || e).slice(0, 200)));
    // deno-lint-ignore no-explicit-any
    const er = (globalThis as any).EdgeRuntime;
    try { er?.waitUntil?.(p); } catch { /* sem waitUntil: segue solto */ }
  } catch (e) {
    try { console.error("[registro-consumo] erro", String((e as Error)?.message || e).slice(0, 200)); } catch { /* nada */ }
  }
}

/** Atalho pra resposta da Anthropic (/v1/messages). Aceita a resposta já lida (json). */
export function registrarAnthropic(fn: string, dados: any, extra: Omit<Consumo, "fn" | "modelo"> & { modeloPedido?: string } = {}): void {
  try {
    const u = dados?.usage || {};
    const { modeloPedido, ...resto } = extra;
    registrarConsumo({
      fn,
      modelo: dados?.model || modeloPedido || null,
      provedor: "anthropic",
      entrada: u.input_tokens,
      saida: u.output_tokens,
      cacheLido: u.cache_read_input_tokens,
      cacheGravado: u.cache_creation_input_tokens,
      buscasWeb: u.server_tool_use?.web_search_requests,
      ...resto,
    });
  } catch { /* medição nunca atrapalha */ }
}

/** Atalho pra resposta da OpenAI ou do Gemini no formato chat/completions. */
export function registrarChatCompletions(fn: string, provedor: Provedor, dados: any, extra: Omit<Consumo, "fn" | "modelo"> & { modeloPedido?: string } = {}): void {
  try {
    const u = dados?.usage || {};
    const { modeloPedido, ...resto } = extra;
    registrarConsumo({
      fn,
      modelo: dados?.model || modeloPedido || null,
      provedor,
      entrada: u.prompt_tokens,
      saida: u.completion_tokens,
      cacheLido: u.prompt_tokens_details?.cached_tokens,
      ...resto,
    });
  } catch { /* medição nunca atrapalha */ }
}

/** Atalho pro Whisper (/v1/audio/transcriptions). dados = json da resposta (usage.seconds quando vem). */
export function registrarWhisper(fn: string, dados: any, extra: Omit<Consumo, "fn" | "modelo"> = {}): void {
  try {
    const u = dados?.usage || {};
    registrarConsumo({
      fn,
      modelo: "whisper-1",
      provedor: "openai",
      audioSegundos: u.type === "duration" ? u.seconds : (u.seconds ?? dados?.duration),
      entrada: u.input_tokens,
      saida: u.output_tokens,
      ...extra,
    });
  } catch { /* medição nunca atrapalha */ }
}
