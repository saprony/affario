import assert from "node:assert/strict";
import test from "node:test";

import {
  ProductAnalysisRequestError,
  formatEuroPrice,
  formatLastBuyBoxUpdate,
  getProductCardPresentation,
  getProductAnalysisPresentation,
  requestProductAnalysisOnce,
  type ProductAnalysisRequester,
} from "./productAnalysis";
import { createProductRequests } from "./productRequests";
import { getSnapshotRedirectFlag } from "../services/affarioProductLookup";
import {
  createInitialVariantSelection,
  findVariantForSelection,
  getInitialVariantAsin,
  getVariantDimensions,
  type VariantSelection,
} from "./productVariantSelection";
import type {
  AffarioProductSearchWithFallbackResult,
  AffarioPublicProductSearchFamily,
} from "../types/productSearch";
import { resolveAffarioPublicMode } from "./affarioPublicMode";
import {
  getPublicProductAnalysisData,
  type AffarioFullProductAnalysisApiData,
} from "./publicProductAnalysis";
import type { AffarioAdvice } from "../types/affarioAdvice";
import type {
  AffarioProductAnalysisData,
  AffarioSavingsPotential,
  ProductAnalysisState,
} from "../types/productAnalysis";

function createPayload(overrides?: {
  status?: "AVAILABLE" | "UNAVAILABLE";
  currentPrice?: number | null;
  priceHighlight?: AffarioAdvice["priceHighlight"];
  savingsPotential?: AffarioSavingsPotential;
}) {
  return {
    data: {
      asin: "B0FQGPJCJK",
      title: "Titolo marketplace interno",
      imageUrl: "https://example.test/analysis.jpg",
      buyBox: {
        status: overrides?.status ?? "AVAILABLE",
        currentPrice: overrides?.currentPrice ?? 1169,
        price: 999,
        currency: "EUR",
      },
      lastBuyBoxUpdate: "2026-08-24T08:05:00.000Z",
      lastKeepaCheckAt: "2026-08-24T09:05:00.000Z",
      priceHistory90Days: {
        averageBuyBoxPrice: 1210.5,
        minimumBuyBoxPrice: 1099,
        currency: "EUR",
      },
      advice: {
        status: "AVAILABLE",
        score: 84,
        label: "Ottimo momento",
        message:
          "Il prezzo attuale è molto vicino ai minimi recenti e sotto la media degli ultimi 90 giorni.",
        tone: "POSITIVE",
        recommendation: "BUY_NOW",
        priceHighlight:
          overrides?.priceHighlight ?? "LOWEST_12_MONTHS",
      },
      savingsPotential:
        overrides?.savingsPotential ??
        ({
          status: "AVAILABLE",
          amount: 150,
          targetPrice: 1_150,
          message:
            "Stima basata sui prezzi favorevoli realmente osservati negli ultimi 90 giorni.",
        } as const),
      source: "DATABASE_CACHE",
      cacheHit: true,
    },
  };
}

const phoneFamily: AffarioPublicProductSearchFamily = {
  familyId: "phone",
  title: "Phone",
  model: null,
  brand: null,
  parentAsin: null,
  representativeAsin: "B0FQGPJCJK",
  imageUrl: "https://example.test/family.jpg",
  variants: [
    { asin: "B0FQGPJCJK", attributes: { Color: "Blu" } },
    { asin: "B0OTHER002", attributes: { Color: "Nero" } },
  ],
  availabilityStatus: "AVAILABLE",
  lowestCurrentBuyBoxAsin: "B0FQGPJCJK",
  lowestCurrentBuyBoxPriceCents: 90_000,
};

