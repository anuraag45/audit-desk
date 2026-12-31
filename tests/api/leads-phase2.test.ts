import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { authedAs, state } from "./harness";
import { crossSite, ctx, get, login, send } from "../phase2-helpers";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));

import { GET as list, POST as create } from "@/app/api/leads/route";
import { DELETE as del, GET as one, PATCH as patch } from "@/app/api/leads/[id]/route";
import { POST as merge } from "@/app/api/leads/merge/route";
import { GET as summary } from "@/app/api/leads/summary/route";
import { Audit } from "@/models/Audit";
import { Communication } from "@/models/Communication";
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

// FIXTURE: a lead document as saved before phase 2 (raw insert, no defaults, no new fields).
async function legacyLead(status: string, extra: object = {}) {
  const audit = await Audit.create({ url: `https://${status}.example.test/`, businessName: `FIXTURE ${status}`, checks: [] });
  const { insertedId } = await Lead.collection.insertOne({ auditId: audit._id, contactName: `FIXTURE ${status}`, email: `${status}@example.test`, checkIds: [], status, notes: "", createdAt: new Date(), updatedAt: new Date(), ...extra });
  return String(insertedId);
}
const manual = async (body: object = {}) => {
  const res = await create(send("POST", { businessName: "FIXTURE Manual", email: "m@example.test", ...body }));
  expect(res.status).toBe(201);
  return (await res.json()).id as string;
};

describe("legacy leads", () => {
  it("every old status renders in the list and can be updated to a new one", async () => {
    const ids: string[] = [];
    for (const s of ["new", "contacted", "replied", "won", "lost"]) ids.push(await legacyLead(s));
    const body = await (await list(get("/api/leads"))).json();
    expect(body.leads.map((l: { status: string }) => l.status).sort()).toEqual(["contacted", "lost", "new", "replied", "won"]);
    expect(body.leads[0]).toMatchObject({ source: "enquiry", dealValue: null, archived: false });
    const res = await patch(send("PATCH", { status: "negotiation", statusNote: "call went well" }), ctx(ids[2]));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: ids[2], status: "negotiation" });
    const doc = await Lead.findById(ids[2]).lean();
    expect(doc!.statusHistory).toHaveLength(1);
    expect(doc!.statusHistory![0]).toMatchObject({ status: "negotiation", note: "call went well" });
  });
  it("the detail endpoint works for a legacy lead with no history", async () => {
    const id = await legacyLead("won");
    const r = await (await one(get("/x"), ctx(id))).json();
    expect(r).toMatchObject({ status: "won", source: "enquiry", statusHistory: [], businessName: "FIXTURE won" });
  });
  it("the enquiry name and email cannot be edited through the API", async () => {
    const id = await legacyLead("new");
    expect((await patch(send("PATCH", { email: "evil@example.test" }), ctx(id))).status).toBe(400);
    expect((await patch(send("PATCH", { contactName: "Evil" }), ctx(id))).status).toBe(400);
    expect((await patch(send("PATCH", { phone: "123", owner: "Sam" }), ctx(id))).status).toBe(200);
  });
});

describe("auth and CSRF", () => {
  it("401 and 403 on the new routes", async () => {
    const id = await manual();
    authedAs(undefined);
    expect((await create(send("POST", { businessName: "x", email: "a@b.co" }))).status).toBe(401);
    expect((await one(get("/x"), ctx(id))).status).toBe(401);
    expect((await del(send("DELETE", { confirmName: "x" }), ctx(id))).status).toBe(401);
    expect((await merge(send("POST", { targetId: id, sourceId: id }))).status).toBe(401);
    expect((await summary()).status).toBe(401);
    await login();
    expect((await create(send("POST", { businessName: "x", email: "a@b.co" }, "/x", crossSite))).status).toBe(403);
    expect((await merge(send("POST", { targetId: id, sourceId: "a".repeat(24) }, "/x", crossSite))).status).toBe(403);
    expect((await del(send("DELETE", { confirmName: "x" }, "/x", crossSite), ctx(id))).status).toBe(403);
    expect(await Lead.countDocuments()).toBe(1);
  });
});

