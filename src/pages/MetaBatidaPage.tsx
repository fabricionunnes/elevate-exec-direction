import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { GraduationCap, Mic, ClipboardList, LayoutDashboard, Building2, Target, BookOpen, ListChecks, DollarSign, Plus, Trash2, LogOut } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { LancarVendas, PainelDono, soma, useVendas } from "@/components/metabatida/vendas";

// Cérebro comercial da Mentoria Meta Batida. O acesso é travado no banco (RLS):
// sem projeto Meta Batida ativo, a empresa não lê nem grava nada.
const db = supabase as any;

type Secao = "empresa" | "numero" | "playbook" | "plano";
type Tela = "visao" | "vendas" | "hotseat" | Secao;
type Mes = { mes: string; leads: string; vendas: string; faturamento: string; meta?: string };
type Objecao = { objecao: string; resposta: string };
type Passo = { quando: string; acao: string };
type Acao = { acao: string; modulo: string; responsavel: string; prazo: string; feito: boolean };
type Dados = Record<Secao, any>;
type Empresa = { company_id: string; nome: string; pode_editar: boolean };

const VAZIO: Dados = { empresa: {}, numero: {}, playbook: {}, plano: {} };

const CAMPOS_EMPRESA: [string, string, string][] = [
  ["produtos", "O que vocês vendem", "Produtos ou serviços principais"],
  ["cliente", "Cliente ideal", "Quem compra bem e quem só toma tempo"],
  ["dores", "Problema que vocês resolvem", "Com as palavras do cliente"],
  ["diferenciais", "Por que compram de vocês", "O que o concorrente não entrega"],
  ["precos", "Preços e condições", "Faixas, ticket, parcelamento e limite de desconto"],
  ["concorrentes", "Concorrentes", "Quem disputa e como se posiciona"],
];

const MODULOS = ["Cenário e resultado ideal", "Estrutura", "Captação", "Conversão", "Escala", "Revisão", "Hotseat"];

const PLANO_BASE: [number, string][] = [
  [0, "Levantar leads, conversão e ticket dos últimos 90 dias"], [0, "Calcular a meta do mês"], [0, "Chamar a lista de quem não fechou"],
  [1, "Desenhar o funil"], [1, "Registrar 100% dos leads"], [1, "Rodar a primeira semana de rotina"],
  [2, "Definir o perfil de cliente ideal"], [2, "Escolher 2 canais de captação"], [2, "Montar o plano de leads por semana"],
  [3, "Montar o script de diagnóstico"], [3, "Revisar a proposta"], [3, "Escrever as respostas das objeções"], [3, "Aplicar o follow-up nos orçamentos abertos"],
  [4, "Escrever o perfil da vaga"], [4, "Revisar o plano de comissão"], [4, "Montar a integração do vendedor novo"],
  [5, "Preencher o comparativo antes e depois"], [5, "Entregar o plano dos próximos 6 meses"],
];

const MENU: { id: Tela; nome: string; Icone: typeof Target }[] = [
  { id: "visao", nome: "Painel do dono", Icone: LayoutDashboard },
  { id: "vendas", nome: "Vendas", Icone: DollarSign },
  { id: "empresa", nome: "Minha empresa", Icone: Building2 },
  { id: "numero", nome: "Número", Icone: Target },
  { id: "playbook", nome: "Playbook", Icone: BookOpen },
  { id: "plano", nome: "Plano", Icone: ListChecks },
  { id: "hotseat", nome: "Hotseat", Icone: Mic },
];

// Marca UNV: texto em Helvetica (o app usa serifa por padrão) e títulos em Bebas Neue.
const FONTE = ".mb, .mb p, .mb span, .mb li, .mb button, .mb input, .mb textarea, .mb label, [cmdk-root], [cmdk-root] * { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; } .mb h1, .mb h2 { font-family: 'Bebas Neue', sans-serif; letter-spacing: .01em; } .mb, [data-radix-popper-content-wrapper] { --background: 0 0% 100%; --foreground: 214 65% 15%; --card: 0 0% 100%; --card-foreground: 214 65% 15%; --popover: 0 0% 100%; --popover-foreground: 214 65% 15%; --secondary: 214 20% 96%; --secondary-foreground: 214 65% 15%; --muted: 214 15% 94%; --muted-foreground: 214 30% 45%; --accent: 214 20% 94%; --accent-foreground: 214 65% 15%; --border: 214 20% 88%; --input: 214 20% 88%; color: hsl(214 65% 15%); color-scheme: light; }";

