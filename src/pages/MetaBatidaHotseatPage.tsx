import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SearchableSelect } from "@/components/ui/searchable-select";

// Registro do hotseat em grupo (só equipe). A IA separa por empresa; a equipe revisa e publica um a um.
const db = supabase as any;
type Hotseat = { id: string; data: string; titulo: string; status: string; erro: string | null };
type Bloco = { id: string; company_id: string | null; rotulo: string; problema: string; numeros: string; orientacao: string; decisoes: string; passos: { acao: string; prazo: string }[]; confianca: string; publicado_em: string | null };

const FONTE = ".mb, .mb p, .mb span, .mb button, .mb input, .mb textarea, .mb label { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; } .mb h1, .mb h2 { font-family: 'Bebas Neue', sans-serif; } .mb, [data-radix-popper-content-wrapper] { --background: 0 0% 100%; --foreground: 214 65% 15%; --card: 0 0% 100%; --card-foreground: 214 65% 15%; --popover: 0 0% 100%; --popover-foreground: 214 65% 15%; --secondary: 214 20% 96%; --secondary-foreground: 214 65% 15%; --muted: 214 15% 94%; --muted-foreground: 214 30% 45%; --accent: 214 20% 94%; --accent-foreground: 214 65% 15%; --border: 214 20% 88%; --input: 214 20% 88%; color: hsl(214 65% 15%); color-scheme: light; }";
const dataBR = (d: string) => d.split("-").reverse().join("/");
const CAMPOS = [["problema", "Problema levado"], ["numeros", "Números citados"], ["orientacao", "Orientação dada"], ["decisoes", "Decisões"]] as const;

