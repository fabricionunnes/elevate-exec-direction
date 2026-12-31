// Seções da Visão geral que vieram dos outros submenus do dashboard (31/12/2026): atendimento,
// negócios, atividades, funis, tráfego pago, percurso, formulários e faturamento dos leads.
// Cada aba é montada só quando a seção chega perto da tela, para a Visão geral não abrir
// carregando oito consultas de uma vez.
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Banknote, Briefcase, ClipboardList, Filter, LayoutDashboard, ListChecks, Loader2, Megaphone, MessageSquare, PhoneCall, Radio, Route, Target, Trophy, Wallet, type LucideIcon } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { duracao } from "@/lib/exportXlsx";
import { KpiVG, BlocoVG, SecaoVG, n, type Periodo } from "@/components/crm/indicators/dashboardShared";
import { CK, Campos, Linhas, Nota, Tiles, clicavel, useDetalhe } from "@/components/crm/indicators/cockpit";
import { AtendimentoDashboardTab } from "@/components/crm/indicators/AtendimentoDashboardTab";
import { NegociosDashboardTab } from "@/components/crm/indicators/NegociosDashboardTab";
import { AtividadesDashboardTab } from "@/components/crm/indicators/AtividadesDashboardTab";
import { FunnelsOverviewTab } from "@/components/crm/indicators/FunnelsOverviewTab";
import { LeadRevenueTab } from "@/components/crm/indicators/LeadRevenueTab";
import { FormulariosTab } from "@/components/crm/indicators/FormulariosTab";
import { PercursoTab } from "@/components/crm/indicators/PercursoTab";
import { CRMTrafficTab } from "@/components/crm/traffic/CRMTrafficTab";

/** Monta o conteúdo só quando o lugar dele chega perto da tela (uma vez). Seção fechada não monta. */
export function Preguicoso({ children, altura = 160 }: { children: ReactNode; altura?: number }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visto, setVisto] = useState(false);
  useEffect(() => {
    if (visto) return;
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") { setVisto(true); return; }
    // raiz = a janela: vale seja qual for o contêiner que rola a página
    const obs = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) setVisto(true); }, { rootMargin: "400px 0px" });
    obs.observe(el);
    return () => obs.disconnect();
  }, [visto]);
  if (visto) return <>{children}</>;
  return (
    <div ref={ref} style={{ minHeight: altura }} className="flex items-center justify-center text-xs text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin mr-2" /> Carregando quando chegar aqui...
    </div>
  );
}

// ------------------------------------------------------------------ atendimento agora
interface ConversaAgora {
  id: string; plataforma: string; canal: string | null; contato: string | null; lead_id: string | null; last_message_at: string | null;
  nao_lidas: number; nao_lida: boolean; aguardando: boolean; espera_s: number; assigned_to: string | null; atendente: string | null;
}
const quando = (s?: string | null) => s ? new Date(s).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "-";
const int = (v: unknown) => n(v).toLocaleString("pt-BR");

function ConversaPainel({ c }: { c: ConversaAgora }) {
  const d = useDetalhe();
  const botao = "inline-block rounded-full px-4 py-2 text-xs font-semibold";
  return (
    <>
      <Tiles itens={[
        { rotulo: "Espera", valor: c.aguardando ? duracao(c.espera_s) : "-", sub: c.aguardando ? "desde a última mensagem do cliente" : "a última mensagem foi nossa", cor: c.aguardando && c.espera_s > 86400 ? CK.rosa : undefined },
        { rotulo: "Não lidas", valor: int(c.nao_lidas), sub: c.nao_lida && !c.nao_lidas ? "marcada como não lida" : "mensagens" },
        { rotulo: "Atendente", valor: c.atendente || "Sem atendente", cor: c.atendente ? undefined : CK.ambar },
        { rotulo: "Canal", valor: c.canal || c.plataforma },
      ]} />
      <Campos itens={[["Última mensagem", quando(c.last_message_at)], ["Plataforma", c.plataforma === "instagram" ? "Instagram" : "WhatsApp"]]} />
      <div className="flex flex-wrap gap-2">
        <Link to={c.plataforma === "instagram" ? "/crm/inbox" : `/crm/inbox?conversation=${c.id}`} onClick={() => d.fecharTudo()} className={`${botao} text-white`} style={{ background: "linear-gradient(90deg,#E91D2D,#FF8A3D)" }}>Abrir no Atendimento</Link>
        {c.lead_id && <Link to={`/crm/leads/${c.lead_id}`} onClick={() => d.fecharTudo()} className={botao} style={{ border: "1px solid rgba(255,255,255,.16)", color: CK.tinta }}>Abrir o lead</Link>}
      </div>
    </>
  );
}

