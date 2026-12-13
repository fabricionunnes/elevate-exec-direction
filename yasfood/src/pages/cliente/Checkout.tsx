import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Minus, Plus, Trash2, Truck, Store, CheckCircle2, Sparkles } from "lucide-react";
import { clsx } from "clsx";
import { supabase, friendlyError } from "@/lib/supabase";
import { useCart, rememberOrder, saveMe, loadMe, minQty } from "@/lib/cart";
import { useSettings } from "@/lib/useSettings";
import { notifyNewOrders } from "@/lib/push";
import { brl, dayLabel, weekdayBR, todayISO, addDaysISO, onlyDigits, formatPhone, PAYMENT_LABEL, windowLabel, brTime, leadLabel } from "@/lib/format";
import { waLink, pedidoClienteMsg } from "@/lib/whatsapp";
import type { Addon, Availability, AvailableWindow, DeliveryZone, Fulfillment, PaymentMethod, Product } from "@/lib/types";
import { Button, Input, Textarea, Empty, useToast } from "@/components/ui";

export default function Checkout() {
  const cart = useCart();
  const { settings } = useSettings();
  const nav = useNavigate();
  const toast = useToast();

  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [avail, setAvail] = useState<Availability[]>([]);
  const me = useMemo(loadMe, []);

  const [name, setName] = useState(me?.name ?? "");
  const [phone, setPhone] = useState(me?.phone ? formatPhone(me.phone) : "");
  const [fulfillment, setFulfillment] = useState<Fulfillment>("entrega");
  const [bairro, setBairro] = useState(me?.bairro ?? "");
  const [address, setAddress] = useState(me?.address ?? "");
  const [reference, setReference] = useState(me?.reference ?? "");
  const [date, setDate] = useState("");
  const [windows, setWindows] = useState<AvailableWindow[] | null>(null);
  const [windowId, setWindowId] = useState("");
  const [payment, setPayment] = useState<PaymentMethod>("pix");
  const [changeFor, setChangeFor] = useState("");
  const [notes, setNotes] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addons, setAddons] = useState<Addon[]>([]);
  const [addonQty, setAddonQty] = useState<Record<string, number>>({});

  useEffect(() => {
    void (async () => {
      const [z, ad, pr] = await Promise.all([
        supabase.from("delivery_zones").select("*").eq("active", true).order("sort_order").order("name"),
        supabase.from("addons").select("*").eq("active", true).order("sort_order").order("name"),
        supabase.from("products").select("*").eq("active", true),
      ]);
      // carrinho guardado no aparelho pode ter preço/mínimo antigo
      if (!pr.error && pr.data) cart.sync(pr.data as Product[]);
      setAddons((ad.data as Addon[]) ?? []);
      setZones((z.data as DeliveryZone[]) ?? []);
    })();
  }, []);

  // dias com vaga pra entrega ou pra retirada (cada uma tem seu limite por dia)
  useEffect(() => {
    void supabase.rpc("availability_for", { p_from: todayISO(), p_to: addDaysISO(30), p_fulfillment: fulfillment })
      .then(({ data }) => setAvail((data as Availability[]) ?? []));
  }, [fulfillment]);
  useEffect(() => { if (date && avail.length && !avail.some((d) => d.day === date && d.bookable)) setDate(""); }, [avail, date]);
  const leadAtual = cart.lines.reduce((m, l) => Math.max(m, Number(l.product.lead_hours ?? 0)), 0);
  useEffect(() => { if (date && leadAtual > 0 && brTime(date, "23:59") - leadAtual * 3_600_000 < Date.now()) setDate(""); }, [leadAtual, date]);
  useEffect(() => {
    if (!windowId || !date || leadAtual === 0) return;
    const w = windows?.find((x) => x.id === windowId);
    if (w && brTime(date, w.start_time) - leadAtual * 3_600_000 < Date.now()) setWindowId("");
  }, [leadAtual, windowId, windows, date]);

  useEffect(() => {
    if (settings && !settings.pickup_enabled) setFulfillment("entrega");
    // forma de pagamento desligada no site: cai pra primeira ligada
    if (settings?.payment_methods?.length && !settings.payment_methods.includes(payment)) setPayment(settings.payment_methods[0]);
  }, [settings]);

  useEffect(() => {
    setWindowId("");
    if (!date) { setWindows(null); return; }
    void supabase.rpc("available_windows", { p_date: date, p_fulfillment: fulfillment }).then(({ data }) => setWindows((data as AvailableWindow[]) ?? []));
  }, [date, fulfillment]);

  // frete da região padrão (o cliente não escolhe região; o banco usa a mesma)
  const zone = zones[0];
  const fee = fulfillment === "entrega" ? Number(zone?.fee ?? 0) : 0;
  // adicionais que valem pro carrinho (sem produto definido = vale pra qualquer pedido)
  const cartIds = cart.lines.map((l) => l.product.id);
  const addonsDisp = addons.filter((a) => !a.product_ids?.length || a.product_ids.some((id) => cartIds.includes(id)));
  const addonsSel = addonsDisp.map((a) => ({ a, qty: addonQty[a.id] ?? 0 })).filter((x) => x.qty > 0);
  const addonsTotal = addonsSel.reduce((t, x) => t + x.qty * Number(x.a.price), 0);
  const total = cart.subtotal + fee + addonsTotal;
  const selectedDay = avail.find((d) => d.day === date);
  // vagas da agenda: pão conta 1 a cada mínimo (4 pães = 1 vaga), bolo 1 por 1
  const slots = cart.lines.reduce((a, l) => a + Math.ceil(l.qty / minQty(l.product)), 0);
  const notEnough = selectedDay ? slots > selectedDay.remaining : false;
  // antecedência: o item mais exigente do carrinho manda (panetone/sobremesa 24h, pão 5h).
  // Conta até o começo do horário escolhido; o banco confere de novo ao fechar o pedido.
  const lead = cart.lines.reduce((m, l) => Math.max(m, Number(l.product.lead_hours ?? 0)), 0);
  const leadItem = lead > 0 ? cart.lines.find((l) => Number(l.product.lead_hours ?? 0) === lead)?.product.name.trim() : undefined;
  const leadOk = (day: string, time: string) => lead === 0 || brTime(day, time) - lead * 3_600_000 >= Date.now();
  const diasOk = avail.filter((d) => d.bookable && leadOk(d.day, "23:59"));
  const janelasOk = (windows ?? []).filter((w) => w.bookable && date && leadOk(date, w.start_time));

  const submit = async () => {
    setError(null);
    if (fulfillment === "entrega" && bairro.trim().length < 2) return setError("Informe o seu condomínio ou bairro.");
    if (!date) return setError("Escolha a data da encomenda.");
    if (notEnough) return setError(`Só temos ${selectedDay?.remaining} vaga(s) nesse dia. Reduza a quantidade ou escolha outra data.`);
    if (windows && windows.length > 0 && !windowId) return setError(`Escolha o horário de ${fulfillment === "entrega" ? "entrega" : "retirada"}.`);
    if (windows && windows.length === 0 && !leadOk(date, "08:00")) return setError(`${leadItem} precisa ser encomendado com pelo menos ${leadLabel(lead * 60)} de antecedência. Escolha outra data.`);
    setSending(true);
    // Abre a aba ainda dentro do clique (bloqueador de pop-up deixa) e preenche depois.
    const waWindow = settings?.whatsapp ? window.open("", "_blank") : null;
    const payload = {
      name: name.trim(),
      phone: onlyDigits(phone),
      fulfillment,
      zone_id: null,
      bairro: fulfillment === "entrega" ? bairro.trim() : "",
      address: address.trim(),
      reference: reference.trim(),
      scheduled_date: date,
      window_id: windowId || null,
      payment_method: payment,
      change_for: payment === "dinheiro" && changeFor ? Number(changeFor.replace(",", ".")) : null,
      notes: notes.trim(),
      items: cart.lines.map((l) => ({ product_id: l.product.id, qty: l.qty })),
      addons: addonsSel.map((x) => ({ addon_id: x.a.id, qty: x.qty })),
    };
    const { data, error: err } = await supabase.rpc("place_order_with_addons", { p: payload });
    setSending(false);
    if (err) {
      waWindow?.close();
      setError(friendlyError(err));
      return;
    }
    const res = data as { order_id: string; code: string; tracking_token: string; total: number };
    notifyNewOrders(); // notificação no celular da Yasmim
    if (waWindow && settings?.whatsapp) {
      const msg = pedidoClienteMsg({
        code: res.code,
        name: payload.name,
        items: [...cart.lines.map((l) => ({ name: l.product.name, qty: l.qty })), ...addonsSel.map((x) => ({ name: `Adicional: ${x.a.name}`, qty: x.qty }))],
        fulfillment,
        zoneName: fulfillment === "entrega" ? payload.bairro : null,
        address: payload.address,
        reference: payload.reference,
        scheduledDate: date,
        windowLabel: windows?.find((w) => w.id === windowId) ? windowLabel(windows.find((w) => w.id === windowId)!) : null,
        paymentLabel: PAYMENT_LABEL[payment],
        changeFor: payload.change_for,
        total: res.total,
        notes: payload.notes,
        token: res.tracking_token,
        siteUrl: settings.site_url,
      });
      waWindow.location.href = waLink(settings.whatsapp, msg);
    }
    rememberOrder({ code: res.code, token: res.tracking_token, created_at: new Date().toISOString() });
    saveMe({ name: payload.name, phone: payload.phone, zone_id: "", bairro: bairro.trim() || me?.bairro || "", address: payload.address, reference: payload.reference });
    cart.clear();
    toast(`Pedido ${res.code} enviado!`);
    nav(`/pedido/${res.tracking_token}?novo=1`);
  };

  if (cart.lines.length === 0) {
    return (
      <Empty>
        Seu carrinho está vazio.
        <div className="mt-3"><Link to="/"><Button>Ver cardápio</Button></Link></div>
      </Empty>
    );
  }

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-black text-choco-900">Fechar pedido</h1>

      {/* Itens */}
      <section className="rounded-2xl border border-choco-100 bg-white p-4 shadow-card">
        <h2 className="mb-2 font-bold">Seu pedido</h2>
        <ul className="divide-y divide-choco-100">
          {cart.lines.map((l) => (
            <li key={l.product.id} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold text-choco-900">{l.product.name}</div>
                <div className="text-xs text-choco-500">{brl(l.product.price)} cada{minQty(l.product) > 1 ? ` · mínimo ${minQty(l.product)}` : ""}</div>
              </div>
              <div className="flex items-center gap-1 rounded-full bg-choco-100 p-0.5">
                <button className="rounded-full bg-white p-1 text-choco-800" onClick={() => cart.setQty(l.product.id, l.qty - 1)} aria-label="Menos"><Minus size={14} /></button>
                <span className="w-6 text-center text-sm font-bold">{l.qty}</span>
                <button className="rounded-full bg-vinho-600 p-1 text-white" onClick={() => cart.setQty(l.product.id, l.qty + 1)} aria-label="Mais"><Plus size={14} /></button>
              </div>
              <div className="w-20 text-right font-bold">{brl(l.qty * Number(l.product.price))}</div>
              <button className="p-1 text-choco-400 hover:text-red-600" onClick={() => cart.remove(l.product.id)} aria-label="Remover"><Trash2 size={16} /></button>
            </li>
          ))}
        </ul>
      </section>

      {/* Adicionais */}
      {addonsDisp.length > 0 && (
        <section className="rounded-2xl border border-choco-100 bg-white p-4 shadow-card">
          <h2 className="mb-1 flex items-center gap-2 font-bold"><Sparkles size={18} className="text-vinho-600" /> Adicionais</h2>
          <p className="mb-2 text-xs text-choco-500">Quer deixar ainda mais especial? É opcional.</p>
          <ul className="divide-y divide-choco-100">
            {addonsDisp.map((a) => {
              const q = addonQty[a.id] ?? 0;
              const set = (n: number) => setAddonQty({ ...addonQty, [a.id]: Math.max(0, Math.min(a.max_qty, n)) });
              return (
                <li key={a.id} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-choco-900">{a.name}</div>
                    <div className="text-xs text-choco-500">{Number(a.price) > 0 ? `+ ${brl(a.price)}` : "sem custo"}{a.description ? ` · ${a.description}` : ""}</div>
                  </div>
                  {q === 0 ? (
                    <Button size="sm" variant="outline" onClick={() => set(1)}><Plus size={14} /> Adicionar</Button>
                  ) : (
                    <div className="flex items-center gap-1 rounded-full bg-choco-100 p-0.5">
                      <button className="rounded-full bg-white p-1 text-choco-800" onClick={() => set(q - 1)} aria-label="Menos"><Minus size={14} /></button>
                      <span className="w-6 text-center text-sm font-bold">{q}</span>
                      <button className="rounded-full bg-vinho-600 p-1 text-white disabled:opacity-40" disabled={q >= a.max_qty} onClick={() => set(q + 1)} aria-label="Mais"><Plus size={14} /></button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Entrega */}
      <section className="rounded-2xl border border-choco-100 bg-white p-4 shadow-card">
        <h2 className="mb-3 font-bold">Entrega ou retirada?</h2>
        <div className="grid grid-cols-2 gap-2">
          <button onClick={() => setFulfillment("entrega")} className={clsx("flex items-center justify-center gap-2 rounded-2xl border p-3 font-semibold", fulfillment === "entrega" ? "border-vinho-600 bg-vinho-50 ring-2 ring-vinho-300" : "border-choco-100")}><Truck size={18} /> Entregar</button>
          <button disabled={settings ? !settings.pickup_enabled : false} onClick={() => setFulfillment("retirada")} className={clsx("flex items-center justify-center gap-2 rounded-2xl border p-3 font-semibold disabled:opacity-40", fulfillment === "retirada" ? "border-vinho-600 bg-vinho-50 ring-2 ring-vinho-300" : "border-choco-100")}><Store size={18} /> Retirar</button>
        </div>
        {fulfillment === "entrega" ? (
          <div className="mt-3 space-y-3">
            <Input label="Condomínio ou bairro" placeholder="Ex.: Alphaville Lagoa dos Ingleses" value={bairro} onChange={(e) => setBairro(e.target.value)} />
            <Input label="Endereço (rua, número, casa ou apto)" placeholder="Ex.: Rua das Acácias, 120, casa 7" value={address} onChange={(e) => setAddress(e.target.value)} />
            <Input label="Ponto de referência (opcional)" placeholder="Ex.: portaria principal, deixar com o porteiro" value={reference} onChange={(e) => setReference(e.target.value)} />
          </div>
        ) : (
          settings?.pickup_address && <p className="mt-3 rounded-xl bg-choco-50 p-3 text-sm text-choco-700">{settings.pickup_address}</p>
        )}
      </section>

      {/* Data */}
      <section className="rounded-2xl border border-choco-100 bg-white p-4 shadow-card">
        <h2 className="font-bold">{fulfillment === "entrega" ? "Para qual dia?" : "Que dia você vem buscar?"}</h2>
        <p className="mb-3 text-xs text-choco-500">Preparamos no dia. Mostramos só os dias com vaga.</p>
        {lead > 0 && (
          <p className="mb-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
            <b>{leadItem}</b> precisa ser encomendado com pelo menos <b>{leadLabel(lead * 60)} de antecedência</b>. Mostramos só as datas e os horários que dão tempo.
          </p>
        )}
        {diasOk.length === 0 ? (
          <Empty>Sem datas disponíveis no momento. Chama no WhatsApp que a gente dá um jeito.</Empty>
        ) : (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {diasOk.map((d) => {
              const low = d.remaining <= 2;
              const sel = date === d.day;
              return (
                <button
                  key={d.day}
                  onClick={() => setDate(d.day)}
                  className={clsx("rounded-2xl border p-2 text-center transition", sel ? "border-vinho-600 bg-vinho-50 ring-2 ring-vinho-300" : "border-choco-100 bg-white hover:border-choco-300")}
                >
                  <div className="text-sm font-bold capitalize">{dayLabel(d.day)}</div>
                  <div className="text-[11px] capitalize text-choco-500">{weekdayBR(d.day)}</div>
                  <div className={clsx("mt-1 text-[11px] font-semibold", low ? "text-red-600" : "text-emerald-700")}>{d.remaining} {d.remaining === 1 ? "vaga" : "vagas"}</div>
                  {d.orders_remaining != null && d.orders_remaining <= 3 && <div className="text-[10px] font-semibold text-red-600">{d.orders_remaining === 1 ? `última ${fulfillment}` : `últimas ${d.orders_remaining} ${fulfillment === "entrega" ? "entregas" : "retiradas"}`}</div>}
                </button>
              );
            })}
          </div>
        )}
        {notEnough && <p className="mt-2 text-sm text-red-600">Esse dia tem só {selectedDay?.remaining} vaga(s) e seu pedido ocupa {slots}.</p>}

        {date && windows && windows.length > 0 && (
          <div className="mt-4">
            <h3 className="font-bold">Qual horário?</h3>
            <p className="mb-2 text-xs text-choco-500">Horários de {fulfillment === "entrega" ? "entrega" : "retirada"} disponíveis pra esse dia.</p>
            {janelasOk.length > 0 ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {janelasOk.map((w) => {
                  const sel = windowId === w.id;
                  return (
                    <button
                      key={w.id}
                      onClick={() => setWindowId(w.id)}
                      className={clsx("rounded-2xl border p-3 text-center transition", sel ? "border-vinho-600 bg-vinho-50 ring-2 ring-vinho-300" : "border-choco-100 bg-white hover:border-choco-300")}
                    >
                      <div className="text-sm font-bold">{windowLabel(w)}</div>
                      {w.label && <div className="text-[11px] text-choco-500">{w.label}</div>}
                      {w.remaining !== null && w.remaining <= 3 && <div className="text-[11px] font-semibold text-vinho-600">{w.remaining === 1 ? "última vaga" : `${w.remaining} vagas`}</div>}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{windows.some((w) => w.bookable) && lead > 0
                ? `Nesse dia não dá tempo: ${leadItem} precisa de ${leadLabel(lead * 60)} de antecedência. Escolha outra data.`
                : windows.some((w) => w.remaining === 0) ? "Os horários desse dia já estão cheios. Escolha outra data." : "Os horários de hoje já fecharam. Escolha outra data."}</p>
            )}
          </div>
        )}
        {date && windows && windows.length === 0 && <p className="mt-3 text-xs text-choco-500">Sem horários fixos nesse dia: a Yasmim combina o horário com você pelo WhatsApp.</p>}
      </section>

      {/* Dados */}
      <section className="space-y-3 rounded-2xl border border-choco-100 bg-white p-4 shadow-card">
        <h2 className="font-bold">Seus dados</h2>
        <Input label="Nome" placeholder="Como quer ser chamado(a)" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
        <Input label="WhatsApp" placeholder="(31) 99999-9999" inputMode="tel" value={phone} onChange={(e) => setPhone(formatPhone(e.target.value))} autoComplete="tel" hint="A gente avisa por aqui quando o pedido sair." />
      </section>

      {/* Pagamento */}
      <section className="space-y-3 rounded-2xl border border-choco-100 bg-white p-4 shadow-card">
        <h2 className="font-bold">Pagamento</h2>
        <div className="grid grid-cols-3 gap-2">
          {(["pix", "dinheiro", "cartao"] as PaymentMethod[]).filter((m) => !settings?.payment_methods?.length || settings.payment_methods.includes(m)).map((m) => (
            <button key={m} onClick={() => setPayment(m)} className={clsx("rounded-2xl border p-3 text-sm font-semibold", payment === m ? "border-vinho-600 bg-vinho-50 ring-2 ring-vinho-300" : "border-choco-100")}>
              {m === "pix" ? "Pix" : m === "dinheiro" ? "Dinheiro" : "Cartão"}
            </button>
          ))}
        </div>
        {payment === "dinheiro" && <Input label="Troco para quanto? (opcional)" placeholder="Ex.: 50" inputMode="decimal" value={changeFor} onChange={(e) => setChangeFor(e.target.value)} />}
        {payment === "pix" && settings?.pix_key && <p className="rounded-xl bg-choco-50 p-3 text-xs text-choco-700">A chave Pix aparece na tela do pedido. O pagamento confirma sua vaga.</p>}
        <Textarea label="Observações (opcional)" placeholder="Ex.: entregar depois das 18h, deixar na portaria" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </section>

      {/* Resumo */}
      <section className="rounded-2xl border border-vinho-200 bg-white p-4 shadow-card">
        <div className="flex justify-between text-sm"><span>Itens</span><span>{brl(cart.subtotal)}</span></div>
        {addonsTotal > 0 && <div className="flex justify-between text-sm"><span>Adicionais</span><span>{brl(addonsTotal)}</span></div>}
        <div className="flex justify-between text-sm"><span>Entrega</span><span>{fulfillment === "retirada" ? "Retirada" : fee === 0 ? "Grátis" : brl(fee)}</span></div>
        <div className="mt-2 flex justify-between border-t border-choco-100 pt-2 text-lg font-black"><span>Total</span><span className="text-vinho-700">{brl(total)}</span></div>
        {error && <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <Button size="lg" className="mt-4 w-full" loading={sending} onClick={submit}><CheckCircle2 size={18} /> Confirmar pedido</Button>
        <p className="mt-2 text-center text-[11px] text-choco-500">Você acompanha o pedido em tempo real depois de confirmar.</p>
      </section>
    </div>
  );
}
