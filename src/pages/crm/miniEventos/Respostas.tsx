// Respostas do formulário de preparo (/evento/preparo): o que cada participante quer resolver, pra montar o conteúdo do dia.
import { useCallback, useEffect, useState } from "react";
import { Copy, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
type Valor = string | string[] | undefined;
interface Linha { id: string; inscricao_id: string | null; nome: string; telefone: string | null; respostas: Record<string, Valor>; atualizado_em: string }
interface Inscrito { id: string; nome: string; telefone: string }

const PERGUNTAS: [string, string][] = [
  ["resolver", "Quer resolver no dia"], ["travas", "Onde mais trava"], ["pergunta", "Pergunta pro Fabrício"], ["tentou", "Já tentou e não funcionou"],
  ["faturamento", "Faturamento por mês"], ["meta", "Quer faturar em 2027"], ["ticket", "Ticket médio"], ["leads", "Contatos novos por mês"], ["vendas", "Vendas por mês"],
  ["time", "Quem vende"], ["canais", "De onde vêm os clientes"], ["controle", "Onde controla os clientes"], ["ia", "Usa IA"],
];
const txt = (v: Valor) => (Array.isArray(v) ? v.join(", ") : v || "");
const LINK = "https://unvholdings.com.br/evento/preparo/";

const Respostas = ({ turmaId, inscritos }: { turmaId: string; inscritos: Inscrito[] }) => {
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const carregar = useCallback(async () => {
    const { data, error } = await db.from("miniev_preparo").select("id, inscricao_id, nome, telefone, respostas, atualizado_em").eq("turma_id", turmaId).order("criado_em");
    if (error) { setErro(error.message); return; }
    setErro(null); setLinhas(data || []);
  }, [turmaId]);
  useEffect(() => {
    carregar();
    const t = setInterval(() => { if (!document.hidden) carregar(); }, 30000);
    return () => clearInterval(t);
  }, [carregar]);
  const copiar = (t: string, aviso: string) => navigator.clipboard.writeText(t).then(() => toast.success(aviso), () => toast.error("Não consegui copiar"));

  if (!linhas) return erro ? <p className="text-sm text-red-600">{erro}</p> : <Loader2 className="h-5 w-5 animate-spin text-slate-500" />;
  const tem = new Set(linhas.map((l) => l.inscricao_id).filter(Boolean));
  const faltam = inscritos.filter((i) => !tem.has(i.id));
  const conta = new Map<string, number>();
  linhas.forEach((l) => [l.respostas.travas || []].flat().forEach((t) => conta.set(t, (conta.get(t) || 0) + 1)));
  const tudo = linhas.map((l) => [`${l.nome} · ${txt(l.respostas.empresa)}`, ...PERGUNTAS.filter(([k]) => txt(l.respostas[k])).map(([k, r]) => `${r}: ${txt(l.respostas[k])}`)].join("\n")).join("\n\n");

  return (
    <div className="space-y-4">
      {erro && <p className="text-sm text-red-600">Não consegui atualizar agora: {erro}</p>}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-white p-4 text-[#082B48]">
        <p className="mr-auto text-lg font-extrabold">{inscritos.length - faltam.length} de {inscritos.length} pagantes responderam</p>
        <button onClick={() => copiar(LINK, "Link copiado")} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-bold hover:bg-slate-100"><Copy className="h-4 w-4" />Link do formulário</button>
        <button disabled={!linhas.length} onClick={() => copiar(tudo, "Respostas copiadas")} className="inline-flex items-center gap-1.5 rounded-lg bg-[#082B48] px-3 py-2 text-sm font-bold text-white disabled:opacity-40"><Copy className="h-4 w-4" />Copiar todas as respostas</button>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border bg-white p-4">
          <h3 className="font-extrabold text-[#082B48]">Onde mais trava</h3>
          {conta.size === 0 && <p className="mt-2 text-sm text-slate-500">Ninguém respondeu ainda.</p>}
          {[...conta.entries()].sort((a, b) => b[1] - a[1]).map(([t, q]) => <div key={t} className="mt-2 flex justify-between text-sm text-slate-700"><span>{t}</span><b className="tabular-nums">{q}</b></div>)}
        </div>
        <div className="rounded-xl border bg-white p-4">
          <h3 className="font-extrabold text-[#082B48]">Faltam responder</h3>
          {faltam.length === 0 && <p className="mt-2 text-sm text-slate-500">Ninguém.</p>}
          {faltam.map((i) => (
            <div key={i.id} className="mt-2 flex items-center justify-between gap-2 text-sm text-slate-700"><span>{i.nome} · {i.telefone}</span>
              <button onClick={() => copiar(`${LINK}?i=${i.id}`, "Link individual copiado")} className="shrink-0 font-bold text-[#082B48] underline">Copiar link</button></div>
          ))}
        </div>
      </div>
      {linhas.map((l) => (
        <div key={l.id} className="rounded-xl border bg-white p-4">
          <h3 className="text-lg font-extrabold text-[#082B48]">{l.nome}</h3>
          <p className="text-sm text-slate-500">{txt(l.respostas.empresa)}{!l.inscricao_id && " · não achei a compra com esse telefone"}</p>
          <dl className="mt-3 grid gap-3 md:grid-cols-2">
            {PERGUNTAS.filter(([k]) => txt(l.respostas[k])).map(([k, r]) => <div key={k}><dt className="text-xs font-bold text-slate-500">{r}</dt><dd className="whitespace-pre-wrap break-words text-sm text-slate-800">{txt(l.respostas[k])}</dd></div>)}
          </dl>
        </div>
      ))}
    </div>
  );
};
export default Respostas;
