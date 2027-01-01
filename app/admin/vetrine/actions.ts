"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { adminTransaction, assertOrigin, authClient, claims, limitAdminAuth, readAdminCookie, testTransaction, writeAdminCookie }
  from "@/services/showcaseAdmin";
import { finishShowcaseLogout } from "@/services/showcaseAdminAuth";
import type { Feedback } from "./model";

const path = "/admin/vetrine";

function field(form: FormData, key: string, pattern: RegExp) {
  const value = form.get(key);
  if (typeof value !== "string" || !pattern.test(value)) throw new Error("Invalid input");
  return value;
}

const id = /^\d{1,18}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const unavailable = { message: "Accesso non disponibile. Controlla le credenziali o riprova." };

export async function signIn(_: Feedback, form: FormData): Promise<Feedback> {
  try {
    await assertOrigin();
    const email = field(form, "email", /^[^\s@]{1,100}@[^\s@]{1,140}$/);
    const password = field(form, "password", /^[\s\S]{1,256}$/);
    await limitAdminAuth("signin", email);
    const client = authClient();
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error || !data.session) return unavailable;
    const c = await claims(data.session.access_token);
    const allowed = await testTransaction(async (sql) => {
      const [row] = await sql`select showcase_private.admin_membership(${c.user}::uuid,${c.authSession}::uuid) as allowed`;
      return row?.allowed === true;
    });
    if (!allowed) {
      await client.auth.signOut({ scope: "local" });
      return unavailable;
    }
    await writeAdminCookie({ token: data.session.access_token, refresh: data.session.refresh_token,
      user: c.user, authSession: c.authSession,
      deadline: Date.now() + 5 * 60_000 });
  } catch {
    return unavailable;
  }
  redirect(path);
}

export async function verifyMfa(_: Feedback, form: FormData): Promise<Feedback> {
  let established = false;
  try {
    await assertOrigin();
    const state = await readAdminCookie();
    if (!state) return unavailable;
    const before = await claims(state.token);
    if (before.user !== state.user || before.authSession !== state.authSession) return unavailable;
    await limitAdminAuth("totp", before.user);
    if (state.session) await adminTransaction(async () => {});
    const code = field(form, "code", /^\d{6}$/);
    const client = authClient();
    const session = await client.auth.setSession({ access_token: state.token, refresh_token: state.refresh });
    if (session.error) return unavailable;
    const factors = await client.auth.mfa.listFactors();
    const factor = factors.data?.totp.find((item) => item.status === "verified");
    if (!factor) return { message: "Serve un fattore TOTP già associato all’account di Test." };
    const { data, error } = await client.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    if (error) return { message: "Codice TOTP non valido o scaduto." };
    const c = await claims(data.access_token);
    if (c.aal !== "aal2" || !c.mfa || c.user !== before.user || c.authSession !== before.authSession) return unavailable;
    const timestamp = c.mfa.toISOString();
    const sessionId = await testTransaction(async (sql) => {
      if (state.session) {
        await sql`select showcase_private.check_admin_binding(${state.session}::uuid,${c.user}::uuid,
          ${c.authSession}::uuid,${timestamp}::timestamptz)`;
        return state.session;
      }
      const [row] = await sql`select showcase_private.open_admin_session(${c.user}::uuid,${c.authSession}::uuid,
        'aal2',${timestamp}::timestamptz) as id`;
      return row.id as string;
    });
    await writeAdminCookie({ token: data.access_token, refresh: data.refresh_token, session: sessionId,
      user: c.user, authSession: c.authSession,
      deadline: state.session ? state.deadline : Date.now() + 8 * 60 * 60_000 });
    established = !!state.session;
  } catch {
    return unavailable;
  }
  if (established) return { ok: true, message: "Verifica MFA aggiornata." };
  redirect(path);
}

export async function signOut() {
  await assertOrigin();
  const state = await readAdminCookie();
  if (!state) {
    await writeAdminCookie();
    redirect(path);
  }
  const sessionId = state.session;
  const result = await finishShowcaseLogout(
    async () => {
      if (!sessionId) return true;
      return testTransaction(async (sql) => {
        const [row] = await sql`select showcase_private.revoke_admin_session(${sessionId}::uuid,
          ${state.authSession}::uuid) as revoked`;
        return row?.revoked === true;
      });
    },
    async () => {
      const client = authClient();
      const session = await client.auth.setSession({ access_token: state.token, refresh_token: state.refresh });
      if (!session.error) await client.auth.signOut({ scope: "local" });
      // Confirm against the Auth session itself, including when the SDK tolerates an already invalid token.
      return testTransaction(async (sql) => {
        const [row] = await sql`select showcase_private.admin_auth_session_active(${state.user}::uuid,
          ${state.authSession}::uuid) as active`;
        return row?.active === false;
      });
    },
    () => writeAdminCookie(),
  );
  redirect(result === "confirmed" ? path : path + "?revocation=" + result);
}