export default function MetaBatidaHotseatPage() {
  const navigate = useNavigate();
  const [equipe, setEquipe] = useState<boolean | null>(null);
  const [lista, setLista] = useState<Hotseat[]>([]);
  const [empresas, setEmpresas] = useState<{ value: string; label: string }[]>([]);
  const [aberto, setAberto] = useState<string | null>(null);
  const [blocos, setBlocos] = useState<Bloco[]>([]);
  const [pistas, setPistas] = useState<Record<string, string>>({});
  const [novo, setNovo] = useState({ data: new Date().toLocaleDateString("sv-SE"), titulo: "Hotseat", participantes: "", transcricao: "" });
  const [ocupado, setOcupado] = useState(false);
  const atual = lista.find((h) => h.id === aberto) ?? null;

  const carregaLista = useCallback(async () => {
    const { data, error } = await db.from("mb_hotseats").select("id, data, titulo, status, erro").order("data", { ascending: false }).limit(100);
    if (error) { toast.error("Erro ao listar os hotseats"); return; }
    setLista(data ?? []);
  }, []);

  const carregaBlocos = useCallback(async (id: string) => {
    const { data, error } = await db.from("mb_hotseat_blocos").select("*").eq("hotseat_id", id).order("ordem");
    if (error) { toast.error("Erro ao abrir os blocos"); return; }
    setBlocos(data ?? []);
    const ids = (data ?? []).map((b: Bloco) => b.id);
    const { data: p } = ids.length ? await db.from("mb_hotseat_pistas").select("bloco_id, pista").in("bloco_id", ids) : { data: [] };
    setPistas(Object.fromEntries((p ?? []).map((x: any) => [x.bloco_id, x.pista])));
  }, []);

  useEffect(() => {
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { navigate("/onboarding-tasks/login"); return; }
      const { data } = await db.rpc("mb_equipe");
      setEquipe(!!data);
      if (!data) return;
      const { data: ctx } = await db.rpc("mb_contexto");
      setEmpresas((ctx ?? []).map((e: any) => ({ value: e.company_id, label: e.nome })));
      carregaLista();
    })();
  }, [navigate, carregaLista]);

  useEffect(() => { setBlocos([]); if (aberto) carregaBlocos(aberto); }, [aberto, carregaBlocos]);

  // Enquanto a IA trabalha, confere de 6 em 6 segundos.
  useEffect(() => {
    if (!aberto || atual?.status !== "analisando") return;
    const t = setInterval(async () => {
      const { data } = await db.from("mb_hotseats").select("status, erro").eq("id", aberto).maybeSingle();
      if (data && data.status !== "analisando") { await carregaLista(); await carregaBlocos(aberto); }
    }, 6000);
    return () => clearInterval(t);
  }, [aberto, atual?.status, carregaLista, carregaBlocos]);

  const analisar = async (id: string) => {
    const { error } = await supabase.functions.invoke("mb-hotseat", { body: { hotseat_id: id } });
    if (error) toast.error("Não foi possível iniciar a análise");
    await carregaLista();
  };

  const criar = async () => {
    if (!novo.titulo.trim() || novo.transcricao.trim().length < 100) { toast.error("Informe o título e cole a transcrição"); return; }
    setOcupado(true);
    const { data, error } = await db.from("mb_hotseats").insert(novo).select("id").single();
    if (error) { toast.error("Não salvou o hotseat"); setOcupado(false); return; }
    setNovo({ ...novo, participantes: "", transcricao: "" });
    await analisar(data.id);
    setAberto(data.id); setOcupado(false);
  };

  const mexe = (id: string, patch: Partial<Bloco>) => setBlocos((bs) => bs.map((b) => (b.id === id ? { ...b, ...patch } : b)));

  const gravar = async (b: Bloco) => {
    const { company_id, problema, numeros, orientacao, decisoes, passos } = b;
    const { data, error } = await db.from("mb_hotseat_blocos").update({ company_id, problema, numeros, orientacao, decisoes, passos }).eq("id", b.id).select("id");
    if (error || !data?.length) { toast.error("Não salvou o bloco"); return false; }
    return true;
  };

  const publicar = async (b: Bloco) => {
    const nome = empresas.find((e) => e.value === b.company_id)?.label;
    if (!nome) { toast.error("Escolha a empresa antes de publicar"); return; }
    if (!window.confirm(`Publicar no histórico de ${nome}? Confira se não há informação de outra empresa no texto.`)) return;
    if (!(await gravar(b))) return;
    const { error } = await db.rpc("mb_publicar_bloco", { p_id: b.id });
    if (error) { toast.error("Não publicou"); return; }
    toast.success(`Publicado para ${nome}`);
    carregaBlocos(aberto!);
  };

  const descartar = async (b: Bloco) => {
    if (!window.confirm(b.publicado_em ? "Tirar este bloco do histórico do cliente? As ações já enviadas ao plano continuam lá." : "Descartar este bloco?")) return;
    const { error } = await db.from("mb_hotseat_blocos").delete().eq("id", b.id);
    if (error) { toast.error("Não removeu"); return; }
    carregaBlocos(aberto!);
  };

  if (equipe === null) return <div className="p-8 text-sm">Carregando...</div>;
  if (!equipe) return <div className="p-8 text-sm">Área restrita à equipe UNV.</div>;

  return (
    <div className="mb min-h-screen bg-slate-50 p-4 md:p-8">
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bebas+Neue&display=swap" />
      <style>{FONTE}</style>
      <div className="max-w-4xl mx-auto space-y-4">
        <Button variant="ghost" size="sm" onClick={() => (aberto ? setAberto(null) : navigate("/meta-batida"))}><ArrowLeft className="h-4 w-4 mr-1" />{aberto ? "Todos os hotseats" : "Voltar ao cérebro"}</Button>
        <h1 className="text-4xl uppercase text-[#082B48]">{atual ? `${atual.titulo} · ${dataBR(atual.data)}` : "Registro de hotseat"}</h1>

        {!aberto && (
          <>
            <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="grid sm:grid-cols-[180px_1fr] gap-2">
                <Input type="date" value={novo.data} onChange={(e) => setNovo({ ...novo, data: e.target.value })} />
                <Input placeholder="Título" value={novo.titulo} onChange={(e) => setNovo({ ...novo, titulo: e.target.value })} />
              </div>
              <Textarea rows={3} placeholder="Quem levou caso (um por linha): Nome | Empresa" value={novo.participantes} onChange={(e) => setNovo({ ...novo, participantes: e.target.value })} />
              <Textarea rows={10} placeholder="Cole a transcrição do encontro" value={novo.transcricao} onChange={(e) => setNovo({ ...novo, transcricao: e.target.value })} />
              <label className="block text-sm text-slate-600">Ou envie o arquivo de texto (.txt ou .vtt):
                <input type="file" accept=".txt,.vtt,.srt,text/plain" className="block mt-1" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setNovo({ ...novo, transcricao: await f.text() }); }} />
              </label>
              <Button onClick={criar} disabled={ocupado} className="bg-[#F40505] hover:bg-[#c90404] text-white">{ocupado ? "Enviando..." : "Salvar e separar por empresa"}</Button>
            </section>
            <section className="space-y-2">
              {lista.map((h) => (
                <button key={h.id} onClick={() => setAberto(h.id)} className="w-full text-left bg-white border border-slate-200 rounded-xl p-3 flex justify-between gap-2 text-sm">
                  <span>{dataBR(h.data)} · {h.titulo}</span><span className="text-slate-500">{h.status}</span>
                </button>
              ))}
            </section>
          </>
        )}

        {atual && (
          <>
            {atual.status === "analisando" && <p className="text-sm">A IA está separando os casos. Pode levar alguns minutos.</p>}
            {atual.status === "erro" && <p className="text-sm text-red-600">{atual.erro}</p>}
            {atual.status !== "analisando" && <Button variant="outline" size="sm" onClick={() => { if (window.confirm("Analisar de novo? Blocos não publicados são refeitos. Confira se a nova análise não repete um já publicado.")) analisar(atual.id); }}>Analisar de novo</Button>}
            {atual.status !== "analisando" && blocos.map((b) => (
              <section key={b.id} className={`bg-white border rounded-xl p-4 space-y-3 ${b.company_id ? "border-slate-200" : "border-red-400"}`}>
                <div className="flex flex-wrap gap-2 justify-between text-sm">
                  <span className="font-semibold">{b.rotulo || "Sem nome"} · certeza {b.confianca}</span>
                  <span>{b.publicado_em ? "Publicado" : b.company_id ? "Aguardando revisão" : "Não identificado"}</span>
                </div>
                {pistas[b.id] && <p className="text-xs text-slate-500">Por que a IA atribuiu: {pistas[b.id]}</p>}
                <SearchableSelect value={b.company_id ?? ""} onValueChange={(v) => mexe(b.id, { company_id: v || null })} options={empresas} placeholder="Escolha a empresa" disabled={!!b.publicado_em} />
                {CAMPOS.map(([k, r]) => (
                  <label key={k} className="block space-y-1"><span className="text-xs text-slate-600">{r}</span>
                    <Textarea rows={2} readOnly={!!b.publicado_em} value={b[k]} onChange={(e) => mexe(b.id, { [k]: e.target.value })} />
                  </label>
                ))}
                <div className="space-y-2">
                  <span className="text-xs text-slate-600">Próximos passos (vão para o Plano do cliente)</span>
                  {b.passos.map((p, i) => (
                    <div key={i} className="grid sm:grid-cols-[1fr_170px] gap-2">
                      <Input readOnly={!!b.publicado_em} value={p.acao} onChange={(e) => mexe(b.id, { passos: b.passos.map((x, j) => (j === i ? { ...x, acao: e.target.value } : x)) })} />
                      <Input type="date" readOnly={!!b.publicado_em} value={p.prazo} onChange={(e) => mexe(b.id, { passos: b.passos.map((x, j) => (j === i ? { ...x, prazo: e.target.value } : x)) })} />
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  {!b.publicado_em && <Button onClick={() => publicar(b)} className="bg-[#082B48] text-white">Publicar para o cliente</Button>}
                  {!b.publicado_em && <Button variant="outline" onClick={async () => (await gravar(b)) && toast.success("Salvo")}>Salvar rascunho</Button>}
                  <Button variant="ghost" onClick={() => descartar(b)}>{b.publicado_em ? "Retirar" : "Descartar"}</Button>
                </div>
              </section>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
