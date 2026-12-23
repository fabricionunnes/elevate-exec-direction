// Aulas do painel do Mastermind Alpha (23/12/2026): uma aula por tela, com o passo a passo e o que é cada detalhe.
// Os rótulos citados aqui são os que aparecem na tela. Ao mudar uma tela, atualize a aula dela.

// Vídeos das aulas: narrados, gravados com uma empresa fictícia, no depósito público academy-videos.
// Ao trocar um vídeo (upload com o mesmo nome), aumente VERSAO_VIDEO para furar o cache.
export const VIDEOS_AULAS = "https://xrncvhzxjmddqluxoosu.supabase.co/storage/v1/object/public/academy-videos/alpha-aulas";
export const VERSAO_VIDEO = "2";
export const videoDaAula = (k: string) => `${VIDEOS_AULAS}/aula-${k}.mp4?v=${VERSAO_VIDEO}`;
export const capaDaAula = (k: string) => `${VIDEOS_AULAS}/capa-${k}.jpg?v=${VERSAO_VIDEO}`;
// Link de cada aula para mandar ao cliente (pede login antes de abrir).
export const linkDaAula = (k: string) => `${window.location.origin}/#/alpha/aula/${k}`;

export type Detalhe = { rotulo: string; texto: string };
export type Aula = {
  k: string;
  tela: string | null; // aba do menu que a aula ensina (null = aula geral)
  grupo: string;
  titulo: string;
  minutos: number;
  resumo: string;
  passos: string[];
  detalhes: Detalhe[];
  cuidados?: string[];
  dica?: string;
};

