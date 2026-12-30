import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "./db-helper";
import { Audit } from "@/models/Audit";
import { Lead } from "@/models/Lead";
import { getAuditActivity, getAuditMetrics, getLeadMetrics, getRecentLeads, parseRange } from "@/lib/overview";
import { localDateParts, startOfLocalDay, startOfLocalMonth } from "@/lib/time-zone";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(clearAll);

const NOW = new Date("2026-06-15T12:00:00Z");

// FIXTURE helpers: every row is labelled in its business name.
let n = 0;
const audit = (over: Record<string, unknown> = {}) =>
  Audit.collection.insertOne({
    slug: `fixture-slug-${String(++n).padStart(10, "0")}`,
    url: "https://x.example/",
    businessName: `FIXTURE ${n}`,
    vertical: "dental",
    checks: [],
    status: "complete",
    speedState: "done",
    createdAt: new Date("2026-06-10T10:00:00Z"),
    ...over,
  });
const lead = (auditId: unknown, over: Record<string, unknown> = {}) =>
  Lead.collection.insertOne({ auditId, contactName: "FIXTURE person", email: "p@x.com", checkIds: [], status: "new", createdAt: new Date("2026-06-10T10:00:00Z"), updatedAt: new Date(), ...over });

describe("time zone helpers", () => {
  it("finds local midnight across zones and daylight saving", () => {
    expect(startOfLocalDay({ y: 2026, m: 3, d: 1 }, "UTC").toISOString()).toBe("2026-03-01T00:00:00.000Z");
    expect(startOfLocalDay({ y: 2026, m: 1, d: 15 }, "America/New_York").toISOString()).toBe("2026-01-15T05:00:00.000Z");
    expect(startOfLocalDay({ y: 2026, m: 7, d: 15 }, "America/New_York").toISOString()).toBe("2026-07-15T04:00:00.000Z");
    expect(startOfLocalDay({ y: 2026, m: 7, d: 15 }, "Asia/Kolkata").toISOString()).toBe("2026-07-14T18:30:00.000Z");
  });
  it("uses the local month, not the UTC month, at a boundary", () => {
    const t = new Date("2026-07-01T02:00:00Z"); // still June 30 in New York
    expect(localDateParts(t, "America/New_York")).toEqual({ y: 2026, m: 6, d: 30 });
    expect(startOfLocalMonth(t, "America/New_York").toISOString()).toBe("2026-06-01T04:00:00.000Z");
    expect(startOfLocalMonth(t, "UTC").toISOString()).toBe("2026-07-01T00:00:00.000Z");
  });
});

describe("parseRange", () => {
  it("defaults to the last 30 days and covers today", () => {
    const r = parseRange({}, "UTC", NOW);
    expect(r.preset).toBe("30d");
    expect(r.from!.toISOString()).toBe("2026-05-17T00:00:00.000Z");
    expect(r.to!.toISOString()).toBe("2026-06-16T00:00:00.000Z");
  });
  it("supports 7d, 90d, month and all", () => {
    expect(parseRange({ range: "7d" }, "UTC", NOW).from!.toISOString()).toBe("2026-06-09T00:00:00.000Z");
    expect(parseRange({ range: "90d" }, "UTC", NOW).from!.toISOString()).toBe("2026-03-18T00:00:00.000Z");
    expect(parseRange({ range: "month" }, "UTC", NOW).from!.toISOString()).toBe("2026-06-01T00:00:00.000Z");
    expect(parseRange({ range: "all" }, "UTC", NOW).from).toBeUndefined();
  });
  it("treats the custom end date as inclusive", () => {
    const r = parseRange({ range: "custom", from: "2026-06-01", to: "2026-06-03" }, "UTC", NOW);
    expect(r.from!.toISOString()).toBe("2026-06-01T00:00:00.000Z");
    expect(r.to!.toISOString()).toBe("2026-06-04T00:00:00.000Z");
  });
  it("falls back to 30 days for bad, reversed or impossible custom input", () => {
    for (const p of [{ range: "custom" }, { range: "custom", from: "2026-06-05", to: "2026-06-01" }, { range: "custom", from: "2026-02-31", to: "2026-03-01" }, { range: "bogus" }]) {
      expect(parseRange(p, "UTC", NOW).preset).toBe("30d");
    }
  });
});

describe("audit metrics", () => {
  it("counts equal the database counts per status, and ignore archived audits by default", async () => {
    for (let i = 0; i < 3; i++) await audit();
    await audit({ status: "failed" });
    await audit({ status: "pending" });
    await audit({ status: "pending" });
    await audit({ archivedAt: new Date(), status: "complete" });
    const r = parseRange({ range: "30d" }, "UTC", NOW);
    const m = await getAuditMetrics(r, false, "UTC", NOW);
    expect(m).toMatchObject({ total: 6, completed: 3, failed: 1, pending: 2, thisMonth: 6 });
    expect(m.total).toBe(await Audit.countDocuments({ archivedAt: null, createdAt: { $gte: r.from, $lt: r.to } }));
    const all = await getAuditMetrics(r, true, "UTC", NOW);
    expect(all).toMatchObject({ total: 7, completed: 4 });
  });
  it("applies the date range to the total and the month metric independently", async () => {
    await audit({ createdAt: new Date("2026-06-14T10:00:00Z") });
    await audit({ createdAt: new Date("2026-06-02T10:00:00Z") });
    await audit({ createdAt: new Date("2026-05-20T10:00:00Z") });
    await audit({ createdAt: new Date("2026-01-01T10:00:00Z") });
    const m7 = await getAuditMetrics(parseRange({ range: "7d" }, "UTC", NOW), false, "UTC", NOW);
    expect([m7.total, m7.thisMonth]).toEqual([1, 2]);
    expect((await getAuditMetrics(parseRange({ range: "all" }, "UTC", NOW), false, "UTC", NOW)).total).toBe(4);
    expect((await getAuditMetrics(parseRange({ range: "90d" }, "UTC", NOW), false, "UTC", NOW)).total).toBe(3);
  });
  it("counts audits without archivedAt (legacy shape) as active", async () => {
    await audit(); // insertOne leaves archivedAt absent
    expect((await getAuditMetrics(parseRange({}, "UTC", NOW), false, "UTC", NOW)).total).toBe(1);
  });
  it("returns zeros, not errors, on an empty database", async () => {
    expect(await getAuditMetrics(parseRange({}, "UTC", NOW), false, "UTC", NOW)).toEqual({ total: 0, completed: 0, failed: 0, pending: 0, thisMonth: 0 });
  });
});

