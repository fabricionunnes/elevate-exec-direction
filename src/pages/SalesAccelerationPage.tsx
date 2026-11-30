import { Layout } from "@/components/layout/Layout";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  ArrowRight,
  CheckCircle,
  TrendingUp,
  Users,
  Zap,
  FileText,
  BarChart3,
  MessageSquare,
  Shield,
  Target,
  Calendar,
  Bot,
} from "lucide-react";
import { ProductTrailSummary } from "@/components/ProductTrailSummary";
import logoSalesAcceleration from "@/assets/logo-sales-acceleration.png";

// Formato novo do Sales Acceleration (30/11/2026): implantação em 45 dias e gestão mensal pelos números.
// Sem preço na página: a venda começa pelo diagnóstico (decisão do Fabrício).

const unvRole = [
  "Implantação do CRM e do funil",
  "Agente de IA no atendimento",
  "Rotina diária no grupo de WhatsApp",
  "Painel do dono no celular",
  "Reuniões com roteiro e decisão",
  "Treino dirigido do vendedor",
];

const deliverables = [
  {
    phase: "Implantação · Semana 1",
    title: "Funil e metas",
    objective: "Sair do achismo e combinar o número que vale.",
    whatWesDo: [
      "Mapeia de onde vem o lead e quem atende",
      "Desenha as etapas de venda da sua empresa",
      "Levanta os números atuais",
      "Define a meta do mês e a de cada vendedor",
    ],
    training: [],
    items: [
      "Mapa do funil aprovado por você",
      "Meta do mês e meta por vendedor",
      "Plano das próximas semanas, com data",
    ],
    gains: [
      "Clareza de onde a venda trava",
      "Meta que o time entende",
    ],
    icon: Target,
  },
  {
    phase: "Implantação · Semana 2",
    title: "CRM, WhatsApp e time",
    objective: "Colocar toda conversa de venda em um lugar só.",
    whatWesDo: [
      "Monta o CRM com o funil da sua empresa",
      "Conecta o WhatsApp comercial",
      "Importa a base de leads",
      "Integra com o CRM que você já usa, se for o caso",
    ],
    training: [
      "Como receber e responder o lead",
      "Como registrar a venda",
      "Como responder o fechamento do dia",
    ],
    items: [
      "Acesso para você e para cada vendedor",
      "Conversas dentro do lead, com histórico",
      "Sessão de 60 minutos com o time",
      "Reforço individual para quem precisar",
    ],
    gains: [
      "Nenhum lead fora do sistema",
      "Você enxerga o que o time faz",
    ],
    icon: Users,
  },
  {
    phase: "Implantação · Semana 3",
    title: "Agente de IA no ar",
    objective: "Responder todo lead em até 1 minuto.",
    whatWesDo: [
      "Monta o agente com as informações da sua empresa",
      "Escreve o roteiro de qualificação",
      "Testa em conversas reais",
      "Revisa o resultado com você antes de ligar",
    ],
    training: [],
    items: [
      "Agente de IA respondendo no seu WhatsApp",
      "Lead qualificado e agendado",
      "Follow-up automático de quem sumiu",
      "Passagem para o vendedor na hora certa",
    ],
    gains: [
      "Lead atendido na hora, inclusive fora do horário",
      "Vendedor fala só com quem tem perfil",
    ],
    icon: Bot,
  },
  {
    phase: "Implantação · Semana 4",
    title: "Rotina e painel do dono",
    objective: "Fazer a gestão acontecer todo dia, sem depender de reunião.",
    whatWesDo: [
      "Liga a meta do dia no grupo de vendedores",
      "Liga as perguntas do funil e a cobrança de quem não responde",
      "Liga o funil que anda sozinho",
      "Entrega o painel no seu celular",
    ],
    training: [],
    items: [
      "Marcelo, agente da UNV, no grupo de WhatsApp do time",
      "Negócio mudando de etapa sem depender do vendedor",
      "Painel com meta, vendas, leads, tempo de resposta e reuniões",
    ],
    gains: [
      "Cobrança diária sem você precisar cobrar",
      "Resultado na palma da mão",
    ],
    icon: MessageSquare,
  },
  {
    phase: "Implantação · Semanas 5 e 6",
    title: "Operação assistida",
    objective: "Garantir que o que foi instalado está sendo usado.",
    whatWesDo: [
      "Acompanha a operação todos os dias",
      "Corrige o que não rodou como combinado",
      "Fecha o primeiro mês com você",
    ],
    training: [],
    items: [
      "Duas semanas de acompanhamento diário",
      "Retrato dos 30 dias, em uma página",
      "Três prioridades para o mês seguinte",
    ],
    gains: [
      "Implantação conferida, item por item",
      "Primeiro mês medido, não estimado",
    ],
    icon: Zap,
  },
  {
    phase: "Gestão · Todo mês",
    title: "Gestão pelos números",
    objective: "Manter o time batendo meta com direção toda semana.",
    whatWesDo: [
      "Olha o painel e trata os alertas todos os dias",
      "Manda o resumo da semana no grupo de gestão",
      "Conduz a reunião quinzenal com você",
      "Faz reunião semanal com o gerente comercial, quando a empresa tem um",
    ],
    training: [
      "Um treino de 30 minutos por mês com o vendedor mais abaixo da meta",
      "Foco no ponto exato em que ele perde",
    ],
    items: [
      "Reunião quinzenal de 45 minutos, com uma decisão",
      "Resumo da semana por escrito",
      "Treino dirigido, 1 por mês",
      "Relatório do mês, em uma página",
    ],
    gains: [
      "Meta acompanhada toda semana",
      "Toda reunião termina em tarefa, com dono e prazo",
    ],
    icon: BarChart3,
  },
];

