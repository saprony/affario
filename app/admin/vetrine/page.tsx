import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { adminConfig, adminTransaction, readAdminCookie } from "@/services/showcaseAdmin";
import { Access, DashboardView } from "./view";
import type { Dashboard } from "./model";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Gestione vetrine", robots: { index: false, follow: false } };

export default async function ShowcaseAdminPage({ searchParams }: {
  searchParams: Promise<{ revocation?: string | string[] }>;
}) {
  if (!adminConfig()) notFound();
  const state = await readAdminCookie();
  if (!state?.session) return <Access pending={!!state} revocation={(await searchParams).revocation} />;
  let data: Dashboard;
  try {
    data = await adminTransaction(async (sql, session) => {
      const [row] = await sql`select showcase_private.admin_dashboard_verified(${session}::uuid) as dashboard`;
      return row.dashboard as Dashboard;
    });
  } catch {
    return <Access expired />;
  }
  return <DashboardView data={data} />;
}