test("da Nero 256 GB a 512 GB senza colore non ripristina i dati della famiglia", async () => {
  const variants = [
    { asin: phoneFamily.representativeAsin, attributes: { Size: "256 GB", Color: "Nero" }, imageUrl: null },
    { asin: "B0ORANGE01", attributes: { Size: "512 GB", Color: "Arancione" }, imageUrl: "/orange.jpg" },
    { asin: "B0BLUE0001", attributes: { Size: "512 GB", Color: "Blu" }, imageUrl: "/blue.jpg" },
  ];
  const [black, orange, blue] = variants;
  const family = { ...phoneFamily, variants };
  const states: ProductAnalysisState[] = [{ status: "idle" }];
  const requests = createProductRequests((state) => states.push(state));
  const calls: string[] = [];
  function card(selection: VariantSelection, explicitAsin: string | null = null) {
    const selected = findVariantForSelection(variants, selection, explicitAsin);
    return getProductCardPresentation(family, selected, states.at(-1)!, selection);
  }
  function analyze(asin: string) {
    return requests.analyze(family.familyId, asin, async (url) => {
      calls.push(url);
      const data = { ...createFullApiData(), asin };
      if (asin === blue.asin) {
        data.imageUrl = blue.imageUrl;
        data.buyBox = { ...data.buyBox, status: "UNAVAILABLE", currentPrice: null };
      }
      return { ok: true, json: async () => ({ data }) };
    });
  }

  assert.deepEqual(card({}), {
    analysis: null, imageUrl: family.imageUrl, availability: "AVAILABLE", price: "Da 900,00 €",
  });
  const initial = createInitialVariantSelection(black.asin, variants, getVariantDimensions(variants));
  const asin = getInitialVariantAsin(black.asin, variants);
  assert.equal(card(initial, asin).price, "900,00 €");
  assert.deepEqual(calls, []);
  await analyze(black.asin);
  assert.equal(card(initial, asin).analysis?.status, "success");

  const partial = { Size: "512 GB" };
  assert.equal(findVariantForSelection(variants, partial), null);
  const empty = { analysis: null, imageUrl: null, availability: null, price: null };
  assert.deepEqual(card(partial), empty);
  requests.changeVariant(family.familyId);
  assert.deepEqual(card(partial), empty);
  assert.deepEqual(card(orange.attributes), {
    analysis: null, imageUrl: orange.imageUrl, availability: "UNKNOWN", price: null,
  });
  assert.equal(card(blue.attributes).imageUrl, blue.imageUrl);
  assert.deepEqual(calls, [`/api/products/${black.asin}`]);
  await analyze(blue.asin);
  const unavailable = card(blue.attributes);
  assert.equal(unavailable.availability, "UNAVAILABLE");
  assert.equal(unavailable.price, null);
  assert.equal(unavailable.imageUrl, blue.imageUrl);
  assert.deepEqual(card({ Size: "256 GB" }), {
    analysis: null, imageUrl: null, availability: "AVAILABLE", price: "900,00 €",
  });
  assert.deepEqual(calls, [`/api/products/${black.asin}`, `/api/products/${blue.asin}`]);
});

test("FULL sostituisce il pre-check e scarta prezzo, storico e CTA di altre varianti", async () => {
  const [first, second] = phoneFamily.variants;
  const { familyId } = phoneFamily;
  const before = getProductCardPresentation(phoneFamily, first, { status: "idle" });
  assert.equal(before.price, "900,00 €");
  assert.equal(before.imageUrl, null);
  const data = await requestProductAnalysisOnce(first.asin, { inFlight: false }, async () => ({
    ok: true, json: async () => ({ data: createFullApiData() }),
  }));
  assert.ok(data && data.publicMode === "full");
  const state = { status: "success" as const, familyId, asin: first.asin, data };
  const card = getProductCardPresentation(phoneFamily, first, state);
  assert.equal(card.price, "1.300,00 €");
  assert.equal(card.imageUrl, "https://example.test/product.jpg");
  assert.equal(card.availability, "AVAILABLE");
  assert.equal(card.analysis, state);
  const presentation = getProductAnalysisPresentation(data);
  assert.equal(card.price, presentation.currentPrice);
  assert.equal(presentation.minimum90Days, "1.099,87 €");
  assert.equal(presentation.amazonCta?.url, "https://www.amazon.it/dp/B0FQGPJCJK?tag=affario-21");

  for (const stale of [state, { ...state, asin: second.asin }]) {
    const changed = getProductCardPresentation(phoneFamily, second, stale);
    assert.equal(changed.analysis, null);
    assert.equal(changed.imageUrl, null);
    assert.equal(changed.price, null);
    assert.equal(changed.availability, "UNKNOWN");
  }
});

test("senza Buy Box e immagine FULL la scheda non ripristina i dati di famiglia", async () => {
  const [first] = phoneFamily.variants;
  const payload = createFullApiData();
  const data = await requestProductAnalysisOnce(first.asin, { inFlight: false }, async () => ({
    ok: true,
    json: async () => ({
      data: {
        ...payload,
        imageUrl: null,
        buyBox: { ...payload.buyBox, status: "UNAVAILABLE", currentPrice: null },
      },
    }),
  }));
  assert.ok(data && data.publicMode === "full");
  const unavailable = getProductCardPresentation(phoneFamily, first, {
    status: "success", familyId: phoneFamily.familyId, asin: first.asin, data,
  });
  assert.equal(unavailable.price, null);
  assert.equal(unavailable.imageUrl, null);
  assert.equal(unavailable.availability, "UNAVAILABLE");
  assert.equal(getProductAnalysisPresentation(data).currentPrice, null);
});

