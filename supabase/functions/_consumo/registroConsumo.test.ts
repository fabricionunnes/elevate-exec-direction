// Teste do registro de consumo: cálculo de custo e garantia de que falha na gravação nunca lança.
// Roda sem rede e sem chamar IA nenhuma (o fetch é falso):
//   deno test supabase/functions/_consumo/registroConsumo.test.ts
import {
  custoEstimadoUSD,
  montarLinha,
  normalizarModelo,
  provedorDoModelo,
  registrarAnthropic,
  registrarChatCompletions,
  registrarConsumo,
  registrarWhisper,
} from "./registroConsumo.ts";

function igual(a: unknown, b: unknown, msg: string) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg}: esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`);
}
function perto(a: number | null, b: number, msg: string) {
  if (a == null || Math.abs(a - b) > 1e-9) throw new Error(`${msg}: esperado ${b}, veio ${a}`);
}

Deno.test("modelo: tira data e reconhece provedor", () => {
  igual(normalizarModelo("claude-haiku-4-5-20251001"), "claude-haiku-4-5", "data");
  igual(provedorDoModelo("claude-sonnet-5"), "anthropic", "anthropic");
  igual(provedorDoModelo("gpt-4o-mini"), "openai", "openai");
  igual(provedorDoModelo("whisper-1"), "openai", "whisper");
  igual(provedorDoModelo("gemini-3.8-flash"), "gemini", "gemini");
  igual(provedorDoModelo("?"), null, "desconhecido");
});

Deno.test("custo Anthropic com cache", () => {
  // sonnet-5: 2/10 por 1M; cache lido 0,2; cache gravado 2,5
  perto(custoEstimadoUSD({ fn: "t", modelo: "claude-sonnet-5", entrada: 1_000_000, saida: 100_000, cacheLido: 1_000_000, cacheGravado: 100_000 }), 2 + 1 + 0.2 + 0.25, "sonnet-5");
  perto(custoEstimadoUSD({ fn: "t", modelo: "claude-haiku-4-5-20251001", entrada: 2000, saida: 500 }), (2000 * 1 + 500 * 5) / 1e6, "haiku com data");
});

Deno.test("custo OpenAI desconta o cache que já vem dentro de prompt_tokens", () => {
  // gpt-4o: 2,5 entrada, 1,25 cache, 10 saída. 1000 de entrada, 400 deles em cache.
  perto(custoEstimadoUSD({ fn: "t", modelo: "gpt-4o", provedor: "openai", entrada: 1000, cacheLido: 400, saida: 100 }), (600 * 2.5 + 400 * 1.25 + 100 * 10) / 1e6, "gpt-4o");
});

Deno.test("Whisper: por minuto, com duração informada ou estimada pelo tamanho do ogg", () => {
  perto(custoEstimadoUSD({ fn: "t", modelo: "whisper-1", audioSegundos: 90 }), 1.5 * 0.006, "90 s");
  perto(custoEstimadoUSD({ fn: "t", modelo: "whisper-1", audioBytes: 120_000, audioTipo: "audio/ogg; codecs=opus" }), 1 * 0.006, "ogg 60 s");
  igual(custoEstimadoUSD({ fn: "t", modelo: "whisper-1", audioBytes: 120_000, audioTipo: "audio/mpeg" }), null, "mp3 sem duração");
  const l = montarLinha({ fn: "t", modelo: "whisper-1", audioBytes: 120_000, audioTipo: "audio/ogg" });
  igual(l.meta.audio_segundos, 60, "segundos estimados");
  igual(l.meta.audio_segundos_estimado, true, "marca estimativa");
});

Deno.test("busca na web soma US$ 0,01 por busca; modelo sem preço fica null", () => {
  perto(custoEstimadoUSD({ fn: "t", modelo: "claude-haiku-5-5", entrada: 0, saida: 0, buscasWeb: 3 }), 0.03, "buscas");
  igual(custoEstimadoUSD({ fn: "t", modelo: "modelo-novo", entrada: 10, saida: 10 }), null, "sem preço");
});

Deno.test("linha no formato de ai_usage_log", () => {
  const l = montarLinha({ fn: "crm-agent-respond", modelo: "claude-sonnet-5", entrada: 10.4, saida: -3, conversaId: "c1", empresaId: "e1", meta: { agente: "X" } });
  igual(Object.keys(l).sort(), ["cache_read_tokens", "cache_write_tokens", "fn", "input_tokens", "meta", "model", "output_tokens"], "colunas");
  igual(l.input_tokens, 10, "arredonda");
  igual(l.output_tokens, 0, "negativo vira 0");
  igual(l.meta.agente, "X", "mantém meta antiga");
  igual(l.meta.provedor, "anthropic", "provedor");
  igual(l.meta.conversa_id, "c1", "conversa");
  igual(l.meta.empresa_id, "e1", "empresa");
});

// ---- gravação: fetch e ambiente falsos, nada sai daqui ----
type Chamada = { url: string; corpo: any };
function ambiente(fetchFalso: (url: string, init: any) => Promise<Response>) {
  const chamadas: Chamada[] = [];
  const esperas: Promise<unknown>[] = [];
  const fetchOrig = globalThis.fetch;
  const envOrig = Deno.env.get;
  // deno-lint-ignore no-explicit-any
  (globalThis as any).fetch = (url: string, init: any) => {
    chamadas.push({ url, corpo: JSON.parse(init.body) });
    return fetchFalso(url, init);
  };
  // deno-lint-ignore no-explicit-any
  (Deno.env as any).get = (k: string) => ({ SUPABASE_URL: "https://exemplo.invalid", SUPABASE_SERVICE_ROLE_KEY: "chave-falsa" } as any)[k];
  // deno-lint-ignore no-explicit-any
  (globalThis as any).EdgeRuntime = { waitUntil: (p: Promise<unknown>) => esperas.push(p) };
  return {
    chamadas,
    esperas,
    restaurar() {
      globalThis.fetch = fetchOrig;
      // deno-lint-ignore no-explicit-any
      (Deno.env as any).get = envOrig;
      // deno-lint-ignore no-explicit-any
      delete (globalThis as any).EdgeRuntime;
    },
  };
}

Deno.test("grava via REST com waitUntil e os atalhos leem o usage de cada provedor", async () => {
  const amb = ambiente(() => Promise.resolve(new Response(null, { status: 201 })));
  try {
    registrarAnthropic("f1", { model: "claude-haiku-4-5-20251001", usage: { input_tokens: 5, output_tokens: 7, cache_read_input_tokens: 2, cache_creation_input_tokens: 1, server_tool_use: { web_search_requests: 1 } } });
    registrarChatCompletions("f2", "gemini", { model: "gemini-3.8-flash", usage: { prompt_tokens: 9, completion_tokens: 4 } });
    registrarWhisper("f3", { text: "oi", usage: { type: "duration", seconds: 12 } });
    await Promise.all(amb.esperas);
    igual(amb.chamadas.length, 3, "3 gravações");
    igual(amb.esperas.length, 3, "todas com waitUntil");
    igual(amb.chamadas[0].url, "https://exemplo.invalid/rest/v1/ai_usage_log", "url");
    igual([amb.chamadas[0].corpo.input_tokens, amb.chamadas[0].corpo.output_tokens, amb.chamadas[0].corpo.cache_read_tokens, amb.chamadas[0].corpo.cache_write_tokens], [5, 7, 2, 1], "tokens anthropic");
    igual(amb.chamadas[0].corpo.meta.buscas_web, 1, "busca web");
    igual(amb.chamadas[1].corpo.meta.provedor, "gemini", "gemini");
    igual(amb.chamadas[2].corpo.meta.audio_segundos, 12, "segundos whisper");
    igual(amb.chamadas[2].corpo.model, "whisper-1", "modelo whisper");
  } finally {
    amb.restaurar();
  }
});

Deno.test("erro na gravação nunca lança nem rejeita", async () => {
  // fetch rejeita, responde 500, ou lança na hora: em nenhum caso o erro sobe
  for (const falso of [
    () => Promise.reject(new Error("rede fora")),
    () => Promise.resolve(new Response("erro", { status: 500 })),
    () => { throw new Error("explodiu na hora"); },
  ]) {
    const amb = ambiente(falso as any);
    try {
      registrarConsumo({ fn: "x", modelo: "gpt-4o", entrada: 1, saida: 1 });
      registrarAnthropic("x", null);
      registrarWhisper("x", undefined);
      registrarChatCompletions("x", "openai", { usage: "lixo" });
      await Promise.allSettled(amb.esperas);
      for (const p of amb.esperas) await p; // nenhuma rejeita
    } finally {
      amb.restaurar();
    }
  }
  // sem SUPABASE_URL: não tenta gravar e não lança
  registrarConsumo({ fn: "x", modelo: "gpt-4o" });
});
