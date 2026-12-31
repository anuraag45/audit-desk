import { createRun } from "@/lib/audit-v2/crawl";
import { AuditRun } from "@/models/AuditRun";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { authedAs, goodSite, listen, siteHandler, state } from "./harness";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));
vi.mock("@/lib/fetcher", async (orig) => {
  const real = await orig<typeof import("@/lib/fetcher")>();
  const { fetchSafeWith } = await import("@/lib/fetcher/fetch");
  return { ...real, fetchSafe: (url: string) => fetchSafeWith(url, { resolve: async () => [{ address: "93.184.216.34", family: 4 }], connect: () => ({ address: "127.0.0.1", port: state.sitePort }) }) };
});

import { GET as cron } from "@/app/api/cron/run-due/route";
import { GET as listRoute, POST as createRoute } from "@/app/api/schedules/route";
import { PATCH as patchRoute } from "@/app/api/schedules/[id]/route";
import { POST as runRoute } from "@/app/api/schedules/[id]/run/route";
import { signSession } from "@/lib/auth";
import { runAuditWithEvents } from "@/lib/audit-runner";
import { applyAction, createSchedule, listSchedules, MAX_PER_INVOCATION, runDue, runSchedule, type Deps } from "@/lib/services/schedules";
import { Audit } from "@/models/Audit";
import { Notification } from "@/models/Notification";
import { ScheduledAudit } from "@/models/ScheduledAudit";

let site: Awaited<ReturnType<typeof listen>>;
beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(async () => {
  await clearAll();
  site = await listen((q, s) => siteHandler(goodSite())(q, s));
  state.sitePort = site.port;
  authedAs(await signSession("64b000000000000000000001", "admin@example.com"));
  delete process.env.CRON_SECRET;
});
afterEach(() => site.close());

