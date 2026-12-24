// Cockpit do Diretor (etapa 4, 24/12/2026): quem é empresa/projeto do Cockpit, para as rotinas que chamam IA
// pularem essas empresas. Produto sem IA na entrega: o resumo do dia, a leitura da semana e os avisos saem por regra.
//
// Mesmo critério do banco (cockpit_eh_produto + cockpit_empresa_ativa, migração 20261224150000):
//   - produto pelo slug "cockpit-diretor", pelo id do serviço ou pelo nome ("Cockpit do Diretor");
//   - projeto em andamento = status fora de closed/completed.
// Empresa do Cockpit = tem pelo menos um projeto do Cockpit em andamento (mesmo que tenha outro produto).
//
// Falha ao consultar NÃO bloqueia ninguém: devolve conjunto vazio e a rotina segue como sempre seguiu
// (o comportamento das demais empresas nunca muda por causa disto).
//
// Fica fora de _shared de propósito: mexer em _shared republica as funções de assinatura eletrônica.

export const COCKPIT_IDS = ["cockpit-diretor", "ce52dd80-ad59-4c48-ba2c-6b8bb933f8a3"];
const ENCERRADOS = ["closed", "completed"];

export function ehCockpit(productId?: string | null, productName?: string | null): boolean {
  const id = String(productId ?? "").trim();
  if (COCKPIT_IDS.includes(id)) return true;
  return /cockpit\s*(do\s*)?diretor/.test(String(productName ?? "").toLowerCase());
}

type Linha = { id: string; onboarding_company_id: string | null; product_id: string | null; product_name: string | null; status: string | null };

// deno-lint-ignore no-explicit-any
async function projetosEmAndamento(db: any): Promise<Linha[]> {
  try {
    const { data, error } = await db.from("onboarding_projects")
      .select("id, onboarding_company_id, product_id, product_name, status")
      .or(`product_id.in.(${COCKPIT_IDS.join(",")}),product_name.ilike.*cockpit*`);
    if (error) {
      console.error("[cockpit] não consegui ler os projetos do Cockpit:", String(error.message || error).slice(0, 200));
      return [];
    }
    return ((data || []) as Linha[]).filter((p) => ehCockpit(p.product_id, p.product_name) && !ENCERRADOS.includes(String(p.status ?? "")));
  } catch (e) {
    console.error("[cockpit] erro ao ler os projetos do Cockpit:", String((e as Error)?.message || e).slice(0, 200));
    return [];
  }
}

/** ids das empresas com projeto do Cockpit em andamento */
// deno-lint-ignore no-explicit-any
export async function empresasDoCockpit(db: any): Promise<Set<string>> {
  return new Set((await projetosEmAndamento(db)).map((p) => p.onboarding_company_id).filter((x): x is string => !!x));
}

/** ids dos projetos do Cockpit em andamento */
// deno-lint-ignore no-explicit-any
export async function projetosDoCockpit(db: any): Promise<Set<string>> {
  return new Set((await projetosEmAndamento(db)).map((p) => p.id));
}

/** um projeto é do Cockpit? (lê só aquele projeto; erro = não é) */
// deno-lint-ignore no-explicit-any
export async function projetoEhCockpit(db: any, projectId: string): Promise<boolean> {
  try {
    const { data } = await db.from("onboarding_projects").select("product_id, product_name, status").eq("id", projectId).maybeSingle();
    return !!data && ehCockpit(data.product_id, data.product_name) && !ENCERRADOS.includes(String(data.status ?? ""));
  } catch {
    return false;
  }
}

export const MOTIVO_SEM_IA = "Empresa do Cockpit do Diretor: produto sem IA, esta rotina não roda pra ela.";
