import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { state } from "./harness";
import { ctx, crossSite, login, send } from "../phase2-helpers";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));

import { POST as leadErase } from "@/app/api/leads/[id]/erase/route";
import { POST as prospectErase } from "@/app/api/prospects/[id]/erase/route";
import { POST as scheduleRun } from "@/app/api/schedules/[id]/run/route";
import { Audit } from "@/models/Audit";
import { Lead } from "@/models/Lead";
import { Prospect } from "@/models/Prospect";
import { ScheduledAudit } from "@/models/ScheduledAudit";
import { createSchedule } from "@/lib/services/schedules";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(async () => {
  await clearAll();
  await login();
});

// These routes are irreversible (erase) or start an audit and a PageSpeed call (run). A request from another
// site must be refused with 403 before anything is read or changed. Removing requireSameOrigin fails these.
describe("same-origin check on destructive routes", () => {
  it("POST /api/leads/[id]/erase refuses a cross-site request and erases nothing", async () => {
    const l = await Lead.create({ source: "manual", businessName: "FIXTURE Erase Lead", contactName: "Pat", email: "pat@fixture-erase.example.test" });
    const res = await leadErase(send("POST", { confirmName: "FIXTURE Erase Lead" }, "/x", crossSite), ctx(String(l._id)));
    expect(res.status).toBe(403);
    expect((await Lead.findById(l._id).lean())?.contactName).toBe("Pat");
    // The same request from the app itself gets past the check.
    expect((await leadErase(send("POST", { confirmName: "wrong" }), ctx(String(l._id)))).status).not.toBe(403);
  });
  it("POST /api/leads/[id]/erase refuses a request with no origin signal", async () => {
    const l = await Lead.create({ source: "manual", businessName: "FIXTURE Erase Lead", contactName: "Pat" });
    expect((await leadErase(send("POST", { confirmName: "FIXTURE Erase Lead" }, "/x", {}), ctx(String(l._id)))).status).toBe(403);
    expect((await Lead.findById(l._id).lean())?.contactName).toBe("Pat");
  });
  it("POST /api/prospects/[id]/erase refuses a cross-site request and erases nothing", async () => {
    const p = await Prospect.create({ businessName: "FIXTURE Erase Prospect", website: "https://fixture-erase.example.test", domain: "fixture-erase.example.test", contactName: "Pat" });
    const res = await prospectErase(send("POST", { confirmName: "FIXTURE Erase Prospect" }, "/x", crossSite), ctx(String(p._id)));
    expect(res.status).toBe(403);
    expect((await Prospect.findById(p._id).lean())?.contactName).toBe("Pat");
    expect((await prospectErase(send("POST", { confirmName: "wrong" }), ctx(String(p._id)))).status).not.toBe(403);
  });
  it("POST /api/schedules/[id]/run refuses a cross-site request and starts no audit", async () => {
    const a = await Audit.create({ url: "http://fixture-run.example.test/", businessName: "FIXTURE Run", status: "complete" });
    const created = await createSchedule({ auditId: String(a._id), frequency: "weekly", timeZone: "UTC" });
    if (!created.ok) throw new Error("setup");
    const res = await scheduleRun(send("POST", undefined, "/x", crossSite), ctx(created.id));
    expect(res.status).toBe(403);
    expect(await Audit.countDocuments()).toBe(1);
    const row = await ScheduledAudit.findById(created.id).lean<{ history?: unknown[] } | null>();
    expect(row?.history ?? []).toHaveLength(0);
  });
});
