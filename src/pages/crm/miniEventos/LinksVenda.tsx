// Links de venda da turma escolhida: página, inscrição e checkout de 1, 2 e 3 pessoas, com copiar e abrir.
// O preço vem do cadastro da turma (preco_cents e precos_pacote); pacote sem preço cadastrado não aparece.
import { Copy, ExternalLink } from "lucide-react";
import { toast } from "sonner";

const SITE = "https://unvholdings.com.br";
const brl = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export interface TurmaLinks { slug: string; preco_cents?: number | null; precos_pacote?: Record<string, number> | null }

export default function LinksVenda({ turma }: { turma: TurmaLinks }) {
  const t = encodeURIComponent(turma.slug);
  const pacote = turma.precos_pacote || {};
  const linhas: { rotulo: string; preco: string | null; url: string }[] = [
    { rotulo: "Página de venda", preco: null, url: `${SITE}/evento/?t=${t}` },
    { rotulo: "Checkout · 1 pessoa", preco: turma.preco_cents ? brl(turma.preco_cents) : null, url: `${SITE}/evento/checkout/?t=${t}` },
    ...[2, 3].filter((n) => Number(pacote[String(n)]) > 0).map((n) => ({
      rotulo: `Checkout · ${n} pessoas`, preco: brl(Number(pacote[String(n)])), url: `${SITE}/evento/checkout/?t=${t}&pessoas=${n}`,
    })),
  ];
  const copiar = async (url: string) => {
    try { await navigator.clipboard.writeText(url); toast.success("Link copiado"); }
    catch { toast.error("Não consegui copiar. Selecione o link e copie à mão."); }
  };
  return (
    <div className="rounded-xl border bg-white p-4">
      <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#082B48] mb-3">Links de venda desta turma</h2>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {linhas.map((l) => (
          <div key={l.url} className="flex min-w-0 items-center gap-2 rounded-lg border bg-slate-50 px-3 py-2">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold text-[#082B48]">{l.rotulo}{l.preco && <span className="ml-2 font-semibold text-slate-600">{l.preco}</span>}</div>
              <div className="truncate text-xs text-slate-500" title={l.url}>{l.url.replace(/^https?:\/\//, "")}</div>
            </div>
            <button onClick={() => copiar(l.url)} aria-label={`Copiar ${l.rotulo}`} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-[#082B48] px-2.5 sm:px-3 text-xs font-semibold text-white"><Copy className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Copiar</span></button>
            <a href={l.url} target="_blank" rel="noreferrer" aria-label={`Abrir ${l.rotulo}`} className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border bg-white text-[#082B48]"><ExternalLink className="h-3.5 w-3.5" /></a>
          </div>
        ))}
      </div>
    </div>
  );
}