test("il cambio A → B rimuove subito la CTA e la nuova analisi usa solo l'ASIN B", async () => {
  const { familyId, variants: [first, second] } = phoneFamily;
  const states: ProductAnalysisState[] = [];
  const requests = createProductRequests((state) => states.push(state));
  const currentCard = (variant: typeof first) =>
    getProductCardPresentation(phoneFamily, variant, states.at(-1)!);
  const payload = createFullApiData();
  await requests.analyze(familyId, first.asin, async () => ({
    ok: true, json: async () => ({ data: payload }),
  }));
  const previous = currentCard(first).analysis;
  assert.ok(previous?.status === "success");
  assert.equal(getProductAnalysisPresentation(previous.data).amazonCta?.url,
    "https://www.amazon.it/dp/B0FQGPJCJK?tag=affario-21");

  requests.changeVariant(familyId);
  assert.equal(states.at(-1)?.status, "idle");
  assert.equal(currentCard(first).analysis, null);
  assert.equal(currentCard(second).analysis, null);
  const pending = Promise.withResolvers<unknown>();
  const next = requests.analyze(familyId, second.asin, async () => ({
    ok: true, json: () => pending.promise,
  }));
  assert.equal(currentCard(second).analysis?.status, "loading");
  pending.resolve({
    data: {
      ...payload,
      asin: second.asin,
      imageUrl: "https://example.test/black.jpg",
      buyBox: { ...payload.buyBox, currentPrice: 985 },
      priceHistory90Days: { ...payload.priceHistory90Days, minimumBuyBoxPrice: 980 },
    },
  });
  await next;
  const card = currentCard(second);
  assert.ok(card.analysis?.status === "success");
  const presentation = getProductAnalysisPresentation(card.analysis.data);
  assert.equal(card.imageUrl, "https://example.test/black.jpg");
  assert.equal(card.price, "985,00 €");
  assert.equal(card.price, presentation.currentPrice);
  assert.equal(presentation.minimum90Days, "980,00 €");
  assert.equal(presentation.amazonCta?.url, "https://www.amazon.it/dp/B0OTHER002?tag=affario-21");
  assert.equal(currentCard(first).analysis, null);
});

test("la risposta API per un ASIN diverso viene rifiutata", async () => {
  const states: ProductAnalysisState[] = [];
  const requests = createProductRequests((state) => states.push(state));
  await requests.analyze("phone", "B0OTHER002", async () => ({
    ok: true, json: async () => createPayload(),
  }));
  assert.deepEqual(states.map(({ status }) => status), ["loading", "error"]);
  const card = getProductCardPresentation(phoneFamily, phoneFamily.variants[1], states[1]);
  assert.ok(card.analysis?.status === "error");
  assert.equal("data" in card.analysis, false);
  assert.equal(card.imageUrl, null);
  assert.equal(card.price, null);
});

test("A → B → A ignora successi ed errori tardivi e mantiene il blocco del doppio clic", async () => {
  const states: ProductAnalysisState[] = [];
  const requests = createProductRequests((state) => states.push(state));
  const [first, second] = phoneFamily.variants;
  const pending = Array.from({ length: 3 }, () => Promise.withResolvers<unknown>());
  const calls: string[] = [];
  const requester: ProductAnalysisRequester = async (url) => {
    const response = pending[calls.length];
    calls.push(url);
    return { ok: true, json: () => response.promise };
  };
  requests.changeVariant("phone");
  assert.equal(calls.length, 0);
  const oldA = requests.analyze("phone", first.asin, requester);
  await requests.analyze("phone", first.asin, requester);
  requests.changeVariant("phone");
  const oldB = requests.analyze("phone", second.asin, requester);
  requests.changeVariant("phone");
  const newA = requests.analyze("phone", first.asin, requester);
  pending[0].resolve(createPayload({ currentPrice: 100 }));
  await oldA;
  await requests.analyze("phone", first.asin, requester);
  assert.deepEqual(calls, [first, second, first].map(({ asin }) => `/api/products/${asin}`));
  pending[2].resolve(createPayload({ currentPrice: 200 }));
  await newA;
  pending[1].reject(new Error("late error"));
  await oldB;
  assert.deepEqual(states.map(({ status }) => status), [
    "loading", "idle", "loading", "idle", "loading", "success",
  ]);
  const final = states.at(-1);
  assert.ok(final?.status === "success" && final.data.publicMode === "full");
  assert.equal(final.data.buyBox.currentPrice, 200);
});

