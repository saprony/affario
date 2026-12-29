import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  findSearchVariant,
  getAffarioExternalProductFamilyRelevanceScores,
  getRequiredAsin,
  groupAffarioExternalProductCandidates,
  hasCompleteAffarioIdentityMatch,
  prepareAffarioProductSearchQuery,
  rankAffarioExternalProductFamilies,
  rankAffarioProductFamilies,
  splitAffarioProductFamilyByConsumerStyle,
} from "./affarioProductSearch";
import {
  createInitialVariantSelection,
  findVariantForSelection,
  getInitialVariantAsin,
  getVariantDimensions,
} from "./productVariantSelection";
import { getProductCardPresentation } from "./productAnalysis";
import {
  createAffarioProductSearchWithFallback,
} from "../services/affarioProductSearchWithFallback";
import {
  searchKeepaProductCandidates,
  type KeepaProductSearchProviderResult,
} from "../services/providers/keepaProductSearchProvider";
import {
  KEEPA_HTTP_TIMEOUT_MS,
  KeepaClientError,
  mapKeepaProductAvailabilityChecks,
  type KeepaProductAvailabilityCheck,
  type KeepaProductSummary,
  type KeepaUsage,
} from "../services/keepaClient";
import type {
  DistributedLease,
  DistributedLeaseClaimResult,
} from "../services/distributedLease";
import {
  createCachedProductSearchProvider,
  createProductSearchQueryHash,
  normalizeProductSearchCacheQuery,
  ProductSearchQueryCacheError,
  PRODUCT_SEARCH_QUERY_CACHE_LEASE_SECONDS,
  PRODUCT_SEARCH_QUERY_CACHE_TTL_MS,
} from "../services/productSearchQueryCache";
import {
  createProductSearchQueryCacheStore,
  PRODUCT_SEARCH_CACHE_PAYLOAD_VERSION,
  type ProductSearchCachedCandidate,
} from "../services/productSearchQueryCacheStore";
import {
  createProductSearchAvailabilityRanker,
  MIN_AVAILABLE_FAMILIES_TO_HIDE_UNAVAILABLE,
  PRODUCT_SEARCH_AVAILABILITY_MAX_AGE_MS,
  PRODUCT_SEARCH_AVAILABILITY_PRECHECK_MAX_ASINS,
  type ProductSearchAvailabilitySnapshot,
} from "../services/productSearchAvailability";
import type {
  AffarioExternalProductCandidate,
  AffarioProductSearchFamily,
  AffarioProductSearchResult,
  AffarioProductSearchVariant,
  AffarioPublicProductSearchFamily,
} from "../types/productSearch";

function variant(
  asin: string,
  style: string
): AffarioProductSearchVariant {
  return { asin, attributes: { Style: style } };
}

function candidate({
  asin,
  title,
  brand,
  model,
  parentAsin = null,
  variants = [],
}: {
  asin: string;
  title: string;
  brand: string;
  model: string;
  parentAsin?: string | null;
  variants?: readonly AffarioProductSearchVariant[];
}): AffarioExternalProductCandidate {
  return {
    asin,
    title,
    brand,
    model,
    imageUrl: null,
    parentAsin,
    attributes: {},
    categories: [],
    variants,
  };
}

function family({
  familyId,
  title,
  brand,
  model,
  representativeAsin,
  parentAsin = null,
  variants,
}: {
  familyId: string;
  title: string;
  brand: string;
  model: string;
  representativeAsin: string;
  parentAsin?: string | null;
  variants?: readonly AffarioProductSearchVariant[];
}): AffarioProductSearchFamily {
  return {
    familyId,
    title,
    brand,
    model,
    imageUrl: null,
    representativeAsin,
    parentAsin,
    variants: variants ?? [{ asin: representativeAsin, attributes: {} }],
  };
}

const PRODUCT_SEARCH_AVAILABILITY_NOW = new Date(
  "2026-11-24T12:00:00.000Z"
);

function availabilitySnapshot(
  asin: string,
  minutesBeforeNow: number,
  buyboxCurrentCents: number | null
): ProductSearchAvailabilitySnapshot {
  return {
    asin,
    requested_at: new Date(
      PRODUCT_SEARCH_AVAILABILITY_NOW.getTime() -
        minutesBeforeNow * 60 * 1_000
    ).toISOString(),
    buybox_current_cents: buyboxCurrentCents,
  };
}

function availabilityFamily(
  familyId: string,
  representativeAsin: string,
  variantAsins: readonly string[] = [representativeAsin]
): AffarioProductSearchFamily {
  return family({
    familyId,
    title: `Prodotto ${familyId}`,
    brand: "AFFARIO Test",
    model: familyId,
    representativeAsin,
    variants: variantAsins.map((asin) => ({ asin, attributes: {} })),
  });
}

function createAvailabilityRankerHarness({
  snapshots = [],
  snapshotError,
  liveChecks,
  liveError,
  liveTokensConsumed = 0,
}: {
  snapshots?: readonly ProductSearchAvailabilitySnapshot[];
  snapshotError?: Error;
  liveChecks?: readonly KeepaProductAvailabilityCheck[];
  liveError?: Error;
  liveTokensConsumed?: number;
} = {}) {
  const snapshotCalls: Array<{
    asins: readonly string[];
    requestedAtOrAfter: string;
  }> = [];
  const liveCalls: string[][] = [];
  const livePrecheckEnabled = liveChecks !== undefined || liveError !== undefined;
  const ranker = createProductSearchAvailabilityRanker({
    async loadRecentSnapshots(asins, requestedAtOrAfter) {
      snapshotCalls.push({ asins, requestedAtOrAfter });

      if (snapshotError) {
        throw snapshotError;
      }

      return snapshots;
    },
    ...(livePrecheckEnabled
      ? {
          async precheckUnknownAsins(asins: readonly string[]) {
            liveCalls.push([...asins]);

            if (liveError) {
              throw liveError;
            }

            return {
              checks: liveChecks ?? [],
              usage: keepaUsage(liveTokensConsumed),
            };
          },
        }
      : {}),
    clock: () => PRODUCT_SEARCH_AVAILABILITY_NOW,
  });

  return { liveCalls, ranker, snapshotCalls };
}

function keepaUsage(tokensConsumed: number): KeepaUsage {
  return {
    tokensConsumed,
    tokensLeft: 1_000 - tokensConsumed,
    refillIn: 1_000,
    refillRate: 10,
    tokenFlowReduction: 0,
    processingTimeInMs: 50,
  };
}

function availabilityCheck(
  asin: string,
  availabilityStatus: KeepaProductAvailabilityCheck["availabilityStatus"],
  currentBuyBoxPriceCents: number | null
): KeepaProductAvailabilityCheck {
  return {
    asin,
    availabilityStatus,
    currentBuyBoxPriceCents,
    checkedAt: PRODUCT_SEARCH_AVAILABILITY_NOW.toISOString(),
    title: `Prodotto ${asin}`,
    brand: "AFFARIO Test",
    model: asin,
    parentAsin: null,
  };
}

function getAvailabilityByFamilyId(
  families: readonly AffarioPublicProductSearchFamily[]
): ReadonlyMap<
  string,
  AffarioPublicProductSearchFamily["availabilityStatus"]
> {
  return new Map(
    families.map(({ familyId, availabilityStatus }) => [
      familyId,
      availabilityStatus,
    ])
  );
}

function localResult(
  query: string,
  families: readonly AffarioProductSearchFamily[]
): AffarioProductSearchResult {
  const preparedQuery = prepareAffarioProductSearchQuery(query);

  return {
    query: preparedQuery.normalizedQuery,
    source: "AFFARIO_CATALOG",
    status: families.length > 0 ? "MATCHES_FOUND" : "NO_LOCAL_MATCHES",
    results: families,
  };
}

function providerResult(
  query: string,
  candidates: readonly AffarioExternalProductCandidate[]
): KeepaProductSearchProviderResult {
  return {
    data: {
      query: prepareAffarioProductSearchQuery(query).normalizedQuery,
      source: "EXTERNAL_PROVIDER",
      candidates,
    },
    serverReport: {
      externalRequests: 1,
      providerCandidatesReceived: candidates.length,
      tokensConsumed: 10,
      tokensRemaining: 1_000,
    },
  };
}

function validCachedCandidate(
  overrides: Partial<AffarioExternalProductCandidate> = {}
): AffarioExternalProductCandidate {
  return {
    asin: "B000000001",
    title: "Example Phone",
    brand: "Example",
    model: "EX1",
    imageUrl: null,
    parentAsin: null,
    attributes: {},
    categories: [],
    variants: [{ asin: "B000000001", attributes: {} }],
    ...overrides,
  };
}

function validStoredCandidate(): ProductSearchCachedCandidate {
  const candidate = validCachedCandidate();

  return {
    asin: candidate.asin,
    title: candidate.title,
    brand: candidate.brand,
    model: candidate.model,
    imageUrl: candidate.imageUrl,
    parentAsin: candidate.parentAsin,
    attributes: candidate.attributes,
    variants: candidate.variants,
  };
}

function createDeferred() {
  let resolvePromise!: () => void;
  const promise = new Promise<void>((resolve) => {
    resolvePromise = resolve;
  });

  return { promise, resolve: resolvePromise };
}

function createCachedProviderHarness(input?: {
  cachedCandidates?: readonly AffarioExternalProductCandidate[] | null;
  cacheReadError?: boolean;
  cacheWriteError?: boolean;
  leaseResult?: DistributedLeaseClaimResult;
  providerCandidates?: readonly AffarioExternalProductCandidate[];
  providerError?: unknown;
  waitBeforeContentionReread?: () => Promise<void>;
}) {
  let cachedCandidates = input?.cachedCandidates ?? null;
  let cacheReads = 0;
  let cacheSaves = 0;
  let providerCalls = 0;
  let releaseCalls = 0;
  let latestSave:
    | {
        queryHash: string;
        candidates: readonly AffarioExternalProductCandidate[];
        fetchedAt: Date;
        expiresAt: Date;
      }
    | undefined;
  let claimInput:
    | {
        resourceType: string;
        resourceKey: string;
        leaseSeconds: number;
      }
    | undefined;
  const lease: DistributedLease = {
    resourceType: "keepa_product_search",
    resourceKeyHash: "a".repeat(64),
    ownerToken: "a".repeat(43),
  };
  const search = createCachedProductSearchProvider({
    async loadFresh() {
      cacheReads += 1;

      if (input?.cacheReadError) {
        throw new Error("cache read failed");
      }

      return cachedCandidates === null ? null : { candidates: cachedCandidates };
    },
    async save(saveInput) {
      cacheSaves += 1;
      latestSave = saveInput;

      if (input?.cacheWriteError) {
        throw new Error("cache write failed");
      }

      cachedCandidates = saveInput.candidates;
    },
    async searchProvider(query) {
      providerCalls += 1;

      if (input?.providerError !== undefined) {
        throw input.providerError;
      }

      return providerResult(query, input?.providerCandidates ?? []);
    },
    async tryClaim(receivedInput) {
      claimInput = receivedInput;
      return input?.leaseResult ?? { status: "acquired", lease };
    },
    async release() {
      releaseCalls += 1;
      return true;
    },
    waitBeforeContentionReread:
      input?.waitBeforeContentionReread ?? (async () => {}),
    clock: () => new Date("2026-09-08T12:00:00.000Z"),
  });

  return {
    search,
    get cacheReads() {
      return cacheReads;
    },
    get cacheSaves() {
      return cacheSaves;
    },
    get providerCalls() {
      return providerCalls;
    },
    get releaseCalls() {
      return releaseCalls;
    },
    get claimInput() {
      return claimInput;
    },
    get cachedCandidates() {
      return cachedCandidates;
    },
    get latestSave() {
      return latestSave;
    },
  };
}