describe("manual leads", () => {
  it("validates: a name, one contact method, and a currency with a value", async () => {
    for (const bad of [{}, { businessName: "x" }, { email: "a@b.co" }, { businessName: "x", email: "a@b.co", dealValue: 5 }, { businessName: "x", email: "bad" }, { businessName: "x", email: "a@b.co", status: "bogus" }, { businessName: "x", email: "a@b.co", extra: 1 }]) {
      expect((await create(send("POST", bad))).status, JSON.stringify(bad)).toBe(400);
    }
    expect(await Lead.countDocuments()).toBe(0);
    const id = await manual({ dealValue: 1200, currency: "gbp", phone: "555" });
    expect(await Lead.findById(id).lean()).toMatchObject({ source: "manual", dealValue: 1200, currency: "GBP", status: "new" });
  });
  it("rejects a link to an audit that does not exist", async () => {
    expect((await create(send("POST", { businessName: "x", email: "a@b.co", auditId: "d".repeat(24) }))).status).toBe(404);
  });
});

describe("status history", () => {
  it("records each change in order, skips unchanged statuses and caps at 100", async () => {
    const id = await manual();
    await patch(send("PATCH", { status: "contacted" }), ctx(id));
    await patch(send("PATCH", { status: "contacted" }), ctx(id)); // unchanged: no new entry
    await patch(send("PATCH", { status: "qualified", statusNote: "budget ok" }), ctx(id));
    let doc = await Lead.findById(id).lean();
    expect(doc!.statusHistory!.map((h: { status: string }) => h.status)).toEqual(["new", "contacted", "qualified"]); // "new" from creation
    expect(doc!.lastContactedAt).toBeTruthy();
    const flip = ["won", "lost"];
    for (let i = 0; i < 110; i++) await patch(send("PATCH", { status: flip[i % 2] }), ctx(id));
    doc = await Lead.findById(id).lean();
    expect(doc!.statusHistory).toHaveLength(100);
    expect(doc!.statusHistory!.at(-1)!.status).toBe("lost");
  });
  it("rejects an unknown status and an over-long note", async () => {
    const id = await manual();
    expect((await patch(send("PATCH", { status: "bogus" }), ctx(id))).status).toBe(400);
    expect((await patch(send("PATCH", { status: "won", statusNote: "x".repeat(301) }), ctx(id))).status).toBe(400);
    expect((await Lead.findById(id))!.status).toBe("new");
  });
  it("requires a currency whenever a deal value is stored", async () => {
    const id = await manual();
    expect((await patch(send("PATCH", { dealValue: 100 }), ctx(id))).status).toBe(400);
    expect((await patch(send("PATCH", { dealValue: 100, currency: "usd" }), ctx(id))).status).toBe(200);
    expect((await patch(send("PATCH", { dealValue: null }), ctx(id))).status).toBe(200);
    expect((await Lead.findById(id).lean())!.dealValue).toBeUndefined();
  });
});

