"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { buildAmazonAffiliateProductUrl } from "@/lib/amazonAffiliateLink";
import { editShowcase, renewSession, signIn, signOut, verifyMfa } from "./actions";
import type { Dashboard, Feedback, Offer, Section } from "./model";
import s from "./view.module.css";

const groups: Record<Section, string> = { published: "Pubblicati", reserve: "Riserve", opportunity: "Opportunità" };
const classes: Record<string, string> = { absolute: "Record assoluto", "365": "Record 365 giorni",
  "180": "Record 180 giorni", "90": "Record 90 giorni" };
const recordOrder: Record<string, number> = { absolute: 4, "365": 3, "180": 2, "90": 1 };
const status: Record<string, string> = { verified: "Amazon verificato", pending: "Da verificare",
  discrepancy: "Discrepanza Amazon" };
const euro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
function money(value: number | null) { return value === null ? "—" : euro.format(value / 100); }
function discount(offer: Offer) { return offer.prior && offer.price !== null ? (offer.prior - offer.price) / offer.prior : 0; }
function verified(offer: Offer, now: number) {
  return offer.commercialUntil !== null && Date.parse(offer.commercialUntil) > now;
}
function title(offer: Offer) { return offer.identity.title ?? offer.asin; }
function variant(offer: Offer) {
  return [offer.identity.brand, offer.identity.model, offer.identity.color, offer.identity.size, offer.identity.memory]
    .filter(Boolean).join(" · ");
}
function date(value: string | null) {
  return value ? new Date(value).toLocaleString("it-IT", { timeZone: "Europe/Rome", dateStyle: "short", timeStyle: "short" }) : "—";
}
function remaining(seconds: number | null, paused: boolean) {
  if (seconds === null) return "—";
  if (seconds <= 0) return "Scaduta";
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return (minutes >= 60 ? Math.ceil(minutes / 60) + " ore" : minutes + " min") + (paused ? " (in pausa)" : "");
}
const empty: Feedback = {};
function Logo() {
  return <Image src="/affario-logo.png" alt="AFFARIO" width={148} height={50} className={s.logo} priority />;
}
function Message({ value }: { value: Feedback }) {
  return value.message && <p className={value.ok ? s.success : s.notice} role="status">{value.message}</p>;
}
function Totp({ refresh = false }: { refresh?: boolean }) {
  const [value, action, pending] = useActionState(verifyMfa, empty);
  return <form action={action} className={s.form}>
    <label>Codice TOTP<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required /></label>
    <button className={s.primary} disabled={pending}>{refresh ? "Rinnova verifica MFA" : "Verifica e accedi"}</button>
    <Message value={value} />
  </form>;
}
export function Access({ pending = false, expired = false, revocation }: {
  pending?: boolean; expired?: boolean; revocation?: string | string[];
}) {
  const [state, action, submitting] = useActionState(signIn, empty);
  const [renewal, renew, renewing] = useActionState(renewSession, empty);
  return <main className={s.access}>
    <div className={s.card}>
      <Logo />
      <h1>Gestione vetrine</h1>
      {revocation === "auth-unconfirmed" && <p className={s.notice} role="status">Sessione locale rimossa e accesso amministrativo revocato. La revoca Supabase Auth non è stata confermata.</p>}
      {revocation === "admin-unconfirmed" && <p className={s.notice} role="status">Sessione locale rimossa e revoca Supabase Auth confermata. La chiusura della sessione amministrativa non è stata confermata.</p>}
      {revocation === "unconfirmed" && <p className={s.notice} role="status">Sessione locale rimossa. Non è stato possibile confermare le revoche lato server.</p>}
      {expired && <><p className={s.notice}>Sessione scaduta, revocata o servizio Test indisponibile.</p>
        <form className={s.form} action={renew}><button className={s.ghost} disabled={renewing}>Riprendi sessione</button>
          <Message value={renewal} />
        </form></>}
      {pending ? <Totp /> : <form className={s.form} action={action}>
        <label>Email<input name="email" type="email" autoComplete="username" required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        <button className={s.primary} disabled={submitting}>Accedi</button>
        <Message value={state} />
      </form>}
      {pending && <form action={signOut}><button className={s.ghost}>Annulla accesso</button></form>}
    </div>
  </main>;
}

