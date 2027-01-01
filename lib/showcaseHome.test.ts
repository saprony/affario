import assert from "node:assert/strict";
import test from "node:test";
import { projectHomeOffers } from "./showcaseHome";

const row = { category_code: "smartphone", slot: 1, top_rank: 1, asin: "Z3D0000001", title: "Variante sintetica",
  total_cents: 5000, previous_min_cents: 6000, record_class: "absolute", image_note: "indicative",
  server_at: "2027-01-01T10:00:00Z", visible_until: "2027-01-01T10:01:00Z",
  top_visible_until: "2027-01-01T10:00:15Z" };

test("homepage exposes display fields and independent editorial expiry only", () => {
  const [offer] = projectHomeOffers([{ ...row, internal_id: 1, amazon_url: "https://example.invalid" }]);
  assert.equal(offer.asin, row.asin);
  assert.equal(offer.lifetime, 60_000);
  assert.equal(offer.topLifetime, 15_000);
  assert.equal(offer.note, "Immagine indicativa.");
  assert.equal("internal_id" in offer || "amazon_url" in offer, false);
});

test("rejects expired, malformed and economically invalid public rows", () => {
  for (const invalid of [{ visible_until: row.server_at }, { asin: "invalid" }, { slot: 6 },
    { previous_min_cents: row.total_cents }, { category_code: "unknown" }]) {
    assert.deepEqual(projectHomeOffers([{ ...row, ...invalid }]), []);
  }
  assert.equal(projectHomeOffers([{ ...row, record_class: "90" }])[0].top, null);
  assert.equal(projectHomeOffers([{ ...row, top_visible_until: row.server_at }])[0].top, null);
});

test("preserves PostgreSQL Date milliseconds at both expiry boundaries", () => {
  const expiry = new Date("2027-01-01T10:00:15.523Z");
  const project = (offset: number) => projectHomeOffers([{
    ...row, server_at: new Date(expiry.getTime() + offset), visible_until: expiry, top_visible_until: expiry,
  }]);
  assert.equal(project(-1)[0].lifetime, 1);
  assert.equal(project(-1)[0].topLifetime, 1);
  assert.deepEqual(project(0), []);
  assert.deepEqual(project(1), []);
  assert.deepEqual(projectHomeOffers([{ ...row, visible_until: new Date(NaN) }]), []);
  assert.deepEqual(projectHomeOffers([{ ...row, server_at: new Date(NaN) }]), []);
});
