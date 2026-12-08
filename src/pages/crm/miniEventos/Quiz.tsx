// Quiz Raio-X (/evento/diagnostico, 08/12/2026). Fabrício: "tem que ter um lugar pra eu medir onde no formulário, em qual
// pergunta ele para de responder". Cada etapa da página grava uma linha (miniev_eventos, tipo quiz_etapa) por sessão.
import { useCallback, useEffect, useState } from "react";
import { Copy, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
interface Ev { sessao: string; lead_id: string | null; em: string; dados: { etapa?: string; resposta?: string | null; utm_content?: string | null } }
interface Lead { id: string; name: string; phone: string | null; instagram: string | null }

const ETAPAS: [string, string][] = [
  ["vista", "Abriu a página"], ["inicio", "Clicou em começar"], ["contato", "Deixou o contato (lead no CRM)"],
  ["p1", "1. Faixa de faturamento"], ["p2", "2. Quantos vendem"], ["p3", "3. Sabe se bate a meta"], ["p4", "4. Vendas sem o dono"],
  ["p5", "5. Conversão de propostas"], ["instagram", "6. Instagram"], ["resultado", "Viu a nota"], ["clique_vaga", "Clicou em \"Quero minha vaga\""],
];
const ROTULOS: Record<string, Record<string, string>> = {
  p1: { ate_50: "Até R$ 50 mil", "50_150": "R$ 50 a 150 mil", "150_500": "R$ 150 a 500 mil", "500_mais": "Acima de R$ 500 mil" },
  p2: { so_eu: "Só eu", "1_3": "1 a 3", "4_10": "4 a 10", "10_mais": "Mais de 10" },
  p3: { sabe: "Sabe, acompanha toda semana", fim: "Só descobre no fim do mês", sem: "Não tem meta" },
  p4: { segue: "Seguem normais", cai: "Caem", para: "Param" },
  p5: { "5_mais": "5 ou mais", "3_4": "3 ou 4", "1_2": "1 ou 2", nao_sei: "Não sabe" },
};
const LINK = "https://unvholdings.com.br/evento/diagnostico/";

const Quiz = ({ turmaId }: { turmaId: string }) => {
  const [evs, setEvs] = useState<Ev[] | null>(null);
  const [leads, setLeads] = useState<Record<string, Lead>>({});
  const [erro, setErro] = useState<string | null>(null);
  const carregar = useCallback(async () => {
    const { data, error } = await db.from("miniev_eventos").select("sessao, lead_id, em, dados").eq("turma_id", turmaId).eq("tipo", "quiz_etapa").order("em").limit(5000);
    if (error) { setErro(error.message); return; }
    const linhas: Ev[] = data || [];
    const ids = [...new Set(linhas.map((e) => e.lead_id).filter(Boolean))] as string[];
    if (ids.length) {
      const { data: ls } = await db.from("crm_leads").select("id, name, phone, instagram").in("id", ids.slice(0, 300));
      setLeads(Object.fromEntries((ls || []).map((l: Lead) => [l.id, l])));
    }
    setErro(null); setEvs(linhas);
  }, [turmaId]);
  useEffect(() => {
    carregar();
    const t = setInterval(() => { if (!document.hidden) carregar(); }, 30000);
    return () => clearInterval(t);
  }, [carregar]);
  const copiar = (t: string) => navigator.clipboard.writeText(t).then(() => toast.success("Link copiado"), () => toast.error("Não consegui copiar"));

  if (!evs) return erro ? <p className="text-sm text-red-600">{erro}</p> : <Loader2 className="h-5 w-5 animate-spin text-slate-500" />;

  // uma sessão por pessoa: quais etapas ela fez, qual lead e qual a última
  const porSessao = new Map<string, { etapas: Set<string>; lead: string | null; ultima: string; em: string; resp: Record<string, string> }>();
  evs.forEach((e) => {
    const s = porSessao.get(e.sessao) || { etapas: new Set<string>(), lead: null, ultima: "", em: e.em, resp: {} };
    const et = e.dados?.etapa || "";
    s.etapas.add(et); if (e.lead_id) s.lead = e.lead_id; s.em = e.em;
    if (e.dados?.resposta) s.resp[et] = e.dados.resposta;
    porSessao.set(e.sessao, s);
  });
  porSessao.forEach((s) => { s.ultima = [...ETAPAS].reverse().find(([k]) => s.etapas.has(k))?.[0] || ""; });
  const sessoes = [...porSessao.values()];
  // quem fez uma etapa à frente passou pelas anteriores (a "vista" pode faltar se a pessoa voltou por outra aba)
  const passou = (k: string) => { const idx = ETAPAS.findIndex(([x]) => x === k); return sessoes.filter((s) => ETAPAS.slice(idx).some(([x]) => s.etapas.has(x))).length; };
  const topo = passou("vista") || 1;
  const pararam = sessoes.filter((s) => s.lead && s.etapas.has("contato") && !s.etapas.has("resultado")).sort((a, b) => b.em.localeCompare(a.em));
  const nomeEtapa = (k: string) => ETAPAS.find(([x]) => x === k)?.[1] || k;

  return (
    <div className="space-y-4">
      {erro && <p className="text-sm text-red-600">Não consegui atualizar agora: {erro}</p>}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-white p-4 text-[#082B48]">
        <p className="mr-auto text-lg font-extrabold">Quiz Raio-X: {passou("contato")} leads, {passou("resultado")} chegaram na nota</p>
        <button onClick={() => copiar(LINK)} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-bold hover:bg-slate-100"><Copy className="h-4 w-4" />Link do quiz</button>
      </div>

      <div className="rounded-xl border bg-white p-4">
        <h3 className="font-extrabold text-[#082B48]">Onde as pessoas param</h3>
        <p className="text-sm text-slate-500">Quantas pessoas chegaram em cada etapa. A perda é quantas saíram entre a etapa anterior e esta.</p>
        <div className="mt-3 space-y-2">
          {ETAPAS.map(([k, r], n) => {
            const q = passou(k), antes = n ? passou(ETAPAS[n - 1][0]) : q, perda = antes - q;
            return (
              <div key={k} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-sm">
                <div>
                  <div className="flex justify-between gap-2 text-slate-700"><span className="truncate">{r}</span><b className="tabular-nums">{q} <span className="font-normal text-slate-500">({Math.round((q / topo) * 100)}%)</span></b></div>
                  <div className="mt-1 h-2 rounded bg-slate-100"><div className="h-2 rounded bg-[#E91D2D]" style={{ width: `${Math.round((q / topo) * 100)}%` }} /></div>
                </div>
                <span className={`w-20 text-right tabular-nums ${perda > 0 ? "font-bold text-red-600" : "text-slate-400"}`}>{n > 0 && perda > 0 ? `-${perda}` : ""}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border bg-white p-4">
          <h3 className="font-extrabold text-[#082B48]">Pararam no meio ({pararam.length})</h3>
          <p className="text-sm text-slate-500">Deixaram o contato e não chegaram na nota. Já estão no CRM.</p>
          {pararam.length === 0 && <p className="mt-2 text-sm text-slate-500">Ninguém.</p>}
          {pararam.map((s) => { const l = s.lead ? leads[s.lead] : null; return (
            <div key={s.lead + s.em} className="mt-2 flex items-center justify-between gap-2 text-sm text-slate-700">
              <span className="truncate">{l?.name || "Lead"} · {l?.phone || ""}</span>
              <span className="shrink-0 text-xs font-bold text-slate-500">parou depois de: {nomeEtapa(s.ultima)}</span>
            </div>
          ); })}
        </div>
        <div className="rounded-xl border bg-white p-4">
          <h3 className="font-extrabold text-[#082B48]">Respostas</h3>
          {Object.entries(ROTULOS).map(([k, rot]) => {
            const conta = new Map<string, number>();
            sessoes.forEach((s) => { const v = s.resp[k]; if (v) conta.set(v, (conta.get(v) || 0) + 1); });
            return (
              <div key={k} className="mt-3">
                <p className="text-xs font-bold uppercase text-slate-500">{nomeEtapa(k)}</p>
                {conta.size === 0 && <p className="text-sm text-slate-400">Sem respostas.</p>}
                {[...conta.entries()].sort((a, b) => b[1] - a[1]).map(([v, q]) => <div key={v} className="flex justify-between text-sm text-slate-700"><span>{rot[v] || v}</span><b className="tabular-nums">{q}</b></div>)}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
export default Quiz;