describe("lead metrics and no double counting", () => {
  it("counts leads once each and never adds them to audits", async () => {
    const a = (await audit()).insertedId;
    await lead(a);
    await lead(a, { status: "contacted" });
    await lead(a, { status: "replied" });
    await lead(a, { status: "won" });
    await lead(a, { status: "lost" });
    const r = parseRange({}, "UTC", NOW);
    const lm = await getLeadMetrics(r);
    expect(lm).toMatchObject({ total: 5, new: 1, contacted: 1, replied: 1, won: 1, lost: 1 });
    const am = await getAuditMetrics(r, false, "UTC", NOW);
    expect(am.total).toBe(1); // five leads on one audit still means one audit
  });
  it("defines conversion as won over leads that left new, with its numerator and denominator", async () => {
    const a = (await audit()).insertedId;
    await lead(a);
    await lead(a);
    await lead(a, { status: "won" });
    await lead(a, { status: "lost" });
    await lead(a, { status: "contacted" });
    const lm = await getLeadMetrics(parseRange({}, "UTC", NOW));
    expect(lm.conversion).toEqual({ won: 1, denominator: 3 });
  });
  it("reports a zero denominator when no lead has left new", async () => {
    await lead((await audit()).insertedId);
    expect((await getLeadMetrics(parseRange({}, "UTC", NOW))).conversion).toEqual({ won: 0, denominator: 0 });
  });
  it("filters leads by the date range", async () => {
    const a = (await audit()).insertedId;
    await lead(a, { createdAt: new Date("2026-06-14T00:00:00Z") });
    await lead(a, { createdAt: new Date("2026-02-01T00:00:00Z") });
    expect((await getLeadMetrics(parseRange({ range: "7d" }, "UTC", NOW))).total).toBe(1);
    expect((await getLeadMetrics(parseRange({ range: "all" }, "UTC", NOW))).total).toBe(2);
  });
  it("names the business of recent leads and tolerates a missing audit", async () => {
    const a = (await audit({ businessName: "FIXTURE clinic" })).insertedId;
    await lead(a);
    await lead(new mongoose.Types.ObjectId());
    const names = (await getRecentLeads()).map((l) => l.businessName).sort((a, b) => String(a).localeCompare(String(b)));
    expect(names).toEqual(["FIXTURE clinic", null]);
  });
});

describe("audit activity chart data", () => {
  it("fills empty days and matches the metric total", async () => {
    await audit({ createdAt: new Date("2026-06-13T23:30:00Z") });
    await audit({ createdAt: new Date("2026-06-13T01:00:00Z") });
    await audit({ createdAt: new Date("2026-06-15T09:00:00Z") });
    const r = parseRange({ range: "7d" }, "UTC", NOW);
    const { unit, buckets } = await getAuditActivity(r, false, "UTC", NOW);
    expect(unit).toBe("day");
    expect(buckets.map((b) => b.key)).toEqual(["2026-06-09", "2026-06-10", "2026-06-11", "2026-06-12", "2026-06-13", "2026-06-14", "2026-06-15"]);
    expect(buckets.find((b) => b.key === "2026-06-13")!.count).toBe(2);
    expect(buckets.find((b) => b.key === "2026-06-14")!.count).toBe(0);
    expect(buckets.reduce((a, b) => a + b.count, 0)).toBe((await getAuditMetrics(r, false, "UTC", NOW)).total);
  });
  it("buckets by the local day in the agency time zone", async () => {
    await audit({ createdAt: new Date("2026-06-14T02:00:00Z") }); // June 13 evening in New York
    const r = parseRange({ range: "7d" }, "America/New_York", NOW);
    const { buckets } = await getAuditActivity(r, false, "America/New_York", NOW);
    expect(buckets.find((b) => b.count === 1)!.key).toBe("2026-06-13");
  });
  it("switches to months for long ranges and returns nothing for an empty all-time range", async () => {
    expect((await getAuditActivity(parseRange({ range: "all" }, "UTC", NOW), false, "UTC", NOW)).buckets).toEqual([]);
    await audit({ createdAt: new Date("2025-11-20T10:00:00Z") });
    await audit({ createdAt: new Date("2026-06-10T10:00:00Z") });
    const { unit, buckets } = await getAuditActivity(parseRange({ range: "all" }, "UTC", NOW), false, "UTC", NOW);
    expect(unit).toBe("month");
    expect(buckets[0].key).toBe("2025-11");
    expect(buckets.at(-1)!.key).toBe("2026-06");
    expect(buckets).toHaveLength(8);
    expect(buckets.reduce((a, b) => a + b.count, 0)).toBe(2);
  });
});