test("ranking esterno conserva solo i match completi quando disponibili", () => {
  const matrixVariants = [
    variant("B0GKP9H2W1", "Matrix10 Ultra"),
    variant("B0H1JC29D3", "Matrix10 Pro"),
    variant("B0L40SPRO1", "L40s Pro Ultra"),
    variant("B0L50SPRO1", "L50s Pro Ultra"),
  ];
  const candidates = [
    candidate({
      asin: "B0GKP9H2W1",
      title:
        "dreame Matrix10 Ultra Robot Aspirapolvere Lavapavimenti, Aspir. 30.000 Pa",
      brand: "dreame",
      model: "RLX95CE",
      parentAsin: "B0GVP55112",
      variants: matrixVariants,
    }),
    candidate({
      asin: "B0H1JC29D3",
      title: "dreame Matrix10 Pro Robot Aspirapolvere Lavapavimenti",
      brand: "dreame",
      model: "RLM61HE",
      parentAsin: "B0GVP55112",
      variants: matrixVariants,
    }),
    candidate({
      asin: "B0L40SPRO1",
      title: "dreame L40s Pro Ultra Robot Aspirapolvere",
      brand: "dreame",
      model: "L40S",
      parentAsin: "B0GVP55112",
      variants: matrixVariants,
    }),
    candidate({
      asin: "B0L50SPRO1",
      title: "dreame L50s Pro Ultra Robot Aspirapolvere",
      brand: "dreame",
      model: "L50S",
      parentAsin: "B0GVP55112",
      variants: matrixVariants,
    }),
    candidate({
      asin: "B0GSWYM8Q2",
      title: "dreame X60 Pro Ultra Complete Robot Aspirapolvere",
      brand: "dreame",
      model: "RLX96DE",
      parentAsin: "B0DWXTTXND",
      variants: [variant("B0GSWYM8Q2", "X60 Pro Ultra Complete")],
    }),
    candidate({
      asin: "B0G1SM4VHK",
      title: "Accessori per Dreame L40s Pro Ultra Matrix 10 Ultra",
      brand: "Homruich",
      model: "2",
    }),
    candidate({
      asin: "B0GJD7VMPX",
      title: "ECOVACS X12 OMNICYCLONE Robot Aspirapolvere",
      brand: "ECOVACS",
      model: "X12 OmniCyclone",
    }),
  ];
  const families = groupAffarioExternalProductCandidates(candidates);
  const ranked = rankAffarioExternalProductFamilies(
    prepareAffarioProductSearchQuery("dreame matrix"),
    families
  );
  assert.deepEqual(
    ranked.map((family) => family.title),
    [
      "dreame Matrix10 Ultra Robot Aspirapolvere Lavapavimenti, Aspir. 30.000 Pa",
      "Accessori per Dreame L40s Pro Ultra Matrix 10 Ultra",
    ]
  );
  assert.deepEqual(
    ranked[0].variants.map(({ attributes }) => attributes.Style),
    ["Matrix10 Ultra", "Matrix10 Pro"]
  );
  assert.equal(
    ranked[0].variants.some(({ attributes }) =>
      /L40|L50/i.test(attributes.Style)
    ),
    false
  );
});

test("ranking esterno mette i prodotti iPhone 18 prima degli accessori pertinenti", () => {
  const families = [
    family({
      familyId: "ACCESSORY-ESR",
      title: "ESR Classic Hybrid Cover per iPhone 18 Pro",
      brand: "ESR",
      model: "Classic Hybrid 18",
      representativeAsin: "B0ESR18000",
      variants: Array.from({ length: 8 }, (_, index) => ({
        asin: `B0ESR18${String(index).padStart(3, "0")}`,
        attributes: {
          Color: `Colore ${index + 1}`,
          Style: `iPhone 18 Pro Classic Hybrid ${index + 1}`,
        },
      })),
    }),
    family({
      familyId: "ACCESSORY-QASYFANC",
      title: "Qasyfanc Magnetica Cover per iPhone 18",
      brand: "Qasyfanc",
      model: "MAGNETICA-18",
      representativeAsin: "B0QASY1801",
    }),
    family({
      familyId: "IPHONE-18-PRO",
      title: "Apple iPhone 18 Pro",
      brand: "Apple",
      model: "A3101",
      representativeAsin: "B0IPH18P01",
    }),
    family({
      familyId: "IPHONE-18-PRO-MAX",
      title: "Apple iPhone 18 Pro Max",
      brand: "Apple",
      model: "A3102",
      representativeAsin: "B0IPH18PM1",
    }),
  ];
  const ranked = rankAffarioExternalProductFamilies(
    prepareAffarioProductSearchQuery("iPhone 18"),
    families,
    null
  );
  const rankedIds = ranked.map(({ familyId }) => familyId);
  const firstAccessoryIndex = Math.min(
    rankedIds.indexOf("ACCESSORY-ESR"),
    rankedIds.indexOf("ACCESSORY-QASYFANC")
  );

  assert.deepEqual(rankedIds.slice(0, 2), [
    "IPHONE-18-PRO",
    "IPHONE-18-PRO-MAX",
  ]);
  assert.ok(firstAccessoryIndex >= 2);
  assert.equal(rankedIds.includes("ACCESSORY-ESR"), true);
  assert.equal(rankedIds.includes("ACCESSORY-QASYFANC"), true);
});

test("una query accessorio specifica continua a privilegiare la cover richiesta", () => {
  const esrCover = family({
    familyId: "ACCESSORY-ESR",
    title: "ESR Classic Hybrid Cover per iPhone 18 Pro",
    brand: "ESR",
    model: "CLASSIC-HYBRID",
    representativeAsin: "B0ESR18001",
  });
  const iphone = family({
    familyId: "IPHONE-18-PRO",
    title: "Apple iPhone 18 Pro",
    brand: "Apple",
    model: "A3101",
    representativeAsin: "B0IPH18P01",
  });
  const ranked = rankAffarioExternalProductFamilies(
    prepareAffarioProductSearchQuery("ESR Classic Hybrid Cover"),
    [iphone, esrCover],
    null
  );

  assert.equal(ranked[0].familyId, "ACCESSORY-ESR");
});

test("la prossimita dell'identita nel titolo vale per prodotti non Apple", () => {
  const accessory = family({
    familyId: "GENERIC-ACCESSORY",
    title: "CaseCo Rugged Shield compatibile con AlphaPhone 20",
    brand: "CaseCo",
    model: "RUGGED-20",
    representativeAsin: "B0ALPHAC01",
  });
  const product = family({
    familyId: "GENERIC-PRODUCT",
    title: "Example AlphaPhone 20 Pro",
    brand: "Example",
    model: "AP20-PRO",
    representativeAsin: "B0ALPHAP01",
  });
  const ranked = rankAffarioExternalProductFamilies(
    prepareAffarioProductSearchQuery("AlphaPhone 20"),
    [accessory, product],
    null
  );

  assert.deepEqual(ranked.map(({ familyId }) => familyId), [
    "GENERIC-PRODUCT",
    "GENERIC-ACCESSORY",
  ]);
});

test("ranking esterno conserva la priorita assoluta dell'ASIN esatto", () => {
  const exact = family({
    familyId: "EXACT-ASIN-FAMILY",
    title: "Example Phone",
    brand: "Example",
    model: "P1",
    representativeAsin: "B0EXACT001",
  });
  const titleMention = family({
    familyId: "ASIN-TITLE-MENTION",
    title: "CaseCo Cover compatibile con B0EXACT001",
    brand: "CaseCo",
    model: "C1",
    representativeAsin: "B0DECOY001",
  });
  const ranked = rankAffarioExternalProductFamilies(
    prepareAffarioProductSearchQuery("B0EXACT001"),
    [titleMention, exact],
    null
  );

  assert.deepEqual(ranked.map(({ familyId }) => familyId), [
    "EXACT-ASIN-FAMILY",
  ]);
});

test("ranking esterno conserva l'exact model come segnale forte", () => {
  const titleMatch = family({
    familyId: "TITLE-MATCH",
    title: "Other ZX 9000 accessorio compatibile",
    brand: "Other",
    model: "C1",
    representativeAsin: "B0TITLE001",
  });
  const exactModel = family({
    familyId: "EXACT-MODEL",
    title: "Example dispositivo premium",
    brand: "Example",
    model: "ZX 9000",
    representativeAsin: "B0MODEL001",
  });
  const ranked = rankAffarioExternalProductFamilies(
    prepareAffarioProductSearchQuery("ZX 9000"),
    [titleMatch, exactModel],
    null
  );

  assert.equal(ranked[0].familyId, "EXACT-MODEL");
});

test("una query modello generica privilegia la famiglia consumer piu ricca", () => {
  const singleListing = family({
    familyId: "POCO-X8-SINGLE",
    title: "POCO X8 Pro Max 12 GB 512 GB",
    brand: "POCO",
    model: "POCO X8 Pro Max",
    representativeAsin: "B0POCOS001",
    variants: [
      {
        asin: "B0POCOS001",
        attributes: { Memory: "12+512GB", Color: "Nero" },
      },
    ],
  });
  const completeFamily = family({
    familyId: "POCO-X8-FAMILY",
    title: "POCO X8 Pro Max",
    brand: "POCO",
    model: "25069PTEBG",
    representativeAsin: "B0POCOF001",
    variants: [
      {
        asin: "B0POCOF001",
        attributes: { Memory: "12+256GB", Color: "Nero" },
      },
      {
        asin: "B0POCOF002",
        attributes: { Memory: "12+512GB", Color: "Nero" },
      },
      {
        asin: "B0POCOF003",
        attributes: { Memory: "12+512GB", Color: "Arancione" },
      },
      {
        asin: "B0POCOF004",
        attributes: { Memory: "12+256GB", Color: "Blu" },
      },
    ],
  });
  const ranked = rankAffarioExternalProductFamilies(
    prepareAffarioProductSearchQuery("POCO X8 PRO MAX"),
    [singleListing, completeFamily],
    null
  );

  assert.deepEqual(ranked.map(({ familyId }) => familyId), [
    "POCO-X8-FAMILY",
    "POCO-X8-SINGLE",
  ]);
});

test("una query memoria specifica conserva la priorita del listing preciso", () => {
  const preciseListing = family({
    familyId: "POCO-X8-12-512",
    title: "POCO X8 Pro Max 12 GB 512 GB",
    brand: "POCO",
    model: "POCO X8 Pro Max",
    representativeAsin: "B0POCOS001",
    variants: [
      {
        asin: "B0POCOS001",
        attributes: { Memory: "12+512GB", Color: "Nero" },
      },
    ],
  });
  const genericFamily = family({
    familyId: "POCO-X8-FAMILY",
    title: "POCO X8 Pro Max",
    brand: "POCO",
    model: "25069PTEBG",
    representativeAsin: "B0POCOF001",
    variants: [
      {
        asin: "B0POCOF001",
        attributes: { Memory: "12+256GB", Color: "Nero" },
      },
      {
        asin: "B0POCOF002",
        attributes: { Memory: "12+512GB", Color: "Arancione" },
      },
    ],
  });
  const ranked = rankAffarioExternalProductFamilies(
    prepareAffarioProductSearchQuery("POCO X8 PRO MAX 12 512"),
    [genericFamily, preciseListing],
    null
  );

  assert.equal(ranked[0].familyId, "POCO-X8-12-512");
});

test("una query colore specifica conserva la priorita del listing preciso", () => {
  const orangeListing = family({
    familyId: "ALPHAPHONE-ORANGE",
    title: "Example AlphaPhone 20 Arancione",
    brand: "Example",
    model: "AP20-ORANGE",
    representativeAsin: "B0ALPHAO01",
    variants: [
      {
        asin: "B0ALPHAO01",
        attributes: { Color: "Arancione", Size: "512 GB" },
      },
    ],
  });
  const genericFamily = family({
    familyId: "ALPHAPHONE-FAMILY",
    title: "Example AlphaPhone 20",
    brand: "Example",
    model: "AP20",
    representativeAsin: "B0ALPHAF01",
    variants: [
      {
        asin: "B0ALPHAF01",
        attributes: { Color: "Nero", Size: "256 GB" },
      },
      {
        asin: "B0ALPHAF02",
        attributes: { Color: "Arancione", Size: "512 GB" },
      },
      {
        asin: "B0ALPHAF03",
        attributes: { Color: "Blu", Size: "512 GB" },
      },
    ],
  });
  const ranked = rankAffarioExternalProductFamilies(
    prepareAffarioProductSearchQuery("AlphaPhone 20 arancione"),
    [genericFamily, orangeListing],
    null
  );

  assert.equal(ranked[0].familyId, "ALPHAPHONE-ORANGE");
});

test("molte varianti accessorio non superano l'identita del prodotto", () => {
  const product = family({
    familyId: "ALPHAPHONE-PRODUCT",
    title: "AlphaPhone 20",
    brand: "Example",
    model: "AP20",
    representativeAsin: "B0ALPHAP01",
  });
  const accessory = family({
    familyId: "ALPHAPHONE-ACCESSORY",
    title: "CaseCo Rugged Shield compatibile con AlphaPhone 20",
    brand: "CaseCo",
    model: "RUGGED-20",
    representativeAsin: "B0ALPHAC01",
    variants: Array.from({ length: 24 }, (_, index) => ({
      asin: `B0AC${String(index).padStart(6, "0")}`,
      attributes: {
        Color: `Colore ${index % 8}`,
        Style: `Configurazione ${index % 6}`,
      },
    })),
  });
  const ranked = rankAffarioExternalProductFamilies(
    prepareAffarioProductSearchQuery("AlphaPhone 20"),
    [accessory, product],
    null
  );

  assert.deepEqual(ranked.map(({ familyId }) => familyId), [
    "ALPHAPHONE-PRODUCT",
    "ALPHAPHONE-ACCESSORY",
  ]);
});

