import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "./db-helper";
import { siteAnalytics } from "@/lib/analytics/queries";
import { followUpBadgeCount } from "@/lib/services/followups";
import { FollowUp } from "@/models/FollowUp";
import { Lead } from "@/models/Lead";
import { ReportView } from "@/models/ReportView";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(clearAll);

const NOW = new Date("2026-06-15T12:00:00Z");
const auditA = new mongoose.Types.ObjectId();
const auditB = new mongoose.Types.ObjectId();
// FIXTURE rows
const view = (auditId: mongoose.Types.ObjectId, day: string, hash: string, views: number, at: string) => ReportView.create({ auditId, day, visitorHash: hash.padEnd(16, "0"), views, at: new Date(at), lastAt: new Date(at) });

describe("siteAnalytics (Overview report views)", () => {
  it("sums views and distinct daily tokens across audits, filtered by range, and counts enquiries only", async () => {
    await view(auditA, "2026-06-10", "a", 3, "2026-06-10T10:00:00Z");
    await view(auditA, "2026-06-11", "a", 1, "2026-06-11T10:00:00Z");
    await view(auditB, "2026-06-11", "b", 2, "2026-06-11T10:00:00Z");
    await view(auditB, "2026-01-01", "c", 9, "2026-01-01T10:00:00Z"); // outside the range
    await Lead.create({ source: "enquiry", businessName: "FIXTURE e", email: "e@example.test", auditId: auditA, contactName: "E", createdAt: new Date("2026-06-12T00:00:00Z") });
    await Lead.create({ source: "manual", businessName: "FIXTURE m", email: "m@example.test", createdAt: new Date("2026-06-12T00:00:00Z") });
    const r = await siteAnalytics(new Date("2026-06-01T00:00:00Z"), new Date("2026-06-16T00:00:00Z"));
    expect(r).toEqual({ totalViews: 6, approxUniqueViews: 3, enquiries: 1, conversion: 1 / 3 });
    const all = await siteAnalytics();
    expect(all.totalViews).toBe(15);
    expect(all.approxUniqueViews).toBe(4);
  });
  it("has no conversion with no views, never a divide by zero", async () => {
    expect(await siteAnalytics()).toEqual({ totalViews: 0, approxUniqueViews: 0, enquiries: 0, conversion: null });
  });
});

describe("followUpBadgeCount", () => {
  it("counts open overdue and due-today follow-ups, not later, done or cancelled ones", async () => {
    const p = new mongoose.Types.ObjectId();
    const mk = (iso: string, state = "open") => FollowUp.create({ dueAt: new Date(iso), effectiveDueAt: new Date(iso), timeZone: "UTC", prospectId: p, state });
    await mk("2026-06-14T09:00:00Z"); // overdue
    await mk("2026-06-15T18:00:00Z"); // later today
    await mk("2026-06-16T09:00:00Z"); // tomorrow
    await mk("2026-06-10T09:00:00Z", "done");
    await mk("2026-06-10T09:00:00Z", "cancelled");
    expect(await followUpBadgeCount(NOW, "UTC")).toBe(2);
  });
});
