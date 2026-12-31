import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { state } from "./harness";
import { login } from "../phase2-helpers";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));

import { deleteAudit } from "@/lib/services/audits";
import { createSchedule, runDue, runSchedule, type Deps } from "@/lib/services/schedules";
import { ActivityLog } from "@/models/ActivityLog";
import { Audit } from "@/models/Audit";
import { AuditPage } from "@/models/AuditPage";
import { AuditRun } from "@/models/AuditRun";
import { BeforeAfterShare } from "@/models/BeforeAfterShare";
import { FollowUp } from "@/models/FollowUp";
import { Lead } from "@/models/Lead";
import { Notification } from "@/models/Notification";
import { OutreachDraft } from "@/models/OutreachDraft";
import { Prospect } from "@/models/Prospect";
import { ReportView } from "@/models/ReportView";
import { ScheduledAudit } from "@/models/ScheduledAudit";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(async () => {
  await clearAll();
  await login();
});

const NAME = "FIXTURE Delete Co";
const ck = (id: string) => ({ id, status: "pass", evidence: "ok", recommendation: "", service: "SEO" });
const archived = (extra: Record<string, unknown> = {}) => Audit.create({ url: "https://fixture-delete.example.test/", businessName: NAME, status: "complete", archivedAt: new Date(), checks: [ck("meta")], ...extra });
// A schedule can only be created on a live audit; archiving it afterwards is how a deletable audit gets one.
async function schedule(a: { _id: unknown }) {
  await Audit.updateOne({ _id: a._id }, { $unset: { archivedAt: 1 } });
  const out = await createSchedule({ auditId: String(a._id), frequency: "weekly", timeZone: "UTC" });
  await Audit.updateOne({ _id: a._id }, { $set: { archivedAt: new Date() } });
  if (!out.ok) throw new Error("setup");
  return out.id;
}
const now = new Date();
const followUp = (extra: Record<string, unknown>) => FollowUp.create({ dueAt: now, effectiveDueAt: now, timeZone: "UTC", ...extra });