test("varianti duplicate non simulano una ricchezza consumer", () => {
  const duplicatedFamily = family({
    familyId: "DUPLICATED-FAMILY",
    title: "ExamplePhone 30",
    brand: "Example",
    model: "ExamplePhone 30",
    representativeAsin: "B0DUPL0001",
    variants: Array.from({ length: 24 }, (_, index) => ({
      asin: `B0DP${String(index).padStart(6, "0")}`,
      attributes: { Memory: "12+512GB", Color: "Nero" },
    })),
  });
  const distinctFamily = family({
    familyId: "DISTINCT-FAMILY",
    title: "ExamplePhone 30",
    brand: "Example",
    model: "ExamplePhone 30",
    representativeAsin: "B0DIST0001",
    variants: [
      {
        asin: "B0DIST0001",
        attributes: { Memory: "12+256GB", Color: "Nero" },
      },
      {
        asin: "B0DIST0002",
        attributes: { Memory: "12+512GB", Color: "Blu" },
      },
    ],
  });
  const ranked = rankAffarioExternalProductFamilies(
    prepareAffarioProductSearchQuery("ExamplePhone 30"),
    [duplicatedFamily, distinctFamily],
    null
  );

  assert.deepEqual(ranked.map(({ familyId }) => familyId), [
    "DISTINCT-FAMILY",
    "DUPLICATED-FAMILY",
  ]);
});

test("suddivide Style diversi senza dipendere da marchi o modelli noti", () => {
  const variants = [
    variant("GENERIC-A1", "Alpha20 Standard"),
    variant("GENERIC-A2", "Alpha20 Plus"),
    variant("GENERIC-B1", "Beta30 Max"),
  ];
  const families = groupAffarioExternalProductCandidates([
    candidate({
      asin: "GENERIC-A1",
      title: "Example Alpha20 Standard",
      brand: "Example",
      model: "A20",
      parentAsin: "GENERIC-PARENT",
      variants,
    }),
    candidate({
      asin: "GENERIC-B1",
      title: "Example Beta30 Max",
      brand: "Example",
      model: "B30",
      parentAsin: "GENERIC-PARENT",
      variants,
    }),
  ]);

  assert.deepEqual(
    families.map(({ variants: familyVariants }) =>
      familyVariants.map(({ attributes }) => attributes.Style)
    ),
    [["Alpha20 Standard", "Alpha20 Plus"], ["Beta30 Max"]]
  );
});

test("catalogo locale ed esterno costruiscono la stessa famiglia consumer", () => {
  const variants = [
    variant("B0AQUAROLL", "Aqua10 Roller"),
    variant("B0AQUACOMP", "Aqua10 Ultra Roller Complete"),
    variant("B0AQUABLCK", "Aqua10 Ultra Roller Complete Nero"),
    variant("B0AQUATRCK", "Aqua10 Ultra Track Complete"),
    variant("B0MATRIXPR", "Matrix10 Pro"),
    variant("B0MATRIXUL", "Matrix10 Ultra"),
  ];
  const parentFamily: AffarioProductSearchFamily = {
    familyId: "GENERIC-PARENT",
    title: "Example Matrix10 Ultra aspirapolvere",
    brand: "Example",
    model: "M10",
    imageUrl: null,
    representativeAsin: "B0MATRIXUL",
    parentAsin: "GENERIC-PARENT",
    variants,
  };
  const metadataByAsin = new Map([
    [
      "B0MATRIXUL",
      {
        asin: "B0MATRIXUL",
        title: "Example Matrix10 Ultra aspirapolvere",
        brand: "Example",
        model: "M10",
        imageUrl: null,
      },
    ],
  ]);
  const localFamilies = splitAffarioProductFamilyByConsumerStyle(
    parentFamily,
    metadataByAsin
  );
  const localRanked = rankAffarioProductFamilies(
    prepareAffarioProductSearchQuery("example matrix"),
    localFamilies
  );
  const externalFamilies = groupAffarioExternalProductCandidates([
    candidate({
      asin: "B0MATRIXUL",
      title: "Example Matrix10 Ultra aspirapolvere",
      brand: "Example",
      model: "M10",
      parentAsin: "GENERIC-PARENT",
      variants,
    }),
  ]);
  const externalRanked = rankAffarioExternalProductFamilies(
    prepareAffarioProductSearchQuery("example matrix"),
    externalFamilies
  );
  const localMatrix = localRanked[0];
  const externalMatrix = externalRanked[0];
  const getVariantIdentity = (family: AffarioProductSearchFamily) =>
    family.variants
      .map(({ asin, attributes }) => ({
        asin,
        style: attributes.Style,
      }))
      .sort((left, right) => left.asin.localeCompare(right.asin));

  assert.equal(localRanked.length, 1);
  assert.equal(externalRanked.length, 1);
  assert.deepEqual(getVariantIdentity(localMatrix), [
    { asin: "B0MATRIXPR", style: "Matrix10 Pro" },
    { asin: "B0MATRIXUL", style: "Matrix10 Ultra" },
  ]);
  assert.deepEqual(
    getVariantIdentity(externalMatrix),
    getVariantIdentity(localMatrix)
  );
  assert.equal(
    localMatrix.variants.some(({ attributes }) =>
      attributes.Style.startsWith("Aqua10")
    ),
    false
  );
  assert.deepEqual(
    localFamilies
      .flatMap(({ variants: familyVariants }) => familyVariants)
      .map(({ asin }) => asin)
      .sort(),
    variants.map(({ asin }) => asin).sort()
  );
});

test("la famiglia locale iPhone resta unica con nove varianti", () => {
  const variants = Array.from({ length: 9 }, (_, index) => ({
    asin: `IPHONE-${index + 1}`,
    attributes: {
      Size: ["256 GB", "512 GB", "1 TB"][Math.floor(index / 3)],
      Color: ["Argento", "Blu profondo", "Arancione cosmico"][index % 3],
    },
  }));
  const family: AffarioProductSearchFamily = {
    familyId: "IPHONE-PARENT",
    title: "Apple iPhone 17 Pro",
    brand: "Apple",
    model: "IPHONE17PRO",
    imageUrl: null,
    representativeAsin: "IPHONE-1",
    parentAsin: "IPHONE-PARENT",
    variants,
  };
  const consumerFamilies = splitAffarioProductFamilyByConsumerStyle(
    family,
    new Map()
  );
  const ranked = rankAffarioProductFamilies(
    prepareAffarioProductSearchQuery("iphone"),
    consumerFamilies
  );

  assert.equal(consumerFamilies.length, 1);
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].variants.length, 9);
});

test("ranking locale conserva la priorita dell'ASIN esatto", () => {
  const family: AffarioProductSearchFamily = {
    familyId: "B0LOCAL001",
    title: "Prodotto locale",
    brand: "AFFARIO",
    model: "LOCAL",
    imageUrl: null,
    representativeAsin: "B0LOCAL001",
    parentAsin: null,
    variants: [
      { asin: "B0LOCAL001", attributes: {} },
      { asin: "B0LOCAL002", attributes: { Color: "Nero" } },
    ],
  };
  const ranked = rankAffarioProductFamilies(
    prepareAffarioProductSearchQuery("B0LOCAL002"),
    [family]
  );

  assert.equal(ranked[0].representativeAsin, "B0LOCAL002");
});

test("identity relevance esclude una citazione descrittiva quando esiste un match Sony reale", () => {
  const sonyVariants: readonly AffarioProductSearchVariant[] = [
    { asin: "B09Y2LL45F", attributes: { Style: "Con Custodia Rigida", Color: "Argento" } },
    { asin: "B09Y2MYL5C", attributes: { Style: "Con Custodia Rigida", Color: "Nero" } },
    { asin: "B0BXM22X99", attributes: { Style: "Con Custodia Rigida", Color: "BLU NOTTE" } },
    { asin: "B0DBLP647C", attributes: { Style: "Con Custodia Rigida", Color: "Rosa fumè" } },
    { asin: "B0F38PL24W", attributes: { Style: "Con Custodia Morbida", Color: "Nero" } },
  ];
  const sony = family({
    familyId: "B0FG8TC6HL",
    title: "Sony WH-1000XM5 Custodia Rigida | Cuffie Wireless Over-Ear",
    brand: "Sony",
    model: "WH1000XM5B.CE7",
    representativeAsin: "B09Y2MYL5C",
    parentAsin: "B0FG8TC6HL",
    variants: sonyVariants,
  });
  const ultWear = family({
    familyId: "B0CZY6Q3XK",
    title:
      "Sony ULT WEAR – Cuffie wireless con lo stesso processore delle WH-1000XM5",
    brand: "Sony",
    model: "WHULT900NB.CE7",
    representativeAsin: "B0CX1TJXKV",
    parentAsin: "B0CZY6Q3XK",
  });
  const preparedQuery = prepareAffarioProductSearchQuery(
    "Sony WH-1000XM5"
  );
  const ranked = rankAffarioProductFamilies(preparedQuery, [sony, ultWear]);

  assert.equal(hasCompleteAffarioIdentityMatch(preparedQuery, sony), true);
  assert.equal(
    hasCompleteAffarioIdentityMatch(preparedQuery, ultWear),
    false
  );
  assert.deepEqual(ranked.map(({ familyId }) => familyId), ["B0FG8TC6HL"]);
  assert.equal(ranked[0].variants.length, 5);
});

test("identity relevance riconosce modelli equivalenti senza separatori", () => {
  const preparedQuery = prepareAffarioProductSearchQuery(
    "Sony WH-1000XM5"
  );
  const compactModelFamily = family({
    familyId: "MODEL-FAMILY",
    title: "Sony cuffie premium, cancellazione del rumore",
    brand: "Sony",
    model: "WH1000XM5B.CE7",
    representativeAsin: "B0MODEL0001",
  });

  assert.equal(
    hasCompleteAffarioIdentityMatch(preparedQuery, compactModelFamily),
    true
  );
});

test("identity relevance conserva il recall quando manca un match identitario completo", () => {
  const descriptiveMatch = family({
    familyId: "DESCRIPTIVE-FAMILY",
    title: "Adattatore audio, compatibile wireless universale",
    brand: "Example",
    model: "Z1",
    representativeAsin: "B0RECALL001",
  });
  const ranked = rankAffarioExternalProductFamilies(
    prepareAffarioProductSearchQuery("wireless"),
    [descriptiveMatch]
  );

  assert.deepEqual(ranked.map(({ familyId }) => familyId), [
    "DESCRIPTIVE-FAMILY",
  ]);
});

test("provider conserva tutti i venti Product Object della singola search", async () => {
  const products: KeepaProductSummary[] = Array.from(
    { length: 20 },
    (_, index) => ({
      asin: `B${String(index).padStart(9, "0")}`,
      domainId: 8,
      title: `Example product ${index}`,
      brand: "Example",
      model: `M${index}`,
    })
  );
  let receivedQuery = "";
  let receivedContext = "";
  const result = await searchKeepaProductCandidates(
    "  Example  ",
    async (query, options) => {
      receivedQuery = query;
      receivedContext = options?.context ?? "";

      return {
        products,
        usage: {
          tokensConsumed: 10,
          tokensLeft: 990,
          refillIn: 1_000,
          refillRate: 20,
          tokenFlowReduction: 0,
          processingTimeInMs: 50,
        },
      };
    }
  );

  assert.equal(receivedQuery, "example");
  assert.equal(receivedContext, "interactive");
  assert.equal(result.serverReport.providerCandidatesReceived, 20);
  assert.equal(result.data.candidates.length, 20);
});

test("l'ASIN esterno prevale su famiglia parziale, overlap e solo rappresentante", async () => {
  const requested = "B0EXACT002";
  const sibling = "B0EXACT001";
  const provider = validCachedCandidate({
    asin: sibling,
    parentAsin: "B0PARENT01",
    variants: [{ asin: requested, attributes: {} }],
  });
  const partial = availabilityFamily("B0PARENT01", "B0OTHER001");
  const overlap = availabilityFamily("B0PARENT02", sibling);
  const representativeOnly = { ...partial, representativeAsin: requested };

  for (const local of [[], [partial], [overlap], [representativeOnly]]) {
    let calls = 0;
    const search = createAffarioProductSearchWithFallback({
      searchLocal: async (query) => localResult(query, local),
      searchProvider: async (query) => {
        calls += 1;
        return providerResult(query, [provider]);
      },
    });
    const { data, serverReport } = await search("  b0exact002 ");
    assert.equal(calls, 1);
    assert.equal(data.source, "KEEPA");
    assert.equal(serverReport.externalFamiliesReturned, 1);
    assert.equal(data.families.length, 1);
    assert.equal(findSearchVariant(data.query, data.families[0].variants)?.asin, requested);
  }
});

test("un codice B0 assente esclude le alternative e propaga gli errori tecnici", async () => {
  const query = " b0missing1 ";
  const alternative = {
    ...availabilityFamily("B0MISSING1", "B0OTHER001"),
    title: "Accessorio B0MISSING1",
    parentAsin: "B0MISSING1",
  };
  const searchLocal = async () => localResult(query, [alternative]);
  const search = createAffarioProductSearchWithFallback({
    searchLocal,
    searchProvider: async () => providerResult(query, [
      validCachedCandidate({ title: alternative.title, variants: [] }),
    ]),
  });
  const { data } = await search(query);
  assert.equal(getRequiredAsin(query), "B0MISSING1");
  assert.equal(data.status, "NO_MATCHES");
  assert.deepEqual(data.families, []);

  const failure = new Error("provider offline");
  const failedSearch = createAffarioProductSearchWithFallback({
    searchLocal,
    searchProvider: async () => { throw failure; },
  });
  await assert.rejects(failedSearch(query), failure);
});

