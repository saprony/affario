import assert from "node:assert/strict";
import test from "node:test";
import { authSubjects, finishShowcaseLogout } from "./showcaseAdminAuth";

for (const [admin, auth, expected] of [
  ["ok", "ok", "confirmed"], ["ok", "no", "auth-unconfirmed"],
  ["throw", "ok", "admin-unconfirmed"], ["throw", "throw", "unconfirmed"],
] as const) {
  test("logout revocation " + admin + "/" + auth, async () => {
    const calls: string[] = [];
    const revoke = (where: string, outcome: string) => async () => {
      calls.push(where);
      if (outcome === "throw") throw new Error("Temporarily unavailable");
      return outcome === "ok";
    };
    const status = await finishShowcaseLogout(revoke("database", admin), revoke("auth", auth),
      async () => { calls.push("cookie"); });
    assert.equal(status, expected);
    assert.deepEqual(calls, ["database", "auth", "cookie"]);
  });
}

test("authentication subjects keep client and normalized account independent", () => {
  const opaque = (value: string) => "opaque(" + value + ")";
  const origin = authSubjects("client-1", " Admin@Example.invalid ", opaque);
  const sameAccount = authSubjects("client-2", "admin@example.invalid", opaque);
  const sameClient = authSubjects("client-1", "other@example.invalid", opaque);
  assert.equal(origin.account, sameAccount.account);
  assert.notEqual(origin.client, sameAccount.client);
  assert.equal(origin.client, sameClient.client);
  assert.notEqual(origin.account, sameClient.account);
});

test("a revocation timeout still clears the browser session and reports incomplete revocation", async () => {
  let cleared = false;
  const result = await finishShowcaseLogout(
    async () => true,
    () => new Promise<boolean>(() => {}),
    async () => { cleared = true; },
    5,
  );
  assert.equal(result, "auth-unconfirmed");
  assert.equal(cleared, true);
});