describe("archive, restore, delete, filters", () => {
  it("hides archived leads by default and brings them back on request", async () => {
    const a = await manual();
    await manual({ businessName: "FIXTURE Other", email: "o@example.test" });
    await patch(send("PATCH", { archived: true }), ctx(a));
    expect(((await (await list(get("/api/leads"))).json()).leads as unknown[]).length).toBe(1);
    expect(((await (await list(get("/api/leads?archived=archived"))).json()).leads as unknown[]).length).toBe(1);
    expect(((await (await list(get("/api/leads?archived=all"))).json()).leads as unknown[]).length).toBe(2);
    await patch(send("PATCH", { archived: false }), ctx(a));
    expect(((await (await list(get("/api/leads"))).json()).leads as unknown[]).length).toBe(2);
  });
  it("filters by status, source, value and text", async () => {
    await manual({ businessName: "FIXTURE Alpha", status: "won", dealValue: 10, currency: "USD" });
    await manual({ businessName: "FIXTURE Bravo", email: "b@example.test" });
    await legacyLead("lost");
    const n = async (qs: string) => ((await (await list(get(`/api/leads${qs}`))).json()).leads as unknown[]).length;
    expect(await n("?status=won")).toBe(1);
    expect(await n("?source=manual")).toBe(2);
    expect(await n("?source=enquiry")).toBe(1); // the legacy lead has no source field at all
    expect(await n("?hasValue=yes")).toBe(1);
    expect(await n("?q=bravo")).toBe(1);
    expect((await list(get("/api/leads?status=bogus"))).status).toBe(400);
  });
  it("permanent delete needs archive, the typed name and no remaining history", async () => {
    const id = await manual();
    const d = (name: string) => del(send("DELETE", { confirmName: name }), ctx(id));
    expect((await d("FIXTURE Manual")).status).toBe(409);
    await patch(send("PATCH", { archived: true }), ctx(id));
    expect((await d("nope")).status).toBe(400);
    await Communication.create({ entityType: "lead", entityId: id, direction: "inbound", channel: "note", body: "n", at: new Date() });
    expect((await d("FIXTURE Manual")).status).toBe(409);
    await Communication.deleteMany({});
    expect((await d("FIXTURE Manual")).status).toBe(204);
    expect(await Lead.countDocuments()).toBe(0);
  });
});

describe("safe merge", () => {
  const body = (targetId: string, sourceId: string, extra: object = {}) => ({ targetId, sourceId, ...extra });
  it("previews without changing anything, then moves records and archives the source", async () => {
    const audit1 = await Audit.create({ url: "https://a.example.test/", businessName: "FIXTURE A", checks: [] });
    const audit2 = await Audit.create({ url: "https://b.example.test/", businessName: "FIXTURE B", checks: [] });
    const t = await Lead.create({ auditId: audit1._id, contactName: "Target", email: "t@example.test", notes: "target note", dealValue: 100, currency: "USD" });
    const s = await Lead.create({ auditId: audit2._id, contactName: "Source", email: "s@example.test", phone: "555", notes: "source note", status: "won" });
    await Communication.create({ entityType: "lead", entityId: s._id, direction: "inbound", channel: "note", body: "hi", at: new Date() });
    const due = new Date(Date.now() + 86_400_000);
    await FollowUp.create({ dueAt: due, effectiveDueAt: due, timeZone: "UTC", leadId: s._id });

    const pre = await merge(send("POST", body(String(t._id), String(s._id)), "/api/leads/merge?preview=1"));
    expect(pre.status).toBe(200);
    const preview = await pre.json();
    expect(preview.moves).toEqual({ communications: 1, followUps: 1, audits: 1 });
    expect(preview.fields.find((f: { field: string }) => f.field === "phone")).toMatchObject({ target: "", source: "555", result: "555" });
    expect(await Communication.countDocuments({ entityId: t._id })).toBe(0);
    expect((await Lead.findById(s._id))!.archivedAt).toBeUndefined();

    expect((await merge(send("POST", body(String(t._id), String(s._id))))).status).toBe(200);
    const target = await Lead.findById(t._id).lean();
    const source = await Lead.findById(s._id).lean();
    expect(target!.notes).toContain("target note");
    expect(target!.notes).toContain("source note");
    expect(target!.phone).toBe("555");
    expect(target!.dealValue).toBe(100);
    expect(target!.status).toBe("new"); // the target's status wins
    expect(target!.linkedAuditIds!.map(String)).toEqual([String(audit2._id)]);
    expect(target!.followUpAt!.getTime()).toBe(due.getTime());
    expect(source!.archivedAt).toBeTruthy();
    expect(String(source!.mergedIntoId)).toBe(String(t._id));
    expect(await Lead.countDocuments()).toBe(2); // nothing deleted
    expect(await Communication.countDocuments({ entityId: t._id })).toBe(1);
    expect((await FollowUp.findOne())!.leadId!.toString()).toBe(String(t._id));
    // Merging the same source again is refused, and a merged lead cannot be restored.
    expect((await merge(send("POST", body(String(t._id), String(s._id))))).status).toBe(409);
    expect((await patch(send("PATCH", { archived: false }), ctx(String(s._id)))).status).toBe(409);
  });
  it("refuses different currencies until the owner picks which value to keep", async () => {
    const t = await manual({ dealValue: 100, currency: "USD" });
    const s = await manual({ businessName: "FIXTURE S", email: "s@example.test", dealValue: 90, currency: "EUR" });
    const r = await merge(send("POST", body(t, s)));
    expect(r.status).toBe(409);
    expect((await r.json()).error).toContain("different currencies");
    const pre = await merge(send("POST", body(t, s), "/api/leads/merge?preview=1"));
    expect(pre.status).toBe(200);
    expect((await pre.json()).needsValueChoice).toBe(true);
    expect((await merge(send("POST", body(t, s, { keepValueFrom: "source" })))).status).toBe(200);
    expect(await Lead.findById(t).lean()).toMatchObject({ dealValue: 90, currency: "EUR" });
  });
  it("rejects the same lead twice, unknown leads and bad ids", async () => {
    const t = await manual();
    expect((await merge(send("POST", body(t, t)))).status).toBe(400);
    expect((await merge(send("POST", body(t, "e".repeat(24))))).status).toBe(404);
    expect((await merge(send("POST", body(t, "bad")))).status).toBe(400);
  });
  it("points a prospect that referred to the source at the target", async () => {
    const p = await Prospect.create({ businessName: "FIXTURE P" });
    const t = await manual();
    const s = await Lead.create({ source: "prospect", businessName: "FIXTURE S", email: "s@example.test", prospectId: p._id });
    await Prospect.updateOne({ _id: p._id }, { leadId: s._id, status: "converted" });
    await merge(send("POST", body(t, String(s._id))));
    expect(String((await Prospect.findById(p._id))!.leadId)).toBe(t);
    expect(String((await Lead.findById(t))!.prospectId)).toBe(String(p._id));
  });
});