test("la ricerca più recente invalida l'analisi e scarta risultati ed errori obsoleti", async () => {
  const states: ProductAnalysisState[] = [];
  const requests = createProductRequests((state) => states.push(state));
  const delayed = Promise.withResolvers<unknown>();
  const analysis = requests.analyze("phone", "B0FQGPJCJK", async () => ({
    ok: true, json: () => delayed.promise,
  }));
  const pending = Array.from({ length: 3 }, () =>
    Promise.withResolvers<AffarioProductSearchWithFallbackResult>()
  );
  const accepted: string[] = [];
  let count = 0;
  const search = (query: string) => requests.search(
    query,
    () => pending[count++].promise,
    (result) => accepted.push(result.query),
    () => accepted.push("error")
  );
  const first = search("first");
  await search("first");
  const second = search("second");
  const third = search("third");
  assert.equal(count, 3);
  const result = {
    query: "third", source: "KEEPA", status: "NO_MATCHES", families: [],
  } as const;
  pending[2].resolve(result);
  await third;
  pending[1].reject(new Error("late error"));
  pending[0].resolve({ ...result, query: "first" });
  delayed.resolve(createPayload());
  await Promise.all([first, second, analysis]);
  assert.deepEqual(accepted, ["third"]);
  assert.equal(states.at(-1)?.status, "idle");
});

test("una doppia azione durante il loading produce una sola richiesta", async () => {
  let requests = 0;
  let resolveRequest!: (value: ReturnType<typeof createPayload>) => void;
  const payloadPromise = new Promise<ReturnType<typeof createPayload>>(
    (resolve) => {
      resolveRequest = resolve;
    }
  );
  const requester: ProductAnalysisRequester = async (input) => {
    requests += 1;
    assert.equal(input, "/api/products/B0FQGPJCJK");

    return {
      ok: true,
      json: () => payloadPromise,
    };
  };
  const gate = { inFlight: false };
  const firstRequest = requestProductAnalysisOnce(
    "B0FQGPJCJK",
    gate,
    requester
  );
  const duplicateRequest = requestProductAnalysisOnce(
    "B0FQGPJCJK",
    gate,
    requester
  );

  assert.ok(firstRequest);
  assert.equal(duplicateRequest, null);
  assert.equal(requests, 1);

  resolveRequest(createPayload());
  const result = await firstRequest;

  assert.equal(result.asin, "B0FQGPJCJK");
  assert.equal(gate.inFlight, false);
});

test("mantiene il riconoscimento da quando disponibile nella presentazione", async () => {
  const requester: ProductAnalysisRequester = async () => ({
    ok: true,
    json: async () =>
      createPayload({ priceHighlight: "LOWEST_SINCE_AVAILABLE" }),
  });
  const result = await requestProductAnalysisOnce(
    "B0FQGPJCJK",
    { inFlight: false },
    requester
  );

  assert.ok(result);
  assert.equal(
    result.advice.priceHighlight,
    "LOWEST_SINCE_AVAILABLE"
  );
  assert.equal(
    getProductAnalysisPresentation(result).advice.priceHighlight,
    "LOWEST_SINCE_AVAILABLE"
  );
});

test("espone al client soltanto i dati necessari alla presentazione", async () => {
  const requester: ProductAnalysisRequester = async () => ({
    ok: true,
    json: async () => createPayload(),
  });
  const result = await requestProductAnalysisOnce(
    "B0FQGPJCJK",
    { inFlight: false },
    requester
  );

  assert.ok(result);
  assert.deepEqual(Object.keys(result).sort(), [
    "advice",
    "asin",
    "buyBox",
    "imageUrl",
    "isRedirectASIN",
    "lastBuyBoxUpdate",
    "priceHistory90Days",
    "publicMode",
    "savingsPotential",
  ]);
  assert.equal("lastKeepaCheckAt" in result, false);
  assert.equal("source" in result, false);
  assert.equal("cacheHit" in result, false);

  const presentation = getProductAnalysisPresentation(result);

  assert.equal(
    presentation.amazonCta?.url,
    "https://www.amazon.it/dp/B0FQGPJCJK?tag=affario-21"
  );
  assert.equal(presentation.amazonCta?.label, "Compra ora su Amazon");
  assert.equal(
    presentation.advice.priceHighlight,
    "LOWEST_12_MONTHS"
  );
  assert.deepEqual(presentation.savingsPotential, {
    amount: "150,00 €",
    targetPrice: "1.150,00 €",
    message:
      "Stima basata sui prezzi favorevoli realmente osservati negli ultimi 90 giorni.",
    prominence: "SUBTLE",
  });
  assert.equal(
    presentation.amazonCta?.label.includes(result.asin),
    false
  );
});

