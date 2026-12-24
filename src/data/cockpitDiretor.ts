/**
 * Cockpit do Diretor (Fabrício, 24/12/2026): produto interno, R$ 790/mês, oferecido só a quem
 * pede cancelamento por preço. Painel no estilo do Mastermind Alpha, preenchido sozinho pelo
 * sistema de vendas do cliente. Nada na entrega chama IA.
 *
 * Fica FORA das páginas públicas (internalProductIds em productDetails.ts).
 *
 * AINDA EM ABERTO (não confirmados pelo Fabrício, não gravar como definitivos):
 *   - prazo do contrato (sugestão: 3 meses);
 *   - taxa de entrada (sugestão: R$ 990, isenta para quem já tem o sistema ligado).
 * No contrato esses dois pontos saem como "[A DEFINIR]" para serem preenchidos à mão.
 *
 * A cláusula de dados (VI a IX do formato) ainda precisa de revisão de advogado.
 */

export const COCKPIT_PRODUCT_ID = "cockpit-diretor";
/** id fixo em onboarding_services (migração 20261224090000_cockpit_diretor_produto.sql) */
export const COCKPIT_SERVICE_ID = "ce52dd80-ad59-4c48-ba2c-6b8bb933f8a3";
export const COCKPIT_NOME = "Cockpit do Diretor";
export const COCKPIT_PRECO_MENSAL = 790;

const normalizar = (t?: string | null) =>
  String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/**
 * Reconhece o produto pelo slug, pelo id do banco (onboarding_services) ou pelo nome.
 * Aceita o product_id e, opcionalmente, o product_name de um projeto/contrato.
 */
export function isCockpitDiretor(productId?: string | null, productName?: string | null): boolean {
  const id = String(productId ?? "").trim();
  if (id === COCKPIT_PRODUCT_ID || id === COCKPIT_SERVICE_ID) return true;
  const nome = normalizar(productName ?? (id && !/^[0-9a-f-]{36}$/i.test(id) ? id : ""));
  return /cockpit\s*(do\s*)?diretor/.test(nome);
}

export const A_DEFINIR = "[A DEFINIR]";

/** Cláusula 3ª (formato) do contrato do Cockpit, com a cláusula de dados. */
export function buildCockpitFormato(): string {
  return [
    "I. O Cockpit do Diretor é um painel de acompanhamento comercial, no ambiente UNV Nexus, preenchido automaticamente a partir do sistema de vendas da CONTRATANTE. O painel mostra resultado, meta, ritmo e desempenho por vendedor, com acesso do dono da empresa e acessos individuais dos vendedores.",
    "II. A CONTRATADA faz a ligação com o sistema de vendas da CONTRATANTE, confere os números do painel contra o sistema da CONTRATANTE nos 3 (três) primeiros dias úteis após a ligação, cadastra as metas informadas pela CONTRATANTE, cria os acessos e liga os avisos automáticos do painel.",
    "III. O Cockpit do Diretor é uma ferramenta de acompanhamento. Não inclui consultoria, reuniões recorrentes, treinamento de equipe nem gestão do time comercial pela CONTRATADA.",
    "IV. As metas exibidas no painel são as informadas pela CONTRATANTE. O painel mostra o acompanhamento dessas metas e não constitui garantia de resultado.",
    `V. Taxa de entrada: ${A_DEFINIR}.`,
    "VI. Acesso aos dados: a CONTRATANTE autoriza a CONTRATADA a acessar o sistema de vendas da CONTRATANTE somente para leitura, sem alterar, apagar ou incluir qualquer informação nele.",
    "VII. Dados utilizados: a CONTRATADA lê apenas o valor de cada venda ou orçamento, a data, a situação (aberto, ganho, perdido) e o vendedor responsável. A CONTRATADA não lê nem armazena dados pessoais dos compradores da CONTRATANTE, como nome, documento, telefone, e-mail ou endereço.",
    "VIII. Finalidade: os dados lidos são usados exclusivamente para montar o painel da CONTRATANTE e seus avisos, e não são compartilhados com terceiros nem usados para outra finalidade.",
    "IX. Encerramento: no dia do encerramento deste contrato, a CONTRATADA desliga a leitura do sistema da CONTRATANTE e deixa de coletar novos dados.",
  ].join("\n\n");
}

/** Cláusula 4ª (vigência): prazo ainda não definido pelo Fabrício. */
export const COCKPIT_VIGENCIA =
  `O presente contrato terá vigência de ${A_DEFINIR}, contados a partir da assinatura. Encerrado o prazo, o contrato poderá ser renovado por acordo entre as partes, mantida a cobrança mensal de ${COCKPIT_PRECO_MENSAL.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}.`;
