import type { KeepaProductResult } from "../services/keepaClient";
import type { DiscoveryCandidate, SimulatedShowcaseSource } from "../services/showcaseSelection";
import { createSimulatedKeepaSource } from "../services/showcaseKeepaSource";

const DAY = 86_400_000;
const KEEPA_EPOCH = Date.UTC(2011, 0, 1);
export const SYNTHETIC_ASIN = "B0V3A00001";
export const SYNTHETIC_FAMILY = "550e8400-e29b-41d4-a716-446655440030";

export function showcaseFixture(options: {
  observed?: number; historicalDays?: number; qualified?: boolean; quote?: number;
  returnedAsin?: string; redirect?: boolean; missingQuote?: boolean; incoherent?: boolean;
} = {}) {
  const observed = options.observed ?? Date.UTC(2026, 9, 20, 12);
  const historicalDays = options.historicalDays ?? 400;
  const quote = options.quote ?? 30_000;
  const asin = options.returnedAsin ?? SYNTHETIC_ASIN;
  const from = observed - historicalDays * DAY;
  const minute = (value: number) => (value - KEEPA_EPOCH) / 60_000;
  const csv = Array.from({ length: 19 }, (_, i) => i === 18
    ? [minute(from), 39_900, 100, minute(observed - 2 * DAY), -1, -1,
      minute(observed - DAY), quote - (options.incoherent ? 99 : 100), 100] : null);
  const response: KeepaProductResult = {
    product: {
      asin, domainId: 8, brand: "Marca sintetica", model: "Versione sintetica",
      title: "Prodotto esclusivamente sintetico", images: [{ l: "fixture-vetrine.jpg" }], csv,
      stats: {
        current: Array.from({ length: 19 }, (_, i) => i === 18 ? quote : null),
        buyBoxPrice: options.missingQuote ? undefined : quote - 100, buyBoxShipping: 100, buyBoxIsShippable: true,
      },
    },
    rawProduct: { asin, domainId: 8, isRedirectASIN: options.redirect ?? false },
    usage: { tokensConsumed: 0, tokensLeft: 200, refillIn: 1000, refillRate: 20,
      tokenFlowReduction: 0, processingTimeInMs: 1 },
    tokenBudgetStatus: "OK",
  };
  const candidate: DiscoveryCandidate = {
    product: { ...response.product, asin: SYNTHETIC_ASIN },
    rule: { category: "smartphone", subcategory: null, brand: "marca sintetica" },
    family: { key: SYNTHETIC_FAMILY, exactAsin: SYNTHETIC_ASIN, parentAsin: null },
    consumer: true,
  };
  const observedAt = new Date(observed).toISOString();
  const acquisition = {
    response, coverage: { from: new Date(from).toISOString(), through: observedAt,
      truncated: false, qualifiedStart: options.qualified ?? true, gaps: [] },
    acquisitionKey: "synthetic-3a:" + observedAt, observedAt, acquiredAt: observedAt,
  };
  const source: SimulatedShowcaseSource = createSimulatedKeepaSource({
    searches: [{ products: [{ ...response.product, asin: SYNTHETIC_ASIN }], usage: response.usage }],
    classify: () => ({ rule: candidate.rule, family: candidate.family, consumer: candidate.consumer }),
    acquire: async () => acquisition,
  });
  return { acquisition, candidate, source, clock: () => new Date(observed + 1000) };
}