test("la CTA Amazon resta disponibile per ogni raccomandazione senza mostrare l'ASIN", () => {
  const baseData = {
    publicMode: "full" as const,
    isRedirectASIN: null,
    imageUrl: null,
    asin: "B0FQGPJCJK",
    buyBox: { status: "AVAILABLE" as const, currentPrice: 1169 },
    lastBuyBoxUpdate: "2026-08-24T08:05:00.000Z",
    priceHistory90Days: {
      averageBuyBoxPrice: 1242.53,
      minimumBuyBoxPrice: 1169,
    },
    savingsPotential: {
      status: "AVAILABLE" as const,
      amount: 150,
      targetPrice: 1_150,
      message:
        "Stima basata sui prezzi favorevoli realmente osservati negli ultimi 90 giorni.",
    },
  };
  const cases: Array<{
    advice: AffarioAdvice;
    expectedPriority: "PRIMARY" | "SUPPORTING" | "NEUTRAL" | null;
    expectedSavingsProminence:
      | "SUBTLE"
      | "STANDARD"
      | "PROMINENT"
      | null;
  }> = [
    {
      advice: {
        status: "AVAILABLE",
        score: 100,
        label: "Ottimo momento",
        message: "Prezzo al minimo.",
        tone: "POSITIVE",
        recommendation: "BUY_NOW",
        priceHighlight: null,
      },
      expectedPriority: "PRIMARY",
      expectedSavingsProminence: "SUBTLE",
    },
    {
      advice: {
        status: "AVAILABLE",
        score: 79,
        label: "Buon prezzo",
        message: "Prezzo sotto la media.",
        tone: "POSITIVE",
        recommendation: "BUY",
        priceHighlight: null,
      },
      expectedPriority: "SUPPORTING",
      expectedSavingsProminence: "SUBTLE",
    },
    {
      advice: {
        status: "AVAILABLE",
        score: 50,
        label: "Prezzo nella media",
        message: "Prezzo in linea con la media.",
        tone: "NEUTRAL",
        recommendation: "NEUTRAL",
        priceHighlight: null,
      },
      expectedPriority: "NEUTRAL",
      expectedSavingsProminence: "STANDARD",
    },
    {
      advice: {
        status: "AVAILABLE",
        score: 49,
        label: "Conviene aspettare",
        message: "Prezzo sopra la media.",
        tone: "NEGATIVE",
        recommendation: "WAIT",
        priceHighlight: null,
      },
      expectedPriority: "NEUTRAL",
      expectedSavingsProminence: "PROMINENT",
    },
    {
      advice: {
        status: "INSUFFICIENT_DATA",
        score: null,
        label: "Storico ancora insufficiente",
        message:
          "Questa variante non ha ancora abbastanza dati di prezzo per permettere ad AFFARIO di esprimere un consiglio affidabile.",
        tone: "MUTED",
        recommendation: "NONE",
        priceHighlight: null,
      },
      expectedPriority: "NEUTRAL",
      expectedSavingsProminence: null,
    },
  ];

  for (const {
    advice,
    expectedPriority,
    expectedSavingsProminence,
  } of cases) {
    const presentation = getProductAnalysisPresentation({
      ...baseData,
      advice,
    } satisfies AffarioProductAnalysisData);

    assert.equal(presentation.amazonCta?.priority ?? null, expectedPriority);
    assert.equal(
      presentation.savingsPotential?.prominence ?? null,
      expectedSavingsProminence
    );
    assert.deepEqual(presentation.advice, advice);
    assert.equal(
      presentation.amazonCta?.label.includes(baseData.asin) ?? false,
      false
    );
  }
});

test("NOT_APPLICABLE non espone importo o target consumer", () => {
  const payload = createPayload({
    savingsPotential: {
      status: "NOT_APPLICABLE",
      amount: null,
      targetPrice: null,
      message: null,
    },
  }).data;
  const presentation = getProductAnalysisPresentation({
    publicMode: "full",
    isRedirectASIN: null,
    imageUrl: null,
    asin: payload.asin,
    buyBox: payload.buyBox,
    lastBuyBoxUpdate: payload.lastBuyBoxUpdate,
    priceHistory90Days: payload.priceHistory90Days,
    advice: payload.advice as AffarioAdvice,
    savingsPotential: payload.savingsPotential,
  } satisfies AffarioProductAnalysisData);

  assert.equal(presentation.savingsPotential, null);
  assert.equal(presentation.advice.recommendation, "BUY_NOW");
  assert.equal(presentation.amazonCta?.priority, "PRIMARY");
});

test("dopo un errore rilascia il loading e consente un retry volontario", async () => {
  let requests = 0;
  const gate = { inFlight: false };
  const failingRequester: ProductAnalysisRequester = async () => {
    requests += 1;

    return {
      ok: false,
      json: async () => ({
        error: {
          code: "UPSTREAM_UNAVAILABLE",
          message:
            "Il servizio è temporaneamente non disponibile. Riprova tra poco.",
        },
      }),
    };
  };

  await assert.rejects(
    requestProductAnalysisOnce(
      "B0FQGPJCJK",
      gate,
      failingRequester
    )!,
    (error: unknown) =>
      error instanceof ProductAnalysisRequestError &&
      error.message ===
        "Il servizio è temporaneamente non disponibile. Riprova tra poco."
  );

  assert.equal(requests, 1);
  assert.equal(gate.inFlight, false);

  const successfulRequester: ProductAnalysisRequester = async () => {
    requests += 1;

    return { ok: true, json: async () => createPayload() };
  };
  const voluntaryRetry = requestProductAnalysisOnce(
    "B0FQGPJCJK",
    gate,
    successfulRequester
  );

  assert.ok(voluntaryRetry);
  assert.equal((await voluntaryRetry).asin, "B0FQGPJCJK");
  assert.equal(requests, 2);
  assert.equal(gate.inFlight, false);
});

