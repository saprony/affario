import "server-only";
import postgres from "postgres";
import { randomUUID } from "node:crypto";
import { createKeepaHttpRequester, type KeepaHttpRequesterDependencies, type KeepaProductSummary } from "./keepaClient";
import type { ShowcaseQuery } from "./showcaseDatabase";
import { createShowcaseKeepaTransport, type RecheckAcquisition, type RecheckLedger, type SimulatedKeepaWire } from "./showcaseKeepaTransport";
import { runShowcaseRecheck, type AppliedRecheck, type RecheckPosition, type RecheckStore } from "./showcaseRecheck";
import { showcaseNightPause } from "./showcaseRecheckClock";
import { selectShowcaseOpportunities, type DiscoveryCandidate, type ShowcaseRule, type SubmissionState, type ShowcaseStore } from "./showcaseSelection";
import { createLedgerDiscovery, type DiscoveryWire } from "./showcaseDiscovery";
import { bindShowcaseCoverage, type CoverageAttestation } from "./showcaseCoverage";

const testRef = "lwaehxhjrdvpqousunnf";

export function connectShowcaseTrial(connectionString: string, ca: string) {
  const url = new URL(connectionString);
  if (process.env.VERCEL || url.protocol !== "postgresql:" ||
      url.hostname !== "aws-0-eu-west-3.pooler.supabase.com" || url.port !== "6543" ||
      url.pathname !== "/postgres" || url.search || url.hash ||
      !/^showcase_test_worker_[a-f0-9]{12}\.lwaehxhjrdvpqousunnf$/.test(url.username) ||
      !url.password || !ca.startsWith("-----BEGIN CERTIFICATE-----")) {
    throw new Error("Connessione consentita solo al collaudo AFFARIO-TEST.");
  }
  const pool = postgres(url.href, { max: 2, prepare: false, connect_timeout: 5,
    ssl: { ca, servername: url.hostname, rejectUnauthorized: true } });
  const query: ShowcaseQuery = async <Row>(statement: string, parameters: readonly string[] = []) =>
    pool.begin(async (sql) => {
      await sql.unsafe("set local role showcase_worker");
      const [binding] = await sql.unsafe("select showcase_private.runtime_project_ref() as target");
      if (binding?.target !== testRef) throw new Error("Perimetro AFFARIO-TEST non confermato.");
      return await sql.unsafe(statement, [...parameters]) as unknown as Row[];
    }) as Promise<Row[]>;
  return { query, close: () => pool.end({ timeout: 2 }) };
}

async function deferOnBudget<T>(run: () => Promise<T>, refused: T): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "P0001" &&
      ["Telemetria Keepa insufficiente", "Budget o riserva Keepa insufficiente", "Invio non autorizzato",
        "Replay o costo precedente non riconciliato", "Confine di dispatch superato",
        "Ricontrollo precedente non riconciliato"].includes(error.message)) return refused;
    throw error;
  }
}

export function createShowcaseRuntimeDatabase(query: ShowcaseQuery, trial: boolean) {
  const mode = String(trial);
  const candidates: ShowcaseStore = {
    loadRules: () => query<ShowcaseRule>(
      'select category, subcategory, brand, minimum_cents as "minimumCents" from showcase_private.runtime_candidate_rules()',
    ),
    async submit(candidate) {
      const [row] = await query<{ state: SubmissionState }>(
        "select showcase_private.submit_candidate($1::text::jsonb,$2::text::boolean) as state", [JSON.stringify(candidate), mode]);
      if (!row || !["opportunity","evaluated","duplicate","late"].includes(row.state)) throw Error("Esito candidatura non valido.");
      return row.state;
    },
  };
  const rechecks: RecheckStore = {
    async loadPositions() {
      return (await query<{ position: RecheckPosition }>(
        "select showcase_private.runtime_recheck_snapshot($1::text::boolean) as position", [mode])).map((row) => row.position);
    },
    async apply(position, event, decision) {
      const [row] = await query<{ result: AppliedRecheck }>(
        "select showcase_private.apply_recheck($1::text::jsonb,$2::text,$3::text::jsonb,$4::text::boolean) as result",
        [JSON.stringify(position), event, JSON.stringify(decision), mode]);
      if (!row || !["verified","withdrawn","late","duplicate"].includes(row.result.state)) throw Error("Esito ricontrollo non valido.");
      return row.result;
    },
    async promote(reserve, vacancy, event) {
      const [row] = await query<{ promoted: boolean }>(
        "select showcase_private.promote_checked_reserve($1::text::jsonb,$2::text::jsonb,$3::text,$4::text::boolean) as promoted",
        [JSON.stringify(reserve), JSON.stringify(vacancy), event, mode]);
      return row?.promoted === true;
    },
  };
  const ledger: RecheckLedger = {
    reserve: (key, identityId, categoryId, tokens, priority) => deferOnBudget(async () => {
      const [row] = await query<{ id: string | null }>(
        "select showcase_private.reserve_runtime_recheck($1::text,$2::smallint,$3::int,$4::bigint,$5::bigint,$6::text::boolean)::text as id",
        [key, String(priority), String(tokens), identityId, categoryId, mode]);
      return row?.id ?? null;
    }, null),
    dispatch: (id, dispatch, pending) => deferOnBudget(async () => {
      const [row] = await query<{ sent: boolean }>(
          "select case when $3::text::boolean then false else showcase_private.dispatch_runtime_keepa($1::bigint,$2::uuid,$4::text::boolean) end as sent",
          [id, dispatch, String(pending), mode]);
      return row?.sent === true;
    }, false),
    async settle(id, cost, providerRequest) {
      await query("select showcase_private.settle_keepa($1::uuid,nullif($2::text,'')::integer,$3::text::boolean,nullif($4::text,''))",
        [id, cost === null ? "" : String(cost), String(cost === null), providerRequest ?? ""]);
    },
  };
  return { candidates, rechecks, ledger };
}