describe("deleteAudit and the records that point at it", () => {
  it("removes schedule, pages, run, views, drafts, before/after links and competitor audits, and cleans prospect and follow-up references", async () => {
    const a = await archived();
    const earlier = await Audit.create({ url: "https://fixture-delete.example.test/", businessName: NAME, status: "complete", createdAt: new Date("2025-01-01") });
    const keep = await Audit.create({ url: "https://keep.example.test/", businessName: "FIXTURE Keep", status: "complete", archivedAt: new Date() });
    const comp = await Audit.create({ url: "https://rival.example.test/", businessName: "FIXTURE Rival", status: "complete", competitorOf: a._id, competitorSlot: 1 });
    const sched = await schedule(a);
    const keepSched = await schedule(keep);
    await AuditPage.create({ auditId: a._id, url: "https://fixture-delete.example.test/a", normalizedUrl: "https://fixture-delete.example.test/a", state: "done" });
    await AuditPage.create({ auditId: keep._id, url: "https://keep.example.test/a", normalizedUrl: "https://keep.example.test/a", state: "done" });
    await AuditRun.collection.insertOne({ auditId: a._id }); // only the reference matters here
    await ReportView.collection.insertOne({ auditId: a._id, day: "2026-01-01", visitorHash: "h" });
    await OutreachDraft.create({ auditId: a._id, recipientName: "P", recipientEmail: "p@fixture.example.test", subject: "s", body: "b", footer: "f", source: "template" });
    await BeforeAfterShare.create({ fromAuditId: earlier._id, toAuditId: a._id });
    await BeforeAfterShare.create({ fromAuditId: keep._id, toAuditId: keep._id });
    const prospect = await Prospect.create({ businessName: NAME, website: "https://fixture-delete.example.test", domain: "fixture-delete.example.test", auditIds: [a._id, keep._id] });
    const linked = await followUp({ auditId: a._id, prospectId: prospect._id });

    // `earlier` is an older audit, not a later one, so it does not block.
    const out = await deleteAudit(String(a._id), NAME);
    expect(out).toEqual({ ok: true });

    expect(await Audit.findById(a._id)).toBeNull();
    expect(await Audit.findById(comp._id)).toBeNull();
    expect(await Audit.findById(keep._id)).not.toBeNull();
    expect(await ScheduledAudit.findById(sched)).toBeNull();
    expect(await ScheduledAudit.countDocuments({ auditId: a._id })).toBe(0);
    expect(await ScheduledAudit.findById(keepSched)).not.toBeNull();
    expect(await AuditPage.countDocuments({ auditId: a._id })).toBe(0);
    expect(await AuditPage.countDocuments({ auditId: keep._id })).toBe(1);
    expect(await AuditRun.countDocuments()).toBe(0);
    expect(await ReportView.countDocuments()).toBe(0);
    expect(await OutreachDraft.countDocuments()).toBe(0);
    expect(await BeforeAfterShare.countDocuments()).toBe(1);
    expect((await Prospect.findById(prospect._id).lean<{ auditIds: unknown[] }>())!.auditIds.map(String)).toEqual([String(keep._id)]);
    const fu = await FollowUp.findById(linked._id).lean<{ auditId?: unknown; prospectId?: unknown }>();
    expect(fu).not.toBeNull();
    expect(fu!.auditId).toBeUndefined();
    expect(String(fu!.prospectId)).toBe(String(prospect._id));
    const log = await ActivityLog.findOne({ action: "audit.deleted" }).lean<{ summary: string }>();
    expect(log!.summary).toMatch(/1 schedule/);
    expect(log!.summary).toMatch(/1 competitor audit/);
  });

  it.each(["lead", "later audit", "contacted draft"])("keeps the family when a competitor has a %s", async (kind) => {
    const a = await archived();
    const rival = await archived({ competitorOf: a._id, competitorSlot: 1 });
    if (kind === "lead") await Lead.create({ source: "manual", businessName: NAME, contactName: "Dr", email: "d@fixture.example.test", auditId: rival._id });
    if (kind === "later audit") await archived({ previousAuditId: rival._id });
    if (kind === "contacted draft") await OutreachDraft.collection.insertOne({ auditId: rival._id, status: "contacted" });
    expect(await deleteAudit(String(a._id), NAME)).toMatchObject({ ok: false, status: 409 });
    expect(await Audit.countDocuments({ _id: { $in: [a._id, rival._id] } })).toBe(2);
    if (kind === "contacted draft") expect(await OutreachDraft.countDocuments()).toBe(1);
  });

  it("keeps cascade counts when a long URL is truncated", async () => {
    const a = await archived({ url: "https://fixture.example.test/" + "a".repeat(250) });
    await archived({ competitorOf: a._id, competitorSlot: 1 });
    expect((await deleteAudit(String(a._id), NAME)).ok).toBe(true);
    const log = await ActivityLog.findOne({ action: "audit.deleted" }).orFail();
    expect(log.summary).toHaveLength(200);
    expect(log.summary).toContain("1 competitor audit");
  });

  it("refuses while a lead holds the audit as a merged one", async () => {
    const a = await archived();
    const other = await Audit.create({ url: "https://other.example.test/", businessName: "Other", status: "complete" });
    const lead = await Lead.create({ source: "manual", businessName: NAME, contactName: "Dr", email: "d@fixture.example.test", auditId: other._id, linkedAuditIds: [a._id] });
    const out = await deleteAudit(String(a._id), NAME);
    expect(out).toMatchObject({ ok: false, status: 409 });
    expect(await Audit.findById(a._id)).not.toBeNull();
    await lead.deleteOne();
    expect((await deleteAudit(String(a._id), NAME)).ok).toBe(true);
  });

  it("refuses while a follow-up is linked to nothing but this audit, and deletes nothing", async () => {
    const a = await archived();
    const sched = await schedule(a);
    const f = await followUp({ auditId: a._id });
    const out = await deleteAudit(String(a._id), NAME);
    expect(out).toMatchObject({ ok: false, status: 409 });
    expect((out as { error: string }).error).toMatch(/follow-up/);
    expect(await Audit.findById(a._id)).not.toBeNull();
    expect(await ScheduledAudit.findById(sched)).not.toBeNull();
    await f.deleteOne();
    expect((await deleteAudit(String(a._id), NAME)).ok).toBe(true);
  });
});

describe("a schedule whose audit is already gone (left by older versions)", () => {
  const deps = (): Deps => ({ audit: async () => { throw new Error("must not run"); }, speed: async () => {}, psiUsed: async () => 0, psiBudget: () => 100 });
  it("is cancelled once, with no retry and no notification, and the cron no longer picks it up", async () => {
    const a = await archived();
    const created = { id: await schedule(a) };
    await Audit.deleteOne({ _id: a._id }); // what the old deleteAudit did
    await ScheduledAudit.updateOne({ _id: created.id }, { $set: { nextRunAt: new Date(Date.now() - 86_400_000) } });
    const r = await runSchedule(created.id, { trigger: "cron", onlyDue: true }, deps());
    expect(r.outcome).toBe("failed");
    const row = await ScheduledAudit.findById(created.id).lean<{ state: string; liveFor?: unknown; lastError: string; history: { status: string }[] }>();
    expect(row!.state).toBe("cancelled");
    expect(row!.liveFor).toBeUndefined();
    expect(row!.lastError).toMatch(/no longer exists/);
    expect(row!.history).toHaveLength(1);
    expect(await Notification.countDocuments()).toBe(0);
    const again = await runDue(deps());
    expect(again.due).toBe(0);
  });
});