test("smartphone conserva cinque famiglie disponibili e una indisponibile", async () => {
  const families = Array.from({ length: 6 }, (_, index) => {
    const asin = `B0PHONE00${index}`;
    return { ...availabilityFamily(asin, asin), title: "Smartphone" };
  });
  const { ranker } = createAvailabilityRankerHarness({
    snapshots: families.map(({ familyId }, index) =>
      availabilitySnapshot(familyId, 5, index === 0 ? null : 50_000)
    ),
  });

  for (const providerFails of [false, true]) {
    const search = createAffarioProductSearchWithFallback({
      searchLocal: async (query) => localResult(query, families),
      searchProvider: async (query) => {
        if (providerFails) {
          throw new Error("provider offline");
        }
        return providerResult(query, []);
      },
      rankByAvailability: ranker,
    });
    const { data } = await search("smartphone");
    assert.equal(data.families.length, 6);
    assert.equal(data.families[0].familyId, families[0].familyId);
    assert.equal(data.families[0].availabilityStatus, "UNAVAILABLE");
    assert.ok(data.families.slice(1).every(
      (family) => family.availabilityStatus === "AVAILABLE"
    ));
  }
});

test("query inviata e query normalizzata identificano la stessa variante", () => {
  const variants = [
    { asin: "B0EXACT001", attributes: {} },
    { asin: "B0EXACT002", attributes: {} },
    { asin: "A1EXACT003", attributes: {} },
  ];
  const cases = [
    ["B0EXACT002", "B0EXACT002"],
    ["b0exact002", "B0EXACT002"],
    ["  b0ExAcT002  ", "B0EXACT002"],
    ["B0EXACT002.", "B0EXACT002"],
    ["a1exact003.", "A1EXACT003"],
    ["smartphone", null],
    ["WH1000XM50", null],
    ["WH-1000XM5", null],
    ["cover B0EXACT002", null],
    ["B0EXACT002 nero", null],
    ["B0EXACT-002", null],
  ] as const;

  for (const [submittedQuery, expected] of cases) {
    const { normalizedQuery } = prepareAffarioProductSearchQuery(submittedQuery);
    const backend = findSearchVariant(normalizedQuery, variants);
    assert.equal(backend?.asin ?? null, expected, submittedQuery);
    assert.equal(getInitialVariantAsin(submittedQuery, variants), expected, submittedQuery);
    assert.equal(getRequiredAsin(submittedQuery), getRequiredAsin(normalizedQuery));
  }
});

test("dieci caratteri senza prefisso B0 restano testo salvo variante effettiva", async () => {
  const query = "smartphone";
  const phone = { ...availabilityFamily("family", "B0OTHER001"), title: query };
  const searchLocal = async () => localResult(query, [phone]);
  assert.equal(getRequiredAsin(query), null);
  const search = createAffarioProductSearchWithFallback({
    searchLocal,
    searchProvider: async () => providerResult(query, []),
  });
  assert.equal((await search(query)).data.families[0].familyId, "family");
  const fallback = createAffarioProductSearchWithFallback({
    searchLocal,
    searchProvider: async () => { throw new Error("provider offline"); },
  });
  assert.equal((await fallback(query)).data.families[0].familyId, "family");

  const exact = createAffarioProductSearchWithFallback({
    searchLocal,
    searchProvider: async () => providerResult(query, [
      validCachedCandidate({ asin: "SMARTPHONE", variants: [] }),
    ]),
  });
  const { data } = await exact(query);
  assert.equal(data.families.length, 1);
  assert.equal(data.families[0].variants[0].asin, "SMARTPHONE");
});

test("orchestrator exact ASIN locale preserva il risultato unavailable senza chiamare il provider", async () => {
  const iphoneVariants = Array.from({ length: 9 }, (_, index) => ({
    asin: `B0IPHONE0${index + 1}`,
    attributes: { Color: `Colore ${index + 1}` },
  }));
  const iphone = family({
    familyId: "IPHONE-PARENT",
    title: "Apple iPhone 17 Pro",
    brand: "Apple",
    model: "IPHONE17PRO",
    representativeAsin: iphoneVariants[0].asin,
    parentAsin: "IPHONE-PARENT",
    variants: iphoneVariants,
  });
  let providerCalls = 0;
  const availabilityHarness = createAvailabilityRankerHarness({
    snapshots: iphoneVariants.map(({ asin }) =>
      availabilitySnapshot(asin, 5, null)
    ),
  });
  const search = createAffarioProductSearchWithFallback({
    searchLocal: async (query) =>
      localResult(
        query,
        rankAffarioProductFamilies(
          prepareAffarioProductSearchQuery(query),
          [iphone]
        )
      ),
    searchProvider: async () => {
      providerCalls += 1;
      return providerResult("iphone", []);
    },
    rankByAvailability: availabilityHarness.ranker,
  });
  const result = await search(iphoneVariants[4].asin);

  assert.equal(providerCalls, 0);
  assert.equal(result.data.source, "AFFARIO_CATALOG");
  assert.equal(result.data.families[0].representativeAsin, iphoneVariants[4].asin);
  assert.equal(result.data.families[0].variants.length, 9);
  assert.equal(result.data.families[0].availabilityStatus, "UNAVAILABLE");
});

test("orchestrator espande un forte modello locale e conserva listing POCO distinti", async () => {
  const localPoco = family({
    familyId: "B0GX14PS9Y",
    title: "XIAOMI POCO X8 Pro Max",
    brand: "XIAOMI",
    model: "POCO X8 Pro MAX",
    representativeAsin: "B0GX14PS9Y",
  });
  const providerFamilyVariants: readonly AffarioProductSearchVariant[] = [
    {
      asin: "B0POCOX801",
      attributes: { Memory: "12+256 GB", Color: "Black" },
    },
    {
      asin: "B0POCOX802",
      attributes: { Memory: "12+512 GB", Color: "Blue" },
    },
    {
      asin: "B0POCOX803",
      attributes: { Memory: "16+512 GB", Color: "Silver" },
    },
  ];
  const providerCandidates = [
    candidate({
      asin: "B0GX14PS9Y",
      title: "XIAOMI POCO X8 Pro Max",
      brand: "XIAOMI",
      model: "POCO X8 Pro MAX",
    }),
    candidate({
      asin: "B0POCOX801",
      title: "POCO X8 Pro Max Smartphone",
      brand: "POCO",
      model: "POCO X8 Pro Max",
      parentAsin: "B0POCOFAM2",
      variants: providerFamilyVariants,
    }),
  ];
  let providerCalls = 0;
  const search = createAffarioProductSearchWithFallback({
    searchLocal: async (query) => localResult(query, [localPoco]),
    searchProvider: async (query) => {
      providerCalls += 1;
      return providerResult(query, providerCandidates);
    },
  });

  const result = await search("POCO X8 PRO MAX");
  const returnedFamilyIds = result.data.families.map(({ familyId }) => familyId);
  const providerFamily = result.data.families.find(
    ({ familyId }) => familyId === "B0POCOFAM2"
  );

  assert.equal(providerCalls, 1);
  assert.equal(result.data.source, "HYBRID");
  assert.equal(result.data.families.length, 2);
  assert.equal(returnedFamilyIds.includes("B0GX14PS9Y"), true);
  assert.equal(returnedFamilyIds.includes("B0POCOFAM2"), true);
  assert.equal(providerFamily?.variants.length, 3);
});

test("orchestrator espande anche un forte modello locale e preserva Sony", async () => {
  const sonyVariants: readonly AffarioProductSearchVariant[] = [
    { asin: "B09Y2LL45F", attributes: { Style: "Con Custodia Rigida", Color: "Argento" } },
    { asin: "B09Y2MYL5C", attributes: { Style: "Con Custodia Rigida", Color: "Nero" } },
    { asin: "B0BXM22X99", attributes: { Style: "Con Custodia Rigida", Color: "BLU NOTTE" } },
    { asin: "B0DBLP647C", attributes: { Style: "Con Custodia Rigida", Color: "Rosa fumè" } },
    { asin: "B0F38PL24W", attributes: { Style: "Con Custodia Morbida", Color: "Nero" } },
  ];
  const sony = family({
    familyId: "B0FG8TC6HL",
    title: "Sony WH-1000XM5 Custodia Rigida | Cuffie Wireless Over-Ear",
    brand: "Sony",
    model: "WH1000XM5B.CE7",
    representativeAsin: "B09Y2MYL5C",
    parentAsin: "B0FG8TC6HL",
    variants: sonyVariants,
  });
  const ultWear = family({
    familyId: "B0CZY6Q3XK",
    title: "Sony ULT WEAR – stesso processore delle WH-1000XM5",
    brand: "Sony",
    model: "WHULT900NB.CE7",
    representativeAsin: "B0CX1TJXKV",
  });
  let providerCalls = 0;
  const search = createAffarioProductSearchWithFallback({
    searchLocal: async (query) =>
      localResult(
        query,
        rankAffarioProductFamilies(
          prepareAffarioProductSearchQuery(query),
          [sony, ultWear]
        )
      ),
    searchProvider: async () => {
      providerCalls += 1;
      return providerResult("Sony WH-1000XM5", []);
    },
  });
  const result = await search("Sony WH-1000XM5");

  assert.equal(providerCalls, 1);
  assert.equal(result.data.source, "AFFARIO_CATALOG");
  assert.deepEqual(result.data.families.map(({ familyId }) => familyId), [
    "B0FG8TC6HL",
  ]);
  assert.equal(result.data.families[0].variants.length, 5);
});

test("orchestrator espande iphone, deduplica il locale e applica dieci solo alla fine", async () => {
  const iphoneVariants = Array.from({ length: 9 }, (_, index) => ({
    asin: `B0IPHONE0${index + 1}`,
    attributes: { Color: `Colore ${index + 1}` },
  }));
  const localIphone = family({
    familyId: "IPHONE-PARENT",
    title: "Apple iPhone 17 Pro",
    brand: "Apple",
    model: "IPHONE17PRO",
    representativeAsin: iphoneVariants[0].asin,
    parentAsin: "IPHONE-PARENT",
    variants: iphoneVariants,
  });
  const candidates = [
    candidate({
      asin: iphoneVariants[0].asin,
      title: "Provider duplicate iPhone",
      brand: "Apple",
      model: "IPHONE17PRO",
      parentAsin: "IPHONE-PARENT",
    }),
    ...Array.from({ length: 12 }, (_, index) =>
      candidate({
        asin: `B0IPHN${String(index).padStart(4, "0")}`,
        title: `Apple iPhone ${index + 1}`,
        brand: "Apple",
        model: `IPHONE${index + 1}`,
        parentAsin: `IPHONE-NEW-${index + 1}`,
      })
    ),
  ];
  let providerCalls = 0;
  const search = createAffarioProductSearchWithFallback({
    searchLocal: async (query) => localResult(query, [localIphone]),
    searchProvider: async (query) => {
      providerCalls += 1;
      return providerResult(query, candidates);
    },
  });
  const result = await search("iphone");
  const returnedLocal = result.data.families.filter(
    ({ familyId }) => familyId === localIphone.familyId
  );

  assert.equal(providerCalls, 1);
  assert.equal(result.serverReport.providerCandidatesConsidered, 13);
  assert.equal(result.data.source, "HYBRID");
  assert.equal(result.data.families.length, 10);
  assert.equal(returnedLocal.length, 1);
  assert.equal(returnedLocal[0].variants.length, 9);
});

test("orchestrator realme deduplica per familyId e ASIN overlap con precedenza locale", async () => {
  const localRealme = family({
    familyId: "B0H8YYK6JP",
    title: "realme GT 8 Pro locale",
    brand: "realme",
    model: "RMX5210",
    representativeAsin: "B0FVXS42GF",
    parentAsin: "B0H8YYK6JP",
    variants: [
      { asin: "B0FVXS42GF", attributes: { Color: "Blu" } },
      { asin: "B0FYLX6W9J", attributes: { Color: "Bianco" } },
    ],
  });
  const candidates = [
    candidate({
      asin: "B0DUPFAM01",
      title: "realme GT 8 Pro provider familyId",
      brand: "realme",
      model: "RMX5210",
      parentAsin: localRealme.familyId,
    }),
    candidate({
      asin: "B0DUPASIN1",
      title: "realme GT 8 Pro provider ASIN",
      brand: "realme",
      model: "RMX5210",
      parentAsin: "OTHER-PARENT",
      variants: [{ asin: "B0FVXS42GF", attributes: { Color: "Blu" } }],
    }),
    candidate({
      asin: "B0REALMEC71",
      title: "realme C71 Smartphone",
      brand: "realme",
      model: "C71",
      parentAsin: "REALME-C71-PARENT",
    }),
  ];
  const search = createAffarioProductSearchWithFallback({
    searchLocal: async (query) => localResult(query, [localRealme]),
    searchProvider: async (query) => providerResult(query, candidates),
  });
  const result = await search("realme");

  assert.equal(result.data.source, "HYBRID");
  assert.deepEqual(result.data.families.map(({ title }) => title), [
    "realme GT 8 Pro locale",
    "realme C71 Smartphone",
  ]);
  assert.equal(result.data.families[0].variants.length, 2);
});

