import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import postgres from "postgres";
import { authSubjects } from "./showcaseAdminAuth";

export const testRef = "lwaehxhjrdvpqousunnf";
const cookieName = "__Secure-affario-showcase";
const cookiePath = "/admin/vetrine";
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
let pool: ReturnType<typeof postgres> | undefined;
type AdminSql = (parts: TemplateStringsArray, ...values: (string | number | boolean | null)[]) =>
  Promise<postgres.Row[]>;
export type AdminCookie = {
  token: string; refresh: string; user: string; authSession: string; session?: string; deadline: number;
};

export function adminConfig() {
  const { AFFARIO_TEST_ADMIN_ENABLED, AFFARIO_TEST_ADMIN_DATABASE_URL, AFFARIO_TEST_ADMIN_AUTH_KEY,
    AFFARIO_TEST_ADMIN_COOKIE_KEY, AFFARIO_TEST_ADMIN_ORIGIN, AFFARIO_TEST_ADMIN_CA } = process.env;
  if (process.env.VERCEL || AFFARIO_TEST_ADMIN_ENABLED !== "1" || !AFFARIO_TEST_ADMIN_DATABASE_URL ||
      !AFFARIO_TEST_ADMIN_AUTH_KEY || !AFFARIO_TEST_ADMIN_COOKIE_KEY || AFFARIO_TEST_ADMIN_COOKIE_KEY.length < 32 ||
      !AFFARIO_TEST_ADMIN_CA?.startsWith("-----BEGIN CERTIFICATE-----") ||
      !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(AFFARIO_TEST_ADMIN_ORIGIN ?? "")) return null;
  try {
    const db = new URL(AFFARIO_TEST_ADMIN_DATABASE_URL);
    if (db.protocol !== "postgresql:" || db.hostname !== "aws-0-eu-west-3.pooler.supabase.com" ||
        db.port !== "6543" || db.pathname !== "/postgres" || db.search || db.hash ||
        !new RegExp("^showcase_test_admin_[a-z0-9]+\\." + testRef + "$").test(db.username) || !db.password) return null;
    const key = AFFARIO_TEST_ADMIN_AUTH_KEY;
    if (!key.startsWith("sb_publishable_")) {
      const payload = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString());
      if (payload.role !== "anon" || payload.ref !== testRef) return null;
    }
    return { db: db.href, key, secret: AFFARIO_TEST_ADMIN_COOKIE_KEY, origin: AFFARIO_TEST_ADMIN_ORIGIN, ca: AFFARIO_TEST_ADMIN_CA };
  } catch {
    return null;
  }
}

export function authClient() {
  const config = adminConfig();
  if (!config) throw new Error("Admin setup unavailable");
  return createClient("https://" + testRef + ".supabase.co", config.key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
}

export async function assertOrigin() {
  const config = adminConfig();
  if (!config) throw new Error("Origin denied");
  const request = await headers();
  if (request.get("origin") !== config.origin || request.get("host") !== new URL(config.origin!).host) {
    throw new Error("Origin denied");
  }
}

function signature(value: string, encoding: "base64url" | "hex" = "base64url") {
  const config = adminConfig();
  if (!config) throw new Error("Admin setup unavailable");
  return createHmac("sha256", config.secret).update(value).digest(encoding);
}

export async function readAdminCookie(): Promise<AdminCookie | null> {
  const raw = (await cookies()).get(cookieName)?.value;
  if (!raw || !adminConfig()) return null;
  const [value, mac, extra] = raw.split(".");
  if (!value || !mac || extra || mac.length !== 43 ||
      !/^[\w-]{43}$/.test(mac) || !timingSafeEqual(Buffer.from(signature(value)), Buffer.from(mac))) return null;
  try {
    const state = JSON.parse(Buffer.from(value, "base64url").toString()) as AdminCookie;
    return state.deadline > Date.now() && uuid.test(state.user) && uuid.test(state.authSession) ? state : null;
  } catch {
    return null;
  }
}

export async function writeAdminCookie(state?: AdminCookie) {
  const jar = await cookies();
  const value = state ? Buffer.from(JSON.stringify(state)).toString("base64url") : "";
  jar.set(cookieName, state ? value + "." + signature(value) : "", {
    path: cookiePath, httpOnly: true, secure: true, sameSite: "strict",
    maxAge: state ? Math.max(0, Math.floor((state.deadline - Date.now()) / 1000)) : 0,
  });
}

export async function claims(token: string) {
  const { data, error } = await authClient().auth.getClaims(token);
  const c = data?.claims;
  if (error || !c || c.iss !== "https://" + testRef + ".supabase.co/auth/v1" ||
      !uuid.test(String(c.sub)) || !uuid.test(String(c.session_id))) throw new Error("Auth invalid");
  const amr = Array.isArray(c.amr) ? c.amr : [];
  const stamp = Math.max(0, ...amr.flatMap((entry) =>
    typeof entry === "object" && entry.method === "totp" ? [Number(entry.timestamp)] : []));
  return { user: c.sub, authSession: String(c.session_id), aal: c.aal, mfa: stamp ? new Date(stamp * 1000) : null };
}

export async function testTransaction<T>(work: (sql: AdminSql) => Promise<T>): Promise<T> {
  const config = adminConfig();
  if (!config) throw new Error("Admin setup unavailable");
  pool ??= postgres(config.db, {
    prepare: false, ssl: { ca: config.ca, servername: "aws-0-eu-west-3.pooler.supabase.com", rejectUnauthorized: true },
    max: 3, connect_timeout: 7,
  });
  return await pool.begin(async (transaction) => {
    // Postgres.js passes a callable tag, but its TransactionSql declaration omits call signatures.
    const sql = transaction as unknown as AdminSql;
    await sql`set local role showcase_admin`;
    const [target] = await sql`select showcase_private.admin_test_target() as target, current_user as role`;
    if (target?.target !== testRef || target?.role !== "showcase_admin") throw new Error("Database target denied");
    return await work(sql);
  }) as T;
}

export async function limitAdminAuth(operation: "signin" | "totp" | "refresh", account: string) {
  // This route only supports a loopback listener. Request-supplied forwarding headers cannot reset its client bucket.
  const { client, account: subject } = authSubjects("loopback", account, (value) => signature(value, "hex"));
  const allowed = await testTransaction(async (sql) => {
    const [row] = await sql`select showcase_private.admit_admin_auth(${operation},${client},${subject}) as allowed`;
    return row?.allowed === true;
  });
  if (!allowed) throw new Error("Too many requests");
}

export async function adminTransaction<T>(work: (sql: AdminSql, session: string) => Promise<T>) {
  const state = await readAdminCookie();
  const session = state?.session;
  if (!session) throw new Error("Admin session missing");
  const c = await claims(state.token);
  if (c.aal !== "aal2" || !c.mfa || c.user !== state.user || c.authSession !== state.authSession) {
    throw new Error("Admin MFA required");
  }
  const timestamp = c.mfa.toISOString();
  return testTransaction(async (sql) => {
    await sql`select showcase_private.check_admin_binding(${session}::uuid,${c.user}::uuid,
      ${c.authSession}::uuid,${timestamp}::timestamptz)`;
    return work(sql, session);
  });
}
