import assert from "node:assert/strict";
import test from "node:test";
import { showcaseFixture, SYNTHETIC_ASIN } from "../test-support/showcaseFixtures";
import { createKeepaHttpRequester } from "./keepaClient";
import { createShowcaseHttpWire, createShowcaseKeepaTransport, type RecheckAcquisition, type RecheckLedger } from "./showcaseKeepaTransport";
import { evaluateShowcaseRecheck, runShowcaseRecheck, showcaseVisibility, type RecheckPosition, type RecheckStore } from "./showcaseRecheck";
import { showcaseEconomicDeadline, showcaseRecheckDue } from "./showcaseRecheckClock";

const now = new Date("2026-10-20T12:05:00Z");
function position(overrides: Partial<RecheckPosition> = {}): RecheckPosition {
  return {
    id: "1", section: "published", slot: 1, positionRev: "1", identityId: "1", asin: SYNTHETIC_ASIN,
    commercialRev: "1", identity: { title: "Prodotto esclusivamente sintetico", brand: "Marca sintetica",
      model: "Versione sintetica", image_url: "https://m.media-amazon.com/images/I/fixture-vetrine.jpg" },
    offerId: "1", offerRev: "1", categoryId: "1", configVersion: "1", minimumCents: 30_000, totalCents: 30_000,
    lastCheckedAt: "2026-10-20T10:50:00Z", economicObservedAt: "2026-10-20T10:50:00Z",
    validUntil: "2026-10-20T12:20:00Z", commercialUntil: "2026-10-20T12:20:00Z",
    editorialDeadline: now.getTime() / 1000 + 5000,
    graceDeadline: null, topDeadline: now.getTime() / 1000 + 3600, refreshSeconds: 3600, validitySeconds: 5400,
    vacationStartedAt: null, pausedSeconds: 0, ...overrides,
  };
}

for (const [options, kind, reason] of [
  [{}, "verified", null], [{ quote: 29_900 }, "verified", null], [{ quote: 30_001 }, "withdraw", "price_increased"],
  [{ missingQuote: true }, "withdraw", "unavailable"], [{ redirect: true }, "withdraw", "redirect"],
  [{ returnedAsin: "B0V3A00003" }, "withdraw", "identity_mismatch"],
  [{ historicalDays: 60 }, "withdraw", "evidence_insufficient"],
] as const) {
  test(`recheck handles ${JSON.stringify(options)}`, () => {
    const outcome = evaluateShowcaseRecheck(position(), showcaseFixture(options).acquisition, now);
    assert.ok(outcome);
    assert.equal(outcome.kind, kind);
    assert.equal(outcome.kind === "withdraw" ? outcome.reason : null, reason);
  });
}

test("withdraws on Amazon discrepancy; ignores late responses", () => {
  const { acquisition } = showcaseFixture();
  assert.equal(evaluateShowcaseRecheck(position({ lastCheckedAt: acquisition.observedAt }), acquisition, now), null);
  assert.deepEqual(evaluateShowcaseRecheck(position(), { ...acquisition,
    amazonCheck: { asin: SYNTHETIC_ASIN, amazonDomain: 8, totalCents: 30_001, available: true },
  }, now), { kind: "withdraw", reason: "amazon_discrepancy", checkedAt: acquisition.observedAt });
});

test("visibility expires without the scheduler; vacation only freezes editorial time and Top 5", () => {
  const base = position({ editorialDeadline: now.getTime() / 1000 - 20, topDeadline: now.getTime() / 1000 - 40 });
  assert.equal(showcaseVisibility(base, now).visible, false);
  assert.equal(showcaseVisibility({ ...base, vacationStartedAt: "2026-10-20T12:00:00Z" }, now).topVisible, true);
  assert.equal(showcaseVisibility({ ...base, vacationStartedAt: "2026-10-20T12:00:00Z",
    validUntil: "2026-10-20T12:04:59Z" }, now).visible, false);
  assert.equal(showcaseVisibility({ ...base, editorialDeadline: now.getTime() / 1000 + 20 }, now).topVisible, false);
});

test("a current economic evaluation never extends the original manual verification", () => {
  const unchanged = { validUntil: "2026-10-20T13:20:00Z", commercialUntil: now.toISOString() };
  const state = showcaseVisibility(position(unchanged), now);
  assert.equal(state.economicallyValid, true);
  assert.equal(state.visible, false);
  assert.equal(state.topVisible, false);
});