test("orchestrator usa source catalogo se il provider aggiunge solo duplicati", async () => {
  const localIphone = family({
    familyId: "IPHONE-PARENT",
    title: "Apple iPhone 17 Pro",
    brand: "Apple",
    model: "IPHONE17PRO",
    representativeAsin: "B0IPHONE01",
    parentAsin: "IPHONE-PARENT",
  });
  const search = createAffarioProductSearchWithFallback({
    searchLocal: async (query) => localResult(query, [localIphone]),
    searchProvider: async (query) =>
      providerResult(query, [
        candidate({
          asin: "B0IPHDUP01",
          title: "Apple iPhone 17 Pro provider",
          brand: "Apple",
          model: "IPHONE17PRO",
          parentAsin: "IPHONE-PARENT",
        }),
      ]),
  });
  const result = await search("iphone");

  assert.equal(result.serverReport.externalRequests, 1);
  assert.equal(result.data.source, "AFFARIO_CATALOG");
  assert.deepEqual(result.data.families.map(({ familyId }) => familyId), [
    "IPHONE-PARENT",
  ]);
});

test("orchestrator valuta venti candidati e restituisce solo le dieci famiglie finali pertinenti", async () => {
  const candidates = Array.from({ length: 20 }, (_, index) =>
    candidate({
      asin: `B0CAND${String(index).padStart(4, "0")}`,
      title:
        index < 10
          ? `Unrelated device ${index}`
          : `Target product ${index}`,
      brand: index < 10 ? "Other" : "Target",
      model: `M${index}`,
      parentAsin: `CANDIDATE-PARENT-${index}`,
    })
  );
  const search = createAffarioProductSearchWithFallback({
    searchLocal: async (query) => localResult(query, []),
    searchProvider: async (query) => providerResult(query, candidates),
  });
  const result = await search("target");

  assert.equal(result.data.source, "KEEPA");
  assert.equal(result.serverReport.providerCandidatesConsidered, 20);
  assert.equal(result.data.families.length, 10);
  assert.equal(
    result.data.families.every(({ title }) => title.startsWith("Target")),
    true
  );
});

test("orchestrator degrada a un forte risultato locale se il provider fallisce", async () => {
  const localPoco = family({
    familyId: "B0GX14PS9Y",
    title: "XIAOMI POCO X8 Pro Max",
    brand: "XIAOMI",
    model: "POCO X8 Pro MAX",
    representativeAsin: "B0GX14PS9Y",
  });
  let providerCalls = 0;
  const search = createAffarioProductSearchWithFallback({
    searchLocal: async (query) => localResult(query, [localPoco]),
    searchProvider: async () => {
      providerCalls += 1;
      throw new KeepaClientError("provider unavailable", "NETWORK_ERROR");
    },
  });
  const result = await search("POCO X8 PRO MAX");

  assert.equal(providerCalls, 1);
  assert.equal(result.data.source, "AFFARIO_CATALOG");
  assert.equal(result.data.status, "MATCHES_FOUND");
  assert.equal(result.serverReport.externalRequests, 1);
});

test("orchestrator propaga l'indisponibilita provider quando il locale e vuoto", async () => {
  const providerError = new KeepaClientError(
    "provider unavailable",
    "NETWORK_ERROR"
  );
  const search = createAffarioProductSearchWithFallback({
    searchLocal: async (query) => localResult(query, []),
    searchProvider: async () => {
      throw providerError;
    },
  });

  await assert.rejects(search("iphone"), (error) => error === providerError);
});

test("orchestrator espande sempre le query testuali generiche", async () => {
  const cases = [
    { query: "sony", title: "Sony Wireless Headphones" },
    { query: "samsung galaxy", title: "Samsung Galaxy Smartphone" },
    { query: "iphone 17", title: "Apple iPhone 17" },
  ];

  for (const [index, testCase] of cases.entries()) {
    let providerCalls = 0;
    const search = createAffarioProductSearchWithFallback({
      searchLocal: async (query) => localResult(query, []),
      searchProvider: async (query) => {
        providerCalls += 1;
        return providerResult(query, [
          candidate({
            asin: `B0GENERIC${index}`,
            title: testCase.title,
            brand: testCase.title.split(" ")[0],
            model: `GENERIC${index}`,
            parentAsin: `GENERIC-PARENT-${index}`,
          }),
        ]);
      },
    });

    const result = await search(testCase.query);

    assert.equal(providerCalls, 1, testCase.query);
    assert.equal(result.serverReport.externalRequests, 1, testCase.query);
    assert.equal(result.data.source, "KEEPA", testCase.query);
  }
});

test("ranking combinato mantiene un ordine deterministico", () => {
  const families = [
    family({
      familyId: "SECOND",
      title: "Example Phone Second",
      brand: "Example",
      model: "P2",
      representativeAsin: "B0ORDER002",
    }),
    family({
      familyId: "FIRST",
      title: "Example Phone First",
      brand: "Example",
      model: "P1",
      representativeAsin: "B0ORDER001",
    }),
  ];
  const preparedQuery = prepareAffarioProductSearchQuery("example phone");
  const firstRun = rankAffarioExternalProductFamilies(
    preparedQuery,
    families,
    null
  );
  const secondRun = rankAffarioExternalProductFamilies(
    preparedQuery,
    families,
    null
  );

  assert.deepEqual(
    firstRun.map(({ familyId }) => familyId),
    secondRun.map(({ familyId }) => familyId)
  );
});

test("availability usa in batch lo snapshot recente più nuovo per ogni ASIN", async () => {
  const available = availabilityFamily("AVAILABLE", "B0AVL00001", [
    "B0AVL00001",
    "B0AVL00002",
  ]);
  const unavailable = availabilityFamily("UNAVAILABLE", "B0UNV00001", [
    "B0UNV00001",
    "B0UNV00002",
  ]);
  const partial = availabilityFamily("PARTIAL", "B0PAR00001", [
    "B0PAR00001",
    "B0PAR00002",
  ]);
  const stale = availabilityFamily("STALE", "B0STL00001");
  const harness = createAvailabilityRankerHarness({
    snapshots: [
      availabilitySnapshot("B0AVL00001", 10, null),
      availabilitySnapshot("B0AVL00002", 5, 12_999),
      availabilitySnapshot("B0UNV00001", 15, null),
      availabilitySnapshot("B0UNV00002", 40, 9_999),
      availabilitySnapshot("B0UNV00002", 5, null),
      availabilitySnapshot("B0PAR00001", 10, null),
      availabilitySnapshot("B0STL00001", 61, 8_999),
    ],
  });
  const result = await harness.ranker(
    [available, unavailable, partial, stale],
    { preserveUnavailable: false, maxResults: 10 }
  );
  const availabilityByFamilyId = getAvailabilityByFamilyId(result.families);

  assert.equal(availabilityByFamilyId.get("AVAILABLE"), "AVAILABLE");
  assert.equal(availabilityByFamilyId.get("UNAVAILABLE"), "UNAVAILABLE");
  assert.equal(availabilityByFamilyId.get("PARTIAL"), "UNKNOWN");
  assert.equal(availabilityByFamilyId.get("STALE"), "UNKNOWN");
  assert.equal(harness.snapshotCalls.length, 1);
  assert.deepEqual(harness.snapshotCalls[0].asins, [
    "B0AVL00001",
    "B0AVL00002",
    "B0UNV00001",
    "B0UNV00002",
    "B0PAR00001",
    "B0PAR00002",
    "B0STL00001",
  ]);
  assert.equal(
    harness.snapshotCalls[0].requestedAtOrAfter,
    new Date(
      PRODUCT_SEARCH_AVAILABILITY_NOW.getTime() -
        PRODUCT_SEARCH_AVAILABILITY_MAX_AGE_MS
    ).toISOString()
  );
});

test("availability ordina stabilmente AVAILABLE, UNKNOWN e UNAVAILABLE", async () => {
  const families = [
    availabilityFamily("UNAVAILABLE-1", "B0UNV10001"),
    availabilityFamily("AVAILABLE-1", "B0AVL10001"),
    availabilityFamily("UNKNOWN-1", "B0UNK10001"),
    availabilityFamily("AVAILABLE-2", "B0AVL10002"),
    availabilityFamily("UNAVAILABLE-2", "B0UNV10002"),
    availabilityFamily("UNKNOWN-2", "B0UNK10002"),
  ];
  const harness = createAvailabilityRankerHarness({
    snapshots: [
      availabilitySnapshot("B0UNV10001", 5, null),
      availabilitySnapshot("B0AVL10001", 5, 10_001),
      availabilitySnapshot("B0AVL10002", 5, 10_002),
      availabilitySnapshot("B0UNV10002", 5, null),
    ],
  });
  const result = await harness.ranker(families, {
    preserveUnavailable: false,
    maxResults: 10,
  });

  assert.deepEqual(result.families.map(({ familyId }) => familyId), [
    "AVAILABLE-1",
    "AVAILABLE-2",
    "UNKNOWN-1",
    "UNKNOWN-2",
    "UNAVAILABLE-1",
    "UNAVAILABLE-2",
  ]);
});

test("nella stessa fascia gli AVAILABLE usano il minimo famiglia e il prezzo crescente", async () => {
  const expensive = availabilityFamily("EXPENSIVE", "B0LIVE0001");
  const cheaper = availabilityFamily("CHEAPER", "B0LIVE0002", [
    "B0LIVE0002",
    "B0LIVE0003",
    "B0LIVE0004",
  ]);
  const harness = createAvailabilityRankerHarness({
    liveChecks: [
      availabilityCheck("B0LIVE0001", "AVAILABLE", 49_999),
      availabilityCheck("B0LIVE0002", "AVAILABLE", 49_999),
      availabilityCheck("B0LIVE0003", "AVAILABLE", 44_999),
      availabilityCheck("B0LIVE0004", "UNAVAILABLE", null),
    ],
    liveTokensConsumed: 16,
  });
  const result = await harness.ranker([expensive, cheaper], {
    preserveUnavailable: false,
    maxResults: 10,
  });

  assert.deepEqual(result.families.map(({ familyId }) => familyId), [
    "CHEAPER",
    "EXPENSIVE",
  ]);
  assert.equal(result.families[0].availabilityStatus, "AVAILABLE");
  assert.equal(result.families[0].lowestCurrentBuyBoxPriceCents, 44_999);
  assert.equal(result.families[0].lowestCurrentBuyBoxAsin, "B0LIVE0003");
  assert.equal(result.report.availabilityPrecheckRequests, 1);
  assert.equal(result.report.availabilityPrecheckAsins, 4);
  assert.equal(result.report.availabilityPrecheckTokensConsumed, 16);
  assert.equal(harness.liveCalls.length, 1);
});

test("a parità di prezzo live resta invariato l'ordine di rilevanza", async () => {
  const first = availabilityFamily("FIRST", "B0TIE00001");
  const second = availabilityFamily("SECOND", "B0TIE00002");
  const harness = createAvailabilityRankerHarness({
    liveChecks: [
      availabilityCheck("B0TIE00001", "AVAILABLE", 44_999),
      availabilityCheck("B0TIE00002", "AVAILABLE", 44_999),
    ],
  });
  const result = await harness.ranker([first, second], {
    preserveUnavailable: false,
    maxResults: 10,
  });

  assert.deepEqual(result.families.map(({ familyId }) => familyId), [
    "FIRST",
    "SECOND",
  ]);
});

test("nella stessa fascia mantiene AVAILABLE prima di UNKNOWN prima di UNAVAILABLE", async () => {
  const families = [
    availabilityFamily("UNAVAILABLE", "B0STATE001"),
    availabilityFamily("UNKNOWN", "B0STATE002"),
    availabilityFamily("AVAILABLE", "B0STATE003"),
  ];
  const harness = createAvailabilityRankerHarness({
    liveChecks: [
      availabilityCheck("B0STATE001", "UNAVAILABLE", null),
      availabilityCheck("B0STATE002", "UNKNOWN", null),
      availabilityCheck("B0STATE003", "AVAILABLE", 44_999),
    ],
  });
  const result = await harness.ranker(families, {
    preserveUnavailable: false,
    maxResults: 10,
  });

  assert.deepEqual(result.families.map(({ familyId }) => familyId), [
    "AVAILABLE",
    "UNKNOWN",
    "UNAVAILABLE",
  ]);
});

