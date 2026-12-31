// Pure scheduling rules (spec R11). No database, no network, no clock: every function takes the time it needs.
//
// A slot is the start of a local calendar day in the schedule's time zone, stored as a UTC instant. Using whole
// days (not an hour) is deliberate: the platform's daily cron cannot promise a time of day (Vercel Hobby: once per
// day, "within the scheduled UTC hour", https://vercel.com/docs/cron-jobs/usage-and-pricing), so the app promises only
// "on or after the due day". Daylight saving cannot move a slot to another day because slots are computed from the
// local calendar date, not by adding 24 hours.
import { localDateParts, startOfLocalDay } from "@/lib/time-zone";

export type Frequency = "weekly" | "monthly" | "custom";
export type ScheduleState = "active" | "paused" | "cancelled";
export type Action = "pause" | "resume" | "cancel";

export const MIN_EVERY_DAYS = 7;
export const MAX_EVERY_DAYS = 90;
export const MAX_RETRIES = 2;

export type Rule = { frequency: Frequency; everyDays: number; anchorDay: number; timeZone: string };
type Ymd = { y: number; m: number; d: number };

export const daysFor = (r: Pick<Rule, "frequency" | "everyDays">) => (r.frequency === "weekly" ? 7 : r.everyDays);

const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const addDays = ({ y, m, d }: Ymd, n: number): Ymd => {
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
};
const addMonth = ({ y, m }: Ymd, anchorDay: number): Ymd => {
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  return { y: ny, m: nm, d: Math.min(anchorDay, daysInMonth(ny, nm)) };
};
const step = (c: Ymd, r: Rule): Ymd => (r.frequency === "monthly" ? addMonth(c, r.anchorDay) : addDays(c, daysFor(r)));

/** The first slot of a new schedule: one period after the local day of `now` (never today, so creating does not run at once). */
export function firstSlot(now: Date, r: Rule): Date {
  return startOfLocalDay(step(localDateParts(now, r.timeZone), r), r.timeZone);
}

/**
 * The slot after `base` that is also in the future of `now`. Periods missed while the job was down or the schedule
 * was paused are skipped, so one outage gives one run and never a burst of catch-up runs.
 */
export function nextSlot(base: Date, now: Date, r: Rule): Date {
  let cur = localDateParts(base, r.timeZone);
  for (let i = 0; i < 2000; i++) {
    cur = step(cur, r);
    const t = startOfLocalDay(cur, r.timeZone);
    if (t.getTime() > now.getTime() && t.getTime() > base.getTime()) return t;
  }
  throw new Error("nextSlot did not converge");
}

/** Number of whole periods skipped between two consecutive slots (for the run note). */
export function missedPeriods(slot: Date, now: Date, r: Rule): number {
  let n = 0;
  let cur = localDateParts(slot, r.timeZone);
  for (let i = 0; i < 2000; i++) {
    cur = step(cur, r);
    if (startOfLocalDay(cur, r.timeZone).getTime() > now.getTime()) break;
    n++;
  }
  return n;
}

/** State machine. Returns the new state, or null when the action is not allowed from that state. Cancelled is final. */
export function transition(state: ScheduleState, action: Action): ScheduleState | null {
  if (action === "pause") return state === "active" ? "paused" : null;
  if (action === "resume") return state === "paused" ? "active" : null;
  if (action === "cancel") return state === "cancelled" ? null : "cancelled";
  return null;
}

/** Failure handling: attempts so far (after this failure) against the retry limit. */
export function afterFailure(retryCount: number, maxRetries: number): { retryCount: number; final: boolean } {
  const next = retryCount + 1;
  return next > maxRetries ? { retryCount: 0, final: true } : { retryCount: next, final: false };
}

export const GUARD_FRACTION = 0.8;
export const DEFAULT_PSI_BUDGET = 100;

/**
 * PageSpeed quota guard. `used` is the number of PageSpeed calls THIS APP recorded in the last 24 hours (not the
 * provider's own counter). The schedule stops using PageSpeed once used reaches 80 percent of the budget, which
 * leaves the rest for the owner's manual runs.
 */
export function psiGuard(used: number, budget: number = DEFAULT_PSI_BUDGET): { allowed: boolean; limit: number } {
  const b = Number.isFinite(budget) && budget > 0 ? Math.floor(budget) : DEFAULT_PSI_BUDGET;
  const limit = Math.floor(b * GUARD_FRACTION);
  return { allowed: used < limit, limit };
}