test("formatta i prezzi in euro secondo la convenzione italiana", () => {
  assert.equal(formatEuroPrice(1169), "1.169,00 €");
  assert.equal(formatEuroPrice(12.5), "12,50 €");
  assert.equal(formatEuroPrice(null), null);
});

test("formatta lastBuyBoxUpdate nella timezone Europe/Rome", () => {
  const now = new Date("2026-08-24T12:00:00.000Z");

  assert.equal(
    formatLastBuyBoxUpdate("2026-08-24T08:05:00.000Z", now),
    "Prezzo rilevato alle 10:05"
  );
  assert.equal(
    formatLastBuyBoxUpdate("2026-08-23T20:15:00.000Z", now),
    "Prezzo rilevato il 23/08 alle 22:15"
  );
  assert.equal(formatLastBuyBoxUpdate(null, now), null);
});

test("Buy Box assente non usa price, AMAZON o altri fallback per il prezzo corrente", () => {
  const data = {
    publicMode: "full" as const,
    isRedirectASIN: null,
    imageUrl: null,
    asin: "B0FQGPJCJK",
    buyBox: { status: "UNAVAILABLE" as const, currentPrice: null },
    lastBuyBoxUpdate: "2026-08-24T08:05:00.000Z",
    priceHistory90Days: {
      averageBuyBoxPrice: 1210.5,
      minimumBuyBoxPrice: 1099,
    },
    advice: {
      status: "INSUFFICIENT_DATA" as const,
      score: null,
      label: "Storico ancora insufficiente" as const,
      message:
        "Questa variante non ha ancora abbastanza dati di prezzo per permettere ad AFFARIO di esprimere un consiglio affidabile.",
      tone: "MUTED" as const,
      recommendation: "NONE" as const,
      priceHighlight: null,
    },
    savingsPotential: {
      status: "INSUFFICIENT_DATA" as const,
      amount: null,
      targetPrice: null,
      message: null,
    },
  };
  const presentation = getProductAnalysisPresentation(data);

  assert.equal(presentation.isBuyBoxAvailable, false);
  assert.equal(presentation.currentPrice, null);
  assert.equal(presentation.priceTimestamp, null);
  assert.equal(presentation.advice.status, "INSUFFICIENT_DATA");
  assert.equal(presentation.advice.score, null);
  assert.deepEqual(presentation.amazonCta, {
    url: "https://www.amazon.it/dp/B0FQGPJCJK?tag=affario-21",
    label: "Vedi questa variante su Amazon",
    priority: "NEUTRAL",
  });
  assert.equal(presentation.savingsPotential, null);
  assert.equal(presentation.minimum90Days, "1.099,00 €");
  assert.equal(presentation.average90Days, "1.210,50 €");
});

test("risolve i default production/review e development/full con override esplicito", () => {
  assert.equal(
    resolveAffarioPublicMode({ nodeEnv: "production" }),
    "review"
  );
  assert.equal(
    resolveAffarioPublicMode({ nodeEnv: "development" }),
    "full"
  );
  assert.equal(
    resolveAffarioPublicMode({
      configuredMode: "review",
      nodeEnv: "development",
    }),
    "review"
  );
  assert.equal(
    resolveAffarioPublicMode({
      configuredMode: "full",
      nodeEnv: "production",
    }),
    "full"
  );
});

function createFullApiData(): AffarioFullProductAnalysisApiData {
  const payload = createPayload().data;

  return {
    asin: payload.asin,
    isRedirectASIN: null,
    title: payload.title,
    brand: "AFFARIO Test",
    model: "MODEL-TEST",
    imageUrl: "https://example.test/product.jpg",
    color: "Verde",
    size: "128 GB",
    parentAsin: "B0PARENT01",
    buyBox: {
      status: "AVAILABLE",
      currentPrice: 1_300,
      price: 1_290,
      shipping: 10,
      total: 1_300,
      currency: "EUR",
      availabilityMessage: "Disponibile subito",
      isAmazon: true,
      isFBA: true,
      isPrimeEligible: true,
    },
    lastBuyBoxUpdate: payload.lastBuyBoxUpdate,
    priceHistory90Days: {
      averageBuyBoxPrice: 1_360.12,
      minimumBuyBoxPrice: 1_099.87,
      minimumBuyBoxPriceAt: "2026-08-01T10:00:00.000Z",
      currency: "EUR",
    },
    advice: payload.advice as AffarioAdvice,
    savingsPotential: payload.savingsPotential,
  };
}