test("Keepa -1 o Buy Box assente è UNAVAILABLE, prezzo zero resta UNKNOWN", () => {
  const checks = mapKeepaProductAvailabilityChecks(
    {
      products: [
        {
          asin: "B0NOBOX001",
          domainId: 8,
          stats: { current: Array(19).fill(-1) },
        },
        {
          asin: "B0NOBOX002",
          domainId: 8,
          stats: {
            current: [...Array(18).fill(-1), null],
          },
        },
        {
          asin: "B0ZERO0001",
          domainId: 8,
          stats: { current: [...Array(18).fill(-1), 0] },
        },
      ],
    },
    ["B0NOBOX001", "B0NOBOX002", "B0ZERO0001"],
    PRODUCT_SEARCH_AVAILABILITY_NOW.toISOString()
  );

  assert.deepEqual(
    checks.map(({ availabilityStatus }) => availabilityStatus),
    ["UNAVAILABLE", "UNAVAILABLE", "UNKNOWN"]
  );
  assert.equal(
    checks.every(({ currentBuyBoxPriceCents }) =>
      currentBuyBoxPriceCents === null
    ),
    true
  );
});

test("errore Keepa live lascia UNKNOWN e non interrompe la ricerca", async () => {
  const families = [
    availabilityFamily("FIRST", "B0ERR00001"),
    availabilityFamily("SECOND", "B0ERR00002"),
  ];
  const harness = createAvailabilityRankerHarness({
    liveError: new KeepaClientError("Keepa non disponibile", "NETWORK_ERROR"),
  });
  const result = await harness.ranker(families, {
    preserveUnavailable: false,
    maxResults: 10,
  });

  assert.deepEqual(result.families.map(({ familyId }) => familyId), [
    "FIRST",
    "SECOND",
  ]);
  assert.equal(
    result.families.every(
      ({ availabilityStatus }) => availabilityStatus === "UNKNOWN"
    ),
    true
  );
  assert.equal(result.report.availabilityPrecheckRequests, 1);
  assert.equal(result.report.availabilityPrecheckAsins, 2);
  assert.equal(result.report.availabilityPrecheckTokensConsumed, 0);
});

test("errore Keepa parziale lascia UNKNOWN soltanto l'ASIN non verificato", async () => {
  const available = availabilityFamily("AVAILABLE", "B0PART0001");
  const unknown = availabilityFamily("UNKNOWN", "B0PART0002");
  const harness = createAvailabilityRankerHarness({
    liveChecks: [availabilityCheck("B0PART0001", "AVAILABLE", 44_999)],
    liveTokensConsumed: 8,
  });
  const result = await harness.ranker([unknown, available], {
    preserveUnavailable: false,
    maxResults: 10,
  });

  assert.deepEqual(
    result.families.map(({ familyId, availabilityStatus }) => [
      familyId,
      availabilityStatus,
    ]),
    [
      ["AVAILABLE", "AVAILABLE"],
      ["UNKNOWN", "UNKNOWN"],
    ]
  );
});

test("snapshot entro 60 minuti viene riusato, snapshot più vecchio attiva il live", async () => {
  const fresh = availabilityFamily("FRESH", "B0TTL00001");
  const stale = availabilityFamily("STALE", "B0TTL00002");
  const harness = createAvailabilityRankerHarness({
    snapshots: [
      availabilitySnapshot("B0TTL00001", 60, 49_999),
      availabilitySnapshot("B0TTL00002", 61, 59_999),
    ],
    liveChecks: [
      availabilityCheck("B0TTL00002", "AVAILABLE", 44_999),
    ],
  });
  const result = await harness.ranker([fresh, stale], {
    preserveUnavailable: false,
    maxResults: 10,
  });

  assert.deepEqual(harness.liveCalls, [["B0TTL00002"]]);
  assert.deepEqual(result.families.map(({ familyId }) => familyId), [
    "STALE",
    "FRESH",
  ]);
  assert.equal(result.families[0].lowestCurrentBuyBoxPriceCents, 44_999);
  assert.equal(result.families[1].lowestCurrentBuyBoxPriceCents, 49_999);
});

test("il live pre-check è limitato a un batch di massimo 100 ASIN", async () => {
  const families = Array.from(
    { length: PRODUCT_SEARCH_AVAILABILITY_PRECHECK_MAX_ASINS + 5 },
    (_, index) =>
      availabilityFamily(
        `FAMILY-${index}`,
        `B${String(index).padStart(9, "0")}`
      )
  );
  const harness = createAvailabilityRankerHarness({ liveChecks: [] });

  await harness.ranker(families, {
    preserveUnavailable: false,
    maxResults: 10,
  });

  assert.equal(harness.liveCalls.length, 1);
  assert.equal(
    harness.liveCalls[0].length,
    PRODUCT_SEARCH_AVAILABILITY_PRECHECK_MAX_ASINS
  );
});

test("una fascia superiore UNKNOWN resta prima di un accessorio AVAILABLE economico", async () => {
  const mainProduct = availabilityFamily("MAIN", "B0MAIN0001");
  const accessory = availabilityFamily("ACCESSORY", "B0ACCES001");
  const harness = createAvailabilityRankerHarness({
    liveChecks: [
      availabilityCheck("B0MAIN0001", "UNKNOWN", null),
      availabilityCheck("B0ACCES001", "AVAILABLE", 1_999),
    ],
  });
  const result = await harness.ranker([mainProduct, accessory], {
    preserveUnavailable: false,
    maxResults: 10,
    relevanceScoreByFamilyId: new Map([
      ["MAIN", 10_000],
      ["ACCESSORY", 9_000],
    ]),
  });

  assert.deepEqual(
    result.families.map(({ familyId, availabilityStatus }) => [
      familyId,
      availabilityStatus,
    ]),
    [
      ["MAIN", "UNKNOWN"],
      ["ACCESSORY", "AVAILABLE"],
    ]
  );
});

test("il prezzo non promuove un accessorio fuori dalla fascia di rilevanza principale", async () => {
  const consoleFamily = availabilityFamily("CONSOLE", "B0PS5CON01");
  consoleFamily.title = "PlayStation 5";
  consoleFamily.brand = "Sony";
  consoleFamily.model = "PlayStation 5";
  const accessoryFamily = availabilityFamily("ACCESSORY", "B0PS5ACC01");
  accessoryFamily.title =
    "Custodia rigida protettiva con accessori compatibile con PlayStation 5";
  accessoryFamily.brand = "Generic";
  accessoryFamily.model = "CASE-PS5";
  const preparedQuery = prepareAffarioProductSearchQuery("PlayStation 5");
  const relevanceRanked = rankAffarioExternalProductFamilies(
    preparedQuery,
    [accessoryFamily, consoleFamily],
    null
  );
  const relevanceScores = getAffarioExternalProductFamilyRelevanceScores(
    preparedQuery,
    [accessoryFamily, consoleFamily]
  );
  const harness = createAvailabilityRankerHarness({
    liveChecks: [
      availabilityCheck("B0PS5CON01", "AVAILABLE", 44_999),
      availabilityCheck("B0PS5ACC01", "AVAILABLE", 1_999),
    ],
  });
  const result = await harness.ranker(relevanceRanked, {
    preserveUnavailable: false,
    maxResults: 10,
    relevanceScoreByFamilyId: relevanceScores,
  });

  assert.equal(relevanceRanked[0].familyId, "CONSOLE");
  assert.deepEqual(result.families.map(({ familyId }) => familyId), [
    "CONSOLE",
    "ACCESSORY",
  ]);
});

test("availability nasconde gli unavailable soltanto dalla quinta famiglia available", async () => {
  const availableFamilies = Array.from(
    { length: MIN_AVAILABLE_FAMILIES_TO_HIDE_UNAVAILABLE },
    (_, index) =>
      availabilityFamily(`AVAILABLE-${index}`, `B0AVL20${index}01`)
  );
  const unavailableFamilies = [
    availabilityFamily("UNAVAILABLE-1", "B0UNV20001"),
    availabilityFamily("UNAVAILABLE-2", "B0UNV20002"),
  ];
  const unknown = availabilityFamily("UNKNOWN", "B0UNK20001");
  const snapshots = [
    ...availableFamilies.map(({ representativeAsin }, index) =>
      availabilitySnapshot(representativeAsin, 5, 20_000 + index)
    ),
    ...unavailableFamilies.map(({ representativeAsin }) =>
      availabilitySnapshot(representativeAsin, 5, null)
    ),
  ];
  const harness = createAvailabilityRankerHarness({ snapshots });
  const hidden = await harness.ranker(
    [...unavailableFamilies, ...availableFamilies, unknown],
    { preserveUnavailable: false, maxResults: 10 }
  );
  const kept = await harness.ranker(
    [...unavailableFamilies, ...availableFamilies.slice(0, 4), unknown],
    { preserveUnavailable: false, maxResults: 10 }
  );

  assert.equal(
    hidden.families.some(({ availabilityStatus }) =>
      availabilityStatus === "UNAVAILABLE"
    ),
    false
  );
  assert.deepEqual(hidden.families.slice(-1).map(({ familyId }) => familyId), [
    "UNKNOWN",
  ]);
  assert.deepEqual(kept.families.slice(-2).map(({ familyId }) => familyId), [
    "UNAVAILABLE-1",
    "UNAVAILABLE-2",
  ]);
});

test("una ricerca ASIN esatta preserva il risultato unavailable", async () => {
  const exactUnavailable = availabilityFamily("EXACT", "B0EXACT001");
  const availableFamilies = Array.from(
    { length: MIN_AVAILABLE_FAMILIES_TO_HIDE_UNAVAILABLE },
    (_, index) =>
      availabilityFamily(`AVAILABLE-${index}`, `B0AVL30${index}01`)
  );
  const harness = createAvailabilityRankerHarness({
    snapshots: [
      availabilitySnapshot(exactUnavailable.representativeAsin, 5, null),
      ...availableFamilies.map(({ representativeAsin }, index) =>
        availabilitySnapshot(representativeAsin, 5, 30_000 + index)
      ),
    ],
  });
  const result = await harness.ranker(
    [exactUnavailable, ...availableFamilies],
    { preserveUnavailable: true, maxResults: 10 }
  );

  assert.equal(result.families[0].familyId, "EXACT");
  assert.equal(
    result.families.some(
      ({ familyId, availabilityStatus }) =>
        familyId === "EXACT" && availabilityStatus === "UNAVAILABLE"
    ),
    true
  );
});

test("errore Supabase availability mantiene risultati e ordine come UNKNOWN", async () => {
  const families = [
    availabilityFamily("FIRST", "B0FAIL0001"),
    availabilityFamily("SECOND", "B0FAIL0002"),
  ];
  const harness = createAvailabilityRankerHarness({
    snapshotError: new Error("Supabase non disponibile"),
  });
  const result = await harness.ranker(families, {
    preserveUnavailable: false,
    maxResults: 10,
  });

  assert.deepEqual(result.families.map(({ familyId }) => familyId), [
    "FIRST",
    "SECOND",
  ]);
  assert.equal(
    result.families.every(
      ({ availabilityStatus }) => availabilityStatus === "UNKNOWN"
    ),
    true
  );
});

test("availability usa una lettura snapshot batch e un Product pre-check batch", () => {
  const serviceSource = readFileSync(
    new URL("../services/productSearchAvailability.ts", import.meta.url),
    "utf8"
  );
  const clientSource = readFileSync(
    new URL("../services/keepaClient.ts", import.meta.url),
    "utf8"
  );

  assert.match(serviceSource, /\.in\("asin", uniqueAsins\)/u);
  assert.match(
    serviceSource,
    /\.select\("asin,requested_at,buybox_current_cents"\)/u
  );
  assert.match(clientSource, /normalizedAsins\.join\(","\)/u);
  assert.match(clientSource, /searchParams\.set\("stats", "1"\)/u);
  assert.match(clientSource, /searchParams\.set\("buybox", "1"\)/u);
  assert.match(clientSource, /searchParams\.set\("update", "0"\)/u);
  assert.match(clientSource, /searchParams\.set\("history", "0"\)/u);
});

