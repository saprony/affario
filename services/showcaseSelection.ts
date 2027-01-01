import type { KeepaProductResult, KeepaProductSummary } from "./keepaClient";
import { adaptKeepaProductCandidate } from "./keepaProductAdapter";
import { evaluateShowcaseEconomics, type EvidenceChunk, type ShowcaseCoverage } from "./showcaseEconomics";

const ITALY = 8;
const INITIAL_CANDIDATES = 150;
const ASIN = /^[A-Z0-9]{10}$/;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const BUY_BOX_FRESHNESS_MS = 90 * 60_000;

export type ShowcaseRule = {
  category: string;
  subcategory: string | null;
  brand: string;
  minimumCents: number;
};

export type DiscoveryCandidate = {
  product: Pick<KeepaProductSummary, "asin" | "domainId" | "brand" | "parentAsin">;
  rule: Pick<ShowcaseRule, "category" | "subcategory" | "brand">;
  family: { key: string; exactAsin: string; parentAsin: string | null };
  consumer: boolean;
};

export type SimulatedShowcaseSource = {
  mode: "simulated";
  discover(): Promise<readonly DiscoveryCandidate[]>;
  acquire(asin: string): Promise<{
    response: KeepaProductResult;
    coverage: ShowcaseCoverage;
    acquisitionKey: string;
    observedAt: string;
    acquiredAt: string;
  }>;
};

export type ShowcaseSubmission = {
  asin: string;
  family: string;
  title: string;
  category: string;
  subcategory: string | null;
  brand: string;
  identity: Record<string, unknown>;
  data: Record<string, unknown>;
  chunks: readonly EvidenceChunk[];
};

export type SubmissionState = "opportunity" | "evaluated" | "duplicate" | "late";
export type ShowcaseStore = {
  loadRules(): Promise<readonly ShowcaseRule[]>;
  submit(candidate: ShowcaseSubmission): Promise<SubmissionState>;
};

function normalized(value: string) {
  return value.trim().toLowerCase();
}

function trustedImage(value: string | undefined) {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port &&
      ["m.media-amazon.com", "images-na.ssl-images-amazon.com"].includes(url.hostname) &&
      url.pathname.startsWith("/images/");
  } catch {
    return false;
  }
}

function matchesRule(rule: ShowcaseRule, candidate: DiscoveryCandidate) {
  return rule.category === candidate.rule.category && rule.subcategory === candidate.rule.subcategory &&
    normalized(rule.brand) === normalized(candidate.rule.brand) && normalized(rule.brand) === normalized(candidate.product.brand ?? "");
}

export async function selectShowcaseOpportunities(
  source: SimulatedShowcaseSource,
  store: ShowcaseStore,
  clock = () => new Date(),
) {
  if (source.mode !== "simulated") throw new Error("La fase 3A richiede una sorgente simulata.");
  const [rules, candidates] = await Promise.all([store.loadRules(), source.discover()]);
  const seenAsins = new Set<string>();
  const acceptedFamilies = new Set<string>();
  const results: { asin: string; state: SubmissionState | "skipped"; reason: string | null }[] = [];

  for (const candidate of candidates) {
    if (seenAsins.size >= INITIAL_CANDIDATES) break;
    const { asin, domainId } = candidate.product;
    const rule = rules.find((entry) => matchesRule(entry, candidate));
    if (!rule || !candidate.consumer || domainId !== ITALY || !ASIN.test(asin) ||
        candidate.family.exactAsin !== asin || !UUID.test(candidate.family.key) ||
        (candidate.product.parentAsin ?? null) !== candidate.family.parentAsin) continue;
    if (seenAsins.has(asin) || acceptedFamilies.has(candidate.family.key)) continue;
    seenAsins.add(asin);
    const input = await source.acquire(asin);
    const raw = input.response.rawProduct;
    const mapped = adaptKeepaProductCandidate(input.response);
    const product = mapped.product;
    const identityValid = product.asin === asin && raw.asin === asin &&
      product.amazonDomainId === ITALY && raw.domainId === ITALY &&
      (product.parentAsin ?? null) === candidate.family.parentAsin &&
      normalized(product.brand ?? "") === normalized(rule.brand) &&
      Boolean(product.title.trim() && (product.model?.trim() || product.color?.trim() || product.size?.trim() || product.memory?.trim())) &&
      trustedImage(product.imageUrl) && raw.isRedirectASIN === false;
    if (!identityValid) {
      results.push({ asin, state: "skipped", reason: raw.isRedirectASIN === true ? "redirect" : "identity_unverified" });
      continue;
    }

    const observed = Date.parse(input.observedAt);
    const acquired = Date.parse(input.acquiredAt);
    const validUntil = observed + BUY_BOX_FRESHNESS_MS;
    const evaluated = clock().getTime();
    if (!(observed <= acquired && acquired <= evaluated && evaluated < validUntil) || !input.acquisitionKey.trim()) {
      results.push({ asin, state: "skipped", reason: "stale_acquisition" });
      continue;
    }
    const evaluation = evaluateShowcaseEconomics(mapped, input.coverage, input.observedAt, rule.minimumCents);
    const state = await store.submit({
      asin, family: candidate.family.key, title: product.title, category: rule.category,
      subcategory: rule.subcategory, brand: rule.brand,
      identity: { title: product.title, brand: product.brand, model: product.model ?? null, color: product.color ?? null,
        size: product.size ?? null, memory: product.memory ?? null, image_url: product.imageUrl,
        parent_asin: product.parentAsin ?? null },
      data: { ...evaluation.data, acquisition_key: input.acquisitionKey, origin: "simulated",
        evaluation_key: "showcase:" + asin + ":" + input.acquisitionKey,
        observed_at: input.observedAt, acquired_at: input.acquiredAt, knowledge_cutoff_at: input.acquiredAt,
        evaluated_at: new Date(acquired).toISOString(), valid_until: new Date(validUntil).toISOString(),
        rules_version: "vetrine-v1", algorithm_version: "affario-v1", license_version: "synthetic-v1" },
      chunks: evaluation.chunks,
    });
    if (evaluation.reason === null && (state === "opportunity" || state === "duplicate")) {
      acceptedFamilies.add(candidate.family.key);
    }
    results.push({ asin, state, reason: evaluation.reason });
  }
  return results;
}