function Action({ command, id, rev, children, label, danger, sensitive, buttonLabel }: {
  command: string; id?: string; rev?: string; children?: ReactNode; label: string; danger?: boolean;
  sensitive?: boolean; buttonLabel?: string;
}) {
  const [state, action, pending] = useActionState(editShowcase, empty);
  const router = useRouter();
  useEffect(() => { if (state.ok) router.refresh(); }, [router, state]);
  return <form action={action} className={s.form} onSubmit={(event) => {
    event.preventDefault();
    if (danger && !window.confirm("Confermi questa operazione editoriale?")) return;
    const values = new FormData(event.currentTarget);
    startTransition(() => action(values));
  }}>
    <input type="hidden" name="command" value={command} />
    {id && <input type="hidden" name="id" value={id} />}
    {rev && <input type="hidden" name="rev" value={rev} />}
    {children}
    {state.confirm && <input type="hidden" name="confirmation" value={state.confirm.token} />}
    <button className={danger ? s.danger : s.primary} disabled={pending} aria-label={buttonLabel}>{state.confirm ? "Conferma" : label}</button>
    <Message value={state} />
    {sensitive && <small>Per confermare serve una verifica MFA effettuata negli ultimi 10 minuti.</small>}
  </form>;
}

function Thumb({ offer }: { offer: Offer }) {
  const raw = offer.identity.image_url ?? "";
  const trusted = /^https:\/\/(?:m\.media-amazon\.com|images-na\.ssl-images-amazon\.com)\/images\//.test(raw);
  return <span className={s.thumb}>
    {trusted ? <Image src={raw} alt="" width={60} height={60} unoptimized referrerPolicy="no-referrer" /> :
      <span aria-hidden="true">▧</span>}
  </span>;
}

function AmazonCheck({ offer }: { offer: Offer }) {
  const link = offer.marketplace === "amazon-it" && ["clear", "editor_verified"].includes(offer.redirect)
    ? buildAmazonAffiliateProductUrl(offer.asin) : null;
  return <section className={s.block}>
    <h3>Verifica commerciale Amazon</h3>
    <p>ASIN analizzato <strong>{offer.asin}</strong> · Amazon Italia</p>
    <p>Disponibilità Keepa {offer.result === "eligible" ? "verificata all’acquisizione" : "da verificare"}.</p>
    {link ? <a className={s.amazon} href={link} target="_blank" rel="noopener noreferrer sponsored">Vedi su Amazon ↗</a> :
      <p className={s.notice}>Collegamento non utilizzabile. Stato redirect: {offer.redirect}.</p>}
    <Action command="replay" id={offer.id} rev={offer.rev} label="Verifica offerta" />
    <Action command="review" id={offer.id} rev={offer.rev} label="Registra controllo Amazon">
      <div className={s.fields}>
        <label>ASIN trovato su Amazon<input name="asin" pattern="[A-Za-z0-9]{10}" maxLength={10} required /></label>
        <label>Totale su Amazon (€)<input name="total" inputMode="decimal" placeholder="Spedizione inclusa" pattern="[0-9]{1,6}([.,][0-9]{1,2})?" /></label>
      </div>
      <label className={s.check}><input name="variant" type="checkbox" /> Prodotto, variante e immagine corrispondono</label>
      <label className={s.check}><input name="available" type="checkbox" /> Prodotto disponibile al totale indicato</label>
      <label className={s.check}><input name="redirect" type="checkbox" /> Amazon rimanda a un altro prodotto</label>
      <small>Lascia vuoto il totale se Amazon non mostra un prezzo.</small>
    </Action>
  </section>;
}

