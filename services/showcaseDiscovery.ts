import { randomUUID } from "node:crypto";
import { KEEPA_HTTP_TIMEOUT_MS, type KeepaProductSearchResult } from "./keepaClient";
import type { ShowcaseQuery } from "./showcaseDatabase";

export type DiscoveryWire = (term: string, signal: AbortSignal) =>
  Promise<{ products: KeepaProductSearchResult["products"]; tokensConsumed: number | null }>;

export function createLedgerDiscovery(query: ShowcaseQuery, trial: boolean, send: DiscoveryWire) {
  return async (queryTerm: string): Promise<KeepaProductSearchResult["products"]> => {
    const term = queryTerm.trim().replace(/\s+/gu, " ");
    if (term.length < 2 || term.length > 120 || !trial) return [];
    const [reservation] = await query<{ id: string | null }>(
      "select showcase_private.reserve_runtime_discovery($1::text,$2::text::boolean)::text as id", [term, String(trial)]);
    if (!reservation?.id) return [];
    const dispatch = randomUUID();
    const [permission] = await query<{ sent: boolean }>(
      "select showcase_private.dispatch_runtime_keepa($1::bigint,$2::uuid,$3::text::boolean) as sent",
      [reservation.id, dispatch, String(trial)]);
    if (!permission?.sent) return [];

    let reply: Awaited<ReturnType<DiscoveryWire>> | undefined;
    try {
      reply = await send(term, AbortSignal.timeout(KEEPA_HTTP_TIMEOUT_MS));
    } catch { /* The provider may have received the request. Reconcile as uncertain. */ }
    const tokens = reply?.tokensConsumed;
    const cost = typeof tokens === "number" && Number.isSafeInteger(tokens) && tokens >= 0 &&
      tokens <= 2_147_483_647 ? tokens : null;
    await query("select showcase_private.settle_keepa($1::uuid,nullif($2::text,'')::integer,$3::text::boolean,null)",
      [dispatch, cost === null ? "" : String(cost), String(cost === null)]);
    return cost === null ? [] : reply?.products ?? [];
  };
}
