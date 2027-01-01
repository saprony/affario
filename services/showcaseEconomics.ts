import { createAffarioAdvice } from "../lib/affarioAdvice";
import { calculatePotentialSavings } from "../lib/calculatePotentialSavings";
import type { AffarioProductCandidateResult } from "./keepaProductAdapter";

const DAY = 86_400_000;
export type RecordClass = "absolute" | "365" | "180" | "90";
type PriceState = "valid" | "unavailable" | "unknown";

type Interval = {
  starts_at: string;
  ends_at: string;
  state: PriceState;
  cents: number | null;
};

// Coverage is supplied by the acquisition, rather than inferred from the
// first stored point. Gaps delimit intervals where the state is unknown.
export type ShowcaseCoverage = {
  from: string;
  through: string;
  qualifiedStart: boolean;
  truncated: boolean;
  gaps: readonly { from: string; through: string }[];
};

export type EvidenceChunk = {
  segment_start: string;
  segment_end: string;
  clip_start: string;
  clip_end: string;
  use_code: "history";
  intervals: readonly Interval[];
};

function cents(value?: number) {
  if (value === undefined) return null;
  const amount = Math.round(value * 100);
  return Number.isSafeInteger(amount) && amount >= 0 && amount <= 2_147_483_647 &&
    Math.abs(value * 100 - amount) < 0.00001 ? amount : null;
}

function endQuote(result: AffarioProductCandidateResult) {
  const box = result.product.keepaBuyBox;
  const price = cents(box?.priceInEuros);
  const shipping = cents(box?.shippingInEuros);
  const total = cents(box?.totalInEuros);
  if (price === null || shipping === null || total === null || total <= 0 ||
      price + shipping !== total || cents(box?.currentIncludingShippingInEuros) !== total ||
      box?.isShippable !== true || box.isPreorder === true || box.isBackorder === true) return null;
  return { price, shipping, total };
}

function series(result: AffarioProductCandidateResult, coverage: ShowcaseCoverage, observed: number) {
  const start = Date.parse(coverage.from);
  const points = result.internalKeepaData.buyBox?.fullHistory?.points;
  if (!points?.length || coverage.truncated || !Number.isFinite(start) || start >= observed ||
      Date.parse(coverage.through) !== observed) return null;
  const byTime = new Map<number, Pick<Interval, "state" | "cents">>();
  const gaps: [number, number][] = [];
  for (const gap of coverage.gaps) {
    const a = Date.parse(gap.from);
    const b = Date.parse(gap.through);
    if (!(start <= a && a < b && b <= observed)) return null;
    gaps.push([a, b]);
  }
  for (const point of points) {
    const at = Date.parse(point.observedAt);
    const amount = point.totalInCents;
    const valid = amount !== undefined && Number.isSafeInteger(amount) && amount > 0 &&
      amount <= 2_147_483_647 && point.rawPriceInCents >= 0 && point.rawShippingInCents >= 0 &&
      amount === point.rawPriceInCents + point.rawShippingInCents;
    const state = valid ? "valid" : point.rawPriceInCents === -1 ? "unavailable" : "unknown";
    if (!Number.isFinite(at) || at > observed) return null;
    const next = { state, cents: valid ? amount : null } as const;
    const old = byTime.get(at);
    if (old && (old.state !== next.state || old.cents !== next.cents)) return null;
    byTime.set(at, next);
  }
  const timestamps = [...new Set([start, observed, ...byTime.keys(), ...gaps.flat()])].sort((a, b) => a - b);
  let state: Pick<Interval, "state" | "cents"> = { state: "unknown", cents: null };
  const resultIntervals: Interval[] = [];
  for (let index = 0; index + 1 < timestamps.length; index += 1) {
    const at = timestamps[index];
    const until = timestamps[index + 1];
    const point = byTime.get(at);
    if (point) state = point;
    if (gaps.some(([from, through]) => from <= at && at < through)) {
      state = { state: "unknown", cents: null };
    }
    if (at >= start) {
      resultIntervals.push({ starts_at: new Date(at).toISOString(), ends_at: new Date(until).toISOString(), ...state });
    }
  }
  const endpoint = byTime.get(observed);
  return { intervals: resultIntervals, endpoint };
}

function getEpisode(intervals: readonly Interval[], total: number) {
  let index = intervals.length - 1;
  if (index < 1 || intervals[index].state !== "valid" || intervals[index].cents !== total) return null;
  while (index > 0) {
    const before = intervals[index - 1];
    if (before.state === "unknown") return null;
    if (before.state === "unavailable" || before.cents! < intervals[index].cents!) {
      return Date.parse(intervals[index].starts_at);
    }
    index -= 1;
  }
  return null;
}

function historicalRecord(intervals: readonly Interval[], start: number, episode: number, total: number) {
  if (start >= episode) return null;
  let cursor = start;
  let prior: number | null = null;
  for (const interval of intervals) {
    const from = Math.max(start, Date.parse(interval.starts_at));
    const end = Math.min(episode, Date.parse(interval.ends_at));
    if (end <= from) continue;
    if (cursor !== from || interval.state === "unknown") return null;
    cursor = end;
    if (interval.cents !== null) prior = Math.min(prior ?? Infinity, interval.cents);
  }
  return cursor === episode && prior !== null && total * 100 <= prior * 97 ? prior : null;
}