function OfferDetails({ offer, data, onClose, now }: { offer: Offer; data: Dashboard; onClose: () => void; now: number }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const fresh = !!offer.validUntil && Date.parse(offer.validUntil) > now;
  const canPlace = fresh && verified(offer, now) && offer.status === "open" && offer.result === "eligible" &&
    offer.marketplace === "amazon-it" && ["clear", "editor_verified"].includes(offer.redirect);
  const canRank = canPlace && (offer.graceRemaining ?? offer.editorialRemaining ?? 0) > 0 &&
    ["absolute", "365", "180"].includes(offer.class ?? "");
  const replacements = data.offers.filter((item) => item.categoryId === offer.categoryId && item.section === "published");
  return <dialog ref={dialog} onClose={onClose} className={s.dialog}>
    <header className={s.dialogHeader}><strong>Dettaglio offerta</strong><button onClick={onClose} aria-label="Chiudi">×</button></header>
    <div className={s.dialogBody}>
      <div className={s.product}><Thumb offer={offer} /><div><h2>{title(offer)}</h2><p>{variant(offer)}</p></div></div>
      <dl className={s.metrics}>
        <div><dt>Buy Box totale</dt><dd>{money(offer.price)}</dd><dt>Spedizione</dt><dd>{money(offer.shipping)}</dd></div>
        <div><dt>Minimo precedente</dt><dd>{money(offer.prior)}</dd><dt>Media a 90 giorni</dt><dd>{money(offer.average)}</dd></div>
        <div><dt>Miglioramento</dt><dd>{(discount(offer) * 100).toFixed(1)}% · {money(offer.price !== null && offer.prior !== null ? offer.prior - offer.price : null)}</dd>
          <dt>Classe</dt><dd>{classes[offer.class ?? ""] ?? "—"}</dd></div>
      </dl>
      <p>Validità economica {date(offer.validUntil)}{fresh ? "" : " · Scaduta"} · Scadenza editoriale {remaining(offer.editorialRemaining, data.vacation)}</p>
      {offer.commercialUntil && <p>Verifica Amazon valida fino al {date(offer.commercialUntil)}</p>}
      {offer.graceRemaining !== null && <p>Termine della tolleranza {remaining(offer.graceRemaining, data.vacation)}</p>}
      {offer.top !== null && <p>Scadenza Top 5 {remaining(offer.topRemaining, data.vacation)}</p>}
      <p><strong>{status[offer.review] ?? offer.review}</strong>{offer.status === "suspended" && " · Sospesa"}</p>
      {!!offer.anomalies.length && <p className={s.notice}>Anomalie: {offer.anomalies.join(", ")}</p>}
      <AmazonCheck key={"review-" + offer.rev} offer={offer} />
      <section className={s.block}>
        <h3>Azioni editoriali</h3>
        {canPlace ? <Action command="place" id={offer.id} rev={offer.rev}
          label={offer.section === "published" || offer.section === "reserve" ? "Sposta o rinnova" : "Approva e assegna"} sensitive>
          <input type="hidden" name="positionRev" value={offer.positionRev ?? ""} />
          <div className={s.fields}>
            <label>Destinazione<select name="section" defaultValue={offer.section === "reserve" ? "reserve" : "published"}>
              {(offer.section !== "reserve" || offer.reserveRechecked) && <option value="published">Pubblicati</option>}
              <option value="reserve">Riserve</option>
            </select></label>
            <label>Posizione<select name="slot" defaultValue={offer.slot ?? 1}>{[1,2,3,4,5].map((n) => <option key={n}>{n}</option>)}</select></label>
          </div>
        </Action> : <p>Per assegnare una posizione serve una valutazione valida e la verifica Amazon corrispondente.</p>}
        {canPlace && offer.section === "reserve" && !offer.reserveRechecked && <p>Promozione disponibile dopo un nuovo ricontrollo completo.</p>}
        {canPlace && offer.reserveRechecked && offer.positionRev && replacements.length > 0 &&
          <Action command="replace" id={offer.id} rev={offer.rev} label="Sostituisci pubblicato" danger sensitive>
            <input type="hidden" name="positionRev" value={offer.positionRev} />
            <label>Offerta da ritirare<select name="previous" required defaultValue=""><option value="">Seleziona</option>
              {replacements.map((item) => <option key={item.id} value={[item.id,item.rev,item.positionRev].join(":")}>
                {item.slot} · {title(item)}
              </option>)}
            </select></label>
          </Action>}
        {offer.section === "published" && offer.positionId && offer.positionRev && (canRank || offer.top !== null) &&
          <Action command="top" id={offer.positionId} rev={offer.positionRev} label="Salva Top 5">
            <label>Posizione Top 5<select name="rank" defaultValue={offer.top ?? 0}>
              <option value="0">Fuori dalla Top 5</option>
              {canRank && [1,2,3,4,5].map((n) => <option key={n}>{n}</option>)}
            </select></label>
          </Action>}
        <details><summary>Sospensione, ritiro ed esclusioni</summary>
          {offer.status === "open" && <Action command="suspend" id={offer.id} rev={offer.rev} label="Sospendi offerta" danger>
            <label>Motivo<input name="reason" maxLength={160} required /></label>
          </Action>}
          <Action command="withdraw" id={offer.id} rev={offer.rev} label="Ritira offerta" danger>
            <label>Motivo<input name="reason" maxLength={160} required /></label>
          </Action>
          <Action command="exclude" id={offer.id} rev={offer.rev} label="Escludi" danger sensitive>
            <input type="hidden" name="configRev" value={data.configRev} />
            <label>Ambito<select name="scope"><option value="offer">Offerta</option><option value="identity">Prodotto</option>
              {offer.family && <option value="family">Famiglia</option>}</select></label>
            <label>Motivo<input name="reason" maxLength={160} required /></label>
          </Action>
        </details>
      </section>
    </div>
  </dialog>;
}

