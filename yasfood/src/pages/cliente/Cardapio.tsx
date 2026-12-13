import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Minus, Plus, ShoppingBag, CalendarDays, Star, Search, X, Clock } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useCart, minQty } from "@/lib/cart";
import { useSettings } from "@/lib/useSettings";
import { brl, dayLabel, todayISO, addDaysISO, dateTimeBR } from "@/lib/format";
import type { Availability, Banner, Category, Product, ProductMedia, PublicReview } from "@/lib/types";
import { Gallery } from "@/components/Gallery";
import { PollCard } from "@/components/PollCard";
import { BannerCarousel } from "@/components/BannerCarousel";
import { Button, Spinner, Empty, Stars } from "@/components/ui";
import { Logo } from "./Layout";

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export default function Cardapio() {
  const { settings } = useSettings();
  const cart = useCart();
  const [products, setProducts] = useState<Product[] | null>(null);
  const [avail, setAvail] = useState<Availability[]>([]);
  const [reviews, setReviews] = useState<PublicReview[]>([]);
  const [media, setMedia] = useState<Record<string, ProductMedia[]>>({});
  const [banners, setBanners] = useState<Banner[]>([]);
  const [cats, setCats] = useState<Category[]>([]);
  const [cat, setCat] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const menuRef = useRef<HTMLElement>(null);
  // link direto pra um produto (PDF, WhatsApp, Instagram): /?produto=<id>
  const [params] = useSearchParams();
  const alvo = params.get("produto");
  const abriuAlvo = useRef(false);

  useEffect(() => {
    void (async () => {
      const [p, a, r, m, b, c] = await Promise.all([
        supabase.from("products").select("*").eq("active", true).order("sort_order").order("name"),
        supabase.rpc("availability", { p_from: todayISO(), p_to: addDaysISO(14) }),
        supabase.from("public_reviews").select("*").order("created_at", { ascending: false }).limit(12),
        supabase.from("product_media").select("*").order("sort_order"),
        supabase.from("banners").select("*").eq("active", true).order("sort_order"),
        supabase.from("categories").select("*").eq("active", true).order("sort_order").order("name"),
      ]);
      setProducts((p.data as Product[]) ?? []);
      // carrinho guardado no aparelho pode ter preço/mínimo antigo
      if (!p.error && p.data) cart.sync(p.data as Product[]);
      const grouped: Record<string, ProductMedia[]> = {};
      for (const row of ((m.data as ProductMedia[]) ?? [])) (grouped[row.product_id] ??= []).push(row);
      setMedia(grouped);
      setBanners((b.data as Banner[]) ?? []);
      setCats((c.data as Category[]) ?? []);
      setAvail(((a.data as Availability[]) ?? []).filter((d) => d.bookable).slice(0, 7));
      setReviews((r.data as PublicReview[]) ?? []);
    })();
  }, []);

  const avg = reviews.length ? reviews.reduce((s, r) => s + r.rating, 0) / reviews.length : 0;

  // seções na ordem das categorias; categoria escondida no painel some do site com os produtos dela
  const groups = cats
    .map((c) => ({ name: c.name, items: (products ?? []).filter((p) => p.category === c.name) }))
    .filter((g) => g.items.length > 0);
  // busca: sem acento e sem maiúscula, todas as palavras precisam aparecer (nome, descrição ou categoria)
  const termos = norm(q).split(/\s+/).filter(Boolean);
  const achou = (p: Product) => { const t = norm(`${p.name} ${p.description ?? ""} ${p.category}`); return termos.every((w) => t.includes(w)); };
  const buscando = termos.length > 0;
  const shown = buscando
    ? groups.map((g) => ({ ...g, items: g.items.filter(achou) })).filter((g) => g.items.length > 0)
    : cat ? groups.filter((g) => g.name === cat) : groups;

  const goToProduct = (id: string, espera = 50, destaque = 1600) => {
    setCat(null);
    setQ("");
    setTimeout(() => {
      const el = document.getElementById(`produto-${id}`);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      el?.classList.add("ring-4", "ring-vinho-300");
      setTimeout(() => el?.classList.remove("ring-4", "ring-vinho-300"), destaque);
    }, espera);
  };

  // abre o cardápio já no produto do link, uma vez só
  useEffect(() => {
    if (!alvo || abriuAlvo.current || !products || cats.length === 0) return;
    if (!products.some((p) => p.id === alvo)) return;
    abriuAlvo.current = true;
    goToProduct(alvo, 400, 3500);
  }, [alvo, products, cats]);

  return (
    <div className="space-y-6">
      <BannerCarousel banners={banners} onProduct={goToProduct} />
      {settings && !settings.is_open && (
        <div className="rounded-2xl bg-vinho-100 p-4 text-sm font-medium text-vinho-800">{settings.closed_message}</div>
      )}

      <section className="flex items-center gap-4 rounded-3xl bg-gradient-to-br from-vinho-600 via-vinho-700 to-choco-800 p-5 text-white shadow-soft">
        <Logo size={96} url={settings?.logo_url} />
        <div>
          <h1 className="text-2xl font-black leading-tight">{settings?.hero_title || "Feito em casa, com carinho de verdade."}</h1>
          <p className="mt-1 text-sm text-rosa-100">{settings?.hero_subtitle || "Bolos, biscoitos e outras delícias preparadas no dia. Entregamos nos condomínios do Alphaville."}</p>
        {reviews.length > 0 && (
          <div className="mt-3 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-sm">
            <Star size={14} fill="#f0801f" stroke="#f0801f" /> {avg.toFixed(1)} · {reviews.length} avaliaç{reviews.length === 1 ? "ão" : "ões"}
          </div>
        )}
        </div>
      </section>

      {avail.length > 0 && (
        <section>
          <h2 className="mb-2 flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-choco-600"><CalendarDays size={16} /> Próximas datas com vaga</h2>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {avail.map((d) => (
              <div key={d.day} className="min-w-[110px] rounded-2xl border border-choco-100 bg-white px-3 py-2 text-center shadow-card">
                <div className="text-sm font-bold capitalize text-choco-900">{dayLabel(d.day)}</div>
                <div className="text-xs text-emerald-700">{d.remaining} {d.remaining === 1 ? "vaga" : "vagas"}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section ref={menuRef} className="scroll-mt-[61px]">
        <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-choco-600">Cardápio</h2>
        {products === null ? <Spinner /> : groups.length === 0 ? <Empty>Cardápio em atualização. Volte já já!</Empty> : (
          <>
            <div className="sticky top-[61px] z-20 -mx-4 mb-3 space-y-2 bg-creme/95 px-4 py-2 backdrop-blur">
              <label className="relative block">
                <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-choco-400" />
                <input
                  type="search"
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    // se estava lá embaixo na lista, sobe pro começo dos resultados
                    const top = menuRef.current?.getBoundingClientRect().top ?? 0;
                    if (top < 0) menuRef.current?.scrollIntoView({ block: "start" });
                  }}
                  placeholder="O que você procura? Ex.: bolo, pão, biscoito"
                  aria-label="Buscar no cardápio"
                  className="h-11 w-full rounded-full border border-choco-200 bg-white pl-10 pr-10 text-choco-900 outline-none ring-vinho-300 placeholder:text-choco-300 focus:ring-2 [&::-webkit-search-cancel-button]:hidden"
                />
                {q && (
                  <button type="button" onClick={() => setQ("")} aria-label="Limpar busca" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-choco-500 hover:bg-choco-100">
                    <X size={16} />
                  </button>
                )}
              </label>
            {groups.length > 1 && !buscando && (
              <div className="-mx-4 flex gap-2 overflow-x-auto px-4">
                {[{ name: null as string | null, label: "Todos", n: groups.reduce((a, g) => a + g.items.length, 0) }, ...groups.map((g) => ({ name: g.name as string | null, label: g.name, n: g.items.length }))].map((c) => (
                  <button
                    key={c.label}
                    onClick={() => {
                      setCat(c.name);
                      // se rolou pra baixo do topo do cardápio, volta pro começo da lista escolhida
                      const top = menuRef.current?.getBoundingClientRect().top ?? 0;
                      if (top < 0) menuRef.current?.scrollIntoView({ behavior: "smooth" });
                    }}
                    className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold transition ${cat === c.name ? "bg-vinho-600 text-white shadow-soft" : "border border-choco-100 bg-white text-choco-700"}`}
                  >
                    {c.label} <span className={cat === c.name ? "text-rosa-100" : "text-choco-400"}>{c.n}</span>
                  </button>
                ))}
              </div>
            )}
            </div>
            {buscando && shown.length === 0 && (
              <Empty>Não achamos “{q.trim()}”. Tente outra palavra ou peça direto no WhatsApp da Yas.</Empty>
            )}
            <div className="space-y-6">
              {shown.map((g) => (
                <div key={g.name}>
                  {(groups.length > 1 || buscando) && <h3 className="mb-2 text-lg font-black text-vinho-700">{g.name}</h3>}
                  <div className="grid gap-3 sm:grid-cols-2">
                    {g.items.map((p) => {
                      const line = cart.lines.find((l) => l.product.id === p.id);
                      const min = minQty(p);
                      return (
                        <article key={p.id} id={`produto-${p.id}`} className="overflow-hidden rounded-3xl border border-choco-100 bg-white shadow-card transition">
                          <Gallery media={media[p.id] ?? []} cover={p.image_url} alt={p.name} />
                          <div className="p-4">
                            <h3 className="text-lg font-bold leading-tight text-choco-900">{p.name}</h3>
                            {p.description && <p className="mt-1 text-sm text-choco-600">{p.description}</p>}
                            {Number(p.lead_hours ?? 0) > 0 && (
                              <div className="mt-2 inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
                                <Clock size={13} /> Encomende com {p.lead_hours}h de antecedência
                              </div>
                            )}
                            <div className="mt-3 flex items-center justify-between">
                              {min > 1 ? (
                                <div>
                                  <div className="text-xl font-black text-vinho-700">{brl(p.price)} <span className="text-sm font-semibold text-choco-500">cada</span></div>
                                  <div className="text-xs text-choco-500">
                                    {line ? <>{line.qty} unidades · <b className="text-vinho-700">{brl(line.qty * Number(p.price))}</b></> : <>mínimo {min} · {brl(min * Number(p.price))}</>}
                                  </div>
                                </div>
                              ) : (
                                <div>
                                  <div className="text-xl font-black text-vinho-700">{brl(p.price)}</div>
                                  {p.weight_g && <div className="text-xs text-choco-500">{p.weight_g}g</div>}
                                </div>
                              )}
                              {line ? (
                                <div className="flex items-center gap-2 rounded-full bg-choco-100 p-1">
                                  <button className="rounded-full bg-white p-1.5 text-choco-800 shadow-sm" onClick={() => cart.setQty(p.id, line.qty - 1)} aria-label="Menos"><Minus size={16} /></button>
                                  <span className="w-6 text-center font-bold">{line.qty}</span>
                                  <button className="rounded-full bg-vinho-600 p-1.5 text-white shadow-sm" onClick={() => cart.setQty(p.id, line.qty + 1)} aria-label="Mais"><Plus size={16} /></button>
                                </div>
                              ) : (
                                <Button onClick={() => cart.add(p)} disabled={settings ? !settings.is_open : false}><Plus size={16} /> {min > 1 ? `Adicionar ${min}` : "Adicionar"}</Button>
                              )}
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      <PollCard />

      {reviews.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-choco-600">O que os vizinhos dizem</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {reviews.map((r) => (
              <div key={r.id} className="rounded-2xl border border-choco-100 bg-white p-4 shadow-card">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-choco-900">{r.first_name}</span>
                  <Stars value={r.rating} size={16} />
                </div>
                {r.comment && <p className="mt-1 text-sm text-choco-700">“{r.comment}”</p>}
                {r.reply && <p className="mt-2 rounded-xl bg-rosa-100 p-2 text-xs text-vinho-800"><b>Yasmim:</b> {r.reply}</p>}
                <div className="mt-1 text-[11px] text-choco-400">{dateTimeBR(r.created_at)}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-2xl border border-rosa-200 bg-rosa-50 p-4 text-center">
        <div className="font-bold text-choco-900">Tem uma sugestão, reclamação ou elogio?</div>
        <p className="text-sm text-choco-600">A Yas lê tudo. Pode mandar com seu nome ou anônimo.</p>
        <Link to="/fale" className="mt-2 inline-block rounded-full bg-vinho-600 px-4 py-2 text-sm font-semibold text-white">Fale com a Yas</Link>
      </section>

      {cart.count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 p-4">
          <Link to="/carrinho" className="mx-auto flex max-w-3xl items-center justify-between rounded-2xl bg-vinho-600 px-5 py-3 text-white shadow-soft">
            <span className="flex items-center gap-2 font-semibold"><ShoppingBag size={18} /> {cart.count} {cart.count === 1 ? "item" : "itens"}</span>
            <span className="font-black">{brl(cart.subtotal)} · Fechar pedido</span>
          </Link>
        </div>
      )}
    </div>
  );
}