function evidenceChunks(intervals: readonly Interval[], keepFrom: number): EvidenceChunk[] {
  const chunks: EvidenceChunk[] = [];
  const evidence = intervals.filter((point) => Date.parse(point.ends_at) > keepFrom);
  // Split on UTC months and cap each chunk below the DB decoder's point limit.
  for (const point of evidence) {
    const month = point.starts_at.slice(0, 7);
    const last = chunks.at(-1);
    if (last && last.segment_start.startsWith(month) && last.intervals.length < 4096) {
      (last.intervals as Interval[]).push(point);
      last.segment_end = point.ends_at;
      last.clip_end = point.ends_at;
    } else {
      chunks.push({ segment_start: point.starts_at, segment_end: point.ends_at,
        clip_start: point.starts_at, clip_end: point.ends_at, use_code: "history", intervals: [point] });
    }
  }
  return chunks;
}

export function evaluateShowcaseEconomics(
  result: AffarioProductCandidateResult,
  coverage: ShowcaseCoverage,
  observedAt: string,
  minimum: number,
) {
  const current = endQuote(result);
  const now = Date.parse(observedAt);
  const history = series(result, coverage, now);
  const intervals = history?.intervals ?? [];
  const start90 = now - 90 * DAY;
  let duration = 0;
  let weighted = BigInt(0);
  let min90: number | null = null;
  for (const point of intervals) {
    const elapsed = Date.parse(point.ends_at) - Math.max(start90, Date.parse(point.starts_at));
    if (elapsed <= 0 || point.cents === null) continue;
    duration += elapsed;
    weighted += BigInt(point.cents) * BigInt(elapsed);
    min90 = Math.min(min90 ?? Infinity, point.cents);
  }
  const average = duration ? Number((weighted * BigInt(2) + BigInt(duration)) / (BigInt(2) * BigInt(duration))) : null;
  const savings = calculatePotentialSavings({
    currentPrice: current ? current.total / 100 : null,
    observations: intervals.map((point) => ({ observedAt: point.starts_at, price: point.cents === null ? null : point.cents / 100 })),
    windowStart: Number.isFinite(start90) ? new Date(start90).toISOString() : "",
    windowEnd: observedAt,
    isTruncated: history === null,
  });
  const episode = current ? getEpisode(intervals, current.total) : null;
  const sourceStart = Date.parse(coverage.from);
  const qualified = coverage.qualifiedStart && intervals[0]?.state !== "unknown";
  const windows: [RecordClass, number][] = [
    ["absolute", qualified ? sourceStart : Infinity], ["365", now - 365 * DAY],
    ["180", now - 180 * DAY], ["90", start90],
  ];
  const classResults = windows.map(([label, from]) => ({
    label, from, prior: episode !== null && current ? historicalRecord(intervals, from, episode, current.total) : null,
  }));
  const best = classResults.find((entry) => entry.prior !== null);
  const terminalState = history?.endpoint ?? intervals.at(-1);
  const quoteMatches = terminalState?.state === "valid" && terminalState.cents === current?.total;
  const reason = !current ? "current_price_unavailable" : !history || !quoteMatches ? "incoherent_evidence" :
    duration < 63 * DAY ? "insufficient_history" : (average ?? 0) < minimum ? "below_threshold" :
    !best ? "record_not_proven" : null;
  const advice = createAffarioAdvice({
    currentPrice: current ? current.total / 100 : null,
    minimumPrice90Days: min90 === null ? null : min90 / 100,
    averagePrice90Days: average === null ? null : average / 100,
    validPriceDurationDays: duration / DAY,
    minimumPrice365Days: null, hasReliable365DayCoverage: false,
    minimumPriceSinceAvailable: null, hasReliableSinceAvailableCoverage: false,
  });
  const archive = intervals.length > 0 && Number.isFinite(now);
  // On a classified proof also retain the larger windows examined by the cascade.
  const boundary = episode === null ? undefined : intervals.find((point) => Date.parse(point.ends_at) === episode);
  const hasRecordAssessment = reason === null || reason === "record_not_proven";
  const keepFrom = Math.min(hasRecordAssessment ? (qualified ? sourceStart : now - 365 * DAY) : start90,
    boundary ? Date.parse(boundary.starts_at) : Infinity);
  return {
    reason,
    score: advice.score,
    savings: savings.savingsPotential,
    chunks: archive ? evidenceChunks(intervals, keepFrom) : [],
    data: {
      price_cents: current?.price ?? null, shipping_cents: current?.shipping ?? null, total_cents: current?.total ?? null,
      min90_cents: min90, avg90_cents: average, minimum_avg90_cents: minimum,
      valid90_seconds: Math.floor(duration / 1000),
      previous_min_cents: best?.prior ?? null, record_class: best?.label ?? null,
      advice_code: advice.recommendation, score: advice.score,
      target_cents: savings.savingsPotential.status === "AVAILABLE" ? cents(savings.targetPrice ?? undefined) : null,
      saving_cents: savings.savingsPotential.status === "AVAILABLE" ? cents(savings.potentialSavings ?? undefined) : null,
      result: reason === null ? "eligible" : reason === "current_price_unavailable" ? "unavailable" : "rejected",
      reason_codes: reason === null ? [] : [reason],
      manifest: { episode_start: episode === null ? null : new Date(episode).toISOString(),
        source_start: coverage.from, qualified_start: qualified, coverage, class_results: classResults,
        weighted_percentile_25: savings.weightedPercentile25 },
    },
  };
}