export const AULAS: Aula[] = [
  {
    k: "comece", tela: null, grupo: "Comece por aqui", titulo: "Como o painel funciona e por onde começar", minutos: 2,
    resumo: "O painel do Alpha mostra uma coisa só: se o seu ano está virando lucro no bolso. Tudo nele sai de dois lugares: o plano que você monta e os lançamentos do seu financeiro.",
    passos: [
      "Em Lançamentos, ligue a integração do seu financeiro ou lance as vendas e despesas, e ligue cada categoria ao grupo certo do DRE.",
      "Em Planejamento, informe o faturamento do ano anterior, o crescimento (15% ou mais), clique em “Montar plano”, preencha o saldo de caixa de 1º de janeiro, a reserva e o reinvestimento, e clique em “Salvar planejamento”.",
      "Em Metas, cadastre as metas de produto, vendedor e indicador do mês e use “Replicar metas deste mês até dezembro”.",
      "Todo mês: lance e dê baixa nas contas, feche o mês até o dia 10 em Fechamento do mês e acompanhe o Painel de controle, o DRE e o Fluxo de caixa.",
      "No encontro do mês: faça as tarefas no sistema, registre a presença, os três compromissos e a ata em Encontros do ano.",
      "A cada trimestre: em Participação de lucro, aprove e marque como paga a sua parte, e lance a retirada em Lançamentos.",
    ],
    detalhes: [
      { rotulo: "Empresa (topo)", texto: "Escolhe qual empresa você está vendo. Cada empresa é um projeto separado: ao trocar, todos os menus passam a mostrar e gravar só os dados dela. “+ Cadastrar nova empresa” cria outra empresa, que começa zerada e com as mesmas categorias da principal." },
      { rotulo: "Ano (topo)", texto: "Troca o ano de todas as telas. Se o ano atual ainda não tem plano e o seguinte tem, o painel já abre no seguinte." },
      { rotulo: "Atualizar", texto: "Recarrega todos os números. Use depois de lançar no seu financeiro ou de mexer em outra aba do navegador." },
      { rotulo: "Saúde do sistema", texto: "O cartão no fim do menu mostra quanto do sistema está em dia, em 7 itens: plano montado, reserva definida, metas do mês, lançamentos com no máximo 10 dias, categorias ligadas ao DRE, meses fechados no prazo e compromissos do mês. Verde a partir de 85%, amarelo de 60% a 84%, vermelho abaixo de 60%. Clique nele para ver o que falta." },
      { rotulo: "Mês fechado", texto: "Para os números, um mês conta como fechado quando ele termina no calendário. O botão “Fechar o mês” é a sua confirmação de que os números daquele mês estão certos." },
      { rotulo: "Lucro líquido", texto: "Faturamento menos impostos e deduções, menos custo variável, menos despesas fixas, menos financeiro. Investimentos e retiradas ficam abaixo do lucro: mexem só no caixa." },
    ],
    dica: "O painel só é confiável com o sistema em dia. Se a Saúde do sistema não está verde, comece por ela.",
  },
  {
    k: "painel", tela: "painel", grupo: "Resultado", titulo: "Painel de controle: o placar do seu ano", minutos: 2,
    resumo: "É a primeira tela que você abre. Mostra o lucro realizado contra o planejado e leva você direto para onde precisa agir. Nada é digitado aqui.",
    passos: [
      "Leia a faixa do semáforo no topo: ela diz se você está no plano e o que fazer.",
      "Confira o cartão do encontro do mês e quantas tarefas já estão feitas no sistema.",
      "Se aparecer o cartão Saúde do sistema, clique em cada pendência para resolver.",
      "Olhe os seis números e clique no que chamar atenção: ele leva para a tela com o detalhe.",
      "Clique numa barra dos gráficos para ver aquele mês em detalhe logo abaixo.",
    ],
    detalhes: [
      { rotulo: "Semáforo", texto: "Compara o lucro acumulado com o lucro planejado nos meses já terminados. Verde, “No plano”: 100% ou mais. Amarelo, “Atenção”: de 85% a 99%, e o plano de ação vai para o próximo encontro online. Vermelho, “Fora do plano”: abaixo de 85%, com hot seat no presencial, revisão de despesas e conselho extra com o Fabrício. Pode aparecer também “Sem planejamento”, “Plano pronto” (nenhum mês planejado terminou ainda) ou “Sem lançamentos”." },
      { rotulo: "Encontro do mês", texto: "Tema e objetivo do encontro, com a barra “x/y tarefas no sistema”: verde com tudo feito, amarela com parte, vermelha com nada. “Abrir encontro” leva para a página do encontro." },
      { rotulo: "Lucro líquido", texto: "Lucro de janeiro até o último mês terminado, com o plano e o ano projetado (o realizado até agora mais o plano dos meses que faltam). Clique para abrir o DRE." },
      { rotulo: "Faturamento", texto: "Faturamento realizado e quanto ele representa do plano. Clique para abrir o DRE." },
      { rotulo: "Crescimento x ano anterior", texto: "Quanto você cresceu sobre o mesmo período do ano anterior. A meta é 15% ou mais: verde a partir de 15%, amarelo entre 0 e 15%, vermelho se caiu." },
      { rotulo: "Margem líquida", texto: "Quanto de cada real faturado virou lucro." },
      { rotulo: "Despesas", texto: "Despesas realizadas contra o orçado no plano. Fica vermelho se passar do orçado." },
      { rotulo: "Caixa hoje", texto: "Saldo de 1º de janeiro (informado no Planejamento) mais tudo o que o caixa gerou no ano. Mostra também a reserva alvo. Clique para abrir o Fluxo de caixa." },
      { rotulo: "Gráficos mês a mês", texto: "A barra é o realizado; a linha dourada embaixo é o plano. Meses futuros ficam em branco. Clicar numa barra escolhe o mês do bloco “em detalhe”." },
      { rotulo: "Participação de lucro do ano", texto: "Os quatro trimestres, com o lucro, o plano e a situação: Pago, Aprovado, Sugestão ou Aguardando fechamento." },
      { rotulo: "Mês em detalhe", texto: "Realizado, plano e ano anterior do mês escolhido, linha a linha, até o caixa no fim do mês." },
      { rotulo: "Onde vai o dinheiro", texto: "As nove maiores categorias de despesa do ano. “Sem categoria” aparece destacada: é despesa que você precisa classificar em Lançamentos." },
      { rotulo: "Metas do mês", texto: "Faturamento, lucro e teto de despesas do plano, mais as metas que você cadastrou, cada uma com barra colorida." },
      { rotulo: "Compromissos do mês", texto: "Os compromissos assumidos no encontro, com Cumprido, Não cumprido ou Aberto. Para mudar, abra o encontro." },
    ],
    dica: "Quase todo cartão é clicável. Use o painel como mapa: viu o problema, clique e vá resolver.",
  },
  {
    k: "diagnostico", tela: "diagnostico", grupo: "Resultado", titulo: "Diagnóstico e plano de ação: de alerta para ação", minutos: 2,
    resumo: "O sistema lê os seus números, mostra onde o lucro está escapando e transforma cada alerta em uma ação com dono, prazo e impacto no lucro.",
    passos: [
      "Leia os quatro cartões do topo: ponto de equilíbrio, margem de contribuição, fôlego de caixa e projeção do ano.",
      "Desça até “O que os seus números estão dizendo” e leia os alertas, do vermelho para o verde.",
      "Em cada alerta que você vai atacar, clique em “Virar ação”.",
      "No “Plano de ação”, preencha o responsável e o prazo de cada ação e acompanhe a situação até “Feita”.",
      "Se precisar testar uma saída antes de decidir, clique em “Abrir o simulador”.",
    ],
    detalhes: [
      { rotulo: "Base da conta", texto: "Média dos últimos meses já terminados que têm lançamento, no máximo três." },
      { rotulo: "Ponto de equilíbrio", texto: "Quanto você precisa faturar por mês para não ter prejuízo, e a folga que o seu faturamento médio tem sobre esse ponto." },
      { rotulo: "Margem de contribuição", texto: "O que sobra de cada real vendido depois dos impostos e do custo variável. É ela que paga as despesas fixas e gera lucro." },
      { rotulo: "Fôlego de caixa", texto: "Quantos meses o caixa de hoje paga as despesas fixas e o financeiro. Verde a partir de 2 meses, amarelo de 1 a 2, vermelho abaixo de 1." },
      { rotulo: "Projeção de lucro do ano", texto: "Verde se a projeção alcança o plano do ano, amarela se fica abaixo." },
      { rotulo: "Alertas", texto: "Mostram, entre outros: lucro abaixo do plano e a linha que mais pesou, quanto de lucro por mês falta para fechar o ano, faturamento perto do ponto de equilíbrio, fôlego curto, margem caindo três meses seguidos, despesa fixa subindo com faturamento parado, mais de 5% das despesas sem categoria e crescimento abaixo de 15%." },
      { rotulo: "Virar ação", texto: "Cria a ação no plano já com o impacto mensal calculado. Se a ação já existe, aparece “No plano de ação”." },
      { rotulo: "Onde o plano e o realizado se separaram", texto: "Para cada linha, o realizado, o plano, a diferença e o efeito no lucro. Em vermelho o que piorou o resultado." },
      { rotulo: "Plano de ação", texto: "Cada ação tem texto, responsável, prazo (fica vermelho quando vence), impacto por mês e situação: Aberta, Em andamento, Feita ou Cancelada. Responsável e prazo salvam quando você sai do campo. Para criar uma ação à mão, use o formulário com “Nova ação”, “Responsável”, “Prazo” e “Impacto por mês (R$)” e clique em “Adicionar”." },
    ],
    cuidados: ["Sem planejamento ou sem lançamentos nos meses terminados, o diagnóstico só avisa o que falta.", "“Excluir” uma ação pede confirmação e não volta."],
  },
  {
    k: "dre", tela: "dre", grupo: "Resultado", titulo: "DRE: quanto a empresa lucrou de verdade", minutos: 1,
    resumo: "O DRE mostra, mês a mês, do faturamento até o lucro líquido, pela data de competência, com o plano do ano ao lado. É só leitura: os números vêm dos lançamentos.",
    passos: [
      "Leia de cima para baixo: faturamento, impostos, custo variável, despesas fixas, financeiro e lucro.",
      "Compare a coluna “Ano” com a coluna “Plano”.",
      "Olhe a coluna “% fat.” para ver quanto cada linha pesa sobre o faturamento.",
      "Se a linha “(−) Sem categoria” tiver valor, vá em Lançamentos e ligue essas categorias a um grupo.",
    ],
    detalhes: [
      { rotulo: "Colunas", texto: "Jan a Dez em milhares (k), o total do ano, o peso sobre o faturamento (% fat.) e o plano do ano. Meses que ainda não terminaram aparecem apagados." },
      { rotulo: "Receita líquida", texto: "Faturamento bruto menos impostos e deduções." },
      { rotulo: "Margem de contribuição", texto: "Receita líquida menos custo variável." },
      { rotulo: "Despesas fixas (total)", texto: "Soma de Pessoal, Administrativas, Comercial e marketing e Sem categoria. O plano tem só o total, não cada grupo." },
      { rotulo: "Resultado operacional", texto: "Margem de contribuição menos despesas fixas." },
      { rotulo: "Lucro líquido e Margem líquida", texto: "Resultado operacional menos o financeiro, e quanto isso representa do faturamento." },
      { rotulo: "Abaixo do lucro", texto: "Investimentos e retiradas e participação aparecem em cinza no fim: não reduzem o lucro, só o caixa." },
    ],
    cuidados: ["Despesa sem grupo do DRE entra como despesa fixa em “Sem categoria”. Isso distorce a sua análise."],
  },
  {
    k: "dfc", tela: "dfc", grupo: "Resultado", titulo: "Fluxo de caixa: o dinheiro que entrou e saiu", minutos: 1,
    resumo: "O fluxo de caixa mostra o que entrou e saiu de verdade, pela data do pagamento. Lucro e caixa são coisas diferentes: uma venda a prazo entra no DRE no mês da venda e no caixa no mês em que é paga.",
    passos: [
      "Confira se o gráfico começa no saldo certo. Se aparecer “informe o saldo de 1º de janeiro no Planejamento”, preencha esse campo no Planejamento.",
      "Veja o saldo no fim de cada mês contra a reserva alvo.",
      "Na tabela, leia recebimentos, pagamentos e a geração de caixa de cada mês.",
      "Olhe as linhas cinza “Em aberto: a receber” e “Em aberto: a pagar” para antecipar o caixa dos próximos meses.",
    ],
    detalhes: [
      { rotulo: "Saldo de caixa no fim de cada mês", texto: "Gráfico do saldo, começando no saldo de 1º de janeiro do Planejamento, com a reserva alvo como referência." },
      { rotulo: "Linhas da tabela", texto: "Saldo inicial, (+) Recebimentos, (−) Pagamentos operacionais, (−) Juros e tarifas, (−) Investimentos, (−) Retiradas e participação de lucro, Geração de caixa do mês e Saldo final." },
      { rotulo: "Coluna Ano", texto: "O saldo inicial é o de janeiro e o saldo final é o de dezembro." },
    ],
    cuidados: ["Conta que ainda não foi baixada como paga não entra no caixa. Dê baixa em Lançamentos, em “Contas em aberto”."],
  },
  {
    k: "planejamento", tela: "planejamento", grupo: "Plano do ano", titulo: "Planejamento: montando o seu ano", minutos: 2,
    resumo: "É a primeira tela a preencher no ano. Aqui você monta o faturamento com crescimento, o orçamento de despesas, o lucro e a regra de distribuição. Metas, semáforo, diagnóstico, simulador e participação dependem dela.",
    passos: [
      "Confira o “Faturamento do ano anterior”. Ele vem preenchido se o ano anterior está no sistema.",
      "Defina o “Crescimento (%)”. O padrão do Alpha é 15% ou mais.",
      "Ajuste “Impostos (% do faturamento)”, “Custo variável (%)” e “Despesa fixa por mês”.",
      "Clique em “Montar plano”: o sistema preenche os 12 meses.",
      "Preencha “Saldo de caixa em 1º de janeiro”, “Reserva de caixa (alvo)” e “Reinvestimento do lucro (%)”.",
      "Ajuste à mão qualquer mês na grade “O plano mês a mês”, escreva as observações e clique em “Salvar planejamento”.",
    ],
    detalhes: [
      { rotulo: "Montar plano", texto: "Multiplica o faturamento do ano anterior pelo crescimento e distribui pelos meses seguindo a sazonalidade do ano anterior (ou igual nos 12 meses, se não houver histórico). Impostos e custo variável viram % de cada mês; a despesa fixa fica igual todo mês; o financeiro usa a média do ano anterior." },
      { rotulo: "Saldo de caixa em 1º de janeiro", texto: "O dinheiro que a empresa tinha no primeiro dia do ano. Alimenta o Caixa hoje e o Fluxo de caixa." },
      { rotulo: "Reserva de caixa (alvo)", texto: "Quanto a empresa precisa manter em caixa. Conta na Saúde do sistema e na regra da Participação de lucro." },
      { rotulo: "Reinvestimento do lucro (%)", texto: "Quanto do lucro, depois da reserva, volta para a empresa. O padrão é 20%." },
      { rotulo: "O plano mês a mês", texto: "Grade editável com Faturamento, Impostos e deduções, Custo variável, Despesas fixas, Financeiro e Investimento (abaixo do lucro). Lucro líquido e margem são calculados sozinhos." },
      { rotulo: "Observações do planejamento", texto: "Registre as premissas, as decisões e os investimentos do ano." },
    ],
    cuidados: [
      "“Montar plano” sobrescreve a grade na tela. Nada fica gravado até você clicar em “Salvar planejamento”.",
      "Valores em reais inteiros: o ponto separa milhar. Nos campos de %, ponto ou vírgula valem como decimal.",
      "Quem entrou no meio do ano planeja do mês de entrada até dezembro; o ano seguinte inteiro é montado em novembro.",
    ],
  },
  {
    k: "metas", tela: "metas", grupo: "Plano do ano", titulo: "Metas: do plano para o dia a dia", minutos: 1,
    resumo: "As metas da empresa vêm do Planejamento. As metas de produto, vendedor e indicador você cadastra aqui, mês a mês.",
    passos: [
      "Escolha o mês no campo “Mês”.",
      "Confira as “Metas da empresa”: faturamento, lucro líquido, teto de despesas e margem líquida.",
      "No formulário, escolha o “Tipo”, escreva o “Nome”, escolha a “Unidade”, informe a “Meta” e clique em “Adicionar meta”.",
      "Ao longo do mês, digite o “realizado” de cada meta cadastrada.",
      "Com o mês pronto, clique em “Replicar metas deste mês até dezembro”.",
    ],
    detalhes: [
      { rotulo: "Metas da empresa", texto: "Vêm do Planejamento; o realizado vem do financeiro. O teto de despesas funciona ao contrário: verde enquanto o gasto fica dentro do teto, vermelho se passar." },
      { rotulo: "Tipo", texto: "Produto, Vendedor, Indicador ou Empresa." },
      { rotulo: "Nome", texto: "Por exemplo: o nome do vendedor, o produto ou o indicador, como ticket médio." },
      { rotulo: "Unidade", texto: "R$, Quantidade ou %." },
      { rotulo: "realizado", texto: "Nas metas cadastradas aqui, o realizado é digitado por você e salva quando sai do campo." },
      { rotulo: "Cores da barra", texto: "Verde a partir de 100% da meta, amarela de 85% a 99%, vermelha abaixo de 85%." },
      { rotulo: "Replicar metas deste mês até dezembro", texto: "Copia as metas do mês para todos os meses seguintes, sem duplicar as que já existem." },
    ],
    cuidados: ["“Excluir” apaga a meta na hora, sem pedir confirmação.", "A Saúde do sistema cobra metas cadastradas para o mês atual."],
    dica: "Algumas tarefas dos encontros são conferidas pelo nome da meta: uma meta com IA, CAC ou ticket no nome conta sozinha.",
  },
  {
    k: "simulador", tela: "simulador", grupo: "Plano do ano", titulo: "Simulador de lucro: teste antes de decidir", minutos: 1,
    resumo: "Mexa em preço, volume, custo variável e despesa fixa e veja na hora o efeito no lucro do mês e do ano. Nada do que você mexe altera os seus números reais.",
    passos: [
      "Confira a base no aviso do topo: a média dos últimos meses terminados.",
      "Arraste as barras das quatro alavancas ou digite o % ao lado.",
      "Veja em “Lucro no cenário” quanto você ganha por mês e em 12 meses, e se o cenário chega ao lucro do plano.",
      "Use “Qual alavanca pesa mais” para descobrir onde 1 ponto faz mais diferença.",
      "Gostou do cenário? Clique em “Salvar cenário no plano de ação”.",
    ],
    detalhes: [
      { rotulo: "Preço", texto: "Reajuste de tabela ou menos desconto. Barra de −20% a +30%." },
      { rotulo: "Volume de vendas", texto: "Mais clientes ou mais vendas por cliente. Barra de −30% a +50%." },
      { rotulo: "Custo variável", texto: "Fornecedor, frete, comissão, insumo. Barra de −30% a +30%." },
      { rotulo: "Despesa fixa", texto: "Pessoal, aluguel, sistemas, marketing fixo. Barra de −30% a +30%." },
      { rotulo: "Botões prontos", texto: "“Zerar”, “Preço +5%”, “Volume +15%” e “Um pouco de cada”." },
      { rotulo: "O mês, hoje e no cenário", texto: "Tabela com o mês de hoje, o mês no cenário e a diferença em cada linha." },
      { rotulo: "Salvar cenário no plano de ação", texto: "Cria a ação “Cenário do simulador” com o ganho mensal como impacto. Ela aparece no Diagnóstico." },
    ],
    cuidados: ["O simulador precisa de pelo menos um mês terminado com lançamentos.", "É para comparar caminhos, não uma previsão exata."],
  },
  {
    k: "participacao", tela: "participacao", grupo: "Seu dinheiro", titulo: "Participação de lucro: o seu dinheiro, com regra", minutos: 1,
    resumo: "A cada trimestre, o lucro é dividido em três partes: reserva de caixa, reinvestimento e a participação do dono. O sistema sugere os valores; você aprova e marca como paga.",
    passos: [
      "Confira a regra do ano no aviso do topo: reserva alvo e % de reinvestimento, que vêm do Planejamento.",
      "Quando o trimestre terminar, abra o cartão dele e veja o lucro, o plano e o caixa no fim do trimestre.",
      "Ajuste, se quiser, “Reserva de caixa”, “Reinvestimento” e “Participação do dono”.",
      "Clique em “Aprovar”.",
      "Depois de pagar, clique em “Marcar como paga” e lance a retirada em Lançamentos, numa categoria do grupo Retirada / participação de lucro.",
    ],
    detalhes: [
      { rotulo: "Como a conta é feita", texto: "1. Lucro do trimestre (se for negativo, conta zero). 2. Reserva: o que falta para o caixa do fim do trimestre chegar à reserva alvo, até o limite do lucro. 3. Reinvestimento: o % do planejamento sobre o que sobrou. 4. Participação do dono: o resto." },
      { rotulo: "Trimestres", texto: "Abril fecha janeiro a março, julho fecha abril a junho, outubro fecha julho a setembro e dezembro fecha o ano." },
      { rotulo: "Libera quando o trimestre fechar", texto: "Antes do fim do trimestre os botões ficam desligados." },
      { rotulo: "Pago no ano até agora", texto: "Soma do que você já marcou como pago." },
    ],
    cuidados: [
      "“Marcar como paga” trava o trimestre e não tem botão para desfazer.",
      "Marcar como paga não lança nada no caixa. Lance a retirada em Lançamentos; no grupo Retirada ela não reduz o lucro do DRE.",
    ],
  },
  {
    k: "encontros", tela: "cronograma", grupo: "A mesa", titulo: "Encontros do ano e a página do encontro", minutos: 2,
    resumo: "Os 12 encontros do ano, cada um com a aula do mês, os números que abrem a mesa, as tarefas no sistema, a presença, os compromissos e a ata.",
    passos: [
      "Em Encontros do ano, clique no mês para abrir o encontro.",
      "Em “O que você faz no sistema”, faça cada tarefa. Use o botão de cada uma para ir direto à tela certa.",
      "Antes do encontro, leia “A Mesa: os números” do mês anterior.",
      "Em “Datas e presença”, registre as datas e se esteve na imersão e nos encontros online.",
      "Em “Compromissos”, escreva os três compromissos do mês e clique em “Adicionar”.",
      "No fim, escreva a ata e clique em “Salvar ata”.",
    ],
    detalhes: [
      { rotulo: "Calendário", texto: "3 imersões presenciais de 2 dias, sexta e sábado, em março, junho e novembro, e encontros online todo mês: 2 por mês, 1 nos meses de imersão." },
      { rotulo: "Cartão do mês", texto: "Mês, data da imersão, tema, objetivo, a barra “x/y no sistema” e os marcos do mês." },
      { rotulo: "Tarefas conferidas pelo sistema", texto: "Marcadas com “O sistema confere sozinho quando estiver feito”. Não dá para marcar à mão: basta fazer a tarefa na tela indicada." },
      { rotulo: "Tarefas manuais", texto: "Têm o botão “Marque quando concluir”. Salva na hora." },
      { rotulo: "A Mesa: os números", texto: "Faturamento, despesas, lucro, margem e lucro acumulado do mês anterior, contra o plano. Em janeiro a base é o ano anterior: troque o ano no topo." },
      { rotulo: "Datas e presença", texto: "“Imersão (1º dia)” nos meses presenciais, “Online”, “Esteve na imersão” e “Encontros online de que participou”. Salvam assim que você muda." },
      { rotulo: "Compromissos", texto: "Três por encontro, cobrados no encontro online. Situação: Aberto, Cumprido ou Não cumprido. Aparecem no Painel e contam na Saúde do sistema." },
      { rotulo: "Ata do encontro", texto: "Texto livre com as decisões do encontro." },
    ],
    cuidados: ["A ata é o único campo da página que só grava ao clicar em “Salvar ata”.", "Compromisso não tem botão de excluir: escreva com cuidado."],
  },
  {
    k: "mesa", tela: "mesa", grupo: "A mesa", titulo: "Membros e indicações: a sua cadeira na mesa", minutos: 1,
    resumo: "Aqui você monta a sua ficha, faz o um a um do mês, pede indicações e vê quem está na mesa. Dos outros membros aparecem só a empresa, o segmento, a apresentação e o cliente ideal.",
    passos: [
      "Em “A sua cadeira”, preencha “Seu segmento”, “O que a sua empresa faz, em uma frase” e “Seu cliente ideal”, e clique em “Salvar a minha ficha”.",
      "Em “Um a um”, veja o membro sorteado do mês, marque a conversa de 30 minutos e, depois, clique em “Marcar como feito”.",
      "Em “Pedidos de indicação”, escreva quem você quer conhecer e clique em “Publicar pedido”.",
      "Nos pedidos dos outros, se conhecer alguém, fale com a empresa indicada.",
      "Atualize a situação dos seus pedidos: Aberto, Atendido ou Encerrado.",
    ],
    detalhes: [
      { rotulo: "Cartões do topo", texto: "O que a mesa gerou no ano, no mês, o que está em conversa e a sua parte. “A sua parte” leva a Negócios da mesa." },
      { rotulo: "Segmento", texto: "Cada segmento tem uma cadeira só. Se já existir uma com o mesmo segmento, o sistema avisa para falar com o Fabrício." },
      { rotulo: "Célula", texto: "Grupo menor dentro da mesa, definido pelo time UNV." },
      { rotulo: "Quem está na mesa", texto: "Os membros por célula, com o seu marcado como “(você)”." },
    ],
  },
  {
    k: "negocios", tela: "negocios", grupo: "A mesa", titulo: "Negócios da mesa: o placar do networking", minutos: 1,
    resumo: "Registre tudo o que você vendeu, comprou, indicou ou fechou de parceria com outros membros. É assim que a mesa sabe quanto gerou de negócio.",
    passos: [
      "Em “Registrar um negócio”, escolha o “Tipo”.",
      "Preencha “Com quem”, “O que foi”, “Valor (R$)”, a “Situação” e a “Data”.",
      "Clique em “Registrar”.",
      "Quando a conversa avançar, mude a situação na lista para Fechado ou Não avançou.",
    ],
    detalhes: [
      { rotulo: "Tipo", texto: "Vendi para um membro, Comprei de um membro, Indicação recebida ou Parceria." },
      { rotulo: "Situação", texto: "Em conversa, Fechado ou Não avançou." },
      { rotulo: "Gerado na mesa", texto: "Soma dos negócios fechados no ano, sem contar as compras." },
      { rotulo: "Retorno sobre o Alpha", texto: "Quantas vezes o que a mesa gerou para você paga o investimento no Alpha. Verde a partir de 1x." },
    ],
    cuidados: ["“Com quem” é obrigatório.", "Estes números são digitados por você: não vêm do financeiro."],
  },
  {
    k: "lancamentos", tela: "lancamentos", grupo: "Dados", titulo: "Lançamentos: de onde vêm os números", minutos: 2,
    resumo: "Tudo o que o painel mostra sai daqui. Os lançamentos chegam pela integração com o seu ERP ou financeiro, ou você lança à mão. Aqui também se liga cada categoria ao grupo certo do DRE e se dá baixa nas contas.",
    passos: [
      "Em “De onde vêm os números”, confira a data do último lançamento e a origem.",
      "Em “Categorias e grupo do DRE”, escolha o grupo de cada categoria até não sobrar nenhuma sem grupo.",
      "Use o “Lançamento rápido” para o que não vem pela integração.",
      "Em “Contas em aberto”, informe a data e clique em “Marcar como pago” ou “Marcar como recebido”.",
      "Confira os “Últimos lançamentos” e corrija o que estiver errado.",
    ],
    detalhes: [
      { rotulo: "Lançamento rápido", texto: "“Tipo” (Receita ou Despesa), “Descrição”, “Categoria”, “Valor”, “Competência” e “Já pago?”. Clique em “Lançar”. O vencimento fica igual à competência; se marcado como pago, o pagamento também." },
      { rotulo: "Contas em aberto", texto: "O que falta pagar e receber, com o vencimento (vermelho quando venceu). O caixa passa a contar a partir da data que você informar." },
      { rotulo: "Grupos do DRE", texto: "Receita, Impostos e deduções, Custo variável, Pessoal, Administrativa, Comercial e marketing, Financeiro (juros, tarifas), Investimento e Retirada / participação de lucro. A troca salva na hora." },
      { rotulo: "Nova categoria", texto: "Crie a categoria, escolha o grupo e clique em “Criar categoria”." },
      { rotulo: "Últimos lançamentos", texto: "Os 40 mais recentes, com competência, descrição, categoria, tipo, valor, situação e origem. Dá para voltar para em aberto, marcar como pago ou recebido hoje e excluir." },
    ],
    cuidados: [
      "Categoria sem grupo cai em “Sem categoria” e entra como despesa fixa no DRE.",
      "A Saúde do sistema cobra lançamento com no máximo 10 dias.",
      "Só dá para excluir lançamentos feitos aqui no Alpha, e a exclusão não volta.",
    ],
  },
  {
    k: "fechamento", tela: "fechamento", grupo: "Dados", titulo: "Fechamento do mês: até o dia 10", minutos: 1,
    resumo: "Todo mês você confere os números e fecha o mês até o dia 10 do mês seguinte. É a prova de que o sistema está alimentado e conta na Saúde do sistema.",
    passos: [
      "Abra o cartão do mês que terminou.",
      "Confira as três conferências: vendas lançadas, despesas lançadas e todas as despesas com categoria.",
      "Se faltar algo, clique em “Conferir lançamentos” e acerte em Lançamentos.",
      "Olhe o DRE e o Fluxo de caixa contra o extrato do banco.",
      "Escreva uma observação, se quiser, e clique em “Fechar o mês”.",
    ],
    detalhes: [
      { rotulo: "Situações do mês", texto: "Antes da sua entrada, Ainda não terminou, Aberto no prazo, Passou do prazo (depois do dia 10 do mês seguinte), Fechado no prazo e Fechado fora do prazo." },
      { rotulo: "Conferências", texto: "Avisam o que pode estar faltando, mas não impedem o fechamento. Feche só depois de conferir." },
      { rotulo: "Reabrir", texto: "Reabre um mês fechado para corrigir. Pede confirmação, e o registro de fechamento no prazo é perdido." },
    ],
    cuidados: ["Mês que passa do prazo derruba a Saúde do sistema."],
  },
];
