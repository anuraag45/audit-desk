// Calendar helpers in an IANA time zone, built on Intl only (no date library).
// Storage is always UTC; these turn "this month" or "2026-03-05" into UTC instants.

type Parts = { y: number; m: number; d: number };

const partsOf = (date: Date, timeZone: string) => {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });
  const o: Record<string, number> = {};
  for (const p of f.formatToParts(date)) if (p.type !== "literal") o[p.type] = Number(p.value);
  return o as { year: number; month: number; day: number; hour: number; minute: number; second: number };
};

// Offset of the zone from UTC at an instant, in ms (positive east of UTC).
const offsetMs = (date: Date, timeZone: string) => {
  const p = partsOf(date, timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(date.getTime() / 1000) * 1000;
};

// The UTC instant at which local midnight of y-m-d happens in the zone.
export function startOfLocalDay({ y, m, d }: Parts, timeZone: string): Date {
  const guess = Date.UTC(y, m - 1, d);
  let t = guess - offsetMs(new Date(guess), timeZone);
  // The offset may differ at the corrected instant (daylight saving): refine once.
  t = guess - offsetMs(new Date(t), timeZone);
  return new Date(t);
}

export function localDateParts(date: Date, timeZone: string): Parts {
  const p = partsOf(date, timeZone);
  return { y: p.year, m: p.month, d: p.day };
}

export const startOfLocalMonth = (now: Date, timeZone: string) => {
  const { y, m } = localDateParts(now, timeZone);
  return startOfLocalDay({ y, m, d: 1 }, timeZone);
};

// "YYYY-MM-DD" -> parts, or null when it is not a real calendar date.
export function parseDateInput(value: string | undefined): Parts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? "");
  if (!match) return null;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const check = new Date(Date.UTC(y, m - 1, d));
  return check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d ? { y, m, d } : null;
}

export const addDays = ({ y, m, d }: Parts, days: number): Parts => {
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
};

export const formatDateKey = ({ y, m, d }: Parts) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

// "HH:MM" (24 h) -> minutes since midnight, or null when invalid.
export function parseTimeInput(value: string | undefined): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

// The UTC instant for a wall-clock time in an IANA zone. A repeated time (clocks go back) resolves to its
// first occurrence. A time that does not exist (clocks jump forward) resolves to the instant just after
// the jump, so a reminder is never set earlier than asked.
export function zonedTimeToUtc({ y, m, d }: Parts, minutes: number, timeZone: string): Date {
  const guess = Date.UTC(y, m - 1, d, 0, minutes);
  const DAY = 86_400_000;
  const before = offsetMs(new Date(guess - DAY), timeZone);
  const after = offsetMs(new Date(guess + DAY), timeZone);
  const matches = (t: number) => {
    const p = partsOf(new Date(t), timeZone);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) === guess;
  };
  const candidates = [...new Set([guess - before, guess - after])].sort((a, b) => a - b).filter(matches);
  // No candidate means the wall time falls in the gap: use the offset in force before the jump.
  return new Date(candidates[0] ?? guess - before);
}
