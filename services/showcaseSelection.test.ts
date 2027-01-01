import assert from "node:assert/strict";
import test from "node:test";
import { showcaseFixture } from "../test-support/showcaseFixtures";
import { adaptKeepaProductCandidate } from "./keepaProductAdapter";
import { evaluateShowcaseEconomics } from "./showcaseEconomics";
import { createShowcaseTestStore } from "./showcaseDatabase";
import { selectShowcaseOpportunities, type ShowcaseStore } from "./showcaseSelection";

const rules = [{ category: "smartphone", subcategory: null, brand: "marca sintetica", minimumCents: 30_000 }];
const mockStore: ShowcaseStore = { loadRules: async () => rules, submit: async () => "opportunity" };

for (const [days, qualified, expected] of [[400, true, "absolute"], [400, false, "365"], [200, false, "180"], [100, false, "90"]] as const) {
  test(`uses the ${expected} record and excludes the whole episode`, () => {
    const { acquisition: a } = showcaseFixture({ historicalDays: days, qualified });
    const evaluation = evaluateShowcaseEconomics(adaptKeepaProductCandidate(a.response), a.coverage, a.observedAt, 30_000);
    assert.equal(evaluation.reason, null);
    assert.equal(evaluation.data.record_class, expected);
    assert.equal(evaluation.data.previous_min_cents, 40_000);
    assert.equal(evaluation.data.total_cents, 30_000);
    assert.equal(evaluation.data.score, 100);
    assert.equal(evaluation.savings.status, "NOT_APPLICABLE");
    assert.ok(evaluation.chunks.length > 1);
  });
}

for (const [options, expected] of [
  [{ quote: 39_000 }, "record_not_proven"],
  [{ historicalDays: 60 }, "insufficient_history"],
  [{ missingQuote: true }, "current_price_unavailable"],
  [{ incoherent: true }, "incoherent_evidence"],
] as const) {
  test(`rejects ${JSON.stringify(options)} without publishing`, async () => {
    const fixture = showcaseFixture(options);
    let evaluated = false;
    const results = await selectShowcaseOpportunities(fixture.source, { ...mockStore, submit: async (candidate) => {
      assert.notEqual(candidate.data.result, "eligible");
      evaluated = true;
      return "evaluated";
    } }, fixture.clock);
    assert.equal(evaluated, true);
    assert.equal(results[0].reason, expected);
  });
}

test("keeps the approved score and savings coverage gates separate", () => {
  for (const [days, score, savingsStatus] of [[7, null, "INSUFFICIENT_DATA"],
    [8, 100, "INSUFFICIENT_DATA"], [46, 100, "NOT_APPLICABLE"]] as const) {
    const { acquisition: a } = showcaseFixture({ historicalDays: days });
    const value = evaluateShowcaseEconomics(adaptKeepaProductCandidate(a.response), a.coverage, a.observedAt, 30_000);
    assert.equal(value.data.score, score);
    assert.equal(value.savings.status, savingsStatus);
    assert.equal(value.reason, "insufficient_history");
  }
});

test("accepts exactly 3% improvement and exactly 63 priced days when the window is attested", () => {
  const { acquisition: a } = showcaseFixture({ historicalDays: 64, quote: 38_800 });
  const value = evaluateShowcaseEconomics(adaptKeepaProductCandidate(a.response), a.coverage, a.observedAt, 30_000);
  assert.equal(value.data.valid90_seconds, 63 * 86_400);
  assert.equal(value.data.record_class, "absolute");
  assert.equal(value.reason, null);
});

test("a gap outside the quarterly window blocks the longer record classes", () => {
  const { acquisition: a } = showcaseFixture();
  const end = Date.parse(a.observedAt);
  const from = new Date(end - 120 * 86_400_000).toISOString();
  const through = new Date(end - 119 * 86_400_000).toISOString();
  const value = evaluateShowcaseEconomics(adaptKeepaProductCandidate(a.response), {
    ...a.coverage, gaps: [{ from, through }],
  }, a.observedAt, 30_000);
  // There is no fresh quote after the gap until two days before the snapshot.
  assert.equal(value.data.record_class, null);
  assert.equal(value.reason, "insufficient_history");
});

test("rejects discordant ASIN and redirect before entering the database", async () => {
  for (const options of [{ returnedAsin: "B0V3A00003" }, { redirect: true }]) {
    const fixture = showcaseFixture(options);
    const result = await selectShowcaseOpportunities(fixture.source, { ...mockStore, submit: async () => {
      throw new Error("Identity must be checked before submitting");
    } }, fixture.clock);
    assert.equal(result[0].state, "skipped");
    assert.equal(result[0].reason, options.redirect ? "redirect" : "identity_unverified");
  }
});

test("deduplicates ASIN and family before loading another variant", async () => {
  const f = showcaseFixture();
  const alternate = {
    ...f.candidate, product: { ...f.candidate.product, asin: "B0V3A00009" },
    family: { ...f.candidate.family, exactAsin: "B0V3A00009" },
  };
  let acquisitions = 0;
  const results = await selectShowcaseOpportunities({ ...f.source,
    discover: async () => [f.candidate, f.candidate, alternate],
    acquire: async () => { acquisitions += 1; return f.acquisition; },
  }, mockStore, f.clock);
  assert.equal(results.length, 1);
  assert.equal(acquisitions, 1);
});

test("rejects a stale acquisition without persisting it and preserves late results from the database", async () => {
  const f = showcaseFixture();
  const stale = await selectShowcaseOpportunities(f.source, { ...mockStore,
    submit: async () => { throw new Error("Stale data reached database"); },
  }, () => new Date(f.clock().getTime() + 90 * 60_000));
  assert.equal(stale[0].reason, "stale_acquisition");
  const late = await selectShowcaseOpportunities(f.source, { ...mockStore, submit: async () => "late" }, f.clock);
  assert.equal(late[0].state, "late");
});

test("the test database adapter rejects Production before opening a connection", () => {
  assert.throws(() => createShowcaseTestStore(
    "postgresql://showcase_worker.dehwxzgwpzfgzxzvpjhl:fixture@aws-0-eu-west-3.pooler.supabase.com:6543/postgres",
    () => { throw new Error("Unexpected connection"); },
  ), /AFFARIO-TEST/);
});