const icp = [
  { label: "Faturamento", value: "A partir de R$ 50 mil/mês" },
  { label: "Time", value: "Pelo menos 1 vendedor" },
  { label: "WhatsApp", value: "Comercial, conectado ao sistema" },
  { label: "Lead Flow", value: "Existente (orgânico, pago ou outbound)" },
];

const icpPains = [
  "Não bate meta todo mês",
  "Lead demora para ser respondido",
  "Vendedor não atualiza o CRM",
  "Dependência excessiva do dono",
];

const whoDoesNotFit = [
  "Quem quer só treinamento de vendedor",
  "Quem não quer conectar o WhatsApp comercial",
  "Quem espera vendedor da UNV dentro da empresa",
];

const governance = [
  { label: "Implantação", value: "45 dias" },
  { label: "Todo dia", value: "Agente, funil e cobrança no grupo" },
  { label: "Toda semana", value: "Resumo por escrito" },
  { label: "Quinzenal", value: "Reunião com o dono" },
  { label: "Mensal", value: "Relatório e treino dirigido" },
];

const notIncluded = [
  "Não executamos vendas por você",
  "Não garantimos números específicos de faturamento",
  "Não colocamos vendedor da UNV dentro da sua empresa",
  "Não fornecemos tráfego pago ou serviços de marketing",
];