const titulo = { fontFamily: "'Bebas Neue', sans-serif" } as const;
const num = (v: unknown) => {
  const s = String(v ?? "").trim().replace(/[^\d,.-]/g, "");
  const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s);
  return Number.isFinite(n) ? n : 0;
};
const reais = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const pct = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%` : "-");
const hoje = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

function Caixa({ nome, children }: { nome?: string; children: React.ReactNode }) {
  return (
    <section className="bg-white border border-slate-200 rounded-xl p-4 md:p-5 space-y-3">
      {nome && <h2 className="text-xl uppercase text-[#082B48]" style={titulo}>{nome}</h2>}
      {children}
    </section>
  );
}

function Lista<T extends Record<string, any>>({ itens, novo, onChange, travado, botao, render }: {
  itens: T[]; novo: T; onChange: (v: T[]) => void; travado: boolean; botao: string;
  render: (item: T, set: (p: Partial<T>) => void) => React.ReactNode;
}) {
  return (
    <div className="space-y-3">
      {itens.length === 0 && <p className="text-sm text-slate-500">Nada preenchido ainda.</p>}
      {itens.map((item, i) => (
        <div key={i} className="flex gap-2 items-start border-b border-slate-100 pb-3">
          <div className="flex-1 min-w-0">{render(item, (p) => onChange(itens.map((x, j) => (j === i ? { ...x, ...p } : x))))}</div>
          {!travado && (
            <Button variant="ghost" size="icon" aria-label="Remover" onClick={() => window.confirm("Remover este item?") && onChange(itens.filter((_, j) => j !== i))}>
              <Trash2 className="h-4 w-4 text-slate-400" />
            </Button>
          )}
        </div>
      ))}
      {!travado && <Button variant="outline" size="sm" onClick={() => onChange([...itens, { ...novo }])}><Plus className="h-4 w-4 mr-1" />{botao}</Button>}
    </div>
  );
}

export default function MetaBatidaPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [empresas, setEmpresas] = useState<Empresa[] | null>(null);
  const [dados, setDados] = useState<Dados>(VAZIO);
  const [carregada, setCarregada] = useState<string | null>(null);
  const [sujas, setSujas] = useState<Secao[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [tela, setTela] = useState<Tela>("visao");
  const [versoes, setVersoes] = useState<{ id: string; dados: any; salvo_em: string }[] | null>(null);

  const [equipe, setEquipe] = useState(false);
  const [historico, setHistorico] = useState<any[]>([]);
  const pedida = params.get("empresa");
  const empresa = empresas?.find((e) => e.company_id === pedida) ?? empresas?.[0] ?? null;
  const id = empresa?.company_id ?? null;
  const edita = !!empresa?.pode_editar;
  const telas = edita ? MENU : MENU.filter((m) => m.id === "playbook");
  const atual: Tela = edita ? tela : "playbook";

  useEffect(() => {
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { navigate("/onboarding-tasks/login"); return; }
      const { data, error } = await db.rpc("mb_contexto");
      if (error) toast.error("Não foi possível abrir o cérebro comercial");
      setEmpresas(data ?? []);
      const { data: daEquipe } = await db.rpc("mb_equipe");
      setEquipe(!!daEquipe);
    })();
  }, [navigate]);

  useEffect(() => {
    if (!id) return;
    let vivo = true;
    setCarregada(null); setSujas([]); setVersoes(null); setDados(VAZIO);
    (async () => {
      const { data, error } = await db.from("mb_secoes").select("secao, dados").eq("company_id", id);
      if (!vivo) return;
      // Sem leitura confirmada a tela não libera edição, para não gravar vazio por cima.
      if (error) { toast.error("Erro ao carregar. Atualize a página."); return; }
      const novo: Dados = { ...VAZIO };
      (data ?? []).forEach((r: any) => { novo[r.secao as Secao] = r.dados ?? {}; });
      setDados(novo); setCarregada(id);
    })();
    return () => { vivo = false; };
  }, [id]);

  const { vendas, vendedores, pronto: vendasProntas, carregar: carregarVendas } = useVendas(id, edita);

  useEffect(() => {
    setHistorico([]);
    if (!id || !edita) return;
    let vivo = true;
    // Filtra pela empresa: a equipe enxerga todos os blocos no banco.
    db.from("mb_hotseat_blocos").select("id, data, problema, numeros, orientacao, decisoes, passos").eq("company_id", id)
      .not("publicado_em", "is", null).order("data", { ascending: false })
      .then(({ data, error }: any) => { if (!vivo) return; if (error) toast.error("Erro ao carregar o histórico"); else setHistorico(data ?? []); });
    return () => { vivo = false; };
  }, [id, edita]);

  useEffect(() => {
    const avisa = (e: BeforeUnloadEvent) => { if (sujas.length) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", avisa);
    return () => window.removeEventListener("beforeunload", avisa);
  }, [sujas]);

  const muda = useCallback((secao: Secao, patch: Record<string, unknown>) => {
    setDados((d) => ({ ...d, [secao]: { ...d[secao], ...patch } }));
    setSujas((s) => (s.includes(secao) ? s : [...s, secao]));
  }, []);

  const salvar = async () => {
    if (!id || carregada !== id || !sujas.length) return;
    setSalvando(true);
    const linhas = sujas.map((secao) => ({ company_id: id, secao, dados: dados[secao] }));
    const { error } = await db.from("mb_secoes").upsert(linhas, { onConflict: "company_id,secao" });
    setSalvando(false);
    if (error) { toast.error("Não salvou. Tente de novo."); return; }
    setSujas([]); setVersoes(null); toast.success("Salvo");
  };

  const verVersoes = async () => {
    const { data, error } = await db.from("mb_historico").select("id, dados, salvo_em")
      .eq("company_id", id).eq("secao", "playbook").order("salvo_em", { ascending: false }).limit(10);
    if (error) { toast.error("Erro ao buscar versões"); return; }
    setVersoes(data ?? []);
  };

  const trocaEmpresa = (v: string) => {
    if (sujas.length && !window.confirm("Há alterações sem salvar. Trocar de empresa mesmo assim?")) return;
    setParams({ empresa: v });
  };

  const emp = dados.empresa, nro = dados.numero, pb = dados.playbook, pl = dados.plano;
  const meses: Mes[] = nro.meses ?? [];
  const acoes: Acao[] = pl.acoes ?? [];
  // Mês com venda lançada usa a soma das vendas; sem venda, vale o total digitado em Número.
  const doMes = (mes: string) => vendas.filter((v) => v.data.startsWith(mes));
  const mesesCalc = [...new Set([...meses.map((m) => m.mes), ...vendas.map((v) => v.data.slice(0, 7))])].map((mes) => {
    const digitado = meses.find((m) => m.mes === mes), lancadas = doMes(mes);
    return {
      mes, leads: num(digitado?.leads), meta: num(digitado?.meta) || num(nro.meta),
      vendas: lancadas.length || num(digitado?.vendas),
      faturamento: lancadas.length ? soma(lancadas) : num(digitado?.faturamento),
    };
  });
  const meta = num(nro.meta), ticket = num(nro.ticket), conversao = num(nro.conversao);
  const vendasNec = ticket > 0 ? Math.ceil(meta / ticket) : 0;
  const leadsNec = conversao > 0 ? Math.ceil(vendasNec / (conversao / 100)) : 0;
  const atrasadas = acoes.filter((a) => !a.feito && a.prazo && a.prazo < hoje());
  const preenchidos = CAMPOS_EMPRESA.filter(([k]) => String(emp[k] ?? "").trim()).length;

  if (empresas === null) {
    return <div className="min-h-screen flex items-center justify-center"><div className="animate-spin rounded-full h-10 w-10 border-b-2 border-[#082B48]" /></div>;
  }
  if (!empresa) {
    return (
      <div className="mb min-h-screen bg-slate-50 flex items-center justify-center p-6 text-center">
        <style>{FONTE}</style>
        <div className="space-y-3 max-w-sm">
          <h1 className="text-3xl uppercase text-[#082B48]" style={titulo}>Sem acesso à Meta Batida</h1>
          <p className="text-sm text-slate-600">O cérebro comercial fica disponível para empresas com a mentoria ativa.</p>
          <Button onClick={() => navigate("/onboarding-tasks/login")}>Entrar com outra conta</Button>
        </div>
      </div>
    );
  }

  const campo = (rotulo: string, filho: React.ReactNode) => (
    <label className="block space-y-1"><span className="text-xs font-medium text-slate-600">{rotulo}</span>{filho}</label>
  );

  return (
    <div className="mb min-h-screen bg-slate-50 md:flex">
      <style>{FONTE}</style>
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bebas+Neue&display=swap" />
      <aside className="bg-white border-b md:border-b-0 md:border-r border-slate-200 md:w-64 md:min-h-screen p-4 space-y-4 shrink-0">
        <img src="/images/meta-batida.png" alt="Mentoria Meta Batida" className="w-40 mx-auto md:w-full" />
        {empresas.length > 1
          ? <SearchableSelect value={empresa.company_id} onValueChange={trocaEmpresa} options={empresas.map((e) => ({ value: e.company_id, label: e.nome }))} />
          : <p className="text-sm font-semibold text-[#082B48] text-center md:text-left">{empresa.nome}</p>}
        <nav className="grid grid-cols-2 md:grid-cols-1 gap-1">
          {telas.map(({ id: t, nome, Icone }) => (
            <button key={t} onClick={() => setTela(t)}
              className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-left ${atual === t ? "bg-[#082B48] text-white" : "text-slate-700 hover:bg-slate-100"}`}>
              <Icone className="h-4 w-4" />{nome}
            </button>
          ))}
          {equipe && (
            <button onClick={() => { if (sujas.length && !window.confirm("Há alterações sem salvar. Sair mesmo assim?")) return; navigate("/meta-batida/hotseat"); }}
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-left text-slate-700 hover:bg-slate-100">
              <ClipboardList className="h-4 w-4" />Registrar hotseat
            </button>
          )}
          <button onClick={() => navigate("/academy/tracks")} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-left text-slate-700 hover:bg-slate-100">
            <GraduationCap className="h-4 w-4" />Aulas
          </button>
          <button onClick={async () => { if (sujas.length && !window.confirm("Há alterações sem salvar. Sair mesmo assim?")) return; await supabase.auth.signOut(); navigate("/onboarding-tasks/login"); }}
            className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-left text-slate-500 hover:bg-slate-100">
            <LogOut className="h-4 w-4" />Sair
          </button>
        </nav>
      </aside>

      <main className={`flex-1 min-w-0 p-4 md:p-8 space-y-4 ${["visao", "vendas"].includes(atual) ? "max-w-6xl" : "max-w-4xl"}`}>
        <header className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-4xl uppercase text-[#082B48]" style={titulo}>{MENU.find((m) => m.id === atual)?.nome}</h1>
          {edita && (sujas.length > 0 || !["visao", "vendas", "hotseat"].includes(atual)) && (
            <Button onClick={salvar} disabled={!sujas.length || salvando} className="bg-[#F40505] hover:bg-[#c90404] text-white">
              {salvando ? "Salvando..." : sujas.length ? "Salvar alterações" : "Tudo salvo"}
            </Button>
          )}
        </header>

        {carregada !== id ? <p className="text-sm text-slate-500">Carregando...</p> : (
          <>
            {atual === "visao" && (
              <>
                {!vendasProntas ? <p className="text-sm text-slate-500">Carregando as vendas...</p> : (
                  <PainelDono key={id} meses={mesesCalc} vendas={vendas} meta={meta} hoje={hoje()} leadsNecessarios={leadsNec} acoes={acoes} hotseat={historico[0] ?? null} />
                )}
                <div className="grid sm:grid-cols-2 gap-3">
                  {[
                    ["Ações concluídas", `${acoes.filter((a) => a.feito).length} de ${acoes.length}`],
                    ["Ações atrasadas", String(atrasadas.length)],
                  ].map(([r, v]) => (
                    <div key={r} className="bg-white border border-slate-200 rounded-xl p-4">
                      <p className="text-xs text-slate-500">{r}</p>
                      <p className="text-2xl font-semibold text-[#082B48] tabular-nums">{v}</p>
                    </div>
                  ))}
                </div>
                <Caixa nome="O que já está no cérebro">
                  <ul className="text-sm text-slate-700 space-y-1">
                    <li>Minha empresa: {preenchidos} de {CAMPOS_EMPRESA.length} campos</li>
                    <li>Número: {mesesCalc.length} {mesesCalc.length === 1 ? "mês com resultado" : "meses com resultado"}</li>
                    <li>Playbook: {String(pb.script ?? "").trim() ? "script escrito" : "sem script"}, {(pb.objecoes ?? []).length} objeções, {(pb.cadencia ?? []).length} passos de follow-up</li>
                  </ul>
                </Caixa>
                {atrasadas.length > 0 && (
                  <Caixa nome="Atrasadas">
                    <ul className="text-sm space-y-1">{atrasadas.map((a, i) => <li key={i}>{a.acao} (prazo {a.prazo.split("-").reverse().join("/")})</li>)}</ul>
                  </Caixa>
                )}
              </>
            )}

            {atual === "vendas" && id && (
              <LancarVendas key={id} companyId={id} vendas={vendas} vendedores={vendedores} pronto={vendasProntas} carregar={carregarVendas} hoje={hoje()} lerValor={num} />
            )}

            {atual === "empresa" && (
              <Caixa>
                {CAMPOS_EMPRESA.map(([k, r, dica]) => (
                  <div key={k}>{campo(r, <Textarea rows={3} placeholder={dica} value={emp[k] ?? ""} onChange={(e) => muda("empresa", { [k]: e.target.value })} />)}</div>
                ))}
              </Caixa>
            )}

            {atual === "numero" && (
              <>
                <Caixa nome="Meta de trás para frente">
                  <div className="grid sm:grid-cols-3 gap-3">
                    {campo("Meta mensal (R$)", <Input inputMode="decimal" value={nro.meta ?? ""} onChange={(e) => muda("numero", { meta: e.target.value })} />)}
                    {campo("Ticket médio (R$)", <Input inputMode="decimal" value={nro.ticket ?? ""} onChange={(e) => muda("numero", { ticket: e.target.value })} />)}
                    {campo("Conversão (%)", <Input inputMode="decimal" value={nro.conversao ?? ""} onChange={(e) => muda("numero", { conversao: e.target.value })} />)}
                  </div>
                  <p className="text-sm text-[#082B48] font-medium">Para bater a meta: {vendasNec || "-"} vendas e {leadsNec || "-"} leads no mês.</p>
                </Caixa>
                <Caixa nome="Mês a mês">
                  <Lista<Mes> itens={meses} travado={false} botao="Lançar mês" novo={{ mes: hoje().slice(0, 7), leads: "", vendas: "", faturamento: "" }}
                    onChange={(v) => muda("numero", { meses: v })}
                    render={(m, set) => {
                      const lancadas = doMes(m.mes), auto = lancadas.length > 0;
                      const qtd = auto ? lancadas.length : num(m.vendas), fat = auto ? soma(lancadas) : num(m.faturamento);
                      return (
                        <div className="space-y-1">
                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                            {campo("Mês", <Input type="month" value={m.mes} onChange={(e) => set({ mes: e.target.value })} />)}
                            {campo("Leads", <Input inputMode="numeric" value={m.leads} onChange={(e) => set({ leads: e.target.value })} />)}
                            {campo("Vendas", <Input inputMode="numeric" disabled={auto} value={auto ? String(qtd) : m.vendas} onChange={(e) => set({ vendas: e.target.value })} />)}
                            {campo("Faturamento (R$)", <Input inputMode="decimal" disabled={auto} value={auto ? fat.toLocaleString("pt-BR") : m.faturamento} onChange={(e) => set({ faturamento: e.target.value })} />)}
                            {campo("Meta do mês (R$)", <Input inputMode="decimal" placeholder={nro.meta ?? ""} value={m.meta ?? ""} onChange={(e) => set({ meta: e.target.value })} />)}
                          </div>
                          <p className="text-xs text-slate-500">Conversão {pct(qtd, num(m.leads))} · Ticket {qtd ? reais(fat / qtd) : "-"} · Meta {pct(fat, num(m.meta) || meta)}{auto ? " · Somado do menu Vendas" : ""}</p>
                        </div>
                      );
                    }} />
                </Caixa>
              </>
            )}

            {atual === "playbook" && (
              <>
                <Caixa nome="Script de vendas">
                  <Textarea rows={12} readOnly={!edita} value={pb.script ?? ""} placeholder="Abertura, diagnóstico, apresentação, preço e fechamento" onChange={(e) => muda("playbook", { script: e.target.value })} />
                </Caixa>
                <Caixa nome="Objeções">
                  <Lista<Objecao> itens={pb.objecoes ?? []} travado={!edita} botao="Adicionar objeção" novo={{ objecao: "", resposta: "" }}
                    onChange={(v) => muda("playbook", { objecoes: v })}
                    render={(o, set) => (
                      <div className="space-y-2">
                        <Input readOnly={!edita} placeholder="O que o cliente diz" value={o.objecao} onChange={(e) => set({ objecao: e.target.value })} />
                        <Textarea rows={3} readOnly={!edita} placeholder="Como responder" value={o.resposta} onChange={(e) => set({ resposta: e.target.value })} />
                      </div>
                    )} />
                </Caixa>
                <Caixa nome="Follow-up">
                  <Lista<Passo> itens={pb.cadencia ?? []} travado={!edita} botao="Adicionar passo" novo={{ quando: "", acao: "" }}
                    onChange={(v) => muda("playbook", { cadencia: v })}
                    render={(p, set) => (
                      <div className="grid sm:grid-cols-[140px_1fr] gap-2">
                        <Input readOnly={!edita} placeholder="Quando (dia 1)" value={p.quando} onChange={(e) => set({ quando: e.target.value })} />
                        <Textarea rows={2} readOnly={!edita} placeholder="O que fazer ou enviar" value={p.acao} onChange={(e) => set({ acao: e.target.value })} />
                      </div>
                    )} />
                </Caixa>
                {edita && (
                  <Caixa nome="Versões anteriores">
                    {versoes === null && <Button variant="outline" size="sm" onClick={verVersoes}>Ver versões</Button>}
                    {versoes?.length === 0 && <p className="text-sm text-slate-500">Ainda não há versão anterior.</p>}
                    {versoes?.map((v) => (
                      <div key={v.id} className="flex items-center justify-between gap-2 text-sm">
                        <span>{new Date(v.salvo_em).toLocaleString("pt-BR")}</span>
                        <Button variant="ghost" size="sm" onClick={() => { if (window.confirm("Trazer esta versão para a tela? Só vale depois de salvar.")) muda("playbook", { script: "", objecoes: [], cadencia: [], ...v.dados }); }}>Restaurar</Button>
                      </div>
                    ))}
                  </Caixa>
                )}
              </>
            )}

            {atual === "hotseat" && (
              <>
                {historico.length === 0 && <p className="text-sm text-slate-500">Nenhum hotseat registrado para esta empresa ainda.</p>}
                {historico.map((h) => (
                  <Caixa key={h.id} nome={`Hotseat de ${h.data.split("-").reverse().join("/")}`}>
                    {[["Problema levado", h.problema], ["Números", h.numeros], ["Orientação", h.orientacao], ["Decisões", h.decisoes]].filter(([, v]) => v).map(([r, v]) => (
                      <div key={r}><p className="text-xs text-slate-500">{r}</p><p className="text-sm whitespace-pre-wrap">{v}</p></div>
                    ))}
                    {h.passos?.length > 0 && <ul className="text-sm list-disc pl-5">{h.passos.map((p: any, i: number) => <li key={i}>{p.acao}{p.prazo ? ` (até ${p.prazo.split("-").reverse().join("/")})` : ""}</li>)}</ul>}
                  </Caixa>
                ))}
              </>
            )}

            {atual === "plano" && (
              <Caixa>
                {acoes.length === 0 && (
                  <Button variant="outline" onClick={() => muda("plano", { acoes: PLANO_BASE.map(([m, acao]) => ({ acao, modulo: MODULOS[m], responsavel: "", prazo: "", feito: false })) })}>
                    Carregar o plano da mentoria
                  </Button>
                )}
                <Lista<Acao> itens={acoes} travado={false} botao="Adicionar ação" novo={{ acao: "", modulo: MODULOS[0], responsavel: "", prazo: "", feito: false }}
                  onChange={(v) => muda("plano", { acoes: v })}
                  render={(a, set) => (
                    <div className="space-y-2">
                      <div className="flex gap-2 items-center">
                        <input type="checkbox" aria-label="Concluída" className="h-5 w-5 accent-[#082B48] shrink-0" checked={a.feito} onChange={(e) => set({ feito: e.target.checked })} />
                        <Input className={a.feito ? "line-through text-slate-400" : ""} placeholder="Ação" value={a.acao} onChange={(e) => set({ acao: e.target.value })} />
                      </div>
                      <div className="grid sm:grid-cols-3 gap-2">
                        <SearchableSelect value={a.modulo} onValueChange={(v) => set({ modulo: v })} options={MODULOS.map((m) => ({ value: m, label: m }))} />
                        <Input placeholder="Responsável" value={a.responsavel} onChange={(e) => set({ responsavel: e.target.value })} />
                        <Input type="date" value={a.prazo} onChange={(e) => set({ prazo: e.target.value })} />
                      </div>
                    </div>
                  )} />
              </Caixa>
            )}
          </>
        )}
      </main>
    </div>
  );
}
