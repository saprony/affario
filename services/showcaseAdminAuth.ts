export type RevocationStatus = "confirmed" | "auth-unconfirmed" | "admin-unconfirmed" | "unconfirmed";

export async function finishShowcaseLogout(
  revokeAdmin: () => Promise<boolean>,
  revokeAuth: () => Promise<boolean>,
  clearLocal: () => Promise<void>,
  timeoutMs = 8_000,
): Promise<RevocationStatus> {
  const confirm = async (revoke: () => Promise<boolean>) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const deadline = new Promise<false>((resolve) => { timer = setTimeout(() => resolve(false), timeoutMs); });
      return await Promise.race([revoke(), deadline]) === true;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  };
  const [admin, auth] = await Promise.all([confirm(revokeAdmin), confirm(revokeAuth)]);
  await clearLocal();
  if (admin && auth) return "confirmed";
  if (admin) return "auth-unconfirmed";
  if (auth) return "admin-unconfirmed";
  return "unconfirmed";
}

export function authSubjects(loopbackClient: string, account: string, pseudonym: (value: string) => string) {
  return {
    client: pseudonym("showcase-auth:client:" + loopbackClient),
    account: pseudonym("showcase-auth:account:" + account.trim().toLowerCase()),
  };
}
