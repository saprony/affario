import { adaptKeepaProductCandidate } from "./keepaProductAdapter";
import { evaluateShowcaseEconomics } from "./showcaseEconomics";
import type { RecheckAcquisition, RecheckReceipt } from "./showcaseKeepaTransport";
import { showcaseEconomicDeadline, showcaseEditorialTime, showcaseNightPause, showcaseRecheckDue } from "./showcaseRecheckClock";

type EconomicEvaluation = ReturnType<typeof evaluateShowcaseEconomics>;
export type RecheckPosition = {
  id: string;
  section: "published" | "reserve";
  slot: number;
  positionRev: string;
  identityId: string;
  asin: string;
  commercialRev: string;
  identity: Record<string, unknown>;
  offerId: string;
  offerRev: string;
  categoryId: string;
  configVersion: string;
  minimumCents: number;
  totalCents: number;
  lastCheckedAt: string;
  economicObservedAt: string;
  validUntil: string;
  commercialUntil: string | null;
  editorialDeadline: number;
  graceDeadline: number | null;
  topDeadline: number | null;
  refreshSeconds: number;
  validitySeconds: number;
  vacationStartedAt: string | null;
  pausedSeconds: number;
};

type RecheckReason = "identity_mismatch" | "redirect" | "identity_changed" | "amazon_discrepancy" |
  "price_increased" | "unavailable" | "evidence_insufficient" | "editorial_expired" | "economic_expired" | "commercial_expired";

export type RecheckDecision =
  | { kind: "withdraw"; reason: RecheckReason; checkedAt?: string }
  | { kind: "verified"; data: EconomicEvaluation["data"]; chunks: EconomicEvaluation["chunks"];
      acquisitionKey: string; observedAt: string; acquiredAt: string };

export type AppliedRecheck =
  | { state: "late" | "duplicate" | "withdrawn" }
  | { state: "verified"; position: RecheckPosition };

export type RecheckStore = {
  loadPositions(): Promise<readonly RecheckPosition[]>;
  apply(position: RecheckPosition, eventKey: string, decision: RecheckDecision): Promise<AppliedRecheck>;
  promote(reserve: RecheckPosition, vacancy: RecheckPosition, eventKey: string): Promise<boolean>;
};

type Acquisition = {
  cached(position: RecheckPosition): Promise<RecheckAcquisition | null>;
  acquire(input: { key: string; asin: string; identityId: string; categoryId: string; priority: number }): Promise<RecheckReceipt>;
};

export function showcaseVisibility(position: RecheckPosition, now: Date) {
  const editorial = showcaseEditorialTime(now, position.vacationStartedAt, position.pausedSeconds);
  const economicallyValid = now.getTime() < showcaseEconomicDeadline(position.economicObservedAt, position.validUntil);
  const commerciallyValid = !!position.commercialUntil && now.getTime() < Date.parse(position.commercialUntil);
  const editoriallyValid = editorial < (position.graceDeadline ?? position.editorialDeadline);
  const visible = position.section === "published" && economicallyValid && commerciallyValid && editoriallyValid;
  return { economicallyValid, commerciallyValid, editoriallyValid,
    visible, topVisible: visible && position.topDeadline !== null && editorial < position.topDeadline };
}

function isFresh(position: RecheckPosition, acquisition: RecheckAcquisition, now: Date) {
  const observed = Date.parse(acquisition.observedAt);
  const acquired = Date.parse(acquisition.acquiredAt);
  return observed > Date.parse(position.lastCheckedAt) && observed <= acquired && acquired <= now.getTime() &&
    now.getTime() < observed + position.validitySeconds * 1000 && Boolean(acquisition.acquisitionKey.trim());
}

export function evaluateShowcaseRecheck(position: RecheckPosition, acquisition: RecheckAcquisition, now: Date): RecheckDecision | null {
  if (!isFresh(position, acquisition, now)) return null;
  const raw = acquisition.response.rawProduct;
  const result = adaptKeepaProductCandidate(acquisition.response);
  const product = result.product;
  const withdraw = (reason: RecheckReason): RecheckDecision => ({ kind: "withdraw", reason, checkedAt: acquisition.observedAt });
  if (raw.asin !== position.asin || raw.domainId !== 8 || product.asin !== position.asin || product.amazonDomainId !== 8) {
    return withdraw("identity_mismatch");
  }
  if (raw.isRedirectASIN === true) return withdraw("redirect");
  const keys = { title: product.title, brand: product.brand, model: product.model, color: product.color,
    size: product.size, memory: product.memory, image_url: product.imageUrl, parent_asin: product.parentAsin };
  if (raw.isRedirectASIN !== false || !product.imageUrl ||
      Object.entries(keys).some(([key, value]) => (value ?? null) !== (position.identity[key] ?? null))) {
    return withdraw("identity_changed");
  }
  const evaluation = evaluateShowcaseEconomics(result, acquisition.coverage, acquisition.observedAt, position.minimumCents);
  const price = evaluation.data.total_cents;
  const amazon = acquisition.amazonCheck;
  if (amazon && (amazon.asin !== position.asin || amazon.amazonDomain !== 8 || !amazon.available ||
    amazon.totalCents === null || amazon.totalCents !== price)) return withdraw("amazon_discrepancy");
  if (price === null) return withdraw("unavailable");
  if (price > position.totalCents) return withdraw("price_increased");
  if (evaluation.reason !== null) return withdraw("evidence_insufficient");
  return { kind: "verified", data: evaluation.data, chunks: evaluation.chunks, acquisitionKey: acquisition.acquisitionKey,
    observedAt: acquisition.observedAt, acquiredAt: acquisition.acquiredAt };
}

