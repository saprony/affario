import assert from "node:assert/strict";
import test from "node:test";
import { resolveShowcaseAmazon, showcaseAmazonPath } from "./showcaseAmazon";
import type { HomeOffer } from "./showcaseHome";
import { createShowcasePoll, showcasePollDelay } from "./showcasePolling";

const offer: HomeOffer = { asin: "Z3D0000001", title: "Variante sintetica", category: "smartphone", slot: 1,
  top: 1, image: null, note: null, total: 23000, prior: 26000, record: "absolute", lifetime: 100, topLifetime: 20 };
const url = "https://affario.test" + showcaseAmazonPath(offer, true);

for (const mode of ["navigate", "direct", "new-tab", "middle-click", "context-menu"]) {
  test("the same server GET validates " + mode, async () => {
    const response = await resolveShowcaseAmazon(new Request(url), async () => [offer]);
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("location"), "https://www.amazon.it/dp/Z3D0000001?tag=affario-21");
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  });
}

test("blocks changed, absent, expired and unverifiable offers", async () => {
  for (const offers of [[], [{ ...offer, asin: "Z3D0000002" }], [{ ...offer, total: 23100 }],
    [{ ...offer, prior: 27000 }], [{ ...offer, title: "Altra variante" }], [{ ...offer, record: "365" } as HomeOffer],
    [{ ...offer, lifetime: 0 }], [{ ...offer, top: null }], [{ ...offer, topLifetime: 0 }]]) {
    const response = await resolveShowcaseAmazon(new Request(url), async () => offers);
    assert.equal(response.status, 409);
    assert.equal(response.headers.has("location"), false);
  }
  const failure = await resolveShowcaseAmazon(new Request(url), async () => { throw Error("database down"); });
  assert.equal(failure.status, 409);
  assert.equal(failure.headers.has("location"), false);
  let tick = 0;
  const boundary = await resolveShowcaseAmazon(new Request(url), async () => [offer], () => tick++ ? 20 : 0);
  assert.equal(boundary.status, 409);
});

test("rejects speculative requests and ignores arbitrary destinations", async () => {
  const unexpected = async () => assert.fail("speculation must not read the database");
  assert.equal((await resolveShowcaseAmazon(new Request(url, { method: "HEAD" }), unexpected)).status, 405);
  assert.equal((await resolveShowcaseAmazon(new Request(url, { headers: { "Sec-Purpose": "prefetch" } }), unexpected)).status, 204);
  const response = await resolveShowcaseAmazon(new Request(url + "&destination=https://example.invalid"), async () => [offer]);
  assert.equal(response.headers.get("location"), "https://www.amazon.it/dp/Z3D0000001?tag=affario-21");
});

test("poll schedule distinguishes disabled, empty, populated and hidden", () => {
  assert.equal(showcasePollDelay(false, true, true), null);
  assert.equal(showcasePollDelay(true, false, true), null);
  assert.equal(showcasePollDelay(true, true, false), 30_000);
  assert.equal(showcasePollDelay(true, true, true), 8_000);
});

test("coalesces reads and never accepts a response from an invalidated epoch", async () => {
  const pending: Array<(offers: string[]) => void> = [];
  const poll = createShowcasePoll(() => new Promise<string[]>((resolve) => pending.push(resolve)));
  const old = poll.read();
  const shared = poll.read();
  await Promise.resolve();
  assert.equal(pending.length, 1);
  poll.invalidate();
  const newRead = poll.read();
  const newShared = poll.read();
  assert.equal(pending.length, 1);
  pending[0](["withdrawn offer"]);
  assert.equal(await old, undefined);
  assert.equal(await shared, undefined);
  await Promise.resolve();
  assert.equal(pending.length, 2);
  pending[1]([]);
  assert.deepEqual(await newRead, []);
  assert.deepEqual(await newShared, []);
});