test("the recheck leaves a vacancy when the fresh reserve evaluation is commercially unverified", async () => {
  const reserve = position({ id: "2", offerId: "2", section: "reserve" });
  const store: RecheckStore = {
    loadPositions: async () => [position(), reserve],
    apply: async (p, _key, decision) => decision.kind === "withdraw" ? { state: "withdrawn" } :
      { state: "verified", position: { ...p, commercialUntil: null } },
    promote: async () => assert.fail("Unverified reserve promoted"),
  };
  const result = await runShowcaseRecheck(store, {
    cached: async () => null,
    acquire: async ({ asin, key }) => {
      assert.equal(asin, SYNTHETIC_ASIN);
      return { kind: "acquired", acquisition: showcaseFixture({ quote: key.includes("recheck:1:") ? 30_001 : 30_000 }).acquisition };
    },
  }, () => now);
  assert.equal(result.withdrawn, 1);
  assert.equal(result.promoted, 0);
});

test("Rome evening extension ends at 07:00 even across DST; evening and reopening checks are due", () => {
  const observed = "2026-03-28T22:10:00Z";
  assert.equal(showcaseEconomicDeadline(observed, "2026-03-28T23:40:00Z"), Date.parse("2026-03-29T05:00:00Z"));
  assert.equal(showcaseRecheckDue(new Date("2026-03-28T23:45:00Z"), observed, 3600), false);
  assert.equal(showcaseRecheckDue(new Date("2026-03-29T04:05:00Z"), observed, 3600), true);
  assert.equal(showcaseRecheckDue(new Date("2026-10-20T21:05:00Z"), "2026-10-20T20:50:00Z", 3600), true);
});

test("reuses complete, exact fresh cache; at night it does not read or write", async () => {
  let fetched = 0;
  const store: RecheckStore = { loadPositions: async () => [position()],
    apply: async (p) => ({ state: "verified", position: p }), promote: async () => false };
  const source = { cached: async () => showcaseFixture().acquisition,
    acquire: async () => { fetched += 1; return { kind: "deferred" } as const; } };
  assert.equal((await runShowcaseRecheck(store, source, () => now)).checked, 1);
  assert.equal(fetched, 0);
  assert.equal((await runShowcaseRecheck({ ...store, loadPositions: async () => assert.fail() },
    source, () => new Date("2026-10-20T00:00:00Z"))).paused, true);
});

for (const [reserveValid, race] of [[true, false], [false, false], [true, true]] as const) {
  test(`withdraws before promotion, reserve valid=${reserveValid}, concurrent edit=${race}`, async () => {
    const reserve = position({ id: "2", offerId: "2", section: "reserve" });
    const actions: string[] = [];
    const store: RecheckStore = { loadPositions: async () => [position(), reserve],
      apply: async (p, _key, decision) => {
        actions.push(decision.kind + p.id);
        if (p.id === "1" && race) return { state: "late" };
        return decision.kind === "withdraw" ? { state: "withdrawn" } : { state: "verified", position: p };
      }, promote: async () => { actions.push("promote"); return true; } };
    const source = { cached: async (): Promise<RecheckAcquisition | null> => null,
      acquire: async ({ key }: { key: string }) => ({ kind: "acquired" as const, acquisition:
        showcaseFixture({ quote: key.includes("recheck:1:") ? 30_001 : 30_000,
          missingQuote: key.includes("recheck:2:") && !reserveValid }).acquisition }) };
    const outcome = await runShowcaseRecheck(store, source, () => now);
    assert.equal(actions[0], "withdraw1");
    assert.equal(outcome.promoted, reserveValid && !race ? 1 : 0);
    if (outcome.promoted) assert.deepEqual(actions, ["withdraw1", "verified2", "promote"]);
  });
}