const SECRET = "fixture-cron-secret-0123456789";
const ck = (id: string, status = "pass") => ({ id, status, evidence: "ok", recommendation: "", service: "SEO" });
const makeAudit = (n: number) => Audit.create({ url: `http://s${n}.example.test/`, businessName: `FIXTURE Sched ${n}`, status: "complete", checks: ["meta", "crawl", "schema", "speed", "contact"].map((i) => ck(i)) });
const dueSchedule = async (n: number, daysAgo = 1) => {
  const a = await makeAudit(n);
  const created = await createSchedule({ auditId: String(a._id), frequency: "weekly", timeZone: "UTC" });
  if (!created.ok) throw new Error("setup");
  await ScheduledAudit.updateOne({ _id: created.id }, { $set: { nextRunAt: new Date(Date.now() - daysAgo * 86_400_000) } });
  return { auditId: String(a._id), id: created.id };
};
const fakeResult = { finalUrl: "http://x.example.test/", checks: ["meta", "crawl", "schema", "speed", "contact"].map((i) => ck(i)), aiCrawlers: null } as unknown as Awaited<ReturnType<typeof runAuditWithEvents>>;
const deps = (over: Partial<Deps> = {}): Deps & { calls: { audit: number; speed: number } } => {
  const calls = { audit: 0, speed: 0 };
  return { calls, audit: async () => { calls.audit++; return fakeResult; }, speed: async () => { calls.speed++; }, psiUsed: async () => 0, psiBudget: () => 100, ...over };
};
const req = (method: string, body?: unknown, headers: Record<string, string> = {}) => new Request("http://localhost/x", { method, headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", ...headers }, body: body ? JSON.stringify(body) : undefined });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

describe("GET /api/cron/run-due authentication", () => {
  it("401 when CRON_SECRET is not set, whatever the header says, and a signed-in session does not help", async () => {
    expect((await cron(req("GET"))).status).toBe(401);
    expect((await cron(req("GET", undefined, { authorization: "Bearer anything" }))).status).toBe(401);
    expect((await cron(req("GET", undefined, { authorization: "Bearer " }))).status).toBe(401);
  });
  it("401 for a missing or wrong secret when it is set, 200 with counts only for the right one", async () => {
    process.env.CRON_SECRET = SECRET;
    expect((await cron(req("GET"))).status).toBe(401);
    expect((await cron(req("GET", undefined, { authorization: `Bearer ${SECRET}x` }))).status).toBe(401);
    expect((await cron(req("GET", undefined, { authorization: `Basic ${SECRET}` }))).status).toBe(401);
    expect((await cron(new Request(`http://localhost/api/cron/run-due?secret=${SECRET}`))).status).toBe(401);
    const ok = await cron(req("GET", undefined, { authorization: `Bearer ${SECRET}` }));
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(Object.keys(body).sort()).toEqual(["due", "duplicates", "failed", "processed", "remainingDue", "retrying", "skippedByBudget", "succeeded"]);
    expect(JSON.stringify(body)).not.toContain(SECRET);
  });
});

describe("running due schedules", () => {
  it("runs the real audit pipeline once, links history, records the slot and moves to the next one", async () => {
    const s = await dueSchedule(1);
    const d = deps({ audit: (url) => runAuditWithEvents(url) });
    const summary = await runDue(d);
    expect(summary).toMatchObject({ due: 1, processed: 1, succeeded: 1, failed: 0 });
    const audits = await Audit.find({ scheduleId: s.id }).lean<{ previousAuditId?: unknown; rootAuditId?: unknown; scheduledFor?: Date; checks: unknown[]; speedState: string }[]>();
    expect(audits).toHaveLength(1);
    expect(String(audits[0].previousAuditId)).toBe(s.auditId);
    expect(audits[0].checks).toHaveLength(5);
    expect(d.calls.speed).toBe(1);
    const view = (await listSchedules())[0];
    expect(view.lastStatus).toBe("success");
    expect(view.history).toHaveLength(1);
    expect(new Date(view.nextRunAt).getTime()).toBeGreaterThan(Date.now());
    expect(view.due).toBe(false);
  });

  it("is idempotent: running the job again does nothing, and a slot that already has an audit creates none", async () => {
    const s = await dueSchedule(1);
    const d = deps();
    await runDue(d);
    expect((await runDue(d)).processed).toBe(0);
    expect(await Audit.countDocuments({ scheduleId: s.id })).toBe(1);

    // Simulate a crash after the audit was created but before the schedule advanced.
    const row = await ScheduledAudit.findById(s.id).lean<{ nextRunAt: Date }>();
    const slot = new Date(Date.now() - 86_400_000);
    await ScheduledAudit.updateOne({ _id: s.id }, { $set: { nextRunAt: slot } });
    await Audit.updateOne({ scheduleId: s.id }, { $set: { scheduledFor: slot } });
    const r = await runSchedule(s.id, { trigger: "cron", onlyDue: true }, d);
    expect(r.outcome).toBe("duplicate");
    expect(d.calls.audit).toBe(1); // no second audit run
    expect(await Audit.countDocuments({ scheduleId: s.id })).toBe(1);
    expect((await ScheduledAudit.findById(s.id).lean<{ nextRunAt: Date }>())!.nextRunAt.getTime()).toBeGreaterThan(Date.now());
    void row;
  });

  it("two overlapping runs of one schedule produce one audit (claim lock) and the unique slot index backs it up", async () => {
    const s = await dueSchedule(1);
    const d = deps({ audit: async () => { await new Promise((r) => setTimeout(r, 30)); return fakeResult; } });
    const [a, b] = await Promise.all([runSchedule(s.id, { trigger: "cron", onlyDue: true }, d), runSchedule(s.id, { trigger: "manual", onlyDue: true }, d)]);
    expect([a.outcome, b.outcome].sort()).toEqual(["not_claimed", "success"]);
    expect(await Audit.countDocuments({ scheduleId: s.id })).toBe(1);
    await expect(Audit.create({ url: "http://dup.example.test/", businessName: "dup", scheduleId: s.id, scheduledFor: (await Audit.findOne({ scheduleId: s.id }).lean<{ scheduledFor: Date }>())!.scheduledFor, status: "complete" })).rejects.toMatchObject({ code: 11000 });
  });

  it(`bounded work: at most ${MAX_PER_INVOCATION} schedules per invocation, oldest first, the rest stay due`, async () => {
    for (let i = 1; i <= 5; i++) await dueSchedule(i, 10 - i); // schedule 1 is the oldest
    const d = deps();
    const first = await runDue(d);
    expect(first).toMatchObject({ due: 3, processed: 3, succeeded: 3, remainingDue: 2 });
    expect(d.calls.audit).toBe(3);
    const done = (await Audit.find({ scheduleId: { $exists: true } }).select("businessName").lean<{ businessName: string }[]>()).map((a) => a.businessName).sort();
    expect(done).toEqual(["FIXTURE Sched 1", "FIXTURE Sched 2", "FIXTURE Sched 3"]);
    const second = await runDue(d);
    expect(second).toMatchObject({ processed: 2, remainingDue: 0 });
  });

  it("bounded work: stops starting new schedules once the time budget is used", async () => {
    for (let i = 1; i <= 3; i++) await dueSchedule(i);
    let t = 0;
    const d = deps();
    const clock = () => (t += 100_000); // every look at the clock costs 100 s
    const s = await runDue(d, new Date(), clock);
    expect(s.processed).toBeLessThan(3);
    expect(s.skippedByBudget).toBeGreaterThan(0);
    expect(s.remainingDue).toBe(3 - s.processed);
  });

  it("one outage gives one run, not a burst", async () => {
    const s = await dueSchedule(1, 70); // ten weeks overdue
    const d = deps();
    await runDue(d);
    await runDue(d);
    expect(d.calls.audit).toBe(1);
    const view = (await listSchedules())[0];
    expect(view.history[0].note).toMatch(/missed periods were skipped/);
    expect(new Date(view.nextRunAt).getTime()).toBeGreaterThan(Date.now());
    void s;
  });

  it("copies selected pages even when PSI is exhausted", async () => {
    const s = await dueSchedule(9);
    const rootUrl = "http://s9.example.test/";
    await createRun({ auditId: s.auditId, rootUrl, mode: "selected", urls: [rootUrl + "about"] });
    const processPages = vi.fn(async () => ({ locked: false, done: false, remaining: 2, processed: 0 }));
    const d = deps({ psiUsed: async () => 80, processPages });
    await runDue(d);
    const audit = await Audit.findOne({ scheduleId: s.id }).orFail();
    const copied = await AuditRun.findOne({ auditId: audit._id }).orFail();
    expect(copied.queue).toMatchObject([{ url: rootUrl }, { url: rootUrl + "about" }]);
    expect(processPages).toHaveBeenCalledWith(String(audit._id));
    expect(d.calls.speed).toBe(0);
  });
  it("PageSpeed quota guard: at 80 percent of the budget PageSpeed is skipped, the audit still runs and says why", async () => {
    const s = await dueSchedule(1);
    const d = deps({ psiUsed: async () => 80 });
    await runDue(d);
    expect(d.calls.speed).toBe(0);
    const a = await Audit.findOne({ scheduleId: s.id }).lean<{ speedState: string; checks: { id: string; status: string; evidence: string }[] }>();
    expect(a!.speedState).toBe("failed");
    const speed = a!.checks.find((c) => c.id === "speed")!;
    expect(speed.status).toBe("unknown"); // never a fail
    expect(speed.evidence).toMatch(/guard/);
    expect((await listSchedules())[0].history[0].note).toMatch(/quota guard/);
  });
});

describe("failures, retries and notifications", () => {
  it("retries on later invocations, gives up after the limit with ONE notification, then moves on", async () => {
    const s = await dueSchedule(1);
    const d = deps({ audit: async () => { throw new Error("site unreachable key=SECRETKEY12345"); } });
    expect((await runDue(d)).retrying).toBe(1);
    let v = (await listSchedules())[0];
    expect(v).toMatchObject({ lastStatus: "retrying", retryCount: 1, due: true });
    expect((await runDue(d)).retrying).toBe(1);
    expect(await Notification.countDocuments({ dedupeKey: /^scheduled_audit_failed:/ })).toBe(0);
    expect((await runDue(d)).failed).toBe(1);
    v = (await listSchedules())[0];
    expect(v).toMatchObject({ lastStatus: "failed", retryCount: 0, due: false });
    expect(v.lastError).not.toContain("SECRETKEY12345");
    expect(v.history.map((h) => h.status)).toEqual(["failed", "retry", "retry"]);
    expect(await Notification.countDocuments({ dedupeKey: /^scheduled_audit_failed:/ })).toBe(1);
    expect(await Audit.countDocuments({ scheduleId: s.id })).toBe(0);
  });

  it("history is capped at 20 entries", async () => {
    const s = await dueSchedule(1);
    const d = deps();
    for (let i = 0; i < 25; i++) {
      await ScheduledAudit.updateOne({ _id: s.id }, { $set: { nextRunAt: new Date(Date.now() - 1000 - i * 1000) } });
      await runSchedule(s.id, { trigger: "manual", onlyDue: true }, d);
    }
    expect((await ScheduledAudit.findById(s.id).lean<{ history: unknown[] }>())!.history).toHaveLength(20);
  });
});

describe("schedule state machine through the service and API", () => {
  it("one live schedule per audit; cancel is final and allows a new one; paused schedules never run", async () => {
    const a = await makeAudit(1);
    const id = String(a._id);
    const first = await createSchedule({ auditId: id, frequency: "monthly", timeZone: "UTC" });
    expect(first.ok).toBe(true);
    expect(await createSchedule({ auditId: id, frequency: "weekly" })).toMatchObject({ ok: false, status: 409 });
    const sid = (first as { id: string }).id;
    await ScheduledAudit.updateOne({ _id: sid }, { $set: { nextRunAt: new Date(Date.now() - 1000) } });
    expect(await applyAction(sid, "pause")).toEqual({ ok: true });
    const d = deps();
    expect((await runDue(d)).processed).toBe(0);
    expect((await runSchedule(sid, { trigger: "manual", onlyDue: false }, d)).outcome).toBe("not_claimed");
    expect(await applyAction(sid, "pause")).toMatchObject({ ok: false, status: 409 });
    expect(await applyAction(sid, "resume")).toEqual({ ok: true });
    expect((await listSchedules())[0].due).toBe(false); // resume does not fire a stale slot
    expect(await applyAction(sid, "cancel")).toEqual({ ok: true });
    expect(await applyAction(sid, "resume")).toMatchObject({ ok: false, status: 409 });
    expect(await createSchedule({ auditId: id, frequency: "weekly" })).toMatchObject({ ok: true });
  });

  it("refuses competitor, archived and unfinished audits", async () => {
    const parent = await makeAudit(1);
    const comp = await Audit.create({ url: "http://c.example.test/", businessName: "C", status: "complete", competitorOf: parent._id, checks: [] });
    const archived = await Audit.create({ url: "http://a.example.test/", businessName: "A", status: "complete", archivedAt: new Date(), checks: [] });
    const pending = await Audit.create({ url: "http://p.example.test/", businessName: "P", status: "pending", checks: [] });
    for (const x of [comp, archived, pending]) expect(await createSchedule({ auditId: String(x._id), frequency: "weekly" })).toMatchObject({ ok: false, status: 409 });
  });

  it("API: 401 without a session, 403 cross-site, 400 bad input, create and list, manual run, patch", async () => {
    const a = await makeAudit(1);
    authedAs(undefined);
    expect((await listRoute()).status).toBe(401);
    expect((await createRoute(req("POST", { auditId: String(a._id), frequency: "weekly" }))).status).toBe(401);
    expect((await runRoute(req("POST"), ctx("64b000000000000000000002"))).status).toBe(401);
    expect((await patchRoute(req("PATCH", { action: "pause" }), ctx("64b000000000000000000002"))).status).toBe(401);
    authedAs(await signSession("64b000000000000000000001", "admin@example.com"));
    expect((await createRoute(new Request("http://localhost/x", { method: "POST", headers: { origin: "https://evil.example", "content-type": "application/json" }, body: "{}" }))).status).toBe(403);
    expect((await createRoute(req("POST", { auditId: String(a._id), frequency: "custom" }))).status).toBe(400); // everyDays missing
    expect((await createRoute(req("POST", { auditId: String(a._id), frequency: "custom", everyDays: 3 }))).status).toBe(400);
    expect((await createRoute(req("POST", { auditId: String(a._id), frequency: "daily" }))).status).toBe(400);
    const made = await createRoute(req("POST", { auditId: String(a._id), frequency: "custom", everyDays: 14 }));
    expect(made.status).toBe(201);
    const id = (await made.json()).id as string;
    expect((await createRoute(req("POST", { auditId: String(a._id), frequency: "weekly" }))).status).toBe(409);
    const listed = await (await listRoute()).json();
    expect(listed.schedules).toHaveLength(1);
    expect(listed.cronConfigured).toBe(false);
    expect((await patchRoute(req("PATCH", { action: "pause" }), ctx(id))).status).toBe(200);
    expect((await runRoute(req("POST"), ctx(id))).status).toBe(409); // paused
    expect((await patchRoute(req("PATCH", { action: "resume" }), ctx(id))).status).toBe(200);
    expect((await patchRoute(req("PATCH", { edit: { frequency: "weekly" } }), ctx(id))).status).toBe(200);
  });
});