test("il pre-check non persiste o importa scritture su keepa_snapshots", () => {
  const serviceSource = readFileSync(
    new URL("../services/productSearchAvailability.ts", import.meta.url),
    "utf8"
  );
  const persistenceSource = readFileSync(
    new URL("../services/keepaPersistence.ts", import.meta.url),
    "utf8"
  );

  assert.doesNotMatch(
    serviceSource,
    /persistProductSearchAvailabilityChecks|persistLiveChecks|\.upsert\(/u
  );
  assert.doesNotMatch(
    persistenceSource,
    /persistProductSearchAvailabilityChecks|availability pre-check/u
  );
});

test("Analizza il prezzo resta sulla lookup completa indipendente dal pre-check", () => {
  const selectorSource = readFileSync(
    new URL("../components/ProductVariantSelector.tsx", import.meta.url),
    "utf8"
  );
  const availabilitySource = readFileSync(
    new URL("../services/productSearchAvailability.ts", import.meta.url),
    "utf8"
  );
  const lookupSource = readFileSync(
    new URL("../services/affarioProductLookup.ts", import.meta.url),
    "utf8"
  );
  const clientSource = readFileSync(
    new URL("../services/keepaClient.ts", import.meta.url),
    "utf8"
  );

  assert.match(selectorSource, /"Analizza il prezzo"/u);
  assert.match(lookupSource, /getAffarioProductCandidateByAsin/u);
  assert.match(lookupSource, /persistKeepaProduct/u);
  assert.match(
    clientSource,
    /getKeepaProductByAsin[\s\S]*searchParams\.set\("stats", "90"\)[\s\S]*searchParams\.set\("buybox", "1"\)/u
  );
  assert.doesNotMatch(availabilitySource, /getAffarioProductByAsin/u);
});

test("l'immagine segue l'ASIN nei risultati esterni e nel ranking locale", () => {
  const first = "B0EXACT001";
  const second = "B0EXACT002";
  const missing = "B0EXACT003";
  const variants = [first, second, missing].map((asin) => ({ asin, attributes: {} }));
  const candidates = [first, second].map((asin) => validCachedCandidate({
    asin,
    parentAsin: "B0PARENT01",
    imageUrl: `https://example.test/${asin}.jpg`,
    variants,
  }));
  const [external] = groupAffarioExternalProductCandidates(candidates);
  const [unverified] = splitAffarioProductFamilyByConsumerStyle(
    { ...external, variants },
    new Map([
      [first, { ...candidates[0], imageUrl: "  " }],
      [second, candidates[0]],
    ])
  );
  assert.ok(unverified.variants.every((variant) => !variant.imageUrl));
  const local = splitAffarioProductFamilyByConsumerStyle(
    { ...external, variants },
    new Map(candidates.map((candidate) => [candidate.asin, candidate]))
  );
  const [ranked] = rankAffarioProductFamilies(prepareAffarioProductSearchQuery(second), local);
  assert.equal(ranked.representativeAsin, second);
  for (const result of [external, ranked]) {
    const family = {
      ...result,
      availabilityStatus: "AVAILABLE" as const,
      lowestCurrentBuyBoxAsin: first,
      lowestCurrentBuyBoxPriceCents: 50_000,
    };
    const idle = { status: "idle" } as const;
    const selected = findSearchVariant(second, family.variants);
    const withoutImage = findSearchVariant(missing, family.variants);
    assert.ok(selected && withoutImage);
    const card = getProductCardPresentation(family, selected, idle);
    assert.equal(card.imageUrl, candidates[1].imageUrl);
    assert.equal(card.price, null);
    assert.equal(card.availability, "UNKNOWN");
    assert.equal(getProductCardPresentation(family, withoutImage, idle).imageUrl, null);
    assert.equal(getProductCardPresentation(family, null, idle).imageUrl, candidates[0].imageUrl);
  }
});

test("preselezione e cambio variante non aggiungono lookup o richieste Keepa", async (t) => {
  const fetchCalls = t.mock.method(globalThis, "fetch", () => {
    throw new Error("Richiesta non prevista");
  });
  const first = "B0EXACT001";
  const requested = "B0EXACT002";
  const variants = [
    { asin: first, attributes: { Color: "Blu" } },
    { asin: requested, attributes: { Color: "Nero" } },
  ];
  const provider = createCachedProviderHarness({
    providerCandidates: [validCachedCandidate({
      asin: first,
      imageUrl: "https://example.test/blue.jpg",
      variants,
    })],
  });
  const availability = createAvailabilityRankerHarness({
    liveChecks: [
      availabilityCheck(first, "AVAILABLE", 45_000),
      availabilityCheck(requested, "UNAVAILABLE", null),
    ],
  });
  const search = createAffarioProductSearchWithFallback({
    searchLocal: async (query) => localResult(query, []),
    searchProvider: provider.search,
    rankByAvailability: availability.ranker,
  });
  const { data, serverReport } = await search(requested);
  const [family] = data.families;
  const selection = createInitialVariantSelection(
    requested, family.variants, getVariantDimensions(family.variants)
  );
  const selected = findVariantForSelection(
    family.variants, selection, getInitialVariantAsin(requested, family.variants)
  );
  assert.equal(selected?.asin, requested);
  const idle = { status: "idle" } as const;
  assert.deepEqual(getProductCardPresentation(family, selected, idle), {
    analysis: null, imageUrl: null, availability: "UNKNOWN", price: null,
  });
  const blue = findVariantForSelection(family.variants, { Color: "Blu" });
  const changed = getProductCardPresentation(family, blue, idle);
  assert.equal(changed.analysis, null);
  assert.equal(changed.price, "450,00 €");
  assert.equal(changed.imageUrl, "https://example.test/blue.jpg");
  assert.equal(provider.providerCalls, 1);
  assert.equal(serverReport.externalRequests, 1);
  assert.equal(serverReport.availabilityPrecheckRequests, 1);
  assert.deepEqual(availability.liveCalls, [[first, requested]]);
  assert.equal(fetchCalls.mock.callCount(), 0);
});

test("la UI ricerca mostra Da X soltanto per AVAILABLE con prezzo valido", () => {
  const componentSource = readFileSync(
    new URL("../components/ProductVariantSelector.tsx", import.meta.url),
    "utf8"
  );

  assert.match(componentSource, /AVAILABLE: "Prezzo disponibile"/u);
  assert.match(componentSource, /UNKNOWN: "Prezzo da verificare"/u);
  assert.match(
    componentSource,
    /UNAVAILABLE: "Prezzo corrente non disponibile"/u
  );
  const family: AffarioPublicProductSearchFamily = {
    ...availabilityFamily("phone", "B0PHONE001"),
    availabilityStatus: "AVAILABLE",
    lowestCurrentBuyBoxPriceCents: 44_999,
    lowestCurrentBuyBoxAsin: "B0PHONE001",
  };
  const idle = { status: "idle" } as const;
  assert.equal(getProductCardPresentation(family, null, idle).price, "Da 449,99 €");
  assert.equal(getProductCardPresentation({
    ...family, availabilityStatus: "UNKNOWN",
  }, null, idle).price, null);
  assert.equal(getProductCardPresentation({
    ...family, lowestCurrentBuyBoxPriceCents: 0,
  }, null, idle).price, null);
  assert.doesNotMatch(componentSource, /priceHistory90Days|affarioScore/u);
});

test("snapshot fresco evita il pre-check e non aumenta il consumo Keepa", async () => {
  const cachedProvider = createCachedProviderHarness({
    providerCandidates: [
      candidate({
        asin: "B0TOKEN001",
        title: "Example Token Phone",
        brand: "Example",
        model: "TOKEN-1",
      }),
    ],
  });
  let availabilityCalls = 0;
  const availabilityHarness = createAvailabilityRankerHarness({
    snapshots: [availabilitySnapshot("B0TOKEN001", 5, 49_999)],
  });
  const search = createAffarioProductSearchWithFallback({
    searchLocal: async (query) => localResult(query, []),
    searchProvider: cachedProvider.search,
    async rankByAvailability(families, options) {
      availabilityCalls += 1;
      return availabilityHarness.ranker(families, options);
    },
  });
  const result = await search("token phone");

  assert.equal(availabilityCalls, 1);
  assert.equal(cachedProvider.providerCalls, 1);
  assert.equal(result.serverReport.externalRequests, 1);
  assert.equal(result.serverReport.availabilityPrecheckRequests, 0);
  assert.equal(result.serverReport.availabilityPrecheckAsins, 0);
  assert.equal(result.serverReport.availabilityPrecheckTokensConsumed, 0);
  assert.equal(result.serverReport.tokensConsumed, 10);
  assert.equal(result.data.families[0].availabilityStatus, "AVAILABLE");
});

test("query cache 24h non prova il prezzo e il serverReport conta il pre-check", async () => {
  const cachedProvider = createCachedProviderHarness({
    cachedCandidates: [
      candidate({
        asin: "B0CACHE001",
        title: "Example Cached Phone",
        brand: "Example",
        model: "CACHE-1",
      }),
    ],
  });
  const availabilityHarness = createAvailabilityRankerHarness({
    liveChecks: [
      availabilityCheck("B0CACHE001", "AVAILABLE", 44_999),
    ],
    liveTokensConsumed: 4,
  });
  const search = createAffarioProductSearchWithFallback({
    searchLocal: async (query) => localResult(query, []),
    searchProvider: cachedProvider.search,
    rankByAvailability: availabilityHarness.ranker,
  });
  const result = await search("example cached phone");

  assert.equal(cachedProvider.providerCalls, 0);
  assert.deepEqual(availabilityHarness.liveCalls, [["B0CACHE001"]]);
  assert.equal(result.serverReport.externalRequests, 0);
  assert.equal(result.serverReport.availabilityPrecheckRequests, 1);
  assert.equal(result.serverReport.availabilityPrecheckAsins, 1);
  assert.equal(result.serverReport.availabilityPrecheckTokensConsumed, 4);
  assert.equal(result.serverReport.tokensConsumed, 4);
  assert.equal(result.serverReport.tokensRemaining, 996);
  assert.equal(result.data.families[0].lowestCurrentBuyBoxPriceCents, 44_999);
});

test("cache query normalizza NFKC, case e whitespace senza rimuovere punteggiatura", () => {
  const equivalentQueries = [
    "iphone",
    " iPhone ",
    "IPHONE",
    "\uFF49\uFF30\uFF48\uFF4F\uFF2E\uFF45",
  ];
  const hashes = equivalentQueries.map(createProductSearchQueryHash);

  assert.equal(normalizeProductSearchCacheQuery("  iPhone\t\n"), "iphone");
  assert.equal(new Set(hashes).size, 1);
  assert.match(hashes[0], /^[a-f0-9]{64}$/u);
  assert.notEqual(
    createProductSearchQueryHash("iphone-17"),
    createProductSearchQueryHash("iphone 17")
  );
});

test("store persiste soltanto hash e DTO candidati, mai la query raw", async () => {
  const queryHash = createProductSearchQueryHash("Query Privata iPhone");
  let writtenRow: unknown;
  const store = createProductSearchQueryCacheStore({
    async readRow() {
      return null;
    },
    async writeRow(row) {
      writtenRow = row;
    },
  });

  await store.save({
    queryHash,
    candidates: [validCachedCandidate()],
    fetchedAt: new Date("2026-09-08T12:00:00.000Z"),
    expiresAt: new Date("2026-09-09T12:00:00.000Z"),
  });

  const row = writtenRow as Record<string, unknown>;
  assert.deepEqual(Object.keys(row).sort(), [
    "candidates",
    "expires_at",
    "fetched_at",
    "payload_version",
    "query_hash",
    "result_count",
  ]);
  assert.equal(row.query_hash, queryHash);
  assert.equal(row.payload_version, PRODUCT_SEARCH_CACHE_PAYLOAD_VERSION);
  assert.equal(row.result_count, 1);
  assert.equal(
    "categories" in (row.candidates as Record<string, unknown>[])[0],
    false
  );
  assert.equal("query" in row, false);
  assert.equal("normalized_query" in row, false);
  assert.equal("raw_query" in row, false);
});

test("store considera una fresh empty array un cache hit valido", async () => {
  const queryHash = createProductSearchQueryHash("iphone");
  const store = createProductSearchQueryCacheStore({
    async readRow() {
      return {
        query_hash: queryHash,
        payload_version: PRODUCT_SEARCH_CACHE_PAYLOAD_VERSION,
        candidates: [],
        result_count: 0,
        fetched_at: "2026-09-08T12:00:00.000Z",
        expires_at: "2026-09-09T12:00:00.000Z",
      };
    },
    async writeRow() {},
  });

  const cached = await store.loadFresh(
    queryHash,
    new Date("2026-09-08T13:00:00.000Z")
  );

  assert.deepEqual(cached?.candidates, []);
});

test("store non usa payload corrotti o versioni sconosciute", async () => {
  const queryHash = createProductSearchQueryHash("iphone");
  const baseRow = {
    query_hash: queryHash,
    payload_version: PRODUCT_SEARCH_CACHE_PAYLOAD_VERSION,
    candidates: [validStoredCandidate()],
    result_count: 1,
    fetched_at: "2026-09-08T12:00:00.000Z",
    expires_at: "2026-09-09T12:00:00.000Z",
  };

  for (const row of [
    { ...baseRow, candidates: { invalid: true } },
    { ...baseRow, candidates: [{ rawKeepaObject: true }] },
    { ...baseRow, result_count: 2 },
    { ...baseRow, payload_version: 2 },
  ]) {
    const store = createProductSearchQueryCacheStore({
      async readRow() {
        return row;
      },
      async writeRow() {},
    });

    assert.equal(
      await store.loadFresh(
        queryHash,
        new Date("2026-09-08T13:00:00.000Z")
      ),
      null
    );
  }
});

test("cache stale viene rinfrescata dal provider con TTL esatto di 24 ore", async () => {
  const queryHash = createProductSearchQueryHash("iphone");
  const cachedCandidate = validStoredCandidate();
  const liveCandidate = validCachedCandidate();
  let saveInput:
    | {
        fetchedAt: Date;
        expiresAt: Date;
      }
    | undefined;
  let providerCalls = 0;
  const store = createProductSearchQueryCacheStore({
    async readRow() {
      return {
        query_hash: queryHash,
        payload_version: PRODUCT_SEARCH_CACHE_PAYLOAD_VERSION,
        candidates: [cachedCandidate],
        result_count: 1,
        fetched_at: "2026-09-07T11:59:59.000Z",
        expires_at: "2026-09-08T11:59:59.000Z",
      };
    },
    async writeRow(row) {
      saveInput = {
        fetchedAt: new Date(row.fetched_at),
        expiresAt: new Date(row.expires_at),
      };
    },
  });
  const search = createCachedProductSearchProvider({
    loadFresh: store.loadFresh,
    save: store.save,
    async searchProvider(query) {
      providerCalls += 1;
      return providerResult(query, [liveCandidate]);
    },
    async tryClaim() {
      return {
        status: "acquired",
        lease: {
          resourceType: "keepa_product_search",
          resourceKeyHash: "a".repeat(64),
          ownerToken: "a".repeat(43),
        },
      };
    },
    async release() {
      return true;
    },
    async waitBeforeContentionReread() {},
    clock: () => new Date("2026-09-08T12:00:00.000Z"),
  });

  await search("iphone");

  assert.equal(providerCalls, 1);
  assert.equal(
    saveInput!.expiresAt.getTime() - saveInput!.fetchedAt.getTime(),
    PRODUCT_SEARCH_QUERY_CACHE_TTL_MS
  );
  assert.equal(PRODUCT_SEARCH_QUERY_CACHE_TTL_MS, 86_400_000);
  assert.ok(
    PRODUCT_SEARCH_QUERY_CACHE_LEASE_SECONDS * 1_000 >
      KEEPA_HTTP_TIMEOUT_MS
  );
});

test("fresh cache hit evita provider e usa lease zero volte", async () => {
  const cachedCandidate = validCachedCandidate();
  const harness = createCachedProviderHarness({
    cachedCandidates: [cachedCandidate],
  });

  const result = await harness.search("iphone");

  assert.equal(harness.cacheReads, 1);
  assert.equal(harness.providerCalls, 0);
  assert.equal(harness.cacheSaves, 0);
  assert.equal(harness.claimInput, undefined);
  assert.equal(result.serverReport.externalRequests, 0);
  assert.equal(result.serverReport.tokensConsumed, 0);
  assert.deepEqual(result.data.candidates, [cachedCandidate]);
});

test("fresh cache vuota evita comunque il provider", async () => {
  const harness = createCachedProviderHarness({ cachedCandidates: [] });
  const result = await harness.search("nessun risultato");

  assert.equal(harness.providerCalls, 0);
  assert.equal(harness.cacheSaves, 0);
  assert.deepEqual(result.data.candidates, []);
});

test("cache miss esegue una provider search e salva anche zero risultati", async () => {
  const harness = createCachedProviderHarness({ providerCandidates: [] });
  const result = await harness.search("iphone");

  assert.equal(harness.providerCalls, 1);
  assert.equal(harness.cacheSaves, 1);
  assert.deepEqual(harness.cachedCandidates, []);
  assert.equal(result.serverReport.externalRequests, 1);
  assert.equal(
    harness.latestSave!.expiresAt.getTime() -
      harness.latestSave!.fetchedAt.getTime(),
    PRODUCT_SEARCH_QUERY_CACHE_TTL_MS
  );
  assert.equal(
    harness.claimInput?.resourceKey,
    `search:${createProductSearchQueryHash("iphone")}`
  );
  assert.equal(
    harness.claimInput?.leaseSeconds,
    PRODUCT_SEARCH_QUERY_CACHE_LEASE_SECONDS
  );
});

test("errore provider non viene mai cacheato", async () => {
  const providerError = new KeepaClientError(
    "provider unavailable",
    "NETWORK_ERROR"
  );
  const harness = createCachedProviderHarness({ providerError });

  await assert.rejects(
    harness.search("iphone"),
    (error) => error === providerError
  );
  assert.equal(harness.providerCalls, 1);
  assert.equal(harness.cacheSaves, 0);
  assert.equal(harness.releaseCalls, 1);
});

test("richieste concorrenti uguali producono al massimo una provider search", async () => {
  const providerStarted = createDeferred();
  const providerMayFinish = createDeferred();
  const cacheReady = createDeferred();
  const cachedCandidate = validCachedCandidate();
  let cache: readonly AffarioExternalProductCandidate[] | null = null;
  let leaseHeld = false;
  let providerCalls = 0;
  const search = createCachedProductSearchProvider({
    async loadFresh() {
      return cache === null ? null : { candidates: cache };
    },
    async save(input) {
      cache = input.candidates;
      cacheReady.resolve();
    },
    async searchProvider(query) {
      providerCalls += 1;
      providerStarted.resolve();
      await providerMayFinish.promise;
      return providerResult(query, [cachedCandidate]);
    },
    async tryClaim(): Promise<DistributedLeaseClaimResult> {
      if (leaseHeld) {
        return { status: "contended" };
      }

      leaseHeld = true;
      return {
        status: "acquired",
        lease: {
          resourceType: "keepa_product_search",
          resourceKeyHash: "a".repeat(64),
          ownerToken: "a".repeat(43),
        },
      };
    },
    async release() {
      leaseHeld = false;
      return true;
    },
    waitBeforeContentionReread: () => cacheReady.promise,
    clock: () => new Date("2026-09-08T12:00:00.000Z"),
  });

  const first = search("iphone");
  await providerStarted.promise;
  const second = search(" iPhone ");
  await new Promise<void>((resolve) => setImmediate(resolve));
  providerMayFinish.resolve();

  const results = await Promise.all([first, second]);
  assert.equal(providerCalls, 1);
  assert.deepEqual(
    results.map(({ serverReport }) => serverReport.externalRequests),
    [1, 0]
  );
});

test("lease loser senza cache non chiama mai il provider", async () => {
  const harness = createCachedProviderHarness({
    leaseResult: { status: "contended" },
  });

  await assert.rejects(
    harness.search("iphone"),
    (error: unknown) =>
      error instanceof ProductSearchQueryCacheError &&
      error.code === "LEASE_CONTENDED" &&
      error.externalRequests === 0
  );
  assert.equal(harness.cacheReads, 2);
  assert.equal(harness.providerCalls, 0);
  assert.equal(harness.cacheSaves, 0);
});

test("cache hit provider-only conserva source pubblico KEEPA", async () => {
  const cachedProvider = createCachedProviderHarness({
    cachedCandidates: [
      candidate({
        asin: "B0CACHE001",
        title: "Apple iPhone 16",
        brand: "Apple",
        model: "IPHONE16",
      }),
    ],
  });
  const search = createAffarioProductSearchWithFallback({
    searchLocal: async (query) => localResult(query, []),
    searchProvider: cachedProvider.search,
  });

  const result = await search("iphone");

  assert.equal(result.data.source, "KEEPA");
  assert.equal(cachedProvider.providerCalls, 0);
  assert.equal(result.serverReport.externalRequests, 0);
});

test("cache hit unita al catalogo locale conserva merge e source HYBRID", async () => {
  const localIphone = family({
    familyId: "LOCAL-IPHONE-17",
    title: "Apple iPhone 17 Pro",
    brand: "Apple",
    model: "IPHONE17PRO",
    representativeAsin: "B0IPHONE17",
  });
  const cachedProvider = createCachedProviderHarness({
    cachedCandidates: [
      candidate({
        asin: "B0CACHE001",
        title: "Apple iPhone 16",
        brand: "Apple",
        model: "IPHONE16",
      }),
    ],
  });
  const search = createAffarioProductSearchWithFallback({
    searchLocal: async (query) => localResult(query, [localIphone]),
    searchProvider: cachedProvider.search,
  });

  const result = await search("iphone");

  assert.equal(result.data.source, "HYBRID");
  assert.deepEqual(result.data.families.map(({ title }) => title), [
    "Apple iPhone 17 Pro",
    "Apple iPhone 16",
  ]);
  assert.equal(cachedProvider.providerCalls, 0);
});

test("exact ASIN locale evita la cache, strong identity testuale la consulta", async () => {
  const iphone = family({
    familyId: "LOCAL-IPHONE-17",
    title: "Apple iPhone 17 Pro",
    brand: "Apple",
    model: "IPHONE17PRO",
    representativeAsin: "B0IPHONE01",
  });
  const sony = family({
    familyId: "LOCAL-SONY-XM5",
    title: "Sony WH-1000XM5 Cuffie Wireless",
    brand: "Sony",
    model: "WH1000XM5B.CE7",
    representativeAsin: "B09Y2MYL5C",
  });
  const cachedProvider = createCachedProviderHarness({ cachedCandidates: [] });
  const search = createAffarioProductSearchWithFallback({
    searchLocal: async (query) => {
      const prepared = prepareAffarioProductSearchQuery(query);
      return localResult(
        query,
        rankAffarioProductFamilies(prepared, [iphone, sony])
      );
    },
    searchProvider: cachedProvider.search,
  });

  await search("B0IPHONE01");
  const sonyResult = await search("Sony WH-1000XM5");

  assert.equal(cachedProvider.cacheReads, 1);
  assert.equal(cachedProvider.providerCalls, 0);
  assert.deepEqual(sonyResult.data.families.map(({ familyId }) => familyId), [
    "LOCAL-SONY-XM5",
  ]);
});

test("cache read failure degrada a local-only ma senza locale resta unavailable", async () => {
  const localIphone = family({
    familyId: "LOCAL-IPHONE-17",
    title: "Apple iPhone 17 Pro",
    brand: "Apple",
    model: "IPHONE17PRO",
    representativeAsin: "B0IPHONE01",
  });
  const localHarness = createCachedProviderHarness({ cacheReadError: true });
  const localSearch = createAffarioProductSearchWithFallback({
    searchLocal: async (query) => localResult(query, [localIphone]),
    searchProvider: localHarness.search,
  });
  const noLocalHarness = createCachedProviderHarness({ cacheReadError: true });
  const noLocalSearch = createAffarioProductSearchWithFallback({
    searchLocal: async (query) => localResult(query, []),
    searchProvider: noLocalHarness.search,
  });

  const localResponse = await localSearch("iphone");

  assert.equal(localResponse.data.source, "AFFARIO_CATALOG");
  assert.equal(localResponse.serverReport.externalRequests, 0);
  assert.equal(localHarness.providerCalls, 0);
  await assert.rejects(
    noLocalSearch("iphone"),
    (error: unknown) =>
      error instanceof ProductSearchQueryCacheError &&
      error.code === "CACHE_READ_FAILED"
  );
  assert.equal(noLocalHarness.providerCalls, 0);
});

test("provider failure e cache write failure applicano fallback conservativo", async () => {
  const localIphone = family({
    familyId: "LOCAL-IPHONE-17",
    title: "Apple iPhone 17 Pro",
    brand: "Apple",
    model: "IPHONE17PRO",
    representativeAsin: "B0IPHONE01",
  });
  const providerFailure = createCachedProviderHarness({
    providerError: new KeepaClientError(
      "provider unavailable",
      "NETWORK_ERROR"
    ),
  });
  const writeFailure = createCachedProviderHarness({
    cacheWriteError: true,
    providerCandidates: [validCachedCandidate()],
  });

  for (const harness of [providerFailure, writeFailure]) {
    const search = createAffarioProductSearchWithFallback({
      searchLocal: async (query) => localResult(query, [localIphone]),
      searchProvider: harness.search,
    });
    const result = await search("iphone");

    assert.equal(result.data.source, "AFFARIO_CATALOG");
    assert.equal(result.serverReport.externalRequests, 1);
  }

  const noLocalSearch = createAffarioProductSearchWithFallback({
    searchLocal: async (query) => localResult(query, []),
    searchProvider: writeFailure.search,
  });
  await assert.rejects(
    noLocalSearch("iphone"),
    (error: unknown) =>
      error instanceof ProductSearchQueryCacheError &&
      error.code === "CACHE_WRITE_FAILED"
  );
  assert.equal(writeFailure.releaseCalls, 0);
});

test("tutti i candidati cached vengono rivalutati prima del top 10", async () => {
  const cachedCandidates = Array.from({ length: 20 }, (_, index) =>
    candidate({
      asin: `B0CCH${String(index).padStart(5, "0")}`,
      title:
        index < 10
          ? `Unrelated device ${index}`
          : `Target cached product ${index}`,
      brand: index < 10 ? "Other" : "Target",
      model: `M${index}`,
      parentAsin: `CACHED-PARENT-${index}`,
    })
  );
  const cachedProvider = createCachedProviderHarness({ cachedCandidates });
  const search = createAffarioProductSearchWithFallback({
    searchLocal: async (query) => localResult(query, []),
    searchProvider: cachedProvider.search,
  });

  const result = await search("target");

  assert.equal(result.serverReport.providerCandidatesConsidered, 20);
  assert.equal(result.data.families.length, 10);
  assert.equal(
    result.data.families.every(({ title }) =>
      title.startsWith("Target cached")
    ),
    true
  );
  assert.equal(cachedProvider.providerCalls, 0);
});