test("il redirect in cache richiede lo stesso ASIN e la stessa acquisizione", () => {
  const asin = "B0FQG7CLN2";
  const at = "2026-12-29T15:28:15.243Z";
  const raw = { asin, requested_at: at, product_object: { asin, isRedirectASIN: true } };
  assert.equal(getSnapshotRedirectFlag(asin, at, raw), true);
  assert.equal(getSnapshotRedirectFlag(asin, at, null), null);
  assert.equal(getSnapshotRedirectFlag(asin, "2026-12-29T15:30:00Z", raw), null);
  assert.equal(getSnapshotRedirectFlag("B0FQGPJCJK", at, raw), null);
  for (const product_object of [
    { asin: "B0FQGPJCJK", isRedirectASIN: true },
    { asin }, { asin, isRedirectASIN: null }, { asin, isRedirectASIN: "false" },
  ]) {
    assert.equal(getSnapshotRedirectFlag(asin, at, { ...raw, product_object }), null);
  }
});

test("al cambio variante FULL e REVIEW sospendono solo la CTA dell'ASIN con redirect", async () => {
  const at = "2026-12-29T15:28:15.243Z";
  for (const mode of ["full", "review"] as const) {
    const states: ProductAnalysisState[] = [{ status: "idle" }];
    const requests = createProductRequests((state) => states.push(state));
    for (const [asin, flag] of [
      ["B0FQGPJCJK", false],
      ["B0FQG7CLN2", true],
      ["B0FQGDQDBG", false],
      ["B0FQGPJCJK", null],
      ["B0FQGPJCJK", undefined],
    ] as const) {
      requests.changeVariant(phoneFamily.familyId);
      assert.equal(states.at(-1)?.status, "idle");
      const isRedirectASIN = getSnapshotRedirectFlag(asin, at, {
        asin,
        requested_at: at,
        product_object: { asin, isRedirectASIN: flag },
      });
      const data = getPublicProductAnalysisData(
        { ...createFullApiData(), asin, isRedirectASIN }, mode
      );
      const payload: Partial<typeof data> = { ...data };
      if (flag === undefined) delete payload.isRedirectASIN;
      await requests.analyze(phoneFamily.familyId, asin, async () => ({
        ok: true,
        json: async () => ({ data: payload }),
      }));
      const state = states.at(-1);
      assert.ok(state?.status === "success");
      const result = state.data;
      assert.equal(result.isRedirectASIN, flag ?? null);
      assert.deepEqual(result.advice, data.advice);
      assert.deepEqual(result.savingsPotential, data.savingsPotential);
      assert.equal("buyBox" in result, mode === "full");
      const { amazonCta } = getProductAnalysisPresentation(result);
      if (flag === true) {
        assert.equal(amazonCta, null);
      } else {
        assert.equal(amazonCta?.url, `https://www.amazon.it/dp/${asin}?tag=affario-21`);
      }
    }
  }
});

test("review redige prezzo, disponibilità e storico ma conserva analisi e target", () => {
  const reviewData = getPublicProductAnalysisData(
    createFullApiData(),
    "review"
  );
  const serialized = JSON.stringify(reviewData);

  assert.deepEqual(Object.keys(reviewData).sort(), [
    "advice",
    "asin",
    "isRedirectASIN",
    "publicMode",
    "savingsPotential",
  ]);
  assert.equal(reviewData.publicMode, "review");
  assert.equal(reviewData.advice.score, 84);
  assert.equal(reviewData.advice.recommendation, "BUY_NOW");
  assert.equal(reviewData.savingsPotential.status, "AVAILABLE");
  assert.equal(reviewData.savingsPotential.targetPrice, 1_150);
  assert.doesNotMatch(
    serialized,
    /buyBox|currentPrice|availability|lastBuyBoxUpdate|priceHistory90Days|averageBuyBoxPrice|minimumBuyBoxPrice|Disponibile subito|1300|1360\.12|1099\.87/i
  );
});