export default function SalesAccelerationPage() {
  return (
    <Layout>
      {/* Hero */}
      <section className="relative min-h-[70vh] flex items-center bg-gradient-to-br from-background via-background to-primary/5">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-primary/10 via-transparent to-transparent" />
        <div className="container-premium relative z-10 py-20">
          <div className="max-w-3xl mx-auto text-center animate-fade-up">
            <div className="inline-block p-3 bg-white/95 rounded-xl shadow-lg mb-6">
              <img src={logoSalesAcceleration} alt="UNV Sales Acceleration" className="h-16 md:h-20" />
            </div>
            <div className="inline-flex items-center gap-2 px-4 py-2 bg-primary/20 text-primary text-sm font-medium rounded-full mb-6 border border-primary/30">
              Programa Principal
            </div>
            <p className="text-xl md:text-2xl text-foreground/90 font-medium mb-4">
              Seu diretor comercial, como um sistema instalado na sua operação
            </p>
            <p className="text-lg text-muted-foreground mb-8 mx-auto">
              Implantação em 45 dias e gestão mensal pelos números, com um
              consultor da UNV acompanhando o seu time todos os dias.
            </p>
            <Button asChild size="lg">
              <Link to="/diagnostico">
                Fazer o diagnóstico
                <ArrowRight className="ml-2 h-5 w-5" />
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* Trail Summary */}
      <ProductTrailSummary
        color="red"
        productNumber={3}
        productName="UNV SALES ACCELERATION"
        tagline="Serviço Principal"
        whatItDoes="Instala a gestão comercial dentro da empresa e gere o time pelos números, todos os dias."
        keyPoints={[
          "CRM com o funil da empresa",
          "WhatsApp conectado",
          "Agente de IA atendendo o lead",
          "Funil que anda sozinho",
          "Cobrança diária no grupo",
          "Painel do dono no celular",
          "Reunião com roteiro e decisão"
        ]}
        arrow="Em 45 dias a operação está instalada. A partir daí, gestão toda semana."
        targetAudience={{
          revenue: "A partir de R$ 50 mil/mês",
          team: "Pelo menos 1 vendedor"
        }}
        schedule={[
          { period: "Semana 1", description: "Funil e metas" },
          { period: "Semana 2", description: "CRM, WhatsApp e time treinado" },
          { period: "Semana 3", description: "Agente de IA no ar" },
          { period: "Semana 4", description: "Rotina no grupo e painel do dono" },
          { period: "Semanas 5 e 6", description: "Operação assistida" },
          { period: "Todo mês", description: "Gestão pelos números" }
        ]}
        scheduleType="days"
      />

      <section className="section-padding bg-background">
        <div className="container-premium">
          <div className="max-w-4xl mx-auto">
            <h2 className="heading-section text-foreground text-center mb-4">
              Papel da UNV Neste Serviço
            </h2>
            <p className="text-body text-center mb-12 max-w-2xl mx-auto">
              Neste serviço, a UNV atua como o diretor comercial da empresa.
              Instala o sistema, acompanha os números e assume
              responsabilidade sobre:
            </p>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {unvRole.map((item, i) => (
                <div key={i} className="card-premium p-5 flex items-center gap-3">
                  <CheckCircle className="h-5 w-5 text-accent flex-shrink-0" />
                  <span className="font-medium text-foreground">{item}</span>
                </div>
              ))}
            </div>
            <div className="mt-8 p-4 bg-accent/10 rounded-lg border border-accent/20">
              <p className="text-center text-foreground font-medium">
                A UNV não executa vendas, mas comanda como elas devem acontecer.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ICP */}
      <section className="section-padding bg-secondary">
        <div className="container-premium">
          <div className="max-w-5xl mx-auto">
            <h2 className="heading-section text-foreground text-center mb-12">
              Para Quem É
            </h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-12">
              {icp.map((item, i) => (
                <div key={i} className="card-premium p-6 text-center">
                  <p className="text-small uppercase tracking-wider mb-2">
                    {item.label}
                  </p>
                  <p className="font-semibold text-foreground">{item.value}</p>
                </div>
              ))}
            </div>
            <div className="grid lg:grid-cols-2 gap-8">
              <div className="card-premium p-6">
                <h3 className="font-semibold text-foreground mb-4">
                  Dor do Dono
                </h3>
                <ul className="space-y-2">
                  {icpPains.map((pain, i) => (
                    <li key={i} className="flex items-center gap-2 text-body">
                      <Target className="h-4 w-4 text-accent flex-shrink-0" />
                      {pain}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="card-premium p-6">
                <h3 className="font-semibold text-foreground mb-4">
                  Para Quem Não É
                </h3>
                <ul className="space-y-2">
                  {whoDoesNotFit.map((item, i) => (
                    <li key={i} className="flex items-center gap-2 text-muted-foreground">
                      <Shield className="h-4 w-4 flex-shrink-0" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Ritmo */}
      <section className="section-padding bg-background">
        <div className="container-premium">
          <div className="max-w-4xl mx-auto">
            <h2 className="heading-section text-foreground text-center mb-4">
              Ritmo da Entrega
            </h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4">
              {governance.map((item, i) => (
                <div key={i} className="card-premium p-5 text-center">
                  <p className="text-small uppercase tracking-wider mb-2">
                    {item.label}
                  </p>
                  <p className="font-medium text-foreground text-sm">{item.value}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Entregas */}
      <section className="section-padding bg-secondary">
        <div className="container-premium">
          <div className="text-center mb-16">
            <h2 className="heading-section text-foreground mb-4">
              O Que Você Recebe
            </h2>
            <p className="text-body max-w-2xl mx-auto">
              Uma implantação com começo, meio e fim, e depois a gestão do mês.
              Cada entrega é algo que você consegue abrir, ver ou conferir.
            </p>
          </div>

          <div className="space-y-8">
            {deliverables.map((phase, i) => (
              <div key={i} className="card-premium p-8 lg:p-10">
                <div className="flex flex-col gap-6">
                  {/* Header */}
                  <div className="flex items-center gap-4 pb-4 border-b border-border">
                    <div className="w-12 h-12 rounded-lg bg-accent/10 flex items-center justify-center">
                      <phase.icon className="h-6 w-6 text-accent" />
                    </div>
                    <div>
                      <p className="text-accent font-medium">{phase.phase}</p>
                      <h3 className="heading-card text-foreground">
                        {phase.title}
                      </h3>
                    </div>
                  </div>

                  {/* Objective */}
                  <p className="text-body font-medium">
                    <span className="text-accent">Objetivo:</span> {phase.objective}
                  </p>

                  <div className="grid lg:grid-cols-2 xl:grid-cols-4 gap-6">
                    {/* O que a UNV faz */}
                    <div>
                      <h4 className="font-semibold text-foreground mb-3">
                        O Que a UNV Faz
                      </h4>
                      <ul className="space-y-2">
                        {phase.whatWesDo.map((item, j) => (
                          <li key={j} className="flex items-start gap-2 text-small">
                            <CheckCircle className="h-4 w-4 text-accent mt-0.5 flex-shrink-0" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Treinamento (se houver) */}
                    {phase.training.length > 0 && (
                      <div>
                        <h4 className="font-semibold text-foreground mb-3">
                          Treinamento Aplicado
                        </h4>
                        <ul className="space-y-2">
                          {phase.training.map((item, j) => (
                            <li key={j} className="flex items-start gap-2 text-small">
                              <Users className="h-4 w-4 text-accent mt-0.5 flex-shrink-0" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Entregáveis */}
                    <div>
                      <h4 className="font-semibold text-foreground mb-3">
                        Entregáveis Concretos
                      </h4>
                      <ul className="space-y-2">
                        {phase.items.map((item, j) => (
                          <li key={j} className="flex items-start gap-2 text-small">
                            <FileText className="h-4 w-4 text-accent mt-0.5 flex-shrink-0" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Ganhos */}
                    <div>
                      <h4 className="font-semibold text-foreground mb-3">
                        Ganho Percebido
                      </h4>
                      <ul className="space-y-2">
                        {phase.gains.map((gain, j) => (
                          <li key={j} className="flex items-start gap-2 text-small">
                            <TrendingUp className="h-4 w-4 text-accent mt-0.5 flex-shrink-0" />
                            <span>{gain}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* O que não está incluso */}
      <section className="section-padding bg-background">
        <div className="container-premium">
          <div className="max-w-3xl mx-auto">
            <h2 className="heading-section text-foreground text-center mb-12">
              O Que Não Está Incluso
            </h2>
            <div className="grid sm:grid-cols-2 gap-4">
              {notIncluded.map((item, i) => (
                <div
                  key={i}
                  className="flex items-center gap-3 p-4 bg-secondary rounded-lg"
                >
                  <Shield className="h-5 w-5 text-muted-foreground flex-shrink-0" />
                  <span className="text-muted-foreground">{item}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Como começar */}
      <section className="section-padding bg-card border-y border-border/30 relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-glow opacity-30 pointer-events-none" />
        <div className="container-premium relative">
          <div className="max-w-3xl mx-auto text-center">
            <div className="w-14 h-14 rounded-xl bg-accent/10 flex items-center justify-center mx-auto mb-6">
              <Calendar className="h-7 w-7 text-accent" />
            </div>
            <h2 className="heading-section text-foreground mb-6">Como Começar</h2>
            <p className="text-muted-foreground text-lg mb-6 max-w-2xl mx-auto">
              O primeiro passo é o diagnóstico. Olhamos o seu funil, os seus
              números e onde a venda está travando. Só depois falamos de proposta.
            </p>
            <p className="text-sm text-muted-foreground/60 mb-10 max-w-xl mx-auto">
              Resultados variam conforme a execução. A UNV direciona e cobra, e o
              seu time executa.
            </p>
            <Button asChild size="lg">
              <Link to="/diagnostico">
                Fazer o diagnóstico
                <ArrowRight className="ml-2 h-5 w-5" />
              </Link>
            </Button>
          </div>
        </div>
      </section>
    </Layout>
  );
}
