import { describe, expect, it } from "vitest";
import { afterFailure, firstSlot, missedPeriods, nextSlot, psiGuard, transition, type Rule } from "@/lib/audit-v2/schedule";
import { isCronAuthorised } from "@/lib/cron-auth";

const utc = (s: string) => new Date(s);
const weekly = (timeZone = "UTC"): Rule => ({ frequency: "weekly", everyDays: 7, anchorDay: 1, timeZone });

describe("slots", () => {
  it("a new schedule first runs one period ahead, at the start of a local day, never today", () => {
    expect(firstSlot(utc("2026-03-04T15:00:00Z"), weekly()).toISOString()).toBe("2026-03-11T00:00:00.000Z");
    // Local day in Sydney (UTC+11 in March) has already moved on: 2026-03-05 local.
    expect(firstSlot(utc("2026-03-04T15:00:00Z"), weekly("Australia/Sydney")).toISOString()).toBe("2026-03-11T13:00:00.000Z");
  });

  it("weekly and custom steps are whole local days", () => {
    expect(nextSlot(utc("2026-03-11T00:00:00Z"), utc("2026-03-11T06:00:00Z"), weekly()).toISOString()).toBe("2026-03-18T00:00:00.000Z");
    const custom: Rule = { frequency: "custom", everyDays: 10, anchorDay: 1, timeZone: "UTC" };
    expect(nextSlot(utc("2026-03-11T00:00:00Z"), utc("2026-03-11T06:00:00Z"), custom).toISOString()).toBe("2026-03-21T00:00:00.000Z");
  });

  it("monthly keeps the anchor day and clamps to the end of short months, then returns to the anchor", () => {
    const m: Rule = { frequency: "monthly", everyDays: 7, anchorDay: 31, timeZone: "UTC" };
    const jan = utc("2026-01-31T00:00:00Z");
    const feb = nextSlot(jan, jan, m);
    expect(feb.toISOString()).toBe("2026-02-28T00:00:00.000Z");
    expect(nextSlot(feb, feb, m).toISOString()).toBe("2026-03-31T00:00:00.000Z");
    expect(nextSlot(utc("2026-12-31T00:00:00Z"), utc("2026-12-31T12:00:00Z"), m).toISOString()).toBe("2027-01-31T00:00:00.000Z");
  });

  it("missed periods are skipped: one outage gives one run and the next slot is in the future", () => {
    const slot = utc("2026-03-04T00:00:00Z");
    const now = utc("2026-04-20T06:00:00Z"); // six weekly slots after the one that ran
    const next = nextSlot(slot, now, weekly());
    expect(next.getTime()).toBeGreaterThan(now.getTime());
    expect(next.toISOString()).toBe("2026-04-22T00:00:00.000Z");
    expect(missedPeriods(slot, now, weekly())).toBe(6);
    expect(missedPeriods(slot, utc("2026-03-04T06:00:00Z"), weekly())).toBe(0);
  });

  it("daylight saving does not move a slot to another local day", () => {
    // New York clocks go forward on 2026-03-08. Weekly slots stay at local midnight (05:00Z, then 04:00Z).
    const r = weekly("America/New_York");
    const before = utc("2026-03-04T05:00:00Z");
    const after = nextSlot(before, before, r);
    expect(after.toISOString()).toBe("2026-03-11T04:00:00.000Z");
    // A weekly slot over the change keeps the same local weekday.
    expect(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long" }).format(after)).toBe(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long" }).format(before));
  });
});

describe("state machine", () => {
  it("allows exactly the documented moves", () => {
    expect(transition("active", "pause")).toBe("paused");
    expect(transition("paused", "resume")).toBe("active");
    expect(transition("active", "cancel")).toBe("cancelled");
    expect(transition("paused", "cancel")).toBe("cancelled");
    for (const a of ["pause", "resume", "cancel"] as const) expect(transition("cancelled", a)).toBeNull();
    expect(transition("active", "resume")).toBeNull();
    expect(transition("paused", "pause")).toBeNull();
  });
});

describe("retry limit and quota guard", () => {
  it("two retries after the first failure, then final", () => {
    expect(afterFailure(0, 2)).toEqual({ retryCount: 1, final: false });
    expect(afterFailure(1, 2)).toEqual({ retryCount: 2, final: false });
    expect(afterFailure(2, 2)).toEqual({ retryCount: 0, final: true });
    expect(afterFailure(0, 0).final).toBe(true);
  });
  it("guard stops at 80 percent of the budget; a bad budget falls back to 100", () => {
    expect(psiGuard(79, 100)).toEqual({ allowed: true, limit: 80 });
    expect(psiGuard(80, 100).allowed).toBe(false);
    expect(psiGuard(39, 50).allowed).toBe(true);
    expect(psiGuard(40, 50).allowed).toBe(false);
    expect(psiGuard(79, 0).limit).toBe(80);
    expect(psiGuard(79, Number.NaN).limit).toBe(80);
  });
});

describe("isCronAuthorised", () => {
  it("rejects when the secret is unset or empty, even for a matching empty bearer", () => {
    expect(isCronAuthorised("Bearer abc", undefined)).toBe(false);
    expect(isCronAuthorised("Bearer abc", "")).toBe(false);
    expect(isCronAuthorised("Bearer ", "")).toBe(false);
  });
  it("accepts only the exact bearer token", () => {
    expect(isCronAuthorised("Bearer s3cret-value-123456", "s3cret-value-123456")).toBe(true);
    expect(isCronAuthorised("Bearer s3cret-value-12345", "s3cret-value-123456")).toBe(false);
    expect(isCronAuthorised("Bearer s3cret-value-1234567", "s3cret-value-123456")).toBe(false);
    expect(isCronAuthorised("s3cret-value-123456", "s3cret-value-123456")).toBe(false);
    expect(isCronAuthorised("bearer s3cret-value-123456", "s3cret-value-123456")).toBe(false);
    expect(isCronAuthorised(null, "s3cret-value-123456")).toBe(false);
  });
});
