// Briefing diário do funil: o que deu certo, o que deu errado e o que fazer, do teste de promessa até o pós-evento.
// Escrito uma vez por dia na tabela miniev_briefing (um registro por turma e dia). Só leitura aqui.
import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Lightbulb, Loader2, Target, XCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
interface Dia {
  id: string; data: string; fase: string | null; resumo: string | null; numeros: Record<string, string | number>;
  deu_certo: string[]; deu_errado: string[]; decisoes: string[]; licoes_funil: string[]; atualizado_em: string;
}
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const rotulo = (ymd: string) => { const [a, m, d] = ymd.split("-").map(Number); const dt = new Date(a, m - 1, d); return `${SEMANA[dt.getDay()]}, ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`; };

const Lista = ({ itens, cor, Icone }: { itens: string[]; cor: string; Icone: typeof CheckCircle2 }) => (
  itens.length === 0 ? <p className="text-sm text-slate-400">Nada registrado.</p> : (
    <ul className="space-y-1.5">{itens.map((t, i) => <li key={i} className="flex gap-2 text-sm text-slate-700"><Icone className={`mt-0.5 h-4 w-4 shrink-0 ${cor}`} /><span>{t}</span></li>)}</ul>
  )
);

const Briefing = ({ turmaId }: { turmaId: string }) => {
  const [dias, setDias] = useState<Dia[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const carregar = useCallback(async () => {
    const { data, error } = await db.from("miniev_briefing").select("*").eq("turma_id", turmaId).order("data", { ascending: false });
    if (error) { setErro(error.message); return; }
    setErro(null); setDias(data || []);
  }, [turmaId]);
  useEffect(() => { carregar(); }, [carregar]);
  const licoes = useMemo(() => {
    const vistas = new Set<string>(); const out: string[] = [];
    [...(dias || [])].reverse().forEach((d) => d.licoes_funil.forEach((l) => { if (!vistas.has(l)) { vistas.add(l); out.push(l); } }));
    return out;
  }, [dias]);

  if (!dias) return erro ? <p className="text-sm text-red-600">{erro}</p> : <Loader2 className="h-5 w-5 animate-spin text-slate-500" />;
  if (dias.length === 0) return <div className="rounded-xl border bg-white p-6 text-sm text-slate-500">O primeiro briefing ainda não foi escrito.</div>;
  const ultimo = dias[0];
  const certos = dias.reduce((s, d) => s + d.deu_certo.length, 0), errados = dias.reduce((s, d) => s + d.deu_errado.length, 0);

  return (
    <div className="space-y-4">
      {erro && <p className="text-sm text-red-600">Não consegui atualizar agora: {erro}</p>}
      <div className="flex flex-wrap items-center gap-4 rounded-xl border bg-[#082B48] p-4 text-white">
        <div className="mr-auto">
          <p className="text-xs font-bold uppercase tracking-widest text-white/60">Briefing do funil</p>
          <p className="text-lg font-extrabold">{dias.length} dias registrados · último: {rotulo(ultimo.data)}</p>
          <p className="text-xs text-white/60">Atualizado uma vez por dia, no fim da tarde.</p>
        </div>
        <div className="text-center"><p className="text-2xl font-extrabold text-emerald-300 tabular-nums">{certos}</p><p className="text-[11px] uppercase tracking-wide text-white/70">deram certo</p></div>
        <div className="text-center"><p className="text-2xl font-extrabold text-red-300 tabular-nums">{errados}</p><p className="text-[11px] uppercase tracking-wide text-white/70">deram errado</p></div>
      </div>

      {licoes.length > 0 && (
        <div className="rounded-xl border-l-4 border-[#E91D2D] bg-white p-4">
          <h3 className="flex items-center gap-2 font-extrabold text-[#082B48]"><Lightbulb className="h-4 w-4 text-[#E91D2D]" />Lições do funil (valem pra próxima turma)</h3>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-slate-700">{licoes.map((l) => <li key={l}>{l}</li>)}</ol>
        </div>
      )}

      {dias.map((d, i) => {
        const aberta = aberto === d.id || (aberto === null && i === 0);
        return (
          <div key={d.id} className="rounded-xl border bg-white">
            <button onClick={() => setAberto(aberta ? "" : d.id)} className="flex w-full flex-wrap items-center gap-3 p-4 text-left">
              <span className="text-lg font-extrabold capitalize text-[#082B48]">{rotulo(d.data)}</span>
              {d.fase && <span className="rounded bg-[#E91D2D] px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">{d.fase}</span>}
              <span className="ml-auto text-xs text-slate-500">{d.deu_certo.length} certo · {d.deu_errado.length} errado</span>
            </button>
            {aberta && (
              <div className="space-y-4 border-t px-4 pb-4 pt-3">
                {d.resumo && <p className="text-sm text-slate-700">{d.resumo}</p>}
                {Object.keys(d.numeros || {}).length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(d.numeros).map(([k, v]) => <span key={k} className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs text-slate-600"><b className="text-[#082B48]">{v}</b> {k}</span>)}
                  </div>
                )}
                <div className="grid gap-4 md:grid-cols-2">
                  <div><h4 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-emerald-700">Deu certo</h4><Lista itens={d.deu_certo} cor="text-emerald-600" Icone={CheckCircle2} /></div>
                  <div><h4 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-red-700">Deu errado</h4><Lista itens={d.deu_errado} cor="text-red-600" Icone={XCircle} /></div>
                </div>
                {d.decisoes.length > 0 && (
                  <div className="rounded-lg bg-slate-50 p-3"><h4 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-[#082B48]">O que foi feito ou decidido</h4><Lista itens={d.decisoes} cor="text-[#082B48]" Icone={Target} /></div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

export default Briefing;
