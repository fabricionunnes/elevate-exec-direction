import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Cake, Loader2, Plus, Trash2 } from "lucide-react";

interface Socio {
  id: string;
  nome: string;
  data_nascimento: string | null;
}

interface CompanySociosPanelProps {
  companyId: string;
  canEdit: boolean;
}

/** Próximo aniversário (29/02 cai em 28/02 nos anos que não são bissextos). */
function proximoAniversario(dataNasc: string, hoje = new Date()): Date {
  const [, m, d] = dataNasc.split("-").map(Number);
  const base = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  const noAno = (ano: number) => {
    const ultimoDia = new Date(ano, m, 0).getDate();
    return new Date(ano, m - 1, Math.min(d, ultimoDia));
  };
  const esteAno = noAno(base.getFullYear());
  return esteAno >= base ? esteAno : noAno(base.getFullYear() + 1);
}

function descreveAniversario(dataNasc: string | null): string | null {
  if (!dataNasc) return null;
  const hoje = new Date();
  const base = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  const prox = proximoAniversario(dataNasc, hoje);
  const dias = Math.round((prox.getTime() - base.getTime()) / 86400000);
  const ano = Number(dataNasc.slice(0, 4));
  const idade = ano > 1900 ? prox.getFullYear() - ano : null;
  const idadeTxt = idade ? ` (${idade} anos)` : "";
  if (dias === 0) return `Aniversário hoje${idadeTxt}`;
  if (dias === 1) return `Aniversário amanhã${idadeTxt}`;
  return `Aniversário em ${dias} dias${idadeTxt}`;
}

export const CompanySociosPanel = ({ companyId, canEdit }: CompanySociosPanelProps) => {
  const [socios, setSocios] = useState<Socio[]>([]);
  const [loading, setLoading] = useState(true);
  const [novoNome, setNovoNome] = useState("");
  const [novaData, setNovaData] = useState("");
  const [salvando, setSalvando] = useState(false);

  const carregar = async () => {
    setLoading(true);
    const { data, error } = await (supabase as any)
      .from("empresa_socios")
      .select("id, nome, data_nascimento")
      .eq("company_id", companyId)
      .order("criado_em", { ascending: true });
    if (error) {
      console.error("Erro ao carregar sócios:", error);
      toast.error("Erro ao carregar sócios");
    } else {
      setSocios(data || []);
    }
    setLoading(false);
  };

  useEffect(() => {
    carregar();
  }, [companyId]);

  const adicionar = async () => {
    const nome = novoNome.trim();
    if (!nome) {
      toast.error("Informe o nome do sócio");
      return;
    }
    setSalvando(true);
    const { error } = await (supabase as any)
      .from("empresa_socios")
      .insert({ company_id: companyId, nome, data_nascimento: novaData || null });
    setSalvando(false);
    if (error) {
      console.error("Erro ao adicionar sócio:", error);
      toast.error("Erro ao adicionar sócio");
      return;
    }
    setNovoNome("");
    setNovaData("");
    toast.success("Sócio adicionado");
    carregar();
  };

  const atualizar = async (id: string, campos: Partial<Socio>) => {
    setSocios(prev => prev.map(s => (s.id === id ? { ...s, ...campos } : s)));
    const { error } = await (supabase as any).from("empresa_socios").update(campos).eq("id", id);
    if (error) {
      console.error("Erro ao salvar sócio:", error);
      toast.error("Erro ao salvar sócio");
      carregar();
    }
  };

  const remover = async (socio: Socio) => {
    if (!window.confirm(`Remover ${socio.nome} dos sócios?`)) return;
    const { error } = await (supabase as any).from("empresa_socios").delete().eq("id", socio.id);
    if (error) {
      console.error("Erro ao remover sócio:", error);
      toast.error("Erro ao remover sócio");
      return;
    }
    setSocios(prev => prev.filter(s => s.id !== socio.id));
  };

  const hojeIso = new Date().toISOString().slice(0, 10);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Cake className="h-5 w-5 text-primary" />
          Sócios
        </CardTitle>
        <CardDescription>
          Nome e data de nascimento de cada sócio. Você recebe um aviso 1 semana antes e no dia do aniversário.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {loading ? (
          <div className="flex justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            {socios.length === 0 && (
              <p className="text-sm text-muted-foreground">Nenhum sócio cadastrado ainda.</p>
            )}
            {socios.map(socio => {
              const aviso = descreveAniversario(socio.data_nascimento);
              return (
                <div key={socio.id} className="grid grid-cols-1 sm:grid-cols-[1fr_180px_auto] gap-3 items-end border rounded-lg p-3">
                  <div className="space-y-1.5">
                    <Label>Nome do sócio</Label>
                    <Input
                      defaultValue={socio.nome}
                      disabled={!canEdit}
                      onBlur={e => {
                        const nome = e.target.value.trim();
                        if (!nome) {
                          e.target.value = socio.nome;
                          return;
                        }
                        if (nome !== socio.nome) atualizar(socio.id, { nome });
                      }}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Data de nascimento</Label>
                    <Input
                      type="date"
                      value={socio.data_nascimento || ""}
                      max={hojeIso}
                      disabled={!canEdit}
                      onChange={e => atualizar(socio.id, { data_nascimento: e.target.value || null })}
                    />
                  </div>
                  <div className="flex items-center gap-2 sm:pb-0.5">
                    {canEdit && (
                      <Button type="button" variant="ghost" size="icon" onClick={() => remover(socio)} title="Remover sócio">
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    )}
                  </div>
                  {aviso && <p className="text-xs text-muted-foreground sm:col-span-3">{aviso}</p>}
                </div>
              );
            })}

            {canEdit && (
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_180px_auto] gap-3 items-end border border-dashed rounded-lg p-3">
                <div className="space-y-1.5">
                  <Label>Novo sócio</Label>
                  <Input
                    value={novoNome}
                    onChange={e => setNovoNome(e.target.value)}
                    placeholder="Nome completo"
                    onKeyDown={e => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        adicionar();
                      }
                    }}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Data de nascimento</Label>
                  <Input type="date" value={novaData} max={hojeIso} onChange={e => setNovaData(e.target.value)} />
                </div>
                <Button type="button" onClick={adicionar} disabled={salvando} className="gap-1.5">
                  {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                  Adicionar
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
};