function Rows({ offers, select, now, reorder = false }: {
  offers: Offer[]; select: (id: string) => void; now: number; reorder?: boolean;
}) {
  return <>
    <div className={s.columns} aria-hidden="true"><span>Prodotto</span><span>Buy Box</span><span>Minimo precedente</span><span>Convenienza</span><span>Stato</span><span /></div>
    {offers.map((offer, index) => <div key={offer.id} className={s.rowGroup}><button className={s.row} onClick={() => select(offer.id)}>
      <span className={s.product}><Thumb offer={offer} /><span><strong>{title(offer)}</strong><small>{variant(offer)} · {offer.asin}</small></span></span>
      <span><small className={s.mobileLabel}>Buy Box</small><strong>{money(offer.price)}</strong></span>
      <span><small className={s.mobileLabel}>Minimo prec.</small>{money(offer.prior)}</span>
      <span><small className={s.mobileLabel}>Convenienza</small><strong className={s.green}>{discount(offer) > 0 ? "−" + (discount(offer) * 100).toFixed(1) + "%" : "—"}</strong>
        <small>{classes[offer.class ?? ""] ?? "—"}</small></span>
      <span className={s.rowState}>{offer.top !== null && (offer.topRemaining ?? 0) > 0 && <span className={s.badge}>Top {offer.top}</span>}
        <span className={offer.anomalies.length || offer.review === "discrepancy" ? s.warning : s.badge}>
          {offer.status === "suspended" ? "Sospesa" : !offer.validUntil || Date.parse(offer.validUntil) <= now ? "Scaduta" :
            offer.anomalies.length ? "Anomalia" : offer.review === "verified" && !verified(offer, now)
              ? "Verifica Amazon scaduta" : status[offer.review] ?? offer.review}</span></span>
      <span aria-hidden="true" className={s.arrow}>›</span>
    </button>
    {reorder && <div className={s.rowActions}>
      {([-1, 1] as const).map((direction) => {
        const other = offers[index + direction];
        if (!offer.positionId || !offer.positionRev || !other?.positionId || !other.positionRev) return null;
        const buttonLabel = (direction < 0 ? "Sposta su " : "Sposta giù ") + title(offer);
        return <Action key={direction} command="reorder_top" id={offer.positionId} rev={offer.positionRev}
          label={direction < 0 ? "↑" : "↓"} buttonLabel={buttonLabel}>
          <input type="hidden" name="other" value={other.positionId} />
          <input type="hidden" name="otherRev" value={other.positionRev} />
        </Action>;
      })}
    </div>}
    </div>)}
    {!offers.length && <p className={s.empty}>Nessun prodotto in questa vista.</p>}
  </>;
}