describe("summary", () => {
  it("counts every status and never adds different currencies together", async () => {
    await manual({ businessName: "FIXTURE 1", status: "negotiation", dealValue: 100, currency: "USD" });
    await manual({ businessName: "FIXTURE 2", email: "2@example.test", status: "qualified", dealValue: 50, currency: "USD" });
    await manual({ businessName: "FIXTURE 3", email: "3@example.test", status: "proposal_sent", dealValue: 70, currency: "EUR" });
    await manual({ businessName: "FIXTURE 4", email: "4@example.test", status: "won", dealValue: 30, currency: "USD" });
    await manual({ businessName: "FIXTURE 5", email: "5@example.test", status: "lost", dealValue: 999, currency: "USD" });
    const archived = await manual({ businessName: "FIXTURE 6", email: "6@example.test", dealValue: 1000, currency: "USD" });
    await patch(send("PATCH", { archived: true }), ctx(archived));
    await legacyLead("contacted");
    const s = await (await summary()).json();
    expect(s.counts).toMatchObject({ new: 0, contacted: 1, qualified: 1, proposal_sent: 1, negotiation: 1, won: 1, lost: 1 });
    expect(s.total).toBe(6);
    expect(s.openValue).toEqual(expect.arrayContaining([{ currency: "USD", value: 150 }, { currency: "EUR", value: 70 }]));
    expect(s.wonValue).toEqual([{ currency: "USD", value: 30 }]);
    expect(s.conversion).toEqual({ won: 1, denominator: 6 });
  });
});

describe("an unknown legacy id", () => {
  it("returns 404 for a missing lead", async () => {
    expect((await one(get("/x"), ctx(String(new mongoose.Types.ObjectId())))).status).toBe(404);
  });
});
