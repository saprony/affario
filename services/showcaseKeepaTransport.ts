import { randomUUID } from "node:crypto";
import {
  buildKeepaProductRequest,
  decodeKeepaProductResponse,
  KEEPA_HTTP_TIMEOUT_MS,
  KEEPA_PRODUCT_REQUEST_ESTIMATED_TOKENS,
  type KeepaProductResult,
} from "./keepaClient";
import type { ShowcaseCoverage } from "./showcaseEconomics";

export type RecheckAcquisition = {
  response: KeepaProductResult;
  coverage: ShowcaseCoverage;
  acquisitionKey: string;
  observedAt: string;
  acquiredAt: string;
  amazonCheck?: { asin: string; amazonDomain: number; totalCents: number | null; available: boolean };
};

export type KeepaRecheckRequest = { endpoint: "product"; domain: 8; asin: string; stats: 90; buybox: 1 };
export type RecheckLedger = {
  reserve(key: string, identityId: string, categoryId: string, tokens: number, priority: number): Promise<string | null>;
  dispatch(id: string, dispatchId: string, interactivePending: boolean): Promise<boolean>;
  settle(dispatchId: string, tokens: number | null, providerRequest: string | null): Promise<void>;
};

export type SimulatedKeepaWire = {
  mode: "simulated";
  send(request: KeepaRecheckRequest, signal: AbortSignal): Promise<{
    body: Record<string, unknown>;
    coverage: ShowcaseCoverage;
    observedAt: string;
    acquiredAt: string;
    providerRequest?: string;
    amazonCheck?: RecheckAcquisition["amazonCheck"];
  }>;
};

// 3E.1 has no activation path for a physical send, including through configuration.
const REAL_KEEPA_ENABLED = false;
type RealKeepaWire = Omit<SimulatedKeepaWire, "mode"> & { mode: "http" };
type KeepaWire = SimulatedKeepaWire | RealKeepaWire;

export function createShowcaseHttpWire(
  apiKey: () => string,
  evidence: (body: Record<string, unknown>, acquiredAt: string) =>
    Pick<Awaited<ReturnType<SimulatedKeepaWire["send"]>>, "coverage" | "observedAt">,
  request: typeof fetch = fetch,
): RealKeepaWire {
  return {
    mode: "http",
    async send(input, signal) {
      if (!REAL_KEEPA_ENABLED) throw new Error("Trasporto Keepa reale disattivato.");
      const response = await request(buildKeepaProductRequest(input.asin, apiKey()), {
        method: "GET", headers: { Accept: "application/json" }, cache: "no-store", redirect: "error", signal,
      });
      const acquiredAt = new Date().toISOString();
      const body: unknown = await response.json();
      if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Risposta Keepa non valida.");
      const payload = body as Record<string, unknown>;
      return { body: payload, acquiredAt, ...evidence(payload, acquiredAt) };
    },
  };
}

export type RecheckReceipt =
  | { kind: "acquired"; acquisition: RecheckAcquisition }
  | { kind: "deferred" }
  | { kind: "uncertain" | "invalid_response" | "identity_mismatch"; dispatchId: string };

export function createShowcaseKeepaTransport(
  ledger: RecheckLedger,
  interactivePending: () => Promise<boolean>,
  wire: KeepaWire,
) {
  if (wire.mode !== "simulated" && !REAL_KEEPA_ENABLED) throw new Error("Trasporto Keepa reale disattivato.");
  return async function acquire(input: {
    key: string; asin: string; identityId: string; categoryId: string; priority: number;
  }): Promise<RecheckReceipt> {
    if (!/^[A-Z0-9]{10}$/.test(input.asin)) throw new Error("ASIN di ricontrollo non valido.");
    if (await interactivePending()) return { kind: "deferred" };
    const reservation = await ledger.reserve(input.key, input.identityId, input.categoryId,
      KEEPA_PRODUCT_REQUEST_ESTIMATED_TOKENS, input.priority);
    if (reservation === null) return { kind: "deferred" };
    const dispatchId = randomUUID();
    if (!await ledger.dispatch(reservation, dispatchId, await interactivePending())) return { kind: "deferred" };

    let reply: Awaited<ReturnType<SimulatedKeepaWire["send"]>>;
    try {
      reply = await wire.send({ endpoint: "product", domain: 8, asin: input.asin, stats: 90, buybox: 1 },
        AbortSignal.timeout(KEEPA_HTTP_TIMEOUT_MS));
    } catch {
      // The physical send may already have consumed tokens. Never retry here.
      await ledger.settle(dispatchId, null, null);
      return { kind: "uncertain", dispatchId };
    }
    const consumed = reply.body.tokensConsumed;
    const cost = typeof consumed === "number" && Number.isSafeInteger(consumed) &&
      consumed >= 0 && consumed <= 2_147_483_647 ? consumed : null;
    // Account for the response even if its product payload is unusable.
    await ledger.settle(dispatchId, cost, reply.providerRequest ?? null);
    if (cost === null) return { kind: "uncertain", dispatchId };
    const first = Array.isArray(reply.body.products) ? reply.body.products[0] : null;
    if (first && typeof first === "object" &&
        ((typeof first.asin === "string" && first.asin !== input.asin) ||
         (typeof first.domainId === "number" && first.domainId !== 8))) return { kind: "identity_mismatch", dispatchId };
    try {
      const response = decodeKeepaProductResponse(reply.body, input.asin, "OK");
      return { kind: "acquired", acquisition: {
        response, coverage: reply.coverage, acquisitionKey: `recheck:${dispatchId}`,
        observedAt: reply.observedAt, acquiredAt: reply.acquiredAt, amazonCheck: reply.amazonCheck,
      } };
    } catch {
      return { kind: "invalid_response", dispatchId };
    }
  };
}