function Programming({ data }: { data: Dashboard }) {
  return <div className={s.program}>
    <section className={s.block}><h2>Programmazione</h2>
      <p>Ricontrollo ogni {data.refreshMinutes} minuti · Pausa 00:00–06:00, Europe/Rome</p>
      <p>Finestre di revisione {data.reviewTimes.map((time) => time.slice(0,5)).join(", ")}.</p>
      <p>Worker, scheduler e proiezione pubblica disabilitati in Test.</p>
    </section>
    <section className={s.block}><h2>Modalità ferie</h2>
      <p>{data.vacation ? "Attiva" : "Disattivata"}. Sospende le scadenze editoriali e le tolleranze.</p>
      <Action key={data.configRev} command="vacation" rev={data.configRev} label={data.vacation ? "Termina ferie" : "Attiva ferie"} sensitive>
        <input type="hidden" name="enabled" value={data.vacation ? "0" : "1"} />
      </Action>
    </section>
    <section className={s.block}><h2>Limiti per categoria</h2>
      {data.categories.map((cat) => <details key={cat.id + cat.rev}><summary>{cat.name} · {cat.published}/{cat.reserve}/{cat.opportunity}</summary>
        <Action command="limits" id={cat.id} rev={cat.rev} label="Aggiorna limiti" sensitive>
          <div className={s.fields}>{(["published","reserve","opportunity"] as const).map((group) =>
            <label key={group}>{groups[group]}<input name={group} type="number" min={0} max={5} defaultValue={cat[group]} required /></label>)}
            <label>Soglia media (€ in centesimi)<input name="minimum" type="number" min={0} max={99999999} defaultValue={cat.minimum} required /></label></div>
        </Action>
      </details>)}
    </section>
    <section className={s.block}><h2>Esclusioni attive</h2>
      {!data.exclusions.length && <p>Nessuna esclusione attiva.</p>}
      {data.exclusions.map((item) => <details key={item.id}><summary>{item.reference} · {item.reason}</summary>
        <Action command="end_exclusion" id={item.id} rev={item.rev} label="Rimuovi esclusione" danger />
      </details>)}
    </section>
  </div>;
}

