import { 
  Layers, 
  RefreshCw, 
  TrendingUp, 
  MapPin, 
  Crown, 
  Users2, 
  Megaphone, 
  MessageSquare, 
  Star, 
  Brain,
  Zap,
  DollarSign,
  Users,
  Heart,
  Scale,
  Bot,
  Target,
  Handshake,
  Sparkles
} from "lucide-react";

export interface ProductProblemSolution {
  problem: string;
  solution: string;
  result: string;
}

export interface ProductDetail {
  id: string;
  name: string;
  tagline: string;
  icon: React.ComponentType<{ className?: string }>;
  color: string;
  price: string;
  priceType: string;
  description: string;
  deliverables: string[];
  bestFor: string;
  whyRecommended: string;
  problemsSolved: ProductProblemSolution[];
  keyBenefits: string[];
  timeToResults: string;
  idealProfile: string[];
  notFor: string[];
}

export const productDetails: Record<string, ProductDetail> = {
  // Descontinuado: fora do site, mantido só pelo histórico interno (ver discontinuedProductIds).
  core: {
    id: "core",
    name: "UNV Core",
    tagline: "Fundação Comercial Inicial",
    icon: Layers,
    color: "bg-blue-500",
    price: "R$ 1.997",
    priceType: "único",
    description: "Produto de entrada para empresas que precisam estruturar sua base comercial do zero.",
    deliverables: [
      "Diagnóstico comercial direcional",
      "Estruturação básica de funil de vendas",
      "Scripts essenciais de abordagem",
      "Definição de metas básicas",
      "UNV AI Advisor nível básico",
      "Cobrança básica de execução"
    ],
    bestFor: "Empresas com faturamento a partir de R$ 20k/mês que estão começando a organizar vendas",
    whyRecommended: "Você está no momento de estruturar a base. O Core vai te dar a fundação necessária para crescer com método.",
    problemsSolved: [
      {
        problem: "Vendas acontecem sem método, na base da sorte",
        solution: "Estruturação de funil de vendas com etapas claras e mensuráveis",
        result: "Você sabe exatamente onde cada lead está e o que fazer para avançá-lo"
      },
      {
        problem: "Não sabe o que falar para o cliente em cada momento",
        solution: "Scripts de abordagem prontos para cada fase do funil",
        result: "Comunicação padronizada que gera mais confiança e conversão"
      },
      {
        problem: "Não tem metas claras nem sabe quanto precisa vender",
        solution: "Definição de metas básicas baseadas em capacidade real",
        result: "Clareza de onde precisa chegar e como medir progresso"
      },
      {
        problem: "Vendas dependem 100% de você, dono do negócio",
        solution: "Processo documentado que qualquer pessoa pode seguir",
        result: "Base para delegar vendas ou contratar seu primeiro vendedor"
      }
    ],
    keyBenefits: [
      "Sair do amadorismo comercial",
      "Ter um processo replicável",
      "Medir resultados pela primeira vez",
      "Preparar base para escalar"
    ],
    timeToResults: "30-60 dias para ver os primeiros resultados",
    idealProfile: [
      "Faturamento a partir de R$ 20k/mês",
      "Vende sozinho ou com 1-2 pessoas",
      "Nunca estruturou vendas antes",
      "Quer começar certo"
    ],
    notFor: [
      "Quem já tem processo comercial funcionando",
      "Empresas com time comercial estruturado",
      "Quem busca acelerar vendas já consistentes"
    ]
  },
  // Descontinuado: fora do site, mantido só pelo histórico interno (ver discontinuedProductIds).
  control: {
    id: "control",
    name: "UNV Control",
    tagline: "Direção Comercial Recorrente",
    icon: RefreshCw,
    color: "bg-emerald-500",
    price: "R$ 5.997",
    priceType: "/ano",
    description: "Acompanhamento mensal recorrente para manter a disciplina comercial ativa.",
    deliverables: [
      "Direção estratégica mensal",
      "Acompanhamento via AI semanal",
      "Templates e scripts prontos",
      "Cobrança de execução contínua",
      "Acesso à comunidade UNV",
      "UNV AI Advisor nível execução"
    ],
    bestFor: "Empresas a partir de R$ 50k/mês que já vendem mas perdem ritmo sem cobrança externa",
    whyRecommended: "Você já tem vendas acontecendo, mas precisa de constância. O Control mantém a disciplina mês a mês.",
    problemsSolved: [
      {
        problem: "Vendas boas um mês, péssimas no outro — montanha-russa de faturamento",
        solution: "Direção estratégica mensal com cobrança de execução contínua",
        result: "Previsibilidade de receita e crescimento constante"
      },
      {
        problem: "Sabe o que fazer mas não consegue manter disciplina sozinho",
        solution: "Acompanhamento semanal via AI + direção mensal",
        result: "Alguém cobrando você toda semana, impossível perder o ritmo"
      },
      {
        problem: "Não tem com quem trocar sobre desafios comerciais",
        solution: "Comunidade de empresários com os mesmos desafios",
        result: "Rede de apoio e benchmarks de quem está no mesmo nível"
      },
      {
        problem: "Fica reinventando a roda em cada problema comercial",
        solution: "Templates e scripts prontos para as situações mais comuns",
        result: "Não perde tempo criando, só executa o que já funciona"
      }
    ],
    keyBenefits: [
      "Consistência de execução comercial",
      "Alguém para cobrar resultados",
      "Comunidade de empresários",
      "Previsibilidade de faturamento"
    ],
    timeToResults: "Resultados visíveis a partir do 2º mês",
    idealProfile: [
      "Faturamento a partir de R$ 50k/mês",
      "Já tem alguma estrutura comercial",
      "Precisa de cobrança externa",
      "Quer manter momentum"
    ],
    notFor: [
      "Quem não tem processo nenhum (precisa do Core antes)",
      "Quem busca transformação acelerada (precisa do Sales Acceleration)",
      "Quem não tem disciplina para executar"
    ]
  },
  "sales-acceleration": {
    id: "sales-acceleration",
    name: "UNV Sales Acceleration",
    tagline: "Diretor comercial como sistema",
    icon: TrendingUp,
    color: "bg-accent",
    price: "Sob diagnóstico",
    priceType: "",
    description: "Implantação em 45 dias e gestão mensal pelos números, com um consultor da UNV acompanhando o time todos os dias.",
    deliverables: [
      "Mapa do funil e meta por vendedor",
      "CRM montado e WhatsApp conectado",
      "Time treinado no uso do sistema",
      "Agente de IA respondendo o lead em até 1 minuto",
      "Funil que anda sozinho",
      "Meta do dia e cobrança no grupo de WhatsApp",
      "Painel do dono no celular",
      "Reunião quinzenal com o dono",
      "Treino dirigido, 1 por mês",
      "Relatório do mês"
    ],
    bestFor: "Empresas a partir de R$ 50 mil por mês, com pelo menos 1 vendedor, que querem bater meta todo mês",
    whyRecommended: "Você tem time e lead chegando, mas a venda depende do vendedor fazer o que nem sempre faz. O Sales Acceleration instala o sistema que faz por ele e gere pelos números.",
    problemsSolved: [
      {
        problem: "Lead demora para ser respondido e esfria",
        solution: "Agente de IA respondendo em até 1 minuto, qualificando e agendando",
        result: "Nenhum lead esperando, inclusive fora do horário"
      },
      {
        problem: "Vendedor não atualiza o CRM e você não sabe onde a venda está",
        solution: "Funil que anda sozinho e perguntas do Marcelo no grupo, com cobrança de quem não responde",
        result: "Funil atualizado sem depender do vendedor"
      },
      {
        problem: "Você, dono, precisa cobrar o time todo dia",
        solution: "Meta do dia de cada vendedor e cobrança diária no grupo de WhatsApp",
        result: "Cobrança acontecendo sem você"
      },
      {
        problem: "Não sabe se vai bater a meta do mês",
        solution: "Painel do dono no celular com meta, vendas, leads, tempo de resposta e reuniões",
        result: "Você vê o número a qualquer hora e decide cedo"
      },
      {
        problem: "Reunião de consultoria que não vira ação",
        solution: "Toda reunião segue um roteiro e termina em tarefa, com dono e prazo",
        result: "Combinado cumprido e conferido"
      }
    ],
    keyBenefits: [
      "Operação instalada em 45 dias",
      "Lead respondido na hora",
      "Funil atualizado sem depender do vendedor",
      "Cobrança diária sem você",
      "Gestão pelos números, com decisão a cada 15 dias"
    ],
    timeToResults: "Operação instalada em 45 dias; retrato do primeiro mês no dia 45",
    idealProfile: [
      "Faturamento a partir de R$ 50 mil/mês",
      "Pelo menos 1 vendedor",
      "Lead chegando pelo WhatsApp",
      "Disposto a conectar o WhatsApp comercial ao sistema"
    ],
    notFor: [
      "Quem quer só treinamento de vendedor",
      "Quem não quer conectar o WhatsApp comercial",
      "Quem espera vendedor da UNV dentro da empresa"
    ]
  },
  "growth-room": {
    id: "growth-room",
    name: "UNV Growth Room",
    tagline: "Imersão Presencial Estratégica",
    icon: MapPin,
    color: "bg-orange-500",
    price: "R$ 12.000",
    priceType: "por empresa",
    description: "Imersão presencial de 3 dias para clareza estratégica e plano de 90 dias.",
    deliverables: [
      "3 dias de imersão presencial",
      "Diagnóstico pré-imersão",
      "Direção estratégica intensiva",
      "Estruturação completa de funil",
      "Scripts e roteiros",
      "Plano de 90 dias",
      "Acompanhamento pós-imersão",
      "Treinamento intensivo"
    ],
    bestFor: "CEOs/donos de empresas R$ 150k a R$ 600k/mês que precisam parar e repensar a direção",
    whyRecommended: "Você precisa de clareza e direção. A Growth Room te tira do operacional para pensar estrategicamente.",
    problemsSolved: [
      {
        problem: "Cabeça tão no operacional que não consegue pensar estrategicamente",
        solution: "3 dias presenciais fora do ambiente de trabalho, 100% focado em estratégia",
        result: "Sai com clareza total do que fazer nos próximos 90 dias"
      },
      {
        problem: "Não sabe por onde começar para organizar o comercial",
        solution: "Diagnóstico pré-imersão + estruturação completa durante os 3 dias",
        result: "Funil estruturado, scripts prontos, prioridades definidas"
      },
      {
        problem: "Toma decisões sozinho, sem conselho ou segunda opinião qualificada",
        solution: "Direção estratégica intensiva com quem já passou por isso centenas de vezes",
        result: "Decisões mais seguras, menos erros caros"
      },
      {
        problem: "Volta de eventos/cursos motivado mas não implementa nada",
        solution: "Plano de 90 dias concreto + acompanhamento pós-imersão",
        result: "Implementação garantida, não fica só na motivação"
      }
    ],
    keyBenefits: [
      "Clareza estratégica em 3 dias",
      "Plano de 90 dias pronto",
      "Saída do operacional",
      "Implementação acompanhada"
    ],
    timeToResults: "Clareza imediata, resultados em 90 dias",
    idealProfile: [
      "Faturamento R$ 150k-600k/mês",
      "CEO/dono que vive no operacional",
      "Precisa de clareza estratégica",
      "Pode se ausentar 3 dias"
    ],
    notFor: [
      "Quem não pode parar 3 dias",
      "Quem só quer execução (precisa do Sales Acceleration)",
      "Quem já tem clareza estratégica"
    ]
  },
  partners: {
    id: "partners",
    name: "UNV Partners",
    tagline: "Direção Estratégica & Board Externo",
    icon: Crown,
    color: "bg-amber-500",
    price: "R$ 30.000",
    priceType: "/ano",
    description: "Fabrício como seu diretor comercial de fato, não como consultor.",
    deliverables: [
      "Board quinzenal de direção com o diretor comercial Fabrício Nunes",
      "Acompanhamento semanal",
      "Cobrança de execução direta",
      "Direção individual recorrente",
      "Comunidade elite",
      "UNV AI Advisor estratégico",
      "Eventos exclusivos",
      "Experiência Mansão recorrente",
      "Benchmark com pares"
    ],
    bestFor: "Empresários de R$ 300k a R$ 2M/mês buscando parceria estratégica de decisão",
    whyRecommended: "Você já cresceu e precisa de um parceiro de decisão, não apenas orientação. O Partners te dá isso.",
    problemsSolved: [
      {
        problem: "Decisões estratégicas tomadas sozinho, sem conselho qualificado",
        solution: "Board quinzenal de direção com o Fabrício + direção individual com quem já escalou dezenas de empresas",
        result: "Decisões mais assertivas, menos erros caros, crescimento mais rápido"
      },
      {
        problem: "Solidão do topo — não tem pares do seu nível para trocar",
        solution: "Comunidade elite de empresários do mesmo porte + Experiência Mansão recorrente",
        result: "Rede de confiança, benchmarks reais, insights de quem está no mesmo jogo"
      },
      {
        problem: "Time executa mas você não tem quem cobre você como dono",
        solution: "Cobrança de execução direta + acompanhamento semanal",
        result: "Accountability de verdade, impossível procrastinar decisões importantes"
      },
      {
        problem: "Cresceu mas não sabe qual próximo passo estratégico tomar",
        solution: "Direção estratégica recorrente focada no seu estágio específico",
        result: "Clareza do que priorizar em cada momento da empresa"
      }
    ],
    keyBenefits: [
      "Parceria estratégica de alto nível",
      "Rede de empresários elite",
      "Accountability do dono",
      "Experiência Mansão recorrente"
    ],
    timeToResults: "Impacto nas decisões imediato, resultados mensuráveis em 3-6 meses",
    idealProfile: [
      "Faturamento R$ 300k-2M/mês",
      "Busca parceiro de decisão",
      "Quer networking de alto nível",
      "Pode investir R$ 2.5k/mês"
    ],
    notFor: [
      "Quem busca só execução operacional",
      "Quem não está no nível de faturamento",
      "Quem quer solução rápida e barata"
    ]
  },
  // Descontinuado: fora do site, mantido só pelo histórico interno (ver discontinuedProductIds).
  "sales-ops": {
    id: "sales-ops",
    name: "UNV Sales Ops",
    tagline: "Padronização & Treinamento de Times",
    icon: Users2,
    color: "bg-violet-500",
    price: "R$ 12.000",
    priceType: "/ano",
    description: "Treinamentos quinzenais por nível (SDR, Closer, Gestor) com trilhas por cargo, onboarding e padronização de discurso para times comerciais.",
    deliverables: [
      "Trilhas por cargo (SDR, Closer, Gestor)",
      "Avaliações e scorecards",
      "Scripts por cargo",
      "Metas e KPIs por cargo",
      "Cobrança via trilhas",
      "UNV AI Advisor por cargo"
    ],
    bestFor: "Empresas R$ 200k+/mês com 5+ vendedores que perdem padrão quando alguém sai",
    whyRecommended: "Você tem time grande e precisa de padrão. O Sales Ops garante que todos sigam o mesmo método.",
    problemsSolved: [
      {
        problem: "Onboarding de vendedor novo demora meses e depende do gestor/dono",
        solution: "Trilhas por cargo com todo o conhecimento estruturado",
        result: "Vendedor novo produzindo em semanas, não em meses"
      },
      {
        problem: "Quando um vendedor bom sai, o conhecimento vai junto",
        solution: "Todo conhecimento documentado nas trilhas, não na cabeça das pessoas",
        result: "Empresa não perde performance quando troca pessoas"
      },
      {
        problem: "Cada vendedor faz de um jeito — não tem padrão",
        solution: "Scripts por cargo + avaliações padronizadas + scorecards",
        result: "Todo mundo no mesmo padrão, resultado previsível"
      },
      {
        problem: "Gestor não sabe como desenvolver cada vendedor",
        solution: "Avaliações individuais + trilhas de desenvolvimento específicas",
        result: "Caminho claro de evolução para cada pessoa do time"
      }
    ],
    keyBenefits: [
      "Onboarding acelerado",
      "Conhecimento documentado",
      "Padronização de discurso",
      "Desenvolvimento individual"
    ],
    timeToResults: "Impacto no onboarding imediato, padronização em 60-90 dias",
    idealProfile: [
      "Faturamento R$ 200k+/mês",
      "Time de 5+ vendedores",
      "Alta rotatividade ou crescimento",
      "Precisa de padronização"
    ],
    notFor: [
      "Times pequenos (menos de 5 pessoas)",
      "Quem não tem processo base (precisa do Core/Sales Acceleration primeiro)",
      "Quem busca direção estratégica (precisa do Partners)"
    ]
  },
  ads: {
    id: "ads",
    name: "UNV Ads",
    tagline: "Tráfego & Geração de Demanda",
    icon: Megaphone,
    color: "bg-green-500",
    price: "R$ 1.800 a R$ 4.000",
    priceType: "/mês + mídia",
    description: "Campanhas de tráfego pago integradas com vendas para gerar demanda qualificada.",
    deliverables: [
      "Gestão completa de tráfego",
      "Diagnóstico de demanda",
      "Estruturação de funil de aquisição",
      "Copies otimizadas",
      "Métricas CPL/CAC",
      "Otimização semanal",
      "Integração marketing/vendas",
      "Geração de leads qualificados"
    ],
    bestFor: "Empresas R$ 100k a R$ 1M+/mês com time comercial ativo precisando de mais leads",
    whyRecommended: "Você precisa de mais demanda qualificada. O Ads gera os leads, seu time converte.",
    problemsSolved: [
      {
        problem: "Poucos leads — time comercial ocioso esperando oportunidades",
        solution: "Campanhas de tráfego pago estruturadas para gerar volume qualificado",
        result: "Leads no volume certo para manter o time produtivo"
      },
      {
        problem: "Leads que chegam não têm qualidade — perda de tempo do time",
        solution: "Funil de aquisição estruturado + copies que qualificam antes de chegar",
        result: "Leads mais preparados, mais fáceis de converter"
      },
      {
        problem: "Marketing e vendas não conversam — desperdício de investimento",
        solution: "Integração completa marketing/vendas com métricas compartilhadas",
        result: "Todo real investido em mídia é rastreado até a venda"
      },
      {
        problem: "Não sabe quanto custa trazer um cliente — investe no escuro",
        solution: "Métricas CPL/CAC claras + otimização semanal baseada em dados",
        result: "Clareza total do ROI de cada canal, otimização contínua"
      }
    ],
    keyBenefits: [
      "Volume de leads qualificados",
      "Integração marketing/vendas",
      "Métricas claras de ROI",
      "Otimização contínua"
    ],
    timeToResults: "Primeiros leads em 7-14 dias, otimização em 60-90 dias",
    idealProfile: [
      "Faturamento R$ 100k-1M+/mês",
      "Time comercial ativo",
      "Precisa de mais leads",
      "Pode investir em mídia"
    ],
    notFor: [
      "Quem não tem time para atender leads",
      "Quem não tem capacidade de investir em mídia",
      "Quem não tem produto/serviço validado"
    ]
  },
  social: {
    id: "social",
    name: "UNV Social",
    tagline: "Social Media como Canal de Vendas",
    icon: MessageSquare,
    color: "bg-pink-500",
    price: "R$ 1.500 a R$ 3.500",
    priceType: "/mês",
    description: "Conteúdo estratégico para pré-venda, aquecimento e construção de autoridade.",
    deliverables: [
      "Estratégia de conteúdo completa",
      "Diagnóstico de posicionamento",
      "Conteúdo de pré-venda",
      "Construção de autoridade",
      "Integração marketing/vendas",
      "UNV AI Advisor Social"
    ],
    bestFor: "Empresas R$ 80k a R$ 1M+/mês onde a venda depende de confiança e autoridade do dono",
    whyRecommended: "Você precisa de autoridade no mercado. O Social constrói isso através de conteúdo estratégico.",
    problemsSolved: [
      {
        problem: "Cliente demora muito para fechar — ciclo de vendas longo demais",
        solution: "Conteúdo de pré-venda que educa e qualifica antes do time comercial",
        result: "Lead chega mais preparado, fecha mais rápido"
      },
      {
        problem: "Concorrente é lembrado antes de você — falta autoridade no mercado",
        solution: "Estratégia de construção de autoridade através de conteúdo posicionado",
        result: "Você vira referência no assunto, lead já chega querendo comprar de você"
      },
      {
        problem: "Redes sociais são custo, não trazem venda",
        solution: "Conteúdo estratégico focado em conversão, não em vaidade",
        result: "Social media que gera leads e prepara vendas"
      },
      {
        problem: "Não sabe o que postar — fica sem consistência",
        solution: "Estratégia de conteúdo completa + diagnóstico de posicionamento",
        result: "Calendário claro, conteúdo que faz sentido para o negócio"
      }
    ],
    keyBenefits: [
      "Construção de autoridade",
      "Redução do ciclo de vendas",
      "Conteúdo que gera leads",
      "Posicionamento claro"
    ],
    timeToResults: "Posicionamento em 30 dias, autoridade em 90-180 dias",
    idealProfile: [
      "Faturamento R$ 80k-1M+/mês",
      "Venda depende de confiança",
      "Quer construir autoridade",
      "Ciclo de vendas longo"
    ],
    notFor: [
      "Quem busca resultado rápido (Social é médio prazo)",
      "Quem não pode investir em conteúdo consistente",
      "Quem vende commodity (preço é único diferencial)"
    ]
  },
  // Descontinuado: fora do site, mantido só pelo histórico interno (ver discontinuedProductIds).
  leadership: {
    id: "leadership",
    name: "UNV Leadership",
    tagline: "Formação de Liderança",
    icon: Brain,
    color: "bg-cyan-500",
    price: "R$ 15.000",
    priceType: "/ano",
    description: "Programa de formação de líderes que sustentam pessoas, performance e crescimento.",
    deliverables: [
      "Diagnóstico de liderança",
      "PDI individual",
      "Formação em 4 dimensões",
      "Gestão de pessoas e performance",
      "Roteiros de feedback",
      "Rituais de cultura",
      "Avaliação contínua",
      "UNV AI Advisor Leadership",
      "Encontros híbridos"
    ],
    bestFor: "Empresas R$ 100k a R$ 2M+/mês com líderes intermediários que não cobram ou desenvolvem",
    whyRecommended: "Seu gargalo são os líderes. O Leadership forma gestores que sustentam crescimento sem depender de você.",
    problemsSolved: [
      {
        problem: "Líderes não cobram resultado — você, dono, ainda precisa cobrar",
        solution: "Formação em gestão de performance com roteiros de feedback",
        result: "Líderes que cobram e desenvolvem, você livre do operacional"
      },
      {
        problem: "Promoveu bons técnicos que viraram péssimos gestores",
        solution: "PDI individual + formação em 4 dimensões de liderança",
        result: "Transformação de técnicos em gestores de verdade"
      },
      {
        problem: "Cultura depende de você — quando você não está, tudo desanda",
        solution: "Rituais de cultura + formação de líderes como guardiões da cultura",
        result: "Cultura sustentada pelos líderes, não só pelo dono"
      },
      {
        problem: "Alta rotatividade porque líderes não sabem reter pessoas",
        solution: "Gestão de pessoas + desenvolvimento de habilidades de retenção",
        result: "Times mais estáveis, menos turnover, menos custo"
      }
    ],
    keyBenefits: [
      "Líderes que cobram resultado",
      "Cultura independente do dono",
      "Redução de turnover",
      "Gestores de verdade"
    ],
    timeToResults: "Primeiras mudanças em 30-60 dias, transformação em 6 meses",
    idealProfile: [
      "Faturamento R$ 100k-2M+/mês",
      "Líderes intermediários fracos",
      "Cultura depende do dono",
      "Alta rotatividade"
    ],
    notFor: [
      "Quem não tem líderes intermediários",
      "Quem busca só treinamento pontual",
      "Quem não vai dar tempo para líderes se desenvolverem"
    ]
  },
  mastermind: {
    id: "mastermind",
    name: "UNV Mastermind",
    tagline: "Inner Circle de Líderes",
    icon: Star,
    color: "bg-amber-500",
    price: "R$ 50.000",
    priceType: "/ano",
    description: "Grupo ultra seletivo com hot seats mensais e Mansão Empresarial.",
    deliverables: [
      "Sessões de hot seat mensais",
      "Mansão Empresarial mensal",
      "Board coletivo de decisão",
      "Direção individual 2x/ano",
      "Comunidade ultra seletiva",
      "UNV AI Advisor Mastermind"
    ],
    bestFor: "Empresários a partir de R$ 100k/mês (ideal, não obrigatório) que já cresceram e querem decidir melhor com pares à altura",
    whyRecommended: "Você já passou da fase de execução. Agora precisa de um conselho de decisão com pares do seu nível.",
    problemsSolved: [
      {
        problem: "Decisões estratégicas complexas sem conselho qualificado",
        solution: "Hot seats mensais onde seu problema é analisado por empresários do mesmo nível",
        result: "Decisões mais seguras com perspectivas de quem já passou pelo mesmo"
      },
      {
        problem: "Solidão extrema do topo — não tem com quem ser vulnerável",
        solution: "Mansão Empresarial mensal em ambiente confidencial e de alta confiança",
        result: "Espaço seguro para falar sobre problemas reais sem julgamento"
      },
      {
        problem: "Rede de contatos não te desafia — só bajulação",
        solution: "Comunidade ultra seletiva de empresários que te confrontam com honestidade",
        result: "Feedback real, não o que você quer ouvir"
      },
      {
        problem: "Cresceu mas sente que poderia estar num patamar muito maior",
        solution: "Board coletivo de decisão + direção individual focada em próximo nível",
        result: "Clareza do caminho para dobrar/triplicar o tamanho atual"
      }
    ],
    keyBenefits: [
      "Conselho de decisão com pares",
      "Ambiente confidencial premium",
      "Confrontação honesta",
      "Clareza estratégica de próximo nível"
    ],
    timeToResults: "Impacto nas decisões imediato, transformação em 12 meses",
     idealProfile: [
      "Faturamento ideal a partir de R$ 100k/mês (não obrigatório)",
      "Já cresceu e busca próximo nível",
      "Quer pares à altura",
      "Pode investir R$ 50k/ano"
    ],
    notFor: [
      "Quem busca execução operacional",
      "Quem não está no nível de faturamento",
      "Quem não quer ser confrontado"
    ]
  },
  "mastermind-alpha": {
    id: "mastermind-alpha",
    name: "UNV Mastermind Alpha",
    tagline: "Mesa de 60 empresários",
    icon: Crown,
    color: "bg-amber-500",
    price: "R$ 1.500",
    priceType: "/mês",
    description: "12 meses focados no lucro líquido da empresa: 3 imersões presenciais de 2 dias, encontros online todo mês, sistema próprio e mesa de negócios.",
    deliverables: [
      "3 imersões presenciais de 2 dias (sexta e sábado), em local informado pela CONTRATADA, conforme o calendário da turma",
      "2 encontros online por mês (1 nos meses de imersão), com aula, prestação de contas e hot seats",
      "Chef Alpha em cada imersão e um GP de kart no ano, dentro de uma das imersões",
      "3 conselhos individuais de 45 minutos com Fabrício Nunes, nos meses 1, 6 e 11",
      "Acesso ao sistema UNV Nexus Alpha durante a vigência",
      "Mesa de negócios: células, rodada de pedidos, um a um mensal, Vitrine Alpha e placar de negócios",
      "Grupo de WhatsApp da turma",
      "Kit de boas-vindas e cartão de membro",
      "Acesso ao CRM e ao ERP Financeiro da UNV durante a vigência (bônus, sem cobrança à parte)",
      "Alpha IA: 3 processos de inteligência artificial implantados e 1 colaborador treinado como Operador Alpha IA (bônus com valor de referência de R$ 15.000, sem cobrança à parte), nas condições da Cláusula 3ª"
    ],
    bestFor: "Donos de empresa com faturamento a partir de R$ 100 mil por mês que querem crescer o lucro com um comercial que roda sem eles",
    whyRecommended: "Você precisa de plano, número na tela e cobrança de verdade, ao lado de empresários do seu nível.",
    problemsSolved: [
      {
        problem: "A empresa fatura mais todo ano e o lucro não acompanha",
        solution: "Planejamento anual pelo lucro, com DRE e fechamento mensal no sistema",
        result: "Meta de lucro clara e acompanhada mês a mês"
      },
      {
        problem: "O comercial só anda quando o dono entra",
        solution: "Metas, rotina e IA comercial montadas nos encontros, com 3 compromissos cobrados por mês",
        result: "Um comercial que roda sem o dono"
      }
    ],
    keyBenefits: [
      "Plano anual dentro do sistema",
      "Cobrança mensal entre pares",
      "Mesa de negócios entre membros",
      "Alpha IA, CRM e ERP Financeiro de bônus"
    ],
    timeToResults: "Plano pronto no 1º encontro, resultado medido em 12 meses",
    idealProfile: [
      "Faturamento a partir de R$ 100 mil por mês",
      "Dono à frente do comercial",
      "Disposto a abrir os números para a mesa"
    ],
    notFor: [
      "Quem fatura menos de R$ 100 mil por mês",
      "Quem não vai alimentar o sistema",
      "Quem não pode estar nas 3 imersões presenciais do ano"
    ]
  },
  // Descontinuado: fora do site, mantido só pelo histórico interno (ver discontinuedProductIds).
  "sales-force": {
    id: "sales-force",
    name: "UNV Sales Force",
    tagline: "Operação Comercial Terceirizada",
    icon: Zap,
    color: "bg-red-500",
    price: "R$ 6.000",
    priceType: "/mês + comissão",
    description: "UNV opera como SDR e/ou Closer da sua empresa — execução, não só direção.",
    deliverables: [
      "SDR e/ou Closer operando diretamente",
      "Adaptação de scripts à operação",
      "Definição de métricas de performance",
      "Execução diária de prospecção/fechamento",
      "Ajustes semanais de abordagem",
      "Report mensal completo"
    ],
    bestFor: "Empresas R$ 100k-1M+/mês com leads mas sem capacidade de conversão",
    whyRecommended: "Você tem demanda mas não tem capacidade de converter. O Sales Force executa por você.",
    problemsSolved: [
      {
        problem: "Leads chegam mas ninguém converte — desperdício de demanda",
        solution: "Closer experiente operando diretamente no fechamento",
        result: "Leads sendo convertidos, receita que estava na mesa sendo capturada"
      },
      {
        problem: "Não consegue contratar vendedor bom — turnover alto ou baixa performance",
        solution: "Operação terceirizada com profissionais já treinados e experientes",
        result: "Performance imediata sem custo de recrutamento e treinamento"
      },
      {
        problem: "Precisa vender mais rápido mas não tem tempo de montar time",
        solution: "Operação pronta para rodar em semanas, não meses",
        result: "Capacidade comercial imediata enquanto estrutura time próprio"
      },
      {
        problem: "Já tentou ter time mas não consegue gerenciar vendas",
        solution: "Gestão completa da operação — você só acompanha resultados",
        result: "Vende mais sem se preocupar com gestão de time comercial"
      }
    ],
    keyBenefits: [
      "Execução imediata",
      "Sem custo de contratação",
      "Profissionais experientes",
      "Gestão inclusa"
    ],
    timeToResults: "Operação rodando em 2-3 semanas, resultados em 30-60 dias",
    idealProfile: [
      "Faturamento R$ 100k-1M+/mês",
      "200+ leads/mês comprovados",
      "Investimento mínimo R$ 2k/mês em tráfego",
      "Oferta validada"
    ],
    notFor: [
      "Quem não tem leads (precisa do Ads primeiro)",
      "Quem não tem oferta validada",
      "Quem quer só direção (precisa do Sales Acceleration)"
    ]
  },
  "le-desir": {
    id: "le-desir",
    name: "Le Désir",
    tagline: "Análise Estratégica para Líderes",
    icon: Heart,
    color: "bg-rose-500",
    price: "R$ 1.200 a R$ 2.000",
    priceType: "/mês",
    description: "Análise estratégica individual para líderes enfrentando o peso emocional da liderança.",
    deliverables: [
      "Sessões individuais semanais ou quinzenais",
      "Ambiente 100% confidencial",
      "Análise de padrões de decisão",
      "Suporte emocional de liderança",
      "Processo analítico sem agenda fixa"
    ],
    bestFor: "CEOs, fundadores e executivos enfrentando exaustão mental e solidão da liderança",
    whyRecommended: "Você carrega o peso sozinho. Le Désir oferece espaço para processar o que não cabe em lugar nenhum.",
    problemsSolved: [
      {
        problem: "Exaustão mental — sente que está sempre no limite",
        solution: "Sessões regulares para processar peso emocional da liderança",
        result: "Clareza mental, decisões mais equilibradas, menos estresse"
      },
      {
        problem: "Padrões destrutivos que se repetem — mesmos erros, diferentes cenários",
        solution: "Análise de padrões de comportamento e decisão",
        result: "Consciência dos padrões, capacidade de mudar"
      },
      {
        problem: "Solidão extrema — não tem com quem ser vulnerável de verdade",
        solution: "Ambiente 100% confidencial sem julgamento",
        result: "Espaço seguro para falar sobre tudo que não pode falar em lugar nenhum"
      },
      {
        problem: "Decisões reativas em vez de estratégicas — age pelo impulso",
        solution: "Processo analítico que desenvolve autoconhecimento",
        result: "Decisões mais conscientes, menos reação emocional"
      }
    ],
    keyBenefits: [
      "Clareza mental",
      "Espaço confidencial",
      "Autoconhecimento",
      "Decisões mais equilibradas"
    ],
    timeToResults: "Alívio imediato, transformação em 6-12 meses",
    idealProfile: [
      "CEO, fundador ou executivo de alto nível",
      "Sentindo peso da liderança",
      "Padrões que se repetem",
      "Busca autoconhecimento"
    ],
    notFor: [
      "Quem busca terapia clínica (não é tratamento)",
      "Quem quer soluções operacionais",
      "Quem não está aberto ao processo"
    ]
  },
  finance: {
    id: "finance",
    name: "UNV Finance",
    tagline: "Controle Financeiro Estratégico",
    icon: DollarSign,
    color: "bg-emerald-600",
    price: "R$ 3.000",
    priceType: "/mês",
    description: "Clareza financeira para tomar decisões de crescimento com segurança.",
    deliverables: [
      "Estruturação financeira completa",
      "DRE gerencial mensal",
      "Controle de fluxo de caixa",
      "Análise de margem por produto",
      "Suporte em decisões financeiras",
      "Projeção de caixa 90 dias"
    ],
    bestFor: "Empresas R$ 100k-2M+/mês que faturam bem mas não sabem onde o dinheiro vai",
    whyRecommended: "Você cresce mas não entende suas finanças. O Finance traz clareza para decidir com segurança.",
    problemsSolved: [
      {
        problem: "Fatura bem mas não sobra dinheiro — não sabe para onde vai",
        solution: "Estruturação financeira + DRE gerencial que mostra exatamente onde cada real vai",
        result: "Clareza total de receitas, custos e onde está o vazamento"
      },
      {
        problem: "Não sabe qual produto/serviço dá mais margem",
        solution: "Análise de margem por produto/serviço detalhada",
        result: "Sabe exatamente o que priorizar para maximizar lucro"
      },
      {
        problem: "Decisões de investimento no escuro — medo de investir sem clareza",
        solution: "Projeção de caixa 90 dias + suporte em decisões financeiras",
        result: "Investe com segurança, sabe quando pode e quando não pode"
      },
      {
        problem: "Estresse financeiro constante — não sabe se vai fechar o mês",
        solution: "Controle de fluxo de caixa + visibilidade futura",
        result: "Tranquilidade financeira, sabe exatamente a situação"
      }
    ],
    keyBenefits: [
      "Clareza financeira total",
      "Decisões de investimento seguras",
      "Margem por produto clara",
      "Projeção de caixa"
    ],
    timeToResults: "Clareza em 30 dias, controle total em 90 dias",
    idealProfile: [
      "Faturamento R$ 100k-2M+/mês",
      "Sem clareza financeira",
      "Quer investir mas tem medo",
      "Cresce mas não sobra dinheiro"
    ],
    notFor: [
      "Quem busca contabilidade (não é contabilidade)",
      "Quem tem CFO estruturado",
      "Quem não quer ver a realidade dos números"
    ]
  },
  people: {
    id: "people",
    name: "UNV People",
    tagline: "Gestão Estratégica de Pessoas",
    icon: Users,
    color: "bg-indigo-500",
    price: "R$ 2.500 a R$ 8.000",
    priceType: "/mês",
    description: "Estruturação de pessoas desde contratação até desenvolvimento para escalar sem gargalo de time.",
    deliverables: [
      "Diagnóstico de vagas e perfis",
      "Processo de contratação estruturado",
      "Triagem e entrevistas",
      "Onboarding 30-60-90",
      "Avaliação de performance",
      "Desenvolvimento de líderes",
      "Indicadores de pessoas"
    ],
    bestFor: "Empresas R$ 100k-2M+/mês com rotatividade ou dificuldade de contratar certo",
    whyRecommended: "Pessoas são seu gargalo. O People estrutura contratação e desenvolvimento para escalar.",
    problemsSolved: [
      {
        problem: "Contrata errado — demora meses para descobrir que a pessoa não serve",
        solution: "Processo de contratação estruturado com perfil definido e triagem rigorosa",
        result: "Contrata certo da primeira vez, menos turnover"
      },
      {
        problem: "Vendedor novo demora muito para produzir — onboarding inexistente",
        solution: "Onboarding estruturado 30-60-90 com marcos claros de evolução",
        result: "Novo funcionário produzindo em semanas, não meses"
      },
      {
        problem: "Não sabe quem está performando ou não — avaliação na intuição",
        solution: "Avaliação de performance estruturada com indicadores claros",
        result: "Sabe exatamente quem manter, desenvolver ou substituir"
      },
      {
        problem: "Rotatividade alta — gasta mais tempo repondo do que crescendo",
        solution: "Indicadores de pessoas + desenvolvimento que retém talentos",
        result: "Times estáveis, menos custo de turnover"
      }
    ],
    keyBenefits: [
      "Contratação assertiva",
      "Onboarding acelerado",
      "Avaliação de performance",
      "Redução de turnover"
    ],
    timeToResults: "Primeira contratação certa em 30 dias, estrutura em 90 dias",
    idealProfile: [
      "Faturamento R$ 100k-2M+/mês",
      "Alta rotatividade",
      "Dificuldade de contratar",
      "Precisa escalar time"
    ],
    notFor: [
      "Quem não tem gargalo de pessoas",
      "Quem busca só recrutamento pontual (temos modalidade Hiring)",
      "Quem não quer investir em estrutura"
    ]
  },
  safe: {
    id: "safe",
    name: "UNV Safe",
    tagline: "Legal, Risk & Compliance Advisory",
    icon: Scale,
    color: "bg-blue-600",
    price: "R$ 3.000",
    priceType: "/mês",
    description: "Assessoria jurídica terceirizada, preventiva e consultiva para empresas em crescimento.",
    deliverables: [
      "Análise de riscos da operação",
      "Padronização de contratos",
      "Consultoria jurídica contínua",
      "Orientação trabalhista (CLT, PJ, terceirização)",
      "LGPD e compliance básico",
      "Suporte para decisões estratégicas"
    ],
    bestFor: "Empresas B2B com R$ 50k-2M/mês que precisam de suporte jurídico preventivo",
    whyRecommended: "Você cresce rápido mas sem segurança jurídica. O Safe protege seu crescimento com jurídico preventivo.",
    problemsSolved: [
      {
        problem: "Contratos feitos sem padrão — cada cliente tem um contrato diferente",
        solution: "Padronização completa de contratos (serviços, comerciais, vendedores, parceiros)",
        result: "Contratos consistentes que protegem a empresa em todas as relações"
      },
      {
        problem: "Decisões tomadas sem respaldo jurídico — medo de crescer errado",
        solution: "Consultoria jurídica contínua para suportar decisões estratégicas",
        result: "Decisões seguras com análise jurídica prévia"
      },
      {
        problem: "Riscos trabalhistas acumulados — CLT, PJ, terceirização confusos",
        solution: "Orientação trabalhista completa + estruturação de cargos",
        result: "Redução de passivos trabalhistas e clareza nas relações"
      },
      {
        problem: "LGPD e compliance negligenciados — risco de sanções",
        solution: "Adequação básica de LGPD + termos de uso + políticas",
        result: "Empresa em conformidade, sem risco de multas"
      }
    ],
    keyBenefits: [
      "Crescer com segurança jurídica",
      "Menos risco, mais decisão",
      "Contratos padronizados",
      "Jurídico preventivo, não reativo"
    ],
    timeToResults: "Contratos revisados em 30 dias, proteção contínua",
    idealProfile: [
      "Faturamento R$ 50k-2M/mês",
      "Empresas B2B",
      "Times com CLT, PJ ou prestadores",
      "Operações com contratos recorrentes"
    ],
    notFor: [
      "Pessoa física",
      "Microempresas informais",
      "Quem busca advogado para causa isolada",
      "Contencioso pesado (casos tratados à parte)"
    ]
  },
  // Descontinuado: fora do site, mantido só pelo histórico interno (ver discontinuedProductIds).
  "ai-sales-system": {
    id: "ai-sales-system",
    name: "UNV Sales System",
    tagline: "Inteligência Comercial Autônoma",
    icon: Bot,
    color: "bg-cyan-500",
    price: "R$ 297 a R$ 9.997",
    priceType: "/mês + setup",
    description: "Sistema completo de inteligência artificial para vendas B2B e B2C: CRM inteligente, agentes autônomos e atendimento via WhatsApp/Instagram. Prospecção automatizada exclusiva para B2B.",
    deliverables: [
      "CRM inteligente com lead scoring por IA",
      "Agentes de IA autônomos (SDR, Atendimento, Qualificação)",
      "Atendimento via WhatsApp e Instagram",
      "Prospecção automatizada (exclusivo B2B)",
      "Orquestração de funil e follow-ups",
      "Playbooks e regras de negócio",
      "Implementação guiada",
      "Aprendizado contínuo com dados reais"
    ],
    bestFor: "Empresas B2B e B2C que querem escalar vendas com IA, reduzindo custo por venda e aumentando velocidade de atendimento",
    whyRecommended: "Você precisa de escala comercial sem aumentar time. O Sales System entrega qualificação e atendimento 24/7 (+ prospecção para B2B).",
    problemsSolved: [
      {
        problem: "SDR caro e difícil de escalar — custo alto para crescer time comercial",
        solution: "Agentes de IA que prospectam (B2B), qualificam e agendam reuniões automaticamente",
        result: "Escala comercial sem proporcionalmente aumentar custo de folha"
      },
      {
        problem: "Follow-ups manuais e esquecidos — leads perdidos por falta de acompanhamento",
        solution: "Orquestração automática de funil com follow-ups programados e inteligentes",
        result: "Nenhum lead esquecido, aumento de conversão por persistência inteligente"
      },
      {
        problem: "CRM cheio mas improdutivo — dados sem ação e sem inteligência",
        solution: "CRM nativo com lead scoring por IA e automação de próximas ações",
        result: "Cada lead com próximo passo claro, priorização inteligente do time"
      },
      {
        problem: "Atendimento lento no WhatsApp e Instagram — resposta demorada perde vendas",
        solution: "Agentes de IA respondendo 24/7 com contexto e direcionamento inteligente",
        result: "Atendimento instantâneo, leads retidos e direcionados corretamente"
      }
    ],
    keyBenefits: [
      "Escala comercial sem aumentar time",
      "Atendimento 24/7 com IA",
      "Redução de custo por venda",
      "ROI típico em menos de 60 dias",
      "Integração com processos existentes"
    ],
    timeToResults: "Setup em 2-4 semanas, resultados visíveis no primeiro mês",
    idealProfile: [
      "Empresas B2B e B2C",
      "Volume de leads que precisa de escala",
      "Time comercial que não dá conta da demanda",
      "Busca automação inteligente, não genérica"
    ],
    notFor: [
      "Empresas sem volume de leads",
      "Quem busca só CRM tradicional",
      "Negócios B2C de ticket muito baixo",
      "Quem não tem processo comercial mínimo"
    ]
  },
  // Descontinuado: fora do site, mantido só pelo histórico interno (ver discontinuedProductIds).
  "fractional-cro": {
    id: "fractional-cro",
    name: "UNV Fractional CRO",
    tagline: "Diretor Comercial Terceirizado",
    icon: Target,
    color: "bg-amber-500",
    price: "R$ 4.000 + comissão",
    priceType: "/mês",
    description: "Terceirização completa da função de Diretor Comercial, atuando na gestão diária do time de vendas, cobrança de metas e tomada de decisão comercial. Inclui CRM como bônus.",
    deliverables: [
      "CRM incluso (bônus)",
      "Reunião diária com vendedores (seg a sex)",
      "Acompanhamento via grupo de WhatsApp",
      "Ligações pontuais para correções imediatas",
      "Ponto de controle com vendedores abaixo da meta",
      "Acompanhamento semanal individual",
      "Reunião semanal com o proprietário",
      "Reunião mensal de fechamento",
      "Gestão diária do pipeline",
      "Cobrança de metas e execução",
      "Gestão de indicadores comerciais",
      "Desenvolvimento prático dos vendedores"
    ],
    bestFor: "Empresas B2B e B2C com R$ 50k a R$ 500k/mês e time de 2 a 8 vendedores que precisam de direção comercial sem custos de CLT",
    whyRecommended: "Você tem vendedores mas não tem direção. O Fractional CRO assume a gestão diária do seu time todos os dias.",
    problemsSolved: [
      {
        problem: "Não existe cobrança diária — vendedores trabalham sem ritmo",
        solution: "Reunião diária de 15-30min focada em pipeline, atividades e gargalos",
        result: "Ritmo e disciplina comercial implantados no time"
      },
      {
        problem: "O dono vira o 'chefe de vendas' — desgaste e falta de foco estratégico",
        solution: "Diretor comercial terceirizado assume gestão diária do time",
        result: "Dono livre para ser CEO, não gerente de vendas"
      },
      {
        problem: "Metas não são acompanhadas — previsibilidade zero",
        solution: "Reunião semanal + mensal com análise de números e correção de rota",
        result: "Previsibilidade mínima e aprendizado contínuo"
      },
      {
        problem: "Decisões comerciais reativas — sem dados para decidir",
        solution: "Gestão de indicadores (leads, conversão, ticket, ciclo, forecast)",
        result: "Decisões baseadas em dados, não em achismo"
      }
    ],
    keyBenefits: [
      "Direção comercial todos os dias",
      "Acompanhamento via WhatsApp + ligações",
      "Cobrança real de metas",
      "Sem custo de CLT",
      "Risco trabalhista zero",
      "ROI típico em menos de 60 dias"
    ],
    timeToResults: "Rotina implantada em 30 dias, resultados em 60-90 dias",
    idealProfile: [
      "Empresas B2B e B2C",
      "Faturamento R$ 50k-500k/mês",
      "Time de 2 a 8 vendedores",
      "Dono cansado de cobrar vendas"
    ],
    notFor: [
      "Empresa sem vendedores",
      "Dono que não aceita cobrança",
      "Negócio informal"
    ]
  },
  // Descontinuado: fora do site, mantido só pelo histórico interno (ver discontinuedProductIds).
  "execution-partnership": {
    id: "execution-partnership",
    name: "UNV Execution Partnership",
    tagline: "Implementação Comercial com Fabrício Nunnes",
    icon: Handshake,
    color: "bg-primary",
    price: "R$ 40.000",
    priceType: "projeto fechado",
    description: "Programa exclusivo de implementação comercial profunda por 90 dias, com intervenção executiva direta focada em reestruturação, execução e resultados mensuráveis.",
    deliverables: [
      "Novo modelo de gestão comercial implementado",
      "Rotina semanal e mensal de cobrança funcionando",
      "Metas por função definidas",
      "Funil estruturado e acompanhado",
      "Liderança treinada e operante",
      "Previsibilidade mínima de receita",
      "Plano pós-90 dias"
    ],
    bestFor: "Empresas com faturamento acima de R$ 500k/mês, time comercial estruturado e liderança intermediária, que aceitam cobrança e mudança",
    whyRecommended: "Você tem estrutura mas precisa de intervenção direta. O Execution Partnership coloca Fabrício dentro da sua operação por 90 dias para fazer funcionar.",
    problemsSolved: [
      {
        problem: "Gestão comercial desestruturada — empresa depende 100% do dono",
        solution: "Reestruturação completa do modelo de gestão com implementação prática em 90 dias",
        result: "Time funcionando com clareza, metas e cobrança — sem depender do dono"
      },
      {
        problem: "Falta previsibilidade — não sabe quanto vai faturar no próximo mês",
        solution: "Estruturação de funil, metas e rotina de acompanhamento",
        result: "Previsibilidade mínima de receita e visão clara do pipeline"
      },
      {
        problem: "Liderança comercial fraca — gerentes não entregam resultado",
        solution: "Treinamento prático e cobrança direta da liderança com acompanhamento semanal",
        result: "Líderes operantes e responsáveis por resultados"
      },
      {
        problem: "Crescimento travado — empresa não consegue escalar vendas",
        solution: "Diagnóstico profundo + implementação + aceleração em 3 meses",
        result: "Payback em até 90 dias e base sólida para escala"
      }
    ],
    keyBenefits: [
      "Fabrício Nunnes atua diretamente na operação",
      "Reunião estratégica semanal",
      "Implementação prática de processos",
      "Cobrança intensa de execução",
      "Payback projetado em até 90 dias",
      "Possibilidade de sociedade futura"
    ],
    timeToResults: "Clareza no mês 1, implementação no mês 2, resultados no mês 3",
    idealProfile: [
      "Faturamento acima de R$ 500k/mês",
      "Time comercial estruturado",
      "Gerente(s) comercial(is) ou liderança intermediária",
      "Dono disposto a abrir a operação",
      "Aceita cobrança e decisão dura"
    ],
    notFor: [
      "Empresas pequenas ou em início",
      "Negócios sem liderança interna",
      "Donos que não aceitam interferência",
      "Empresas sem margem para crescimento rápido"
    ]
  },
  "ai-advisor": {
    id: "ai-advisor",
    name: "UNV AI Advisor",
    tagline: "IA aplicada lado a lado com o Fabrício",
    icon: Sparkles,
    color: "bg-violet-600",
    price: "R$ 36.000",
    priceType: "/ano (12x no cartão)",
    description: "Programa anual com 2 reuniões individuais de 1h por mês com o Fabrício (quinzenais) para colocar a IA (Claude, ChatGPT e outras) para trabalhar na gestão, no comercial e no marketing da empresa. Você executa com a tela compartilhada, ele conduz. Entre as reuniões, suporte no grupo de WhatsApp o ano inteiro.",
    deliverables: [
      "Diagnóstico de IA da empresa (rotinas, gargalos e ferramentas)",
      "24 reuniões individuais de 1h no ano (2 por mês, quinzenais)",
      "Primeira reunião: mapa de IA da empresa + primeiras implementações ao vivo",
      "Novos casos de uso a cada ciclo: gestão, comercial e marketing",
      "Implementação guiada com tela compartilhada: você clica, o Fabrício conduz",
      "Suporte no grupo de WhatsApp durante os 12 meses",
      "Revisão trimestral de ganhos (horas economizadas e processos com IA)",
      "Biblioteca de prompts da empresa, atualizada ao longo do ano"
    ],
    bestFor: "Donos e gestores de PMEs que sabem que a IA pode economizar horas da operação mas ainda não colocaram nada para rodar",
    whyRecommended: "Você já ouviu falar de IA, talvez até assine o ChatGPT, mas nada mudou na operação. O AI Advisor implementa com você, dentro das suas ferramentas, a cada 15 dias, durante um ano.",
    problemsSolved: [
      {
        problem: "Gestão consome o dia do dono: relatórios, atas, cobrança de time e análise de número na mão",
        solution: "Rotinas de gestão com IA: resumo de reunião, análise de indicadores, cobrança e acompanhamento padronizados",
        result: "Horas por semana devolvidas ao dono para decisão e estratégia"
      },
      {
        problem: "Comercial sem padrão: follow-up esquecido, proposta demorada, roteiro na cabeça do vendedor",
        solution: "IA aplicada ao comercial: scripts, follow-ups, propostas, análise de conversa e qualificação de lead",
        result: "Time mais rápido e consistente, com menos dependência do vendedor estrela"
      },
      {
        problem: "Marketing travado por falta de tempo e de gente para produzir conteúdo",
        solution: "Produção de conteúdo, copy de anúncio, roteiros e calendário com IA, no tom da empresa",
        result: "Constância de conteúdo sem contratar mais uma pessoa"
      },
      {
        problem: "Já tentou usar IA sozinho e travou na primeira dificuldade",
        solution: "Implementação guiada ao vivo + suporte no WhatsApp entre as reuniões",
        result: "IA rodando de verdade na operação, não em teste"
      }
    ],
    keyBenefits: [
      "Implementação ao vivo com o Fabrício, não curso gravado",
      "Você aprende fazendo, na sua própria operação",
      "Suporte no WhatsApp para não travar entre as reuniões",
      "Funciona com Claude, ChatGPT ou a ferramenta que fizer mais sentido"
    ],
    timeToResults: "Primeira rotina com IA rodando na primeira reunião, novos casos de uso a cada 15 dias",
    idealProfile: [
      "Faturamento acima de R$ 50k/mês",
      "Dono ou gestor que participa da implementação",
      "Empresa com rotinas de gestão, comercial ou marketing repetitivas",
      "Disposição para aplicar entre as reuniões"
    ],
    notFor: [
      "Quem quer que alguém faça tudo por ele (não é serviço feito-para-você)",
      "Quem não vai separar tempo para aplicar entre as reuniões",
      "Quem busca uma consultoria pontual de poucas horas",
      "Projetos de desenvolvimento de software sob medida"
    ]
  },
  // Interno: só oferecido a quem pede cancelamento por preço. Fora do site (ver internalProductIds).
  "cockpit-diretor": {
    id: "cockpit-diretor",
    name: "Cockpit do Diretor",
    tagline: "O painel do comercial que se atualiza sozinho",
    icon: Target,
    color: "from-slate-600 to-slate-800",
    price: "R$ 790",
    priceType: "/mês",
    description: "Painel de acompanhamento comercial no Nexus, no estilo do Mastermind Alpha, preenchido sozinho pelo sistema de vendas do cliente. O dono vê resultado, meta, ritmo e desempenho de cada vendedor sem pedir planilha a ninguém.",
    deliverables: [
      "Ligação com o sistema de vendas do cliente (leitura apenas)",
      "Conferência de 3 dias dos números do painel contra o sistema do cliente",
      "Cadastro das metas do mês e por vendedor",
      "Painel do dono e acesso individual de cada vendedor",
      "Avisos automáticos por regra (resumo diário, leitura da semana e alerta de ritmo)"
    ],
    bestFor: "Cliente que quer manter o acompanhamento comercial com um investimento menor",
    whyRecommended: "Mantém o cliente com a visão do comercial atualizada todo dia, a um custo que cabe no caixa, sem depender de consultoria.",
    problemsSolved: [
      {
        problem: "O dono não sabe como está o mês até o fechamento",
        solution: "Painel atualizado sozinho a partir do sistema de vendas",
        result: "Resultado, meta e ritmo à vista todo dia"
      },
      {
        problem: "Cada vendedor mostra um número diferente",
        solution: "Números lidos direto do sistema, iguais para todos",
        result: "Uma fonte só para cobrar e acompanhar o time"
      }
    ],
    keyBenefits: [
      "Sem preencher planilha: os números vêm do sistema de vendas",
      "Visão do dono e visão de cada vendedor",
      "Avisos automáticos quando o ritmo cai",
      "Acesso só de leitura ao sistema do cliente, sem dado dos compradores"
    ],
    timeToResults: "Painel no ar depois da ligação e da conferência de 3 dias",
    idealProfile: [
      "Cliente que pediu cancelamento por preço",
      "Empresa com sistema de vendas ou CRM que a UNV consegue ler",
      "Dono que quer acompanhar o comercial sem consultoria"
    ],
    notFor: [
      "Quem precisa de consultoria, reuniões ou gestão do time (o Cockpit não inclui)",
      "Empresa sem sistema de vendas onde as vendas são registradas",
      "Venda nova pelo site (produto interno, não é ofertado publicamente)"
    ]
  }
};

// Produtos descontinuados: não aparecem mais em nenhuma página pública do site.
// As entradas continuam no objeto acima só porque telas internas (gerador de contrato,
// proposta do CRM, onboarding) ainda leem o histórico de clientes antigos por esse id.
export const discontinuedProductIds = [
  "core",
  "control",
  "sales-ops",
  "sales-force",
  "ai-sales-system",
  "fractional-cro",
  "execution-partnership",
  "leadership",
];

export const getProductById = (id: string): ProductDetail | undefined => {
  return productDetails[id];
};

// Produtos internos: ativos e vendidos, mas oferecidos só pela equipe (nunca no site).
// Diferente de descontinuado: aparecem no gerador de contrato e na criação de projeto.
// Cockpit do Diretor (24/12/2026): só para quem pede cancelamento por preço.
export const internalProductIds = [
  "cockpit-diretor",
];

/** true quando o produto pode aparecer em página pública do site */
export const isPublicProduct = (id: string): boolean =>
  !discontinuedProductIds.includes(id) && !internalProductIds.includes(id);

export const getAllProducts = (): ProductDetail[] => {
  return Object.values(productDetails).filter((p) => isPublicProduct(p.id));
};
