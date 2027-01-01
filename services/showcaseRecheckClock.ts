const ROME = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

function wallClock(date: Date) {
  const fields = Object.fromEntries(ROME.formatToParts(date).map(({ type, value }) => [type, Number(value)]));
  return { hour: fields.hour, minute: fields.minute, day: Date.UTC(fields.year, fields.month - 1, fields.day),
    timestamp: Date.UTC(fields.year, fields.month - 1, fields.day, fields.hour, fields.minute, fields.second) };
}

export function showcaseNightPause(now: Date) {
  return wallClock(now).hour < 6;
}

export function showcaseEditorialTime(now: Date, vacationStartedAt: string | null, pausedSeconds: number) {
  const effective = vacationStartedAt === null ? now.getTime() : Math.min(now.getTime(), Date.parse(vacationStartedAt));
  return Math.floor(effective / 1000) - pausedSeconds;
}

export function showcaseEconomicDeadline(observedAt: string, validUntil: string) {
  const observed = wallClock(new Date(observedAt));
  const normal = Date.parse(validUntil);
  if (observed.hour !== 23) return normal;
  const localSeven = observed.day + 31 * 3_600_000;
  const offset = wallClock(new Date(localSeven)).timestamp - localSeven;
  return Math.max(normal, localSeven - offset);
}

export function showcaseRecheckDue(now: Date, lastCheckedAt: string, refreshSeconds: number) {
  const local = wallClock(now);
  const last = wallClock(new Date(lastCheckedAt));
  return !showcaseNightPause(now) && (
    (local.hour === 6 && last.day < local.day) ||
    (local.hour === 23 && (last.day < local.day || last.hour < 23)) ||
    now.getTime() - Date.parse(lastCheckedAt) >= refreshSeconds * 1000
  );
}