export function createShowcaseTrialInteractiveRequester(
  connection: ReturnType<typeof connectShowcaseTrial>, dependencies: KeepaHttpRequesterDependencies,
) {
  return createKeepaHttpRequester({
    ...dependencies,
    withInteractiveLease: (work) => withShowcaseTrialInteractiveLease(connection, work),
  });
}

export async function withShowcaseTrialInteractiveLease<T>(
  connection: ReturnType<typeof connectShowcaseTrial>, work: () => Promise<T>,
) {
  const id = randomUUID();
  const [row] = await connection.query<{ allowed: boolean }>(
    "select showcase_private.begin_runtime_interactive($1::uuid,true) as allowed", [id]);
  if (!row?.allowed) throw new Error("Precedenza interattiva Test non disponibile.");
  try { return await work(); }
  finally {
    await connection.query("select showcase_private.end_runtime_interactive($1::uuid)", [id]);
  }
}

let configuredTrial: ReturnType<typeof connectShowcaseTrial> | undefined;

export function withConfiguredShowcaseTrialInteractiveLease<T>(work: () => Promise<T>) {
  if (process.env.VERCEL || process.env.AFFARIO_TEST_SHOWCASE_PRIORITY !== "1") {
    throw new Error("Precedenza interattiva autorizzata solo nel collaudo locale.");
  }
  configuredTrial ??= connectShowcaseTrial(process.env.AFFARIO_TEST_SHOWCASE_WORKER_DATABASE_URL ?? "",
    process.env.AFFARIO_TEST_SHOWCASE_WORKER_CA ?? "");
  return withShowcaseTrialInteractiveLease(configuredTrial, work);
}

export async function runShowcaseTrial(
  connection: ReturnType<typeof connectShowcaseTrial>,
  input: {
    discovery: { terms: readonly string[]; send: DiscoveryWire;
      classify: (product: KeepaProductSummary) => Omit<DiscoveryCandidate, "product"> | null };
    acquire: (asin: string) => Promise<Omit<RecheckAcquisition, "coverage">>;
    attest: (acquisition: Omit<RecheckAcquisition, "coverage">) => CoverageAttestation | null;
    wire: SimulatedKeepaWire;
    cached: (position: RecheckPosition) => Promise<RecheckAcquisition | null>;
    clock?: () => Date;
  },
) {
  const clock = input.clock ?? (() => new Date());
  const interactivePending = async () => {
    const [row] = await connection.query<{ pending: boolean }>(
      "select showcase_private.runtime_interactive_pending() as pending");
    return row?.pending !== false;
  };
  if (showcaseNightPause(clock())) return { paused: true, selections: [], recheck: null };
  if (await interactivePending()) return { paused: false, selections: [], recheck: null };
  const { candidates, rechecks, ledger } = createShowcaseRuntimeDatabase(connection.query, true);
  const cached = new Map<string, RecheckAcquisition>();
  const discover = createLedgerDiscovery(connection.query, true, input.discovery.send);
  const bind = (acquisition: Omit<RecheckAcquisition, "coverage">) => bindShowcaseCoverage(acquisition, input.attest(acquisition));
  const selections = await selectShowcaseOpportunities({
    mode: "simulated",
    async discover() {
      const found: DiscoveryCandidate[] = [];
      for (const term of input.discovery.terms) {
        if (showcaseNightPause(clock()) || await interactivePending()) break;
        const products = await deferOnBudget(() => discover(term), []);
        for (const product of products) {
          const classification = input.discovery.classify(product);
          if (classification) found.push({ product, ...classification });
        }
      }
      return found;
    },
    async acquire(asin) {
      const acquisition = bind(await input.acquire(asin));
      cached.set(asin, acquisition);
      return acquisition;
    },
  }, candidates, clock);
  const acquireRecheck = createShowcaseKeepaTransport(ledger, interactivePending, input.wire);
  const recheck = await runShowcaseRecheck(rechecks, {
    cached: async (position) => {
      const value = cached.get(position.asin) ?? await input.cached(position);
      return value ? bind(value) : null;
    },
    acquire: async (input) => {
      const receipt = await acquireRecheck(input);
      return receipt.kind === "acquired" ? { ...receipt, acquisition: bind(receipt.acquisition) } : receipt;
    },
  }, clock);
  return { paused: false, selections, recheck };
}
