// What day is it, for the person using this — not for the server's clock.
//
// BUG THIS FIXES (found 2026-09-24): every "today" in the app was computed as
// `new Date().toISOString().slice(0, 10)`, which is the date in UTC. UTC rolls
// over at 7pm US Central (6pm in winter), so from 7pm onward the app believed
// it was already tomorrow: dinner was logged on the next day's diary, "calories
// left" reset partway through the evening, and the Garmin puller asked for the
// next day's (empty) step count.
//
// The fix is one rule: a calendar date always means the date in APP_TZ, the
// household's timezone. Set APP_TZ in config/.env for a different household;
// it defaults to US Central, where this install lives.
//
// Date ARITHMETIC on "YYYY-MM-DD" strings is unaffected and stays UTC-based
// (addDays below) — the bug was only ever about reading the current date.

export const APP_TZ = process.env.APP_TZ || "America/Chicago";

/** YYYY-MM-DD for `when` (default now) in the household timezone. */
export function localDate(when: Date = new Date(), tz: string = APP_TZ): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(when);
}

/** Today's date in the household timezone. Use this, never toISOString(). */
export const todayLocal = (): string => localDate();

/** Hour of day (0–23) for `when` in the household timezone. */
export function localHour(when: Date = new Date(), tz: string = APP_TZ): number {
  const h = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(when);
  return Number(h) % 24;
}

/** Pure calendar arithmetic on a YYYY-MM-DD string. Timezone-independent. */
export function addDays(iso: string, n: number): string {
  const t = Date.parse(iso + "T00:00:00Z") + n * 86400000;
  return new Date(t).toISOString().slice(0, 10);
}
