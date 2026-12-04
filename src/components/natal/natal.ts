// Natal 2026 no Nexus (pedido do Fabrício em 04/12/2026): enfeites da tela inicial e mensagem do dia.
// Tudo some sozinho a partir de 26/12/2026 00:00 (horário de Brasília), sem precisar de commit.
export const FIM_NATAL_TELA = Date.parse("2026-12-26T00:00:00-03:00");
export const ehNatalTela = () => Date.now() < FIM_NATAL_TELA;

// Data de hoje no fuso de Brasília, no formato AAAA-MM-DD.
export const hojeBrasilia = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

// Uma mensagem diferente por dia, de 04/12 a 25/12 (textos aprovados pelo Fabrício em 04/12/2026).
export const MENSAGENS_NATAL: Record<string, string> = {
  "2026-12-04": "Dezembro não é mês de desacelerar. É o mês de fechar o ano do jeito que você quer contar em janeiro. Bora pra cima.",
  "2026-12-05": "Meta não se bate no último dia. Se bate nos pequenos dias que ninguém vê. Faça o de hoje bem feito.",
  "2026-12-06": "Quem planta no fim do ano colhe em janeiro. Cada contato que você fizer hoje é uma venda que pode nascer amanhã.",
  "2026-12-07": "Comece a semana com uma pergunta: o que eu faço hoje que me deixa mais perto da meta? Depois é só executar.",
  "2026-12-08": "Disciplina é fazer o que precisa ser feito mesmo quando o clima é de festa. É isso que separa quem fala de quem entrega.",
  "2026-12-09": "Todo cliente que fechou um dia já disse \"agora não\". Não desista do follow-up. Ele é onde o dinheiro mora.",
  "2026-12-10": "Previsibilidade não é sorte. É rotina, número e constância. Cuide da sua rotina hoje.",
  "2026-12-11": "Você não precisa fazer tudo hoje. Precisa fazer o mais importante. Escolha bem e vá até o fim.",
  "2026-12-12": "Gratidão também é estratégia. Agradeça um cliente hoje. Relacionamento bem cuidado vira indicação.",
  "2026-12-13": "Descanso faz parte do jogo. Recarregue, porque a última volta do ano é a que define o placar.",
  "2026-12-14": "Faltam poucos dias para fechar o ano. O que ainda está na sua mão? Vá atrás disso agora.",
  "2026-12-15": "Time forte não é o que nunca erra. É o que corrige rápido e continua andando junto.",
  "2026-12-16": "Uma boa conversa vale mais que dez mensagens genéricas. Hoje, escute mais do que fale.",
  "2026-12-17": "O ano que vem começa agora. Quem chega em janeiro com pipeline cheio já sai na frente.",
  "2026-12-18": "Celebre suas vitórias deste ano, até as pequenas. Foram elas que trouxeram você até aqui.",
  "2026-12-19": "Sistema bem estruturado escala. Improviso não escala. Deixe hoje alguma coisa mais organizada do que encontrou.",
  "2026-12-20": "Natal é sobre presença. Esteja presente de verdade com quem importa, no trabalho e em casa.",
  "2026-12-21": "Ainda dá tempo. Um contato, uma proposta, um fechamento. Uma semana bem jogada muda o resultado do ano.",
  "2026-12-22": "O que você construiu em 2026 é a base do que vai conquistar em 2027. Orgulhe-se do caminho.",
  "2026-12-23": "Antes de desligar, deixe tudo pronto para voltar com força. Quem organiza o fim começa melhor.",
  "2026-12-24": "Hoje é dia de mesa cheia e coração tranquilo. Obrigado por cada esforço deste ano. Feliz véspera de Natal.",
  "2026-12-25": "Feliz Natal! Que seu 2027 seja de metas batidas, time forte e muita gente boa do seu lado. Conta com a gente.",
};