export function DashboardView({ data }: { data: Dashboard }) {
  const [tab, setTab] = useState("Vetrine");
  const [category, setCategory] = useState("all");
  const [section, setSection] = useState<Section | "all">("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("section");
  const [notification, setNotification] = useState(false);
  const [mfa, setMfa] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [now, setNow] = useState(() => Date.parse(data.serverAt));
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(interval);
  }, []);
  const elapsed = data.vacation ? 0 : Math.max(0, Math.floor((now - Date.parse(data.serverAt)) / 1_000));
  const offers = data.offers.map((item) => ({
    ...item, editorialRemaining: item.editorialRemaining === null ? null : item.editorialRemaining - elapsed,
    graceRemaining: item.graceRemaining === null ? null : item.graceRemaining - elapsed,
    topRemaining: item.topRemaining === null ? null : item.topRemaining - elapsed,
  }));
  const offer = offers.find((item) => item.id === selected);
  const cat = data.categories.find((item) => item.id === category);
  const categoryOffers = category === "all" ? offers : offers.filter((item) => item.categoryId === category);
  const visible = categoryOffers.filter((item) =>
    (section === "all" || item.section === section) &&
    (title(item) + " " + variant(item) + " " + item.asin).toLocaleLowerCase("it").includes(query.trim().toLocaleLowerCase("it")));
  if (sort === "discount") visible.sort((a, b) => discount(b) - discount(a));
  if (sort === "price") visible.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
  if (sort === "record") visible.sort((a, b) => (recordOrder[b.class ?? ""] ?? 0) - (recordOrder[a.class ?? ""] ?? 0));
  const publishedTotal = data.categories.reduce((total, item) => total + item.publishedCount, 0);
  const capacityTotal = data.categories.reduce((total, item) => total + item.published, 0);
  const top = offers.filter((item) => item.section === "published" && item.top !== null && (item.topRemaining ?? 0) > 0 &&
    (item.graceRemaining ?? item.editorialRemaining ?? 0) > 0 &&
    verified(item, now)).sort((a, b) => (a.top ?? 0) - (b.top ?? 0));
  return <main className={s.shell}>
    <header className={s.header}><div className={s.headerInner}>
      <Logo />
      <nav aria-label="Area amministrativa">{["Vetrine","Top 5","Programmazione"].map((item) =>
        <button key={item} type="button" aria-current={tab === item ? "page" : undefined} onClick={() => setTab(item)}>{item}</button>)}</nav>
      <div className={s.headerActions}>
        <button className={s.ghost} aria-expanded={notification} onClick={() => {setNotification(!notification); setMfa(false);}}>
          Notifiche {data.notifications.filter((item) => !item.acknowledged).length}
        </button>
        <button className={s.ghost} aria-expanded={mfa} onClick={() => {setMfa(!mfa); setNotification(false);}}>MFA</button>
        <form action={signOut}><button className={s.ghost}>Esci</button></form>
      </div>
    </div></header>
    <div className={s.wrap}>
      {(mfa || notification) && <section className={s.toolbarPanel}>
        {mfa ? <><h2>Verifica MFA</h2><Totp refresh /></> : <><h2>Notifiche amministrative</h2>
          {!data.notifications.length && <p>Nessuna notifica aperta.</p>}
          {data.notifications.map((item) => <details key={item.id + item.rev}><summary>{item.type} · {item.severity} · {item.occurrences}</summary>
            {!item.acknowledged && <Action command="notification" id={item.id} rev={item.rev} label="Segna come letta" />}
            <Action command="notification" id={item.id} rev={item.rev} label="Risolvi notifica"><input type="hidden" name="resolve" value="on" /></Action>
          </details>)}
        </>}
      </section>}
      <div className={s.heading}><h1>{tab === "Vetrine" ? "Gestione vetrine" : tab}</h1><span className={s.badge}>Ambiente Test</span></div>
      {tab === "Vetrine" ? <div className={s.layout}>
        <aside className={s.sidebar}>
          <div className={s.card}><h2>Categorie</h2><div className={s.categories}>
            <button aria-pressed={category === "all"} onClick={() => setCategory("all")}>
              Tutte le categorie <small aria-label={publishedTotal + " pubblicati su " + capacityTotal}>{publishedTotal}/{capacityTotal}</small>
            </button>
            {data.categories.map((item) =>
              <button key={item.id} aria-pressed={category === item.id} onClick={() => setCategory(item.id)}>
                {item.name} <small aria-label={item.publishedCount + " pubblicati su " + item.published}>{item.publishedCount}/{item.published}</small>
              </button>)}
          </div></div>
          <div className={s.card}><h2>Budget Keepa</h2><strong>{data.spent} / {data.budgetCeiling} token</strong>
            <progress className={s.budgetProgress} aria-label="Consumo Keepa rispetto al tetto giornaliero"
              max={data.budgetCeiling} value={Math.min(data.spent, data.budgetCeiling)} />
            <p>Consumo contabilizzato oggi</p>
          </div>
        </aside>
        <section className={s.list}>
          <div className={s.listHead}><h2>{cat?.name ?? "Tutte le categorie"}</h2><div className={s.fields}>
            <input aria-label="Cerca prodotto o ASIN" placeholder="Cerca prodotto o ASIN" value={query} onChange={(e) => setQuery(e.target.value)} />
            <select aria-label="Ordina offerte" value={sort} onChange={(e) => setSort(e.target.value)}><option value="section">Ordina per posizione</option><option value="discount">Convenienza</option><option value="price">Prezzo</option><option value="record">Durata del record</option></select>
          </div></div>
          <div className={s.filters}>{(["all","published","reserve","opportunity"] as const).map((key) =>
            <button key={key} aria-pressed={section === key} onClick={() => setSection(key)}>
              {key === "all" ? "Tutti" : groups[key]} <span>{categoryOffers.filter((item) => key === "all" || item.section === key).length}</span>
            </button>)}</div>
          <Rows offers={visible} select={setSelected} now={now} />
        </section>
      </div> : tab === "Top 5" ? <section className={s.list}>
        <div className={s.listHead}><h2>Offerte in evidenza</h2><span>{top.length}/5</span></div>
        <Rows offers={top} select={setSelected} now={now} reorder />
        <div className={s.listHead}><h2>Pubblicati idonei</h2></div>
        <Rows offers={offers.filter((item) => item.section === "published" && !top.includes(item) &&
          (item.graceRemaining ?? item.editorialRemaining ?? 0) > 0 &&
          ["absolute","365","180"].includes(item.class ?? "") && verified(item, now))}
          select={setSelected} now={now} />
      </section> : <Programming data={data} />}
    </div>
    {offer && <OfferDetails offer={offer} data={data} now={now} onClose={() => setSelected(undefined)} />}
  </main>;
}
