import { buildAmazonAffiliateProductUrl } from "./amazonAffiliateLink";
import type { HomeOffer } from "./showcaseHome";

const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer" };

function terms(offer: HomeOffer) {
  return JSON.stringify([offer.title, offer.total, offer.prior, offer.record, offer.image, offer.note]);
}

export function showcaseAmazonPath(offer: HomeOffer, top: boolean) {
  const params = new URLSearchParams({ asin: offer.asin, terms: terms(offer), view: top ? "top" : "category" });
  return "/api/showcase/amazon?" + params.toString();
}

export async function resolveShowcaseAmazon(request: Request, read: () => Promise<HomeOffer[]>, clock = () => performance.now()) {
  if (request.method !== "GET") return new Response(null, { status: 405, headers });
  if (["purpose", "sec-purpose"].some((name) => /prefetch|prerender/i.test(request.headers.get(name) ?? ""))) {
    return new Response(null, { status: 204, headers });
  }
  const { searchParams } = new URL(request.url);
  const asin = searchParams.get("asin");
  const shown = searchParams.get("terms");
  const view = searchParams.get("view");
  if (!asin || !/^[A-Z0-9]{10}$/.test(asin) || !shown || (view !== "top" && view !== "category")) {
    return new Response("Collegamento non valido.", { status: 400, headers });
  }

  try {
    const start = clock();
    const offer = (await read()).find((item) => item.asin === asin);
    const elapsed = clock() - start;
    if (offer && offer.lifetime > elapsed && terms(offer) === shown &&
      (view !== "top" || (offer.top !== null && offer.topLifetime > elapsed))) {
      const destination = buildAmazonAffiliateProductUrl(offer.asin);
      if (destination) return new Response(null, { status: 303, headers: { ...headers, Location: destination } });
    }
  } catch { /* An unverifiable offer must never redirect. */ }

  return new Response("Offerta aggiornata o non disponibile. Torna alle Vetrine AFFARIO.", {
    status: 409, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" },
  });
}