export async function runShowcaseRecheck(store: RecheckStore, source: Acquisition, clock = () => new Date()) {
  if (showcaseNightPause(clock())) return { paused: true, checked: 0, withdrawn: 0, promoted: 0 };
  const positions = await store.loadPositions();
  const published = positions.filter((p) => p.section === "published");
  // Reserve slot order is the editorial priority. No opportunity enters this list.
  const reserves = positions.filter((p) => p.section === "reserve").sort((a, b) => a.slot - b.slot);
  const totals = { paused: false, checked: 0, withdrawn: 0, promoted: 0 };
  const checked = new Map<string, AppliedRecheck | null>();

  async function check(p: RecheckPosition, urgent: boolean) {
    if (checked.has(p.id)) return checked.get(p.id) ?? null;
    if (showcaseNightPause(clock())) return null;
    const key = `recheck:${p.offerId}:${p.lastCheckedAt}:${Math.floor(clock().getTime() / 3_600_000)}`;
    const visibility = showcaseVisibility(p, clock());
    let decision: RecheckDecision | null = null;
    if (!visibility.editoriallyValid) {
      decision = { kind: "withdraw", reason: "editorial_expired" };
    } else if (urgent || !visibility.economicallyValid ||
      (p.section === "published" && !visibility.commerciallyValid) ||
      showcaseRecheckDue(clock(), p.lastCheckedAt, p.refreshSeconds)) {
      const cached = await source.cached(p);
      if (cached) {
        const result = evaluateShowcaseRecheck(p, cached, clock());
        // Only a complete, exact fresh positive snapshot is reused. A stale
        // cache miss or dubious snapshot must not by itself trigger a withdrawal.
        if (result?.kind === "verified") decision = result;
      }
      if (!decision && !showcaseNightPause(clock())) {
        const receipt = await source.acquire({ key, asin: p.asin, identityId: p.identityId,
          categoryId: p.categoryId, priority: p.section === "published" ? 1 : 2 });
        if (receipt.kind === "acquired") decision = evaluateShowcaseRecheck(p, receipt.acquisition, clock());
        else if (receipt.kind === "identity_mismatch") decision = { kind: "withdraw", reason: "identity_mismatch" };
      }
      if (!decision && !showcaseVisibility(p, clock()).economicallyValid) {
        decision = { kind: "withdraw", reason: "economic_expired" };
      }
      if (!decision && p.section === "published" && !showcaseVisibility(p, clock()).commerciallyValid) {
        decision = { kind: "withdraw", reason: "commercial_expired" };
      }
    }
    if (showcaseNightPause(clock())) return null;
    const applied = decision ? await store.apply(p, `${key}:${p.positionRev}:${decision.kind}`, decision) : null;
    checked.set(p.id, applied);
    if (applied?.state === "verified") totals.checked += 1;
    if (applied?.state === "withdrawn") totals.withdrawn += 1;
    return applied;
  }

  // Finish the published cohort before spending capacity on reserve promotion.
  const vacancies: RecheckPosition[] = [];
  for (const p of published) if ((await check(p, false))?.state === "withdrawn") vacancies.push(p);
  const promoted = new Set<string>();
  for (const vacancy of vacancies) {
    for (const reserve of reserves) {
      if (reserve.categoryId !== vacancy.categoryId || promoted.has(reserve.id)) continue;
      const result = await check(reserve, true);
      if (result?.state === "verified" && showcaseVisibility(result.position, clock()).commerciallyValid &&
          !showcaseNightPause(clock()) &&
          await store.promote(result.position, vacancy, `replacement:${vacancy.id}:${result.position.offerRev}`)) {
        totals.promoted += 1;
        promoted.add(reserve.id);
        break;
      }
    }
  }
  for (const reserve of reserves) if (!promoted.has(reserve.id)) await check(reserve, false);
  return totals;
}