test("review con storico insufficiente mostra la CTA exact ASIN e il nuovo copy", () => {
  const reviewData = getPublicProductAnalysisData(
    {
      ...createFullApiData(),
      advice: {
        status: "INSUFFICIENT_DATA",
        score: null,
        label: "Storico ancora insufficiente",
        message:
          "Questa variante non ha ancora abbastanza dati di prezzo per permettere ad AFFARIO di esprimere un consiglio affidabile.",
        tone: "MUTED",
        recommendation: "NONE",
        priceHighlight: null,
      },
      savingsPotential: {
        status: "INSUFFICIENT_DATA",
        amount: null,
        targetPrice: null,
        message: null,
      },
    },
    "review"
  );
  const presentation = getProductAnalysisPresentation(reviewData);

  assert.equal(presentation.advice.label, "Storico ancora insufficiente");
  assert.equal(
    presentation.advice.message,
    "Questa variante non ha ancora abbastanza dati di prezzo per permettere ad AFFARIO di esprimere un consiglio affidabile."
  );
  assert.deepEqual(presentation.amazonCta, {
    url: "https://www.amazon.it/dp/B0FQGPJCJK?tag=affario-21",
    label: "Vedi prezzo e disponibilità su Amazon",
    priority: "NEUTRAL",
  });
  assert.equal(presentation.currentPrice, null);
  assert.equal(presentation.minimum90Days, null);
  assert.equal(presentation.average90Days, null);
  assert.doesNotMatch(
    JSON.stringify(reviewData),
    /buyBox|currentPrice|availability|lastBuyBoxUpdate|priceHistory90Days|averageBuyBoxPrice|minimumBuyBoxPrice|Disponibile subito|1300|1360\.12|1099\.87/i
  );
});

test("non crea una CTA Amazon quando l'exact ASIN non è risolto", () => {
  const reviewData = getPublicProductAnalysisData(
    createFullApiData(),
    "review"
  );
  const presentation = getProductAnalysisPresentation({
    ...reviewData,
    asin: "",
  });

  assert.equal(presentation.amazonCta, null);
});

test("full conserva i dati raw e la CTA Amazon exact ASIN", () => {
  const source = createFullApiData();
  const fullData = getPublicProductAnalysisData(source, "full");

  assert.deepEqual(fullData, source);

  if ("publicMode" in fullData) {
    assert.fail("Il payload API full non deve cambiare contratto.");
  }

  const clientData: AffarioProductAnalysisData = {
    publicMode: "full",
    isRedirectASIN: fullData.isRedirectASIN,
    imageUrl: fullData.imageUrl,
    asin: fullData.asin,
    buyBox: {
      status: fullData.buyBox.status,
      currentPrice: fullData.buyBox.currentPrice,
    },
    lastBuyBoxUpdate: fullData.lastBuyBoxUpdate,
    priceHistory90Days: {
      averageBuyBoxPrice: fullData.priceHistory90Days.averageBuyBoxPrice,
      minimumBuyBoxPrice: fullData.priceHistory90Days.minimumBuyBoxPrice,
    },
    advice: fullData.advice,
    savingsPotential: fullData.savingsPotential,
  };
  const presentation = getProductAnalysisPresentation(clientData);

  assert.equal(presentation.currentPrice, "1.300,00 €");
  assert.equal(presentation.minimum90Days, "1.099,87 €");
  assert.equal(presentation.average90Days, "1.360,12 €");
  assert.equal(
    presentation.amazonCta?.url,
    "https://www.amazon.it/dp/B0FQGPJCJK?tag=affario-21"
  );
  assert.equal(presentation.amazonCta?.label, "Compra ora su Amazon");
});

test("il client review con analisi completa usa il DTO redatto e mantiene la CTA", async () => {
  const reviewData = getPublicProductAnalysisData(
    createFullApiData(),
    "review"
  );
  const requester: ProductAnalysisRequester = async () => ({
    ok: true,
    json: async () => ({ data: reviewData }),
  });
  const result = await requestProductAnalysisOnce(
    "B0FQGPJCJK",
    { inFlight: false },
    requester
  );

  assert.ok(result);
  assert.equal(result.publicMode, "review");
  assert.equal("buyBox" in result, false);
  assert.equal("imageUrl" in result, false);
  const card = getProductCardPresentation(phoneFamily, phoneFamily.variants[0], {
    status: "success", familyId: phoneFamily.familyId, asin: result.asin, data: result,
  });
  assert.equal(card.price, null);
  assert.equal(card.availability, "UNKNOWN");
  assert.equal(card.imageUrl, null);

  const presentation = getProductAnalysisPresentation(result);

  assert.equal(presentation.currentPrice, null);
  assert.equal(presentation.minimum90Days, null);
  assert.equal(presentation.average90Days, null);
  assert.equal(presentation.advice.score, 84);
  assert.equal(presentation.savingsPotential?.targetPrice, "1.150,00 €");
  assert.equal(
    presentation.amazonCta?.url,
    "https://www.amazon.it/dp/B0FQGPJCJK?tag=affario-21"
  );
  assert.equal(
    presentation.amazonCta?.label,
    "Vedi prezzo e disponibilità su Amazon"
  );
});