export async function renewSession(): Promise<Feedback> {
  try {
    await assertOrigin();
    const state = await readAdminCookie();
    if (!state?.session) return unavailable;
    await limitAdminAuth("refresh", state.user);
    const { data, error } = await authClient().auth.refreshSession({ refresh_token: state.refresh });
    if (error || !data.session) return unavailable;
    const c = await claims(data.session.access_token);
    if (c.aal !== "aal2" || !c.mfa || c.user !== state.user || c.authSession !== state.authSession) return unavailable;
    const sid = state.session;
    const verifiedAt = c.mfa.toISOString();
    await testTransaction((sql) => sql`select showcase_private.check_admin_binding(${sid}::uuid,
      ${c.user}::uuid,${c.authSession}::uuid,${verifiedAt}::timestamptz)`);
    await writeAdminCookie({ ...state, token: data.session.access_token, refresh: data.session.refresh_token });
  } catch {
    return { message: "La sessione non può essere ripresa. Accedi di nuovo." };
  }
  redirect(path);
}

const editorialErrors: Record<string, string> = {
  "42501": "Operazione non autorizzata. Verifica la sessione e, per le azioni sensibili, rinnova il codice MFA.",
  "23505": "Posizione già occupata o famiglia già presente. Aggiorna la vista.",
  "23514": "L’operazione supera un limite editoriale o viola i requisiti dell’offerta.",
  "P0001": "Operazione non applicabile. Verifica scadenze, controllo Amazon e stato aggiornato.",
};