function transportFixture(options: { budget?: "reserve" | "exhausted"; timeout?: boolean; latePriority?: boolean } = {}) {
  const calls: string[] = [];
  let dispatched = false;
  let probes = 0;
  const acquisition = showcaseFixture().acquisition;
  const ledger: RecheckLedger = {
    reserve: async (_key, _identity, _category, tokens) => { calls.push(`reserve:${tokens}`); return options.budget ? null : "1"; },
    dispatch: async (_id, _dispatch, pending) => {
      calls.push(`dispatch:${pending}`);
      if (pending || dispatched) return false;
      dispatched = true;
      return true;
    },
    settle: async (_id, tokens) => { calls.push(`settle:${tokens}`); },
  };
  const acquire = createShowcaseKeepaTransport(ledger, async () => ++probes === 2 && options.latePriority === true, {
    mode: "simulated",
    send: async (request) => {
      assert.equal(request.asin, SYNTHETIC_ASIN);
      assert.equal(request.domain, 8);
      calls.push("send");
      if (options.timeout) throw new DOMException("timeout", "TimeoutError");
      return { ...acquisition, body: { ...acquisition.response.usage, tokensConsumed: 2,
        products: [{ ...acquisition.response.product, isRedirectASIN: false }] } };
    },
  });
  return { calls, acquire: () => acquire({ key: "key", asin: SYNTHETIC_ASIN, identityId: "1", categoryId: "1", priority: 1 }) };
}

test("charges a single physical dispatch and reconciles the actual cost", async () => {
  const transport = transportFixture();
  assert.equal((await transport.acquire()).kind, "acquired");
  assert.equal((await transport.acquire()).kind, "deferred");
  assert.deepEqual(transport.calls, ["reserve:3", "dispatch:false", "send", "settle:2", "reserve:3", "dispatch:false"]);
});

test("timeout keeps consumption uncertain and a duplicate does not send again", async () => {
  const transport = transportFixture({ timeout: true });
  assert.equal((await transport.acquire()).kind, "uncertain");
  assert.equal((await transport.acquire()).kind, "deferred");
  assert.equal(transport.calls.filter((call) => call === "send").length, 1);
  assert.ok(transport.calls.includes("settle:null"));
});

test("an interactive request arriving after reservation blocks dispatch", async () => {
  const transport = transportFixture({ latePriority: true });
  assert.equal((await transport.acquire()).kind, "deferred");
  assert.deepEqual(transport.calls, ["reserve:3", "dispatch:true"]);
});

test("the operational HTTP wire cannot read credentials or dispatch in 3E.1", async () => {
  const wire = createShowcaseHttpWire(() => assert.fail("key read"), () => assert.fail("evidence read"),
    async () => assert.fail("network call"));
  await assert.rejects(wire.send({ endpoint: "product", domain: 8, asin: SYNTHETIC_ASIN, stats: 90, buybox: 1 },
    new AbortController().signal), /disattivato/);
});

test("the interactive requester takes precedence when it starts during a showcase reservation", async () => {
  let releaseInteractive!: () => void;
  const pendingResponse = new Promise<void>((resolve) => { releaseInteractive = resolve; });
  let active = false;
  let interactive!: Promise<unknown>;
  const request = createKeepaHttpRequester({
    request: async () => {
      active = true;
      try {
        await pendingResponse;
        return Response.json({ products: [] });
      } finally { active = false; }
    },
    acquireBackgroundRequest: async () => assert.fail("ordinary search took a background lease"),
    releaseBackgroundRequest: async () => assert.fail("ordinary search released a background lease"),
    recordObservation: async () => {},
    clock: () => now,
  });
  const acquire = createShowcaseKeepaTransport({
    reserve: async () => {
      interactive = request(new URL("https://example.invalid/search"), { context: "interactive", estimatedTokenCost: 10 });
      return "1";
    },
    dispatch: async (_, __, pending) => { assert.equal(pending, true); return false; },
    settle: async () => assert.fail("undispatched request was accounted"),
  }, async () => active, { mode: "simulated", send: async () => assert.fail("showcase send during interactive search") });
  try {
    assert.deepEqual(await acquire({ key: "race", asin: SYNTHETIC_ASIN, identityId: "1", categoryId: "1", priority: 1 }),
      { kind: "deferred" });
  } finally { releaseInteractive(); }
  await interactive;
});

for (const budget of ["reserve", "exhausted"] as const) {
  test(`does not send with budget status ${budget}`, async () => {
    const transport = transportFixture({ budget });
    assert.equal((await transport.acquire()).kind, "deferred");
    assert.deepEqual(transport.calls, ["reserve:3"]);
  });
}