function ConversasLista({ itens, total }: { itens: ConversaAgora[]; total?: number }) {
  const d = useDetalhe();
  return (
    <>
      <Linhas vazio="Nenhuma conversa nesta situação." itens={itens.map((c) => ({
        chave: c.id,
        titulo: c.contato || "Contato",
        sub: `${c.canal || c.plataforma} · ${c.atendente || "sem atendente"} · última mensagem ${quando(c.last_message_at)}`,
        valor: c.aguardando ? `espera ${duracao(c.espera_s)}` : `${int(c.nao_lidas)} não lida${c.nao_lidas === 1 ? "" : "s"}`,
        onClick: () => d.abrir({ titulo: c.contato || "Contato", sub: "Conversa", conteudo: <ConversaPainel c={c} /> }),
      }))} />
      {total != null && total > itens.length && <Nota>Mostrando {int(itens.length)} de {int(total)}. A lista traz as 400 conversas mais recentes entre as que esperam resposta e as não lidas.</Nota>}
    </>
  );
}

/** Fotografia da caixa de atendimento neste momento. Não muda com o período do topo. */
export function AtendimentoAgora() {
  const d = useDetalhe();
  const [dados, setDados] = useState<any>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState(false);
  const carregar = useCallback(async () => {
    setCarregando(true); setErro(false);
    const { data, error } = await (supabase as any).rpc("crm_atendimento_agora");
    if (error) setErro(true); else setDados(data || null);
    setCarregando(false);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const lista: ConversaAgora[] = dados?.lista || [];
  const porAtendente: any[] = dados?.por_atendente || [];
  const abrir = (titulo: string, sub: string, itens: ConversaAgora[], total: number) =>
    d.abrir({ titulo, sub, conteudo: <ConversasLista itens={itens} total={total} /> });
  const esperando = lista.filter((c) => c.aguardando);
  const dias = n(dados?.janela_dias) || 30;

  return (
    <BlocoVG titulo="Atendimento agora" sub={`Como está a caixa neste momento, WhatsApp e Instagram. Não muda com o período do topo. Espera = conversas em que o cliente falou por último nos últimos ${dias} dias.`}
      acao={<button type="button" className="text-xs text-primary hover:underline" onClick={carregar} disabled={carregando}>{carregando ? "atualizando..." : "atualizar"}</button>}>
      {erro ? <p className="text-sm text-muted-foreground py-4 text-center">Não foi possível ler o atendimento agora.</p>
        : !dados ? <p className="text-sm text-muted-foreground py-4 text-center"><Loader2 className="h-4 w-4 animate-spin inline mr-2" />Lendo a caixa de atendimento...</p> : (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
            <KpiVG label="Esperando resposta" valor={int(dados.aguardando)} sub="cliente falou por último" dica="Conversas abertas em que a última mensagem é do cliente"
              onClick={() => abrir("Esperando resposta", "Cliente falou por último. Da espera mais recente para a mais antiga.", esperando, n(dados.aguardando))} />
            <KpiVG label="Esperando há mais de 24h" valor={int(dados.aguardando_24h)} sub={`${int(dados.aguardando_1h)} há mais de 1h`} cor={n(dados.aguardando_24h) > 0 ? "var(--vg-vermelho)" : undefined}
              onClick={() => abrir("Esperando há mais de 24 horas", "Tempo corrido desde a última mensagem do cliente.", esperando.filter((c) => c.espera_s > 86400), n(dados.aguardando_24h))} />
            <KpiVG label="Sem atendente" valor={int(dados.sem_atendente)} sub="esperando resposta e sem dono" cor={n(dados.sem_atendente) > 0 ? "var(--vg-vermelho)" : undefined}
              onClick={() => abrir("Esperando e sem atendente", "Ninguém é dono dessas conversas.", esperando.filter((c) => !c.assigned_to), n(dados.sem_atendente))} />
            <KpiVG label="Conversas não lidas" valor={int(dados.nao_lidas_conversas)} sub={`${int(dados.nao_lidas_mensagens)} mensagens não lidas`} dica="Conversas com mensagem não lida ou marcadas como não lidas, de qualquer data"
              onClick={() => abrir("Conversas não lidas", "Com mensagem não lida ou marcadas como não lidas.", lista.filter((c) => c.nao_lida), n(dados.nao_lidas_conversas))} />
            <KpiVG label="Espera mediana" valor={dados.espera_mediana_s != null ? duracao(dados.espera_mediana_s) : "-"} sub="tempo corrido de quem espera" dica="Metade das conversas que esperam resposta está parada há mais tempo que isso" />
          </div>
          {porAtendente.length > 0 && (
            <div className="overflow-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground"><tr className="border-b">
                  <th className="text-left font-medium py-1.5">Atendente</th><th className="text-right font-medium">Esperando resposta</th><th className="text-right font-medium">Há mais de 24h</th><th className="text-right font-medium">Não lidas</th>
                </tr></thead>
                <tbody>
                  {porAtendente.map((a) => (
                    <tr key={a.id || "sem"} className="border-b last:border-0" title="Abrir as conversas"
                      {...clicavel(() => abrir(a.nome, "Conversas esperando resposta ou não lidas.", lista.filter((c) => (c.assigned_to || null) === (a.id || null)), n(a.aguardando) + n(a.nao_lidas)))}>
                      <td className="py-1.5">{a.nome}</td>
                      <td className="text-right tabular-nums">{int(a.aguardando)}</td>
                      <td className="text-right tabular-nums" style={{ color: n(a.aguardando_24h) > 0 ? "var(--vg-vermelho)" : undefined }}>{int(a.aguardando_24h)}</td>
                      <td className="text-right tabular-nums">{int(a.nao_lidas)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </BlocoVG>
  );
}

// ------------------------------------------------------------------ seções dos outros submenus
/** Atendimento: a fotografia de agora, o resumo de canais da Visão geral e o painel completo do período. */
export function SecaoAtendimento({ periodo, lockedStaffId, resumo }: { periodo: Periodo; lockedStaffId?: string | null; resumo?: ReactNode }) {
  return (
    <SecaoVG id="atendimento" titulo="Atendimento" sub="Quem espera resposta agora, mensagens não lidas, volume de conversas e tempo de resposta.">
      <AtendimentoAgora />
      {resumo}
      <Preguicoso><AtendimentoDashboardTab embutido periodoExterno={periodo} lockedStaffId={lockedStaffId} /></Preguicoso>
    </SecaoVG>
  );
}

/** Negócios e atividades (todo mundo, no próprio recorte) e, para a gestão, funis, tráfego, percurso, formulários e carteira. */
export function SecoesSubmenus({ periodo, staffId, lockedStaffId, gestao }: { periodo: Periodo; staffId?: string | null; lockedStaffId?: string | null; gestao: boolean }) {
  return (
    <>
      <SecaoVG id="negocios" titulo="Negócios" sub="Negócios criados, ganhos e perdidos, valor em aberto, ciclo e motivos de perda.">
        <Preguicoso><NegociosDashboardTab embutido periodoExterno={periodo} staffId={staffId} lockedStaffId={lockedStaffId} /></Preguicoso>
      </SecaoVG>
      <SecaoVG id="atividades" titulo="Atividades" sub="Tarefas criadas, concluídas e atrasadas, por tipo e por responsável.">
        <Preguicoso><AtividadesDashboardTab embutido periodoExterno={periodo} lockedStaffId={lockedStaffId} /></Preguicoso>
      </SecaoVG>
      {gestao && (
        <>
          <SecaoVG id="funis" titulo="Funis" sub="Todos os funis, etapa por etapa, e a qualidade dos leads. Tem filtro próprio de data de entrada.">
            <Preguicoso><FunnelsOverviewTab embutido /></Preguicoso>
          </SecaoVG>
          <SecaoVG id="trafego" titulo="Tráfego pago" sub="Conta do Meta Ads: campanhas, conjuntos e anúncios. Tem período próprio.">
            <Preguicoso><CRMTrafficTab isAdmin /></Preguicoso>
          </SecaoVG>
          <SecaoVG id="percurso" titulo="Percurso do contrato" sub="O que um contrato precisa para fechar. Tem período próprio, pela data do fechamento.">
            <Preguicoso><PercursoTab embutido /></Preguicoso>
          </SecaoVG>
          <SecaoVG id="formularios" titulo="Formulários" sub="Onde o lead para nos formulários de diagnóstico. Tem período próprio.">
            <Preguicoso><FormulariosTab embutido /></Preguicoso>
          </SecaoVG>
          <SecaoVG id="carteira" titulo="Faturamento dos leads" sub="Quanto faturam as empresas que entram no funil e o perfil de cliente ideal. Tem período próprio.">
            <Preguicoso><LeadRevenueTab embutido /></Preguicoso>
          </SecaoVG>
        </>
      )}
    </>
  );
}

// ------------------------------------------------------------------ menu lateral da Visão geral
export interface AreaMenu { chave: string; rotulo: string; icone: LucideIcon; secoes: string[] }
export interface GrupoMenu { titulo: string; areas: AreaMenu[] }

/** Áreas do dashboard, agrupadas. Uma área por vez na tela; o papel de quem vê decide quais existem. */
export function gruposDoMenu({ gestao, comercial, preVendas, remuneracao }: { gestao: boolean; comercial: boolean; preVendas: boolean; remuneracao?: string | null }): GrupoMenu[] {
  const g: GrupoMenu[] = [
    { titulo: "Resultado", areas: [
      { chave: "visao", rotulo: "Visão geral", icone: LayoutDashboard, secoes: ["meta", "receita"] },
      ...(comercial ? [{ chave: "vendas", rotulo: "Closers e vendas", icone: Trophy, secoes: ["vendas"] }] : []),
      ...(preVendas ? [{ chave: "prevendas", rotulo: "Pré-vendas", icone: PhoneCall, secoes: ["prevendas"] }] : []),
      { chave: "pipeline", rotulo: "Pipeline e forecast", icone: Target, secoes: ["pipeline"] },
    ] },
    { titulo: "Operação", areas: [
      { chave: "negocios", rotulo: "Negócios", icone: Briefcase, secoes: ["negocios"] },
      { chave: "atividades", rotulo: "Atividades", icone: ListChecks, secoes: ["atividades"] },
      { chave: "atendimento", rotulo: "Atendimento", icone: MessageSquare, secoes: ["atendimento"] },
    ] },
    { titulo: "Aquisição", areas: [
      { chave: "aquisicao", rotulo: "Aquisição e custo", icone: Megaphone, secoes: ["aquisicao"] },
      ...(gestao ? [
        { chave: "trafego", rotulo: "Tráfego pago", icone: Radio, secoes: ["trafego"] },
        { chave: "funis", rotulo: "Funis", icone: Filter, secoes: ["funis"] },
        { chave: "formularios", rotulo: "Formulários", icone: ClipboardList, secoes: ["formularios"] },
      ] : []),
    ] },
    ...(gestao ? [{ titulo: "Carteira", areas: [
      { chave: "percurso", rotulo: "Percurso do contrato", icone: Route, secoes: ["percurso"] },
      { chave: "carteira", rotulo: "Faturamento dos leads", icone: Banknote, secoes: ["carteira"] },
    ] }] : []),
    ...(remuneracao ? [{ titulo: "Equipe", areas: [
      { chave: "remuneracao", rotulo: remuneracao, icone: Wallet, secoes: ["remuneracao"] },
    ] }] : []),
  ];
  return g;
}

export function MenuLateral({ grupos, ativo, onChange }: { grupos: GrupoMenu[]; ativo: string; onChange: (chave: string) => void }) {
  return (
    <nav className="vg-menu" aria-label="Áreas do dashboard">
      {grupos.map((g) => (
        <Fragment key={g.titulo}>
          <p className="vg-menu-grupo">{g.titulo}</p>
          {g.areas.map((a) => (
            <button type="button" key={a.chave} className="vg-menu-item" data-ativo={ativo === a.chave ? "1" : undefined} aria-current={ativo === a.chave ? "page" : undefined} onClick={() => onChange(a.chave)}>
              <a.icone /> {a.rotulo}
            </button>
          ))}
        </Fragment>
      ))}
    </nav>
  );
}