export async function editShowcase(_: Feedback, form: FormData): Promise<Feedback> {
  try {
    await assertOrigin();
    return await adminTransaction(async (sql, sid) => {
      const command = field(form, "command", /^[a-z_]{1,30}$/);
      const event = randomUUID();
      const resource = () => field(form, "id", id);
      const revision = () => field(form, "rev", id);
      const reason = () => field(form, "reason", /^(?=.*\S)[^\r\n]{1,160}$/);
      const checked = (name: string) => form.get(name) === "on";
      const ask = async (action: string, key: string, rev: string): Promise<Feedback> => {
        const [row] = await sql`select showcase_private.request_confirmation(${sid}::uuid,${action},${key},${rev}::bigint) as token`;
        return { confirm: { token: row.token, key: action }, message: "Controlla i dati e conferma l’operazione." };
      };
      const token = () => field(form, "confirmation", uuid);
      const confirmed = typeof form.get("confirmation") === "string" && form.get("confirmation") !== "";
      switch (command) {
        case "replay": {
          const [row] = await sql`select showcase_private.admin_replay(${sid}::uuid,${resource()}::bigint,
            ${revision()}::bigint) as matches`;
          return row.matches ? { ok: true, message: "Acquisizione valida e calcolo storico riprodotto." } :
            { message: "L’acquisizione non è valida o la prova storica non è riproducibile." };
        }
        case "review": {
          const asin = field(form, "asin", /^[A-Z0-9]{10}$/i).toUpperCase();
          const total = field(form, "total", /^(?:\d{1,6}(?:[.,]\d{1,2})?)?$/);
          const cents = total ? Math.round(Number(total.replace(",", ".")) * 100) : null;
          const matches = checked("variant") && checked("available") && !checked("redirect");
          const [row] = await sql`select showcase_private.admin_review(${sid}::uuid,${event},${resource()}::bigint,
            ${revision()}::bigint,${asin},${cents}::integer,${matches}) as matched`;
          return { ok: true, message: row.matched ? "Verifica Amazon registrata." : "Discrepanza registrata. Offerta sospesa." };
        }
        case "place": {
          const section = field(form, "section", /^(published|reserve|opportunity)$/);
          const slot = field(form, "slot", /^[1-5]$/);
          const positionRev = form.get("positionRev") || null;
          if (positionRev !== null && (typeof positionRev !== "string" || !id.test(positionRev))) throw new Error("Invalid revision");
          const [row] = await sql`select showcase_private.admin_needs_confirmation(${sid}::uuid,${resource()}::bigint,
            ${revision()}::bigint) as needed`;
          if (row.needed && !confirmed) return ask("anomaly", resource(), revision());
          await sql`select showcase_private.admin_place(${sid}::uuid,${event},${resource()}::bigint,
            ${revision()}::bigint,${positionRev}::bigint,${section},${slot}::smallint,${confirmed ? token() : null}::uuid)`;
          break;
        }
        case "replace": {
          const positionRev = field(form, "positionRev", id);
          const [previous, previousRev, previousPositionRev] =
            field(form, "previous", /^\d{1,18}:\d{1,18}:\d{1,18}$/).split(":");
          const [row] = await sql`select showcase_private.admin_needs_confirmation(${sid}::uuid,${resource()}::bigint,
            ${revision()}::bigint) as needed`;
          if (row.needed && !confirmed) return ask("anomaly", resource(), revision());
          await sql`select showcase_private.admin_replace(${sid}::uuid,${event},${resource()}::bigint,
            ${revision()}::bigint,${positionRev}::bigint,${previous}::bigint,${previousRev}::bigint,
            ${previousPositionRev}::bigint,${confirmed ? token() : null}::uuid)`;
          break;
        }
        case "top": {
          const rank = field(form, "rank", /^[0-5]$/);
          await sql`select showcase_private.set_top(${sid}::uuid,${event},${resource()}::bigint,${revision()}::bigint,
            ${rank === "0" ? null : rank}::smallint)`;
          break;
        }
        case "reorder_top":
          await sql`select showcase_private.swap_top(${sid}::uuid,${event},${resource()}::bigint,${revision()}::bigint,
            ${field(form, "other", id)}::bigint,${field(form, "otherRev", id)}::bigint)`;
          break;
        case "withdraw":
        case "suspend":
          await sql`select showcase_private.admin_remove(${sid}::uuid,${event},${resource()}::bigint,
            ${revision()}::bigint,${reason()},${command === "withdraw"})`;
          break;
        case "exclude": {
          const scope = field(form, "scope", /^(identity|offer|family)$/);
          const configRev = field(form, "configRev", id);
          const why = reason();
          const [target] = await sql`select * from showcase_private.admin_exclusion_target(${sid}::uuid,
            ${resource()}::bigint,${revision()}::bigint)`;
          if (scope === "family" && !confirmed) return ask("exclude_family", target.family, configRev);
          await sql`select showcase_private.exclude_offers(${sid}::uuid,${scope},
            ${scope === "family" ? null : target.identity}::bigint,${scope === "offer" ? resource() : null}::bigint,
            ${scope === "family" ? target.family : null}::uuid,${why},${scope === "family" ? token() : null}::uuid)`;
          break;
        }
        case "end_exclusion":
          await sql`select showcase_private.end_exclusion(${sid}::uuid,${resource()}::bigint,${revision()}::bigint)`;
          break;
        case "notification":
          await sql`select showcase_private.acknowledge_notification(${sid}::uuid,${resource()}::bigint,
            ${revision()}::bigint,${checked("resolve")})`;
          break;
        case "vacation":
          if (!confirmed) return ask("vacation", "settings", revision());
          await sql`select showcase_private.admin_vacation(${sid}::uuid,${token()}::uuid,${revision()}::bigint,
            ${form.get("enabled") === "1"})`;
          break;
        case "limits": {
          const published = field(form, "published", /^[0-5]$/);
          const reserve = field(form, "reserve", /^[0-5]$/);
          const opportunity = field(form, "opportunity", /^[0-5]$/);
          const minimum = field(form, "minimum", /^\d{1,8}$/);
          if (!confirmed) return ask("category_limits", resource(), revision());
          await sql`select showcase_private.change_category_limits(${sid}::uuid,${token()}::uuid,${resource()}::bigint,
            ${revision()}::bigint,${published}::smallint,${reserve}::smallint,${opportunity}::smallint,${minimum}::integer)`;
          break;
        }
        default: throw new Error("Unknown command");
      }
      return { ok: true, message: "Operazione registrata." };
    });
  } catch (error) {
    const code = (error as { code?: string })?.code ?? "";
    return { message: editorialErrors[code] ?? "Operazione rifiutata. Controlla i dati e la sessione." };
  }
}
