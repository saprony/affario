import "server-only";
import postgres from "postgres";
import { projectHomeOffers } from "@/lib/showcaseHome";

const poolHost = "aws-0-eu-west-3.pooler.supabase.com";
const ref = "lwaehxhjrdvpqousunnf";
let pool: ReturnType<typeof postgres> | undefined;

export function showcaseHomeEnabled() {
  return !process.env.VERCEL && process.env.AFFARIO_TEST_SHOWCASE_HOME === "1";
}

export async function readShowcaseHome() {
  if (!showcaseHomeEnabled()) return [];
  try {
    const url = new URL(process.env.AFFARIO_TEST_SHOWCASE_READER_DATABASE_URL ?? "");
    const ca = process.env.AFFARIO_TEST_SHOWCASE_READER_CA;
    if (url.protocol !== "postgresql:" || url.hostname !== poolHost || url.port !== "6543" ||
      !new RegExp("^showcase_test_reader_[a-z0-9]+\\." + ref + "$").test(url.username) ||
      !url.password || url.pathname !== "/postgres" || url.search || url.hash ||
      !ca?.startsWith("-----BEGIN CERTIFICATE-----")) return [];

    pool ??= postgres(url.href, { max: 2, prepare: false, connect_timeout: 3, idle_timeout: 20,
      ssl: { ca, servername: poolHost, rejectUnauthorized: true } });
    return await pool.begin(async (sql) => {
      await sql.unsafe("set local role showcase_reader");
      await sql.unsafe("set local statement_timeout = '2s'");
      const rows = await sql.unsafe("select * from showcase_private.read_showcase_home() limit 35");
      return projectHomeOffers(rows);
    });
  } catch {
    return [];
  }
}
