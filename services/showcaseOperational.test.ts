import assert from "node:assert/strict";
import test from "node:test";
import { showcaseFixture } from "../test-support/showcaseFixtures";
import { adaptKeepaProductCandidate } from "./keepaProductAdapter";
import { bindShowcaseCoverage, type CoverageAttestation } from "./showcaseCoverage";
import { createLedgerDiscovery } from "./showcaseDiscovery";
import { evaluateShowcaseEconomics } from "./showcaseEconomics";
import type { ShowcaseQuery } from "./showcaseDatabase";
import type { RecheckAcquisition } from "./showcaseKeepaTransport";

test("discovery reserves and dispatches before the controlled wire, then reconciles exactly once", async () => {
  const calls: string[] = [];
  let sent = false;
  const query: ShowcaseQuery = async <Row>(statement: string, values: readonly string[] = []) => {
    if (statement.includes("reserve_runtime_discovery")) { calls.push("reserve"); return [{id:"1"}] as Row[]; }
    if (statement.includes("dispatch_runtime_keepa")) {
      calls.push("dispatch"); if (sent) return [{sent:false}] as Row[];
      sent = true; return [{sent:true}] as Row[];
    }
    assert.ok(statement.includes("settle_keepa"));
    calls.push("settle:" + values[1]);
    return [];
  };
  const discover = createLedgerDiscovery(query, true, async () => {
    calls.push("wire"); return { products: [], tokensConsumed: 7 };
  });
  await discover("smartphone"); await discover("smartphone");
  assert.deepEqual(calls, ["reserve","dispatch","wire","settle:7","reserve","dispatch"]);
});

test("discovery timeout is charged as uncertain and real mode never invokes the wire", async () => {
  const query: ShowcaseQuery = async <Row>(statement: string, values: readonly string[] = []) => {
    if (statement.includes("reserve")) return [{id:"1"}] as Row[];
    if (statement.includes("dispatch")) return [{sent:true}] as Row[];
    assert.equal(values[1], "");
    assert.equal(values[2], "true");
    return [];
  };
  assert.deepEqual(await createLedgerDiscovery(query, true, async () => { throw Error("timeout"); })("smartphone"), []);
  assert.deepEqual(await createLedgerDiscovery(async () => assert.fail("ledger touched"), false,
    async () => assert.fail("real send"))("smartphone"), []);
});

test("history needs a bound attestation and a bounded window cannot claim an absolute record", () => {
  const { acquisition } = showcaseFixture();
  const candidate = adaptKeepaProductCandidate(acquisition.response);
  const witness: CoverageAttestation = {
    acquisitionKey: acquisition.acquisitionKey, asin: acquisition.response.product.asin, domain: 8,
    kind: "bounded-window", window: acquisition.coverage,
  };
  const evaluate = (input: RecheckAcquisition) => evaluateShowcaseEconomics(candidate, input.coverage, input.observedAt, 30000);
  assert.notEqual(evaluate(bindShowcaseCoverage(acquisition, null)).reason, null);
  assert.notEqual(evaluate(bindShowcaseCoverage(acquisition, { ...witness, acquisitionKey: "different" })).reason, null);
  const result = evaluate(bindShowcaseCoverage(acquisition, witness));
  assert.equal(result.reason, null);
  assert.equal(result.data.record_class, "365");
  for (const [days, record] of [[200, "180"], [100, "90"], [60, null]] as const) {
    const from = new Date(Date.parse(acquisition.observedAt) - days * 86_400_000).toISOString();
    const bounded = evaluate(bindShowcaseCoverage(acquisition, { ...witness, window: { ...witness.window, from } }));
    if (record === null) assert.notEqual(bounded.reason, null);
    else {
      assert.equal(bounded.reason, null);
      assert.equal(bounded.data.record_class, record);
    }
  }
});
