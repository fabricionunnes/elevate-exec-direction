import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Layers, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

// Clientes com mais de um serviço (24/12/2026). Os números vêm da função clientes_multi_servico,
// a mesma régua que alimenta o realizado das linhas de venda cruzada no Planejamento.

interface ClienteServicos {
  id: string;
  empresa: string;
  servicos: string[];
  n: number;
  projeto_id: string | null;
}

interface Dados {
  base: number;
  multi: number;
  pct: number | null;
  clientes: ClienteServicos[];
  por_servico: { servico: string; clientes: number; com_outro: number }[];
}

const pctBR = (v: number | null) =>
  v == null ? "-" : `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export function MultiServicoCard() {
  const navigate = useNavigate();
  const [dados, setDados] = useState<Dados | null>(null);
  const [aberto, setAberto] = useState(false);
  const [lista, setLista] = useState<"multi" | "um">("multi");
  const [servico, setServico] = useState<string | null>(null);
  const [busca, setBusca] = useState("");

  useEffect(() => {
    let vivo = true;
    (async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).rpc("clientes_multi_servico");
      if (!vivo) return;
      if (error) {
        console.error("Clientes com mais de um serviço:", error);
        return;
      }
      setDados(data as Dados);
    })();
    return () => { vivo = false; };
  }, []);

  const faixas = useMemo(() => {
    const c = dados?.clientes ?? [];
    return [
      { chave: "3", rotulo: "3 ou mais", qtd: c.filter((x) => x.n >= 3).length, cor: "bg-blue-700" },
      { chave: "2", rotulo: "2 serviços", qtd: c.filter((x) => x.n === 2).length, cor: "bg-blue-400" },
      { chave: "1", rotulo: "1 serviço", qtd: c.filter((x) => x.n === 1).length, cor: "bg-muted-foreground/25" },
    ];
  }, [dados]);

  const linhas = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return (dados?.clientes ?? [])
      .filter((c) => (lista === "multi" ? c.n > 1 : c.n === 1))
      .filter((c) => !servico || c.servicos.includes(servico))
      .filter((c) => !termo || c.empresa.toLowerCase().includes(termo));
  }, [dados, lista, servico, busca]);

  if (!dados || dados.base === 0) return null;

  const abrir = (qual: "multi" | "um", filtro: string | null = null) => {
    setLista(qual);
    setServico(filtro);
    setBusca("");
    setAberto(true);
  };

  const umSo = dados.base - dados.multi;

  return (
    <>
      <Card
        className="cursor-pointer transition-all hover:shadow-md hover:-translate-y-0.5"
        onClick={() => abrir("multi")}
      >
        <CardContent className="p-3 sm:p-3.5 lg:px-4 lg:py-2.5">
          <div className="flex flex-col lg:flex-row lg:items-center gap-3 lg:gap-6">
            <div className="flex items-center gap-3 shrink-0">
              <div className="h-9 w-9 rounded-lg bg-blue-500/10 flex items-center justify-center shrink-0">
                <Layers className="h-4 w-4 text-blue-600" />
              </div>
              <div>
                <p className="text-[10px] sm:text-[11px] font-medium text-muted-foreground">Clientes com mais de um serviço</p>
                <p className="leading-tight">
                  <span className="text-xl sm:text-2xl font-bold tracking-tight">{pctBR(dados.pct)}</span>
                  <span className="ml-2 text-[11px] sm:text-xs text-muted-foreground">
                    {dados.multi} de {plural(dados.base, "cliente ativo", "clientes ativos")}
                  </span>
                </p>
              </div>
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full">
                {faixas.filter((f) => f.qtd > 0).map((f) => (
                  <div key={f.chave} className={cn("h-full rounded-sm", f.cor)} style={{ flexGrow: f.qtd, flexBasis: 0 }} title={`${f.rotulo}: ${f.qtd}`} />
                ))}
              </div>
              <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[10px] sm:text-[11px] text-muted-foreground">
                {faixas.map((f) => (
                  <span key={f.chave} className="flex items-center gap-1.5">
                    <span className={cn("h-2 w-2 rounded-sm", f.cor)} />
                    {f.rotulo} <span className="font-semibold text-foreground">{f.qtd}</span>
                  </span>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 lg:max-w-[46%] lg:justify-end">
              {dados.por_servico.slice(0, 6).map((s) => (
                <button
                  key={s.servico}
                  type="button"
                  onClick={(e) => { e.stopPropagation(); abrir("um", s.servico); }}
                  title={`${plural(s.clientes, "cliente", "clientes")} em ${s.servico}, ${s.com_outro} com outro serviço junto. Clique para ver quem só tem este.`}
                  className="flex items-baseline gap-1.5 rounded-full border bg-card px-2.5 py-1 text-[10px] sm:text-[11px] transition-all hover:-translate-y-0.5 hover:shadow-sm"
                >
                  <span className="font-bold text-foreground">{s.clientes}</span>
                  <span className="text-muted-foreground whitespace-nowrap">{s.servico}</span>
                </button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>Clientes com mais de um serviço</DialogTitle>
            <DialogDescription>
              {dados.multi} de {plural(dados.base, "cliente ativo", "clientes ativos")} ({pctBR(dados.pct)}) têm dois serviços ou mais.
              Conta só projeto ativo. CRM e IA entra quando o CRM é pago; cortesia não conta. Ingresso de evento não conta.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setLista("multi")}
                className={cn("rounded-md px-3 py-1.5 font-medium", lista === "multi" ? "bg-primary text-primary-foreground" : "text-muted-foreground")}
              >
                Mais de um serviço ({dados.multi})
              </button>
              <button
                type="button"
                onClick={() => setLista("um")}
                className={cn("rounded-md px-3 py-1.5 font-medium", lista === "um" ? "bg-primary text-primary-foreground" : "text-muted-foreground")}
              >
                Com um serviço só ({umSo})
              </button>
            </div>
            <div className="relative flex-1 min-w-[160px]">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cliente" className="h-8 pl-8 text-xs" />
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setServico(null)}
              className={cn("rounded-full border px-2.5 py-1 text-[11px]", !servico ? "border-primary bg-primary/10 font-semibold text-foreground" : "text-muted-foreground")}
            >
              Todos os serviços
            </button>
            {dados.por_servico.map((s) => (
              <button
                key={s.servico}
                type="button"
                onClick={() => setServico(servico === s.servico ? null : s.servico)}
                className={cn("rounded-full border px-2.5 py-1 text-[11px]", servico === s.servico ? "border-primary bg-primary/10 font-semibold text-foreground" : "text-muted-foreground")}
              >
                {s.servico} · {s.clientes}
              </button>
            ))}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto rounded-lg border divide-y">
            {linhas.length === 0 ? (
              <p className="p-6 text-center text-xs text-muted-foreground">Nenhum cliente neste recorte.</p>
            ) : (
              linhas.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => navigate(c.projeto_id ? `/onboarding-tasks/${c.projeto_id}` : `/onboarding-tasks/companies/${c.id}`)}
                  className="flex w-full flex-col gap-1.5 px-3 py-2.5 text-left transition-colors hover:bg-muted/50 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                >
                  <span className="text-xs sm:text-sm font-medium">{c.empresa}</span>
                  <span className="flex flex-wrap gap-1 sm:justify-end">
                    {c.servicos.map((s) => (
                      <span key={s} className="rounded-full border bg-muted/40 px-2 py-0.5 text-[10px] sm:text-[11px] text-muted-foreground whitespace-nowrap">{s}</span>
                    ))}
                  </span>
                </button>
              ))
            )}
          </div>
          <p className="text-[10px] sm:text-[11px] text-muted-foreground">
            {lista === "um"
              ? "Quem está nesta lista é a oportunidade de venda de um segundo serviço. Clique no cliente para abrir o projeto."
              : "Clique no cliente para abrir o projeto."}
          </p>
        </DialogContent>
      </Dialog>
    </>
  );
}
