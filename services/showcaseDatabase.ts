import "server-only";

import type { ShowcaseRule, ShowcaseStore, SubmissionState } from "./showcaseSelection";

const TEST_PROJECT = "lwaehxhjrdvpqousunnf";

// Inject a PostgreSQL driver bound to a single connection URL. The driver
// must use bound parameters; no browser role may invoke the private RPCs.
export type ShowcaseQuery = <Row>(statement: string, parameters?: readonly string[]) => Promise<readonly Row[]>;

export function createGuardedShowcaseTestQuery(connectionString: string, connect: (url: string) => ShowcaseQuery): ShowcaseQuery {
  const url = new URL(connectionString);
  const user = decodeURIComponent(url.username);
  const [role, project, extra] = user.split(".");
  if (url.protocol !== "postgresql:" || !/^aws-\d+-eu-west-3\.pooler\.supabase\.com$/.test(url.hostname) ||
      url.port !== "6543" || url.pathname !== "/postgres" || url.search || url.hash ||
      project !== TEST_PROJECT || extra !== undefined ||
      !/^(showcase_worker|showcase_test_worker_[a-f0-9]{12})$/.test(role) || !url.password) {
    throw new Error("Connessione autorizzata solo al worker AFFARIO-TEST.");
  }
  const query = connect(connectionString);
  return async (statement, parameters) => {
    const rows = await query<{ target: string }>("select showcase_private.simulation_target() as target");
    if (rows.length !== 1 || rows[0].target !== TEST_PROJECT) throw new Error("Identità AFFARIO-TEST non confermata.");
    return query(statement, parameters);
  };
}

export function createShowcaseTestStore(connectionString: string, connect: (url: string) => ShowcaseQuery): ShowcaseStore {
  const query = createGuardedShowcaseTestQuery(connectionString, connect);
  return {
    async loadRules() {
      return query<ShowcaseRule>("select category, subcategory, brand, minimum_cents as \"minimumCents\" from showcase_private.candidate_rules()");
    },
    async submit(candidate) {
      const rows = await query<{ state: SubmissionState }>(
        "select showcase_private.submit_simulated_candidate($1::text::jsonb) as state", [JSON.stringify(candidate)],
      );
      if (rows.length !== 1 || !["opportunity","evaluated","duplicate","late"].includes(rows[0].state)) {
        throw new Error("Esito Vetrine non valido.");
      }
      return rows[0].state;
    },
  };
}
