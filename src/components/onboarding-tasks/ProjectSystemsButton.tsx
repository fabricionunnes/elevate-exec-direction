import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { ArrowLeft, Copy, ExternalLink, Eye, EyeOff, KeyRound, Loader2, Pencil, Plus, Trash2 } from "lucide-react";

/**
 * Sistemas do cliente (Fabrício, 17/12/2026): o antigo botão "CRM" do projeto virou "Sistemas".
 * Cada projeto guarda vários sistemas, cada um com nome, link, login e senha.
 * Tabela onboarding_project_systems, só a equipe UNV lê e grava.
 */

interface Sistema {
  id: string;
  nome: string;
  url: string | null;
  login: string | null;
  senha: string | null;
}

interface Rascunho {
  id?: string;
  nome: string;
  url: string;
  login: string;
  senha: string;
}

const TABELA = "onboarding_project_systems";
const VAZIO: Rascunho = { nome: "", url: "", login: "", senha: "" };

/** Só vira botão "Acessar" o que é endereço de verdade (tem cadastro antigo com e-mail no campo do link). */
function enderecoDe(url: string | null): string | null {
  const u = (url || "").trim();
  if (!u || u.includes("@") || /\s/.test(u)) return null;
  if (/^https?:\/\//i.test(u)) return u;
  return /^[\w-]+(\.[\w-]+)+/.test(u) ? `https://${u}` : null;
}

export function ProjectSystemsButton({ projectId }: { projectId: string }) {
  const [aberto, setAberto] = useState(false);
  const [total, setTotal] = useState<number | null>(null);
  const [sistemas, setSistemas] = useState<Sistema[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState<Rascunho | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [visiveis, setVisiveis] = useState<Record<string, boolean>>({});
  const [excluindo, setExcluindo] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const [pedeLink, setPedeLink] = useState(false);

  // No botão só a contagem: as senhas só são buscadas quando a janela abre.
  useEffect(() => {
    let vivo = true;
    setTotal(null);
    (supabase as any)
      .from(TABELA)
      .select("id", { count: "exact", head: true })
      .eq("project_id", projectId)
      .then(({ count, error }: any) => {
        if (vivo && !error) setTotal(count ?? 0);
      });
    return () => {
      vivo = false;
    };
  }, [projectId]);

  const carregar = useCallback(async (): Promise<Sistema[] | null> => {
    setCarregando(true);
    setErro(null);
    const { data, error } = await (supabase as any)
      .from(TABELA)
      .select("id, nome, url, login, senha")
      .eq("project_id", projectId)
      .order("ordem", { ascending: true })
      .order("created_at", { ascending: true });
    setCarregando(false);
    if (error) {
      setErro(error.message || "Não consegui carregar os sistemas.");
      return null;
    }
    const lista = (data || []) as Sistema[];
    setSistemas(lista);
    setTotal(lista.length);
    return lista;
  }, [projectId]);

  const abrir = async () => {
    setAberto(true);
    setRascunho(null);
    setVisiveis({});
    setConfirmar(null);
    const lista = await carregar();
    if (lista && lista.length === 0) setRascunho({ ...VAZIO });
  };

  const copiar = (texto: string | null, oQue: string) => {
    if (!texto) return;
    navigator.clipboard.writeText(texto).then(
      () => toast.success(`${oQue} copiado`),
      () => toast.error("Não consegui copiar"),
    );
  };

  useEffect(() => {
    if (!rascunho) setPedeLink(false);
  }, [rascunho]);

  const salvar = async () => {
    if (!rascunho) return;
    const nome = rascunho.nome.trim();
    if (!nome) {
      toast.error("Coloque o nome do sistema");
      return;
    }
    const campos = {
      nome,
      url: rascunho.url.trim() || null,
      login: rascunho.login.trim() || null,
      senha: rascunho.senha || null,
    };
    setSalvando(true);
    const consulta = rascunho.id
      ? (supabase as any).from(TABELA).update(campos).eq("id", rascunho.id).select("id")
      : (supabase as any)
          .from(TABELA)
          .insert({ ...campos, project_id: projectId, ordem: sistemas.length })
          .select("id");
    const { data, error } = await consulta;
    setSalvando(false);
    // Sem linha de volta = a regra de acesso barrou; não dá pra dizer que salvou.
    if (error || !data || data.length === 0) {
      toast.error(error?.message || "Não salvou: seu usuário não tem permissão pra gravar sistemas.");
      return;
    }
    toast.success(rascunho.id ? "Sistema atualizado" : "Sistema adicionado");
    setRascunho(null);
    carregar();
  };

  const excluir = async (id: string) => {
    setExcluindo(id);
    const { data, error } = await (supabase as any).from(TABELA).delete().eq("id", id).select("id");
    setExcluindo(null);
    setConfirmar(null);
    if (error || !data || data.length === 0) {
      toast.error(error?.message || "Não excluiu: seu usuário não tem permissão.");
      return;
    }
    toast.success("Sistema excluído");
    carregar();
  };

  const tem = (total ?? 0) > 0;

  return (
    <>
      <Button
        variant={tem ? "outline" : "ghost"}
        size="sm"
        className={`h-7 px-2 text-xs ${tem ? "" : "text-muted-foreground"}`}
        onClick={abrir}
      >
        {tem ? <KeyRound className="h-3 w-3 mr-1" /> : <Plus className="h-3 w-3 mr-1" />}
        Sistemas{tem ? ` (${total})` : ""}
      </Button>

      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent className="max-w-lg max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {rascunho && sistemas.length > 0 && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 -ml-1"
                  onClick={() => setRascunho(null)}
                  title="Voltar pra lista"
                >
                  <ArrowLeft className="h-4 w-4" />
                </Button>
              )}
              {rascunho ? (rascunho.id ? "Editar sistema" : "Adicionar sistema") : "Sistemas do cliente"}
            </DialogTitle>
            <DialogDescription>
              {rascunho
                ? "Nome do sistema, onde entra e o acesso que o cliente passou."
                : "Acessos dos sistemas que o cliente usa. Só a equipe UNV vê."}
            </DialogDescription>
          </DialogHeader>

          {rascunho ? (
            <form
              className="space-y-4"
              autoComplete="off"
              onSubmit={(e) => {
                e.preventDefault();
                salvar();
              }}
            >
              <div>
                <Label htmlFor="sis-nome">Nome do sistema</Label>
                <Input
                  id="sis-nome"
                  name="sis-nome"
                  autoFocus={!pedeLink}
                  autoComplete="off"
                  value={rascunho.nome}
                  onChange={(e) => setRascunho({ ...rascunho, nome: e.target.value })}
                  placeholder="Ex.: Kommo, Bling, ERP, Meta Ads"
                />
              </div>
              <div>
                <Label htmlFor="sis-link">Link de acesso</Label>
                <Input
                  id="sis-link"
                  name="sis-link"
                  autoComplete="off"
                  inputMode="url"
                  value={rascunho.url}
                  onChange={(e) => setRascunho({ ...rascunho, url: e.target.value })}
                  placeholder="https://..."
                  autoFocus={pedeLink}
                  onFocus={(e) => pedeLink && e.currentTarget.select()}
                />
                {pedeLink && (
                  <p className="mt-1 text-xs text-destructive">
                    Esse sistema está sem um link válido. Coloque o endereço de entrada (ex.: https://app.sistema.com.br) pra o botão Acessar abrir direto.
                  </p>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="sis-acesso">Login</Label>
                  <Input
                    id="sis-acesso"
                    name="sis-acesso"
                    autoComplete="off"
                    data-1p-ignore
                    data-lpignore="true"
                    value={rascunho.login}
                    onChange={(e) => setRascunho({ ...rascunho, login: e.target.value })}
                    placeholder="usuário ou e-mail"
                  />
                </div>
                <div>
                  <Label htmlFor="sis-chave">Senha</Label>
                  <Input
                    id="sis-chave"
                    name="sis-chave"
                    autoComplete="off"
                    data-1p-ignore
                    data-lpignore="true"
                    className="font-mono"
                    value={rascunho.senha}
                    onChange={(e) => setRascunho({ ...rascunho, senha: e.target.value })}
                    placeholder="senha do sistema"
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1"
                  disabled={salvando}
                  onClick={() => (sistemas.length > 0 ? setRascunho(null) : setAberto(false))}
                >
                  Cancelar
                </Button>
                <Button type="submit" className="flex-1" disabled={salvando}>
                  {salvando && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                  Salvar
                </Button>
              </div>
            </form>
          ) : (
            <div className="space-y-3">
              {carregando && sistemas.length === 0 && (
                <div className="flex items-center justify-center py-8 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Carregando sistemas
                </div>
              )}

              {erro && (
                <div className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                  Não consegui carregar os sistemas. {erro}
                </div>
              )}

              {sistemas.map((s) => {
                const link = enderecoDe(s.url);
                const mostra = !!visiveis[s.id];
                return (
                  <div key={s.id} className="rounded-lg border p-3 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold leading-tight break-words">{s.nome}</p>
                        {s.url && !link && <p className="text-xs text-muted-foreground break-all mt-0.5">{s.url}</p>}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {/* Todo sistema tem o botão Acessar (Fabrício, 17/12/2026). Sem link válido cadastrado,
                            ele abre o cadastro já no campo do link, em vez de sumir. */}
                        <Button
                          size="sm"
                          className="h-7 px-2 text-xs"
                          title={link ? `Abrir ${link}` : "Sem link cadastrado: clique pra colocar"}
                          onClick={() => {
                            if (link) {
                              window.open(link, "_blank", "noopener");
                              return;
                            }
                            setPedeLink(true);
                            setRascunho({ id: s.id, nome: s.nome, url: s.url || "", login: s.login || "", senha: s.senha || "" });
                          }}
                        >
                          <ExternalLink className="h-3 w-3 mr-1" />
                          Acessar
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          title="Editar"
                          onClick={() =>
                            setRascunho({ id: s.id, nome: s.nome, url: s.url || "", login: s.login || "", senha: s.senha || "" })
                          }
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive hover:text-destructive"
                          title="Excluir"
                          onClick={() => setConfirmar(s.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div className="min-w-0">
                        <Label className="text-muted-foreground text-xs">Login</Label>
                        <div className="flex gap-1.5 mt-1">
                          <div className="flex-1 min-w-0 px-2 py-1.5 bg-muted rounded-md text-sm font-mono truncate">
                            {s.login || <span className="text-muted-foreground italic font-sans">Não informado</span>}
                          </div>
                          <Button
                            variant="outline"
                            size="icon"
                            className="h-8 w-8 shrink-0"
                            title="Copiar login"
                            disabled={!s.login}
                            onClick={() => copiar(s.login, "Login")}
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                      <div className="min-w-0">
                        <Label className="text-muted-foreground text-xs">Senha</Label>
                        <div className="flex gap-1.5 mt-1">
                          <div className="flex-1 min-w-0 px-2 py-1.5 bg-muted rounded-md text-sm font-mono truncate">
                            {s.senha ? (
                              mostra ? s.senha : "••••••••"
                            ) : (
                              <span className="text-muted-foreground italic font-sans">Não informada</span>
                            )}
                          </div>
                          <Button
                            variant="outline"
                            size="icon"
                            className="h-8 w-8 shrink-0"
                            title={mostra ? "Esconder senha" : "Mostrar senha"}
                            disabled={!s.senha}
                            onClick={() => setVisiveis((v) => ({ ...v, [s.id]: !v[s.id] }))}
                          >
                            {mostra ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                          </Button>
                          <Button
                            variant="outline"
                            size="icon"
                            className="h-8 w-8 shrink-0"
                            title="Copiar senha"
                            disabled={!s.senha}
                            onClick={() => copiar(s.senha, "Senha")}
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    </div>

                    {confirmar === s.id && (
                      <div className="flex items-center justify-between gap-2 rounded-md bg-destructive/5 border border-destructive/30 px-2.5 py-2">
                        <span className="text-sm">Excluir {s.nome}? Não dá pra desfazer.</span>
                        <div className="flex gap-1.5 shrink-0">
                          <Button variant="outline" size="sm" className="h-7" onClick={() => setConfirmar(null)}>
                            Não
                          </Button>
                          <Button
                            variant="destructive"
                            size="sm"
                            className="h-7"
                            disabled={excluindo === s.id}
                            onClick={() => excluir(s.id)}
                          >
                            {excluindo === s.id && <Loader2 className="h-3 w-3 mr-1 animate-spin" />}
                            Excluir
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {!carregando && !erro && (
                <Button className="w-full" onClick={() => setRascunho({ ...VAZIO })}>
                  <Plus className="h-4 w-4 mr-2" />
                  Adicionar sistema
                </Button>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
