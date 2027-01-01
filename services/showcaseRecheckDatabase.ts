import "server-only";

import { createGuardedShowcaseTestQuery, type ShowcaseQuery } from "./showcaseDatabase";
import type { RecheckLedger } from "./showcaseKeepaTransport";
import type { AppliedRecheck, RecheckPosition, RecheckStore } from "./showcaseRecheck";

function isLedgerRefusal(error: unknown) {
  if (!(error instanceof Error) || !("code" in error) || error.code !== "P0001") return false;
  return ["Telemetria Keepa insufficiente", "Budget o riserva Keepa insufficiente",
    "Replay o costo precedente non riconciliato", "Ricontrollo precedente non riconciliato", "Invio non autorizzato",
    "Confine di dispatch superato"].includes(error.message);
}

export function createShowcaseRecheckTestDatabase(
  connectionString: string,
  connect: (url: string) => ShowcaseQuery,
): { store: RecheckStore; ledger: RecheckLedger } {
  const query = createGuardedShowcaseTestQuery(connectionString, connect);
  return {
    store: {
      async loadPositions() {
        return (await query<{ position: RecheckPosition }>(
          "select showcase_private.recheck_snapshot() as position",
        )).map((row) => row.position);
      },
      async apply(position, eventKey, decision) {
        const [row] = await query<{ result: AppliedRecheck }>(
          "select showcase_private.apply_simulated_recheck($1::text::jsonb,$2,$3::text::jsonb) as result",
          [JSON.stringify(position), eventKey, JSON.stringify(decision)],
        );
        if (!row || !["verified", "withdrawn", "duplicate", "late"].includes(row.result.state)) {
          throw new Error("Esito del ricontrollo non valido.");
        }
        return row.result;
      },
      async promote(reserve, vacancy, eventKey) {
        const [row] = await query<{ promoted: boolean }>(
          "select showcase_private.promote_simulated_reserve($1::text::jsonb,$2::text::jsonb,$3) as promoted",
          [JSON.stringify(reserve), JSON.stringify(vacancy), eventKey],
        );
        return row?.promoted === true;
      },
    },
    ledger: {
      async reserve(key, identityId, categoryId, tokens, priority) {
        // A manual TEST ledger entry permits a simulated dispatch with worker OFF.
        // The run itself still observes the Rome automatic pause.
        try {
          const [row] = await query<{ id: string }>(
            "select showcase_private.reserve_simulated_recheck($1,$2::smallint,$3::integer,$4::bigint,$5::bigint)::text as id",
            [`test:${key}`, String(priority), String(tokens), identityId, categoryId],
          );
          return row?.id ?? null;
        } catch (error) {
          if (isLedgerRefusal(error)) return null;
          throw error;
        }
      },
      async dispatch(id, dispatchId, interactivePending) {
        try {
          const [row] = await query<{ sent: boolean }>(
            "select showcase_private.dispatch_keepa($1::bigint,1,1,$2::uuid,$3::boolean) as sent",
            [id, dispatchId, String(interactivePending)],
          );
          return row?.sent === true;
        } catch (error) {
          if (isLedgerRefusal(error)) return false;
          throw error;
        }
      },
      async settle(dispatchId, tokens, providerRequest) {
        await query(
          "select showcase_private.settle_keepa($1::uuid,nullif($2::text,'')::integer,$3::boolean,nullif($4::text,''))",
          [dispatchId, tokens === null ? "" : String(tokens), String(tokens === null), providerRequest ?? ""],
        );
      },
    },
  };
}
