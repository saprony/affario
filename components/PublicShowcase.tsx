"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { showcaseAmazonPath } from "@/lib/showcaseAmazon";
import { categories, snapshotMs, type HomeOffer } from "@/lib/showcaseHome";
import { createShowcasePoll, showcasePollDelay } from "@/lib/showcasePolling";
import s from "./PublicShowcase.module.css";

const eur = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
const price = (cents: number) => eur.format(cents / 100);
const label = (record: HomeOffer["record"]) => record === "absolute" ? "Record assoluto" : "Record " + record + " giorni";
type LiveOffer = HomeOffer & { until: number; topUntil: number };
const poll = createShowcasePoll(async (): Promise<LiveOffer[]> => {
  const start = performance.now();
  try {
    const result = await fetch("/api/showcase", { cache: "no-store" });
    if (result.ok) {
      const items: HomeOffer[] = await result.json();
      return items.map((item) => ({
        ...item, until: start + Math.min(item.lifetime, snapshotMs),
        topUntil: start + Math.min(item.lifetime, item.topLifetime, snapshotMs),
      }));
    }
  } catch { /* An unavailable projection clears the offers. */ }
  return [];
});
type Selection = { asin: string; top: boolean };
function isSelectedOffer(offer: LiveOffer, selection: Selection, at: number) {
  return offer.asin === selection.asin && offer.until > at &&
    (!selection.top || (offer.top !== null && offer.topUntil > at));
}

function ProductImage({ offer }: { offer: HomeOffer }) {
  return offer.image ? <Image unoptimized src={offer.image} alt="" width={220} height={165} referrerPolicy="no-referrer" /> :
    <span className={s.imagePlaceholder} aria-hidden="true" />;
}

export default function PublicShowcase() {
  const [offers, setOffers] = useState<LiveOffer[]>([]);
  const [category, setCategory] = useState("");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [now, setNow] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);

  const refresh = useCallback(async () => {
    if (document.hidden) return [];
    const response = await poll.read();
    if (!response || document.hidden) return [];
    const stamp = performance.now();
    const next = response.filter((item) => item.until > stamp);
    setNow(stamp);
    setOffers(next);
    setSelection((current) => current && next.some((item) => isSelectedOffer(item, current, stamp)) ? current : null);
    return next;
  }, []);

  useEffect(() => {
    const synchronize = () => {
      if (document.hidden) {
        poll.invalidate();
        setOffers([]);
        setSelection(null);
      } else void refresh();
    };
    const initial = window.setTimeout(() => { void refresh(); }, 0);
    document.addEventListener("visibilitychange", synchronize);
    window.addEventListener("focus", synchronize);
    return () => {
      window.clearTimeout(initial);
      document.removeEventListener("visibilitychange", synchronize);
      window.removeEventListener("focus", synchronize);
      poll.invalidate();
    };
  }, [refresh]);

  const populated = offers.some((offer) => offer.until > now);
  useEffect(() => {
    let timer: number | undefined;
    const schedule = () => {
      window.clearInterval(timer);
      // This component only mounts when Vetrine are enabled.
      const delay = showcasePollDelay(true, !document.hidden, populated);
      if (delay !== null) timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, delay);
    };
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [populated, refresh]);

  useEffect(() => {
    const next = Math.min(...offers.flatMap((item) => [item.until, item.topUntil]).filter((time) => time > now));
    if (!Number.isFinite(next)) return;
    const timer = window.setTimeout(() => {
      const stamp = performance.now();
      setNow(stamp);
      setSelection((current) => current && offers.some((item) => isSelectedOffer(item, current, stamp)) ? current : null);
    }, Math.max(0, next - performance.now()));
    return () => window.clearTimeout(timer);
  }, [offers, now]);

  const valid = offers.filter((item) => item.until > now);
  const top = valid.filter((item) => item.top !== null && item.topUntil > now)
    .sort((a,b) => a.top! - b.top!).slice(0,5);
  const active = selection && (selection.top ? top : valid).find((item) => item.asin === selection.asin);

  useEffect(() => {
    if (active && !dialog.current?.open) dialog.current?.showModal();
  }, [active]);

  if (!valid.length) return null;
  const href = active && showcaseAmazonPath(active, selection.top);

  const card = (offer: LiveOffer, fromTop: boolean) => (
    <button type="button" className={s.card} key={offer.asin} onClick={async () => {
      const fresh = await refresh();
      if (fresh.some((item) => item.asin === offer.asin && (!fromTop || (item.top !== null && item.topUntil > performance.now())))) {
        setSelection({ asin: offer.asin, top: fromTop });
      }
    }}>
      <span className={offer.record === "absolute" ? s.gold : s.tag}>{label(offer.record)}</span>
      <ProductImage offer={offer} />
      <strong>{offer.title}</strong>
      <span className={s.amount}>{price(offer.total)}</span>
      <small>Minimo precedente<br />{price(offer.prior)}</small>
      <span className={s.gain}>{price(offer.prior - offer.total)} in meno</span>
      <span className={s.cta}>Vedi analisi <b aria-hidden="true">→</b></span>
    </button>
  );

  const filtered = valid.filter((offer) => !category || offer.category === category);
  return <section className={s.showcase} aria-label="Vetrine AFFARIO">
    {top.length > 0 && <section className={s.top} aria-labelledby="top-offerte">
      <h2 id="top-offerte">I 5 migliori affari di oggi</h2>
      <div className={s.cards}>{top.map((offer) => card(offer, true))}</div>
    </section>}
    <h2>Oggi AFFARIO consiglia</h2>
    <div className={s.filters} aria-label="Categorie Vetrine">
      {([["", "Tutte"], ...categories] as const).map(([key, name]) =>
        <button type="button" key={key} aria-pressed={category === key} onClick={() => setCategory(key)}>{name}</button>)}
    </div>
    {filtered.length ? <div className={s.cards}>{filtered.map((offer) => card(offer, false))}</div> :
      <p>Nessuna offerta valida per questa categoria.</p>}
    {active && <dialog className={s.modal} ref={dialog} aria-labelledby="dettaglio-vetrina" onClose={() => setSelection(null)}>
      <span className={s.tag}>{label(active.record)}</span>
      <ProductImage offer={active} />
      {active.note && <small>{active.note}</small>}
      <h2 id="dettaglio-vetrina">{active.title}</h2>
      <p>Il prezzo è sceso del <b>{new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 1 })
        .format((active.prior - active.total) / active.prior)}</b> rispetto al minimo precedente per questa variante.</p>
      <div className={s.row}>Ultimo prezzo rilevato <b>{price(active.total)}</b></div>
      <div className={s.row}>Minimo precedente <b>{price(active.prior)}</b></div>
      <div className={s.row}>Differenza <b>{price(active.prior - active.total)}</b></div>
      {href && <a className={s.amazon} href={href} rel="sponsored noreferrer">Vedi su Amazon</a>}
      {href && <small className={s.affiliate}>In qualità di Affiliato Amazon io ricevo un guadagno dagli acquisti idonei.</small>}
      <button type="button" className={s.close} onClick={() => dialog.current?.close()}>Chiudi</button>
    </dialog>}
  </section>;
}
