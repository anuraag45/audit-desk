import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "./db-helper";
import { authedAs, state } from "./api/harness";
import { ctx, login, send } from "./phase2-helpers";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));

import { POST as convert } from "@/app/api/prospects/[id]/convert/route";
import { getFollowUpOverview, getLeadMetrics, getProspectMetrics, parseRange } from "@/lib/overview";
import { FollowUp } from "@/models/FollowUp";
import { Lead } from "@/models/Lead";
import { Prospect } from "@/models/Prospect";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(async () => {
  await clearAll();
  await login();
});

const NOW = new Date("2026-06-15T12:00:00Z");
const range = parseRange({ range: "all" }, "UTC", NOW);
const lead = (status: string, over: object = {}) => Lead.create({ source: "manual", businessName: `FIXTURE ${status}`, email: `${status}@example.test`, status, ...over });
const pipeline = async () => {
  const leads = await getLeadMetrics(range);
  return { leads, prospects: await getProspectMetrics(range, leads.total) };
};

describe("overview: prospects, leads by status and the pipeline", () => {
  it("counts leads for every status, old and new, and archived leads are excluded", async () => {
    for (const s of ["new", "contacted", "replied", "qualified", "proposal_sent", "negotiation", "won", "lost"]) await lead(s);
    await lead("won", { email: "archived@example.test", archivedAt: new Date() });
    const { leads } = await pipeline();
    expect(leads).toMatchObject({ total: 8, new: 1, contacted: 1, replied: 1, qualified: 1, proposal_sent: 1, negotiation: 1, won: 1, lost: 1 });
    expect(leads.byStatus.map((b) => b.status)).toEqual(["new", "contacted", "replied", "qualified", "proposal_sent", "negotiation", "won", "lost"]);
    expect(leads.conversion).toEqual({ won: 1, denominator: 7 });
  });
  it("a prospect that became a lead is counted once, as the lead", async () => {
    const p = await Prospect.create({ businessName: "FIXTURE P", email: "p@example.test" });
    await Prospect.create({ businessName: "FIXTURE Q" });
    let r = await pipeline();
    expect(r.prospects).toMatchObject({ prospects: 2, leads: 0, pipeline: 2 });
    const res = await convert(send("POST"), ctx(String(p._id)));
    expect(res.status).toBe(201);
    r = await pipeline();
    expect(r.prospects).toMatchObject({ prospects: 1, leads: 1, pipeline: 2 }); // still two people, not three
    expect(await Prospect.countDocuments()).toBe(2); // the converted prospect still exists and stays linked
  });
  it("leaves out archived prospects and respects the date range", async () => {
    await Prospect.create({ businessName: "FIXTURE Old", createdAt: new Date("2026-01-01T00:00:00Z") });
    await Prospect.create({ businessName: "FIXTURE Archived", archivedAt: new Date() });
    await Prospect.create({ businessName: "FIXTURE Recent", createdAt: new Date("2026-06-14T00:00:00Z") });
    expect((await getProspectMetrics(range, 0)).prospects).toBe(2);
    expect((await getProspectMetrics(parseRange({ range: "7d" }, "UTC", NOW), 0)).prospects).toBe(1);
  });
  it("does not double count a business that is both a prospect and an audit-linked lead", async () => {
    await Prospect.create({ businessName: "FIXTURE One", status: "converted" }); // converted without being counted as a prospect
    await lead("new");
    expect((await pipeline()).prospects).toMatchObject({ prospects: 0, leads: 1, pipeline: 1 });
  });
});

describe("overview: follow-ups", () => {
  it("reports overdue, due today and the next five upcoming, ignoring done and cancelled", async () => {
    const p = await Prospect.create({ businessName: "FIXTURE P" });
    const mk = (iso: string, over: object = {}) => FollowUp.create({ dueAt: new Date(iso), effectiveDueAt: new Date(iso), timeZone: "UTC", prospectId: p._id, ...over });
    await mk("2026-06-10T09:00:00Z");
    await mk("2026-06-15T09:00:00Z"); // earlier today, already past: overdue
    await mk("2026-06-15T18:00:00Z"); // later today
    for (let d = 16; d <= 23; d++) await mk(`2026-06-${d}T09:00:00Z`);
    await mk("2026-06-12T09:00:00Z", { state: "done", completedAt: new Date() });
    await mk("2026-06-12T09:00:00Z", { state: "cancelled" });
    const f = await getFollowUpOverview("UTC", NOW);
    expect(f.overdue).toBe(2);
    expect(f.dueToday).toBe(1);
    expect(f.upcoming).toHaveLength(5);
    expect(f.upcoming[0]).toMatchObject({ label: "FIXTURE P", href: `/dashboard/prospects/${p._id}` });
    expect(f.upcoming.map((u) => u.effectiveDueAt.getTime())).toEqual([...f.upcoming.map((u) => u.effectiveDueAt.getTime())].sort((a, b) => a - b));
  });
  it("is empty, not invented, when there are no follow-ups", async () => {
    expect(await getFollowUpOverview("UTC", NOW)).toEqual({ overdue: 0, dueToday: 0, upcoming: [] });
  });
});

describe("auth guard used above", () => {
  it("convert refuses without a session", async () => {
    authedAs(undefined);
    expect((await convert(send("POST"), ctx("a".repeat(24)))).status).toBe(401);
  });
});
