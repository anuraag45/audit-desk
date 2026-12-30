import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { authedAs, state } from "./harness";
import { crossSite, ctx, get, login, send } from "../phase2-helpers";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));

import { GET as list, POST as create } from "@/app/api/prospects/route";
import { DELETE as del, GET as one, PATCH as patch } from "@/app/api/prospects/[id]/route";
import { POST as convert } from "@/app/api/prospects/[id]/convert/route";
import { POST as fromAudit } from "@/app/api/prospects/from-audit/route";
import { Audit } from "@/models/Audit";
import { Communication } from "@/models/Communication";
import { FollowUp } from "@/models/FollowUp";
import { Lead } from "@/models/Lead";
import { Prospect } from "@/models/Prospect";
import { ActivityLog } from "@/models/ActivityLog";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(async () => {
  await clearAll();
  await login();
});

const add = async (body: object, expected = 201) => {
  const res = await create(send("POST", body));
  expect(res.status).toBe(expected);
  return (await res.json()) as { id: string; duplicates?: { kind: string; existing: { id: string } }[] };
};

describe("authentication and CSRF", () => {
  it("every route answers 401 without a session", async () => {
    authedAs(undefined);
    const id = "a".repeat(24);
    expect((await list(get("/api/prospects"))).status).toBe(401);
    expect((await create(send("POST", { businessName: "x" }))).status).toBe(401);
    expect((await one(get("/x"), ctx(id))).status).toBe(401);
    expect((await patch(send("PATCH", { notes: "x" }), ctx(id))).status).toBe(401);
    expect((await del(send("DELETE", { confirmName: "x" }), ctx(id))).status).toBe(401);
    expect((await convert(send("POST"), ctx(id))).status).toBe(401);
    expect((await fromAudit(send("POST", { auditId: id }))).status).toBe(401);
  });
  it("mutations from another origin are refused with 403 and change nothing", async () => {
    const p = await add({ businessName: "FIXTURE A" });
    expect((await create(send("POST", { businessName: "FIXTURE B" }, "/api/prospects", crossSite))).status).toBe(403);
    expect((await patch(send("PATCH", { notes: "hack" }, "/x", crossSite), ctx(p.id))).status).toBe(403);
    expect((await del(send("DELETE", { confirmName: "FIXTURE A" }, "/x", crossSite), ctx(p.id))).status).toBe(403);
    expect((await convert(send("POST", undefined, "/x", crossSite), ctx(p.id))).status).toBe(403);
    expect((await fromAudit(send("POST", { auditId: "a".repeat(24) }, "/x", crossSite))).status).toBe(403);
    expect(await Prospect.countDocuments()).toBe(1);
    expect((await Prospect.findById(p.id))!.notes).toBe("");
  });
});

describe("create and validation", () => {
  it("creates with a normalised domain and rejects bad input", async () => {
    const { id } = await add({ businessName: "FIXTURE Dental", website: "WWW.Example.test/path/?utm_source=x", email: "Owner@Example.test", tags: ["a", "b"] });
    expect(await Prospect.findById(id).lean()).toMatchObject({ domain: "example.test", email: "owner@example.test", status: "new", source: "manual" });
    for (const bad of [{}, { businessName: "" }, { businessName: "x", email: "nope" }, { businessName: "x", status: "bogus" }, { businessName: "x", extra: 1 }, { businessName: "x", tags: Array(11).fill("t") }, { businessName: "x", estimatedValue: -5 }, { businessName: "x", website: "ftp://x" }]) {
      expect((await create(send("POST", bad))).status, JSON.stringify(bad)).toBe(400);
    }
    expect(await Prospect.countDocuments()).toBe(1);
  });
  it("does not run scripts: markup in fields is stored as text", async () => {
    const { id } = await add({ businessName: "<img src=x onerror=alert(1)>" });
    expect((await Prospect.findById(id))!.businessName).toBe("<img src=x onerror=alert(1)>");
  });
});

describe("duplicate detection", () => {
  it("blocks the same email, domain and phone tail, and names the existing prospect", async () => {
    const first = await add({ businessName: "FIXTURE One", website: "https://one.example.test", email: "one@example.test", phone: "+1 (555) 123-4567" });
    const byEmail = await add({ businessName: "FIXTURE Two", email: "ONE@example.test" }, 409);
    expect(byEmail.duplicates).toEqual([{ kind: "email", existing: { id: first.id, businessName: "FIXTURE One", archived: false } }]);
    const byDomain = await add({ businessName: "FIXTURE Two", website: "http://www.one.example.test/about" }, 409);
    expect(byDomain.duplicates![0]).toMatchObject({ kind: "domain" });
    const byPhone = await add({ businessName: "FIXTURE Two", phone: "555.123.4567" }, 409);
    expect(byPhone.duplicates![0]).toMatchObject({ kind: "phone" });
    // A different subdomain is a different site.
    await add({ businessName: "FIXTURE Sub", website: "https://shop.one.example.test" });
    expect(await Prospect.countDocuments()).toBe(2);
  });
  it("creates anyway only when confirmed, and also finds archived prospects", async () => {
    const a = await add({ businessName: "FIXTURE One", website: "https://one.example.test" });
    await patch(send("PATCH", { archived: true }), ctx(a.id));
    const dup = await add({ businessName: "FIXTURE Again", website: "https://one.example.test" }, 409);
    expect(dup.duplicates![0].existing).toMatchObject({ id: a.id, archived: true });
    await add({ businessName: "FIXTURE Again", website: "https://one.example.test", confirmDuplicate: true });
    expect(await Prospect.countDocuments()).toBe(2);
  });
  it("editing into a duplicate is blocked too, but not editing itself", async () => {
    await add({ businessName: "FIXTURE One", email: "one@example.test" });
    const two = await add({ businessName: "FIXTURE Two", email: "two@example.test" });
    expect((await patch(send("PATCH", { email: "one@example.test" }), ctx(two.id))).status).toBe(409);
    expect((await patch(send("PATCH", { email: "two@example.test", notes: "same email as before" }), ctx(two.id))).status).toBe(200);
  });
});

describe("from an audit", () => {
  it("creates one prospect per domain and links later audits to it", async () => {
    const a1 = await Audit.create({ url: "https://www.clinic.example.test/", businessName: "FIXTURE Clinic", checks: [] });
    const a2 = await Audit.create({ url: "https://clinic.example.test/", businessName: "FIXTURE Clinic", checks: [] });
    const r1 = await fromAudit(send("POST", { auditId: String(a1._id) }));
    expect(r1.status).toBe(201);
    const { id } = await r1.json();
    expect(await Prospect.findById(id).lean()).toMatchObject({ businessName: "FIXTURE Clinic", status: "audited", source: "audit", domain: "clinic.example.test", email: "", phone: "" });
    const r2 = await fromAudit(send("POST", { auditId: String(a2._id) }));
    expect(r2.status).toBe(200);
    expect((await r2.json()).id).toBe(id);
    expect((await Prospect.findById(id))!.auditIds.map(String)).toEqual([String(a1._id), String(a2._id)]);
    expect(await Prospect.countDocuments()).toBe(1);
  });
  it("404 for an unknown audit, 400 for a bad id", async () => {
    expect((await fromAudit(send("POST", { auditId: "b".repeat(24) }))).status).toBe(404);
    expect((await fromAudit(send("POST", { auditId: "nope" }))).status).toBe(400);
  });
});

describe("list: search, filter, sort, pagination", () => {
  beforeEach(async () => {
    const rows = [
      { businessName: "FIXTURE Alpha", city: "Leeds", country: "UK", status: "contacted", priority: "high", tags: ["dental"], estimatedValue: 500, currency: "GBP" },
      { businessName: "FIXTURE Bravo", city: "Austin", country: "US", status: "new", priority: "low", tags: ["seo"], email: "b@example.test" },
      { businessName: "FIXTURE Charlie", city: "Leeds", country: "UK", status: "new", priority: "normal", tags: ["dental", "seo"] },
    ];
    for (const r of rows) await Prospect.create(r);
  });
  const names = async (qs: string) => ((await (await list(get(`/api/prospects${qs}`))).json()).items as { businessName: string }[]).map((i) => i.businessName.replace("FIXTURE ", ""));
  it("searches name, city, email and tag", async () => {
    expect(await names("?q=bravo")).toEqual(["Bravo"]);
    expect(await names("?q=leeds")).toEqual(expect.arrayContaining(["Alpha", "Charlie"]));
    expect(await names("?q=b@example")).toEqual(["Bravo"]);
    expect(await names("?tag=seo")).toEqual(expect.arrayContaining(["Bravo", "Charlie"]));
    expect(await names("?q=" + encodeURIComponent(".*"))).toEqual([]); // regex characters are escaped
  });
  it("filters by status, priority, country and archive state", async () => {
    expect(await names("?status=new")).toHaveLength(2);
    expect(await names("?priority=high")).toEqual(["Alpha"]);
    expect(await names("?country=uk")).toHaveLength(2);
    await Prospect.updateOne({ businessName: "FIXTURE Alpha" }, { archivedAt: new Date() });
    expect(await names("")).toHaveLength(2);
    expect(await names("?archived=archived")).toEqual(["Alpha"]);
    expect(await names("?archived=all")).toHaveLength(3);
  });
  it("sorts by name and by priority meaning, and ignores an invalid sort", async () => {
    expect(await names("?sort=businessName&order=asc")).toEqual(["Alpha", "Bravo", "Charlie"]);
    expect(await names("?sort=priority&order=desc")).toEqual(["Alpha", "Charlie", "Bravo"]);
    expect(await names("?sort=bogus&status=bogus")).toHaveLength(3);
  });
  it("paginates with a total", async () => {
    const r = await (await list(get("/api/prospects?pageSize=10&page=1"))).json();
    expect(r).toMatchObject({ total: 3, page: 1, pageSize: 10 });
    const r2 = await (await list(get("/api/prospects?page=2"))).json();
    expect(r2.items).toEqual([]);
    expect(r2.total).toBe(3);
  });
});

describe("edit, archive, do not contact", () => {
  it("edits, archives and restores without deleting anything", async () => {
    const { id } = await add({ businessName: "FIXTURE A" });
    expect((await patch(send("PATCH", { notes: "n", priority: "high" }), ctx(id))).status).toBe(200);
    expect((await patch(send("PATCH", {}), ctx(id))).status).toBe(400);
    expect((await patch(send("PATCH", { status: "converted" }), ctx(id))).status).toBe(409);
    await patch(send("PATCH", { archived: true }), ctx(id));
    expect((await Prospect.findById(id))!.archivedAt).toBeTruthy();
    await patch(send("PATCH", { archived: false }), ctx(id));
    expect((await Prospect.findById(id))!.archivedAt).toBeUndefined();
    expect(await ActivityLog.countDocuments({ action: { $in: ["prospect.archived", "prospect.restored"] } })).toBe(2);
  });
  it("do not contact cancels open follow-ups and blocks new ones and conversion", async () => {
    const { id } = await add({ businessName: "FIXTURE A" });
    const fu = await FollowUp.create({ dueAt: new Date(), effectiveDueAt: new Date(), timeZone: "UTC", prospectId: id });
    await patch(send("PATCH", { status: "do_not_contact" }), ctx(id));
    expect((await FollowUp.findById(fu._id))!.state).toBe("cancelled");
    expect((await convert(send("POST"), ctx(id))).status).toBe(409);
    expect(await Lead.countDocuments()).toBe(0);
  });
});

describe("delete", () => {
  it("needs archive first, the typed name, and an explicit cascade when history exists", async () => {
    const { id } = await add({ businessName: "FIXTURE A" });
    const del1 = (body: object) => del(send("DELETE", body), ctx(id));
    expect((await del1({ confirmName: "FIXTURE A" })).status).toBe(409); // not archived
    await patch(send("PATCH", { archived: true }), ctx(id));
    expect((await del1({ confirmName: "wrong" })).status).toBe(400);
    expect((await del1({})).status).toBe(400);
    await Communication.create({ entityType: "prospect", entityId: id, direction: "outbound", channel: "note", body: "n", at: new Date() });
    await FollowUp.create({ dueAt: new Date(), effectiveDueAt: new Date(), timeZone: "UTC", prospectId: id });
    expect((await del1({ confirmName: "FIXTURE A" })).status).toBe(409); // history present
    expect(await Prospect.countDocuments()).toBe(1);
    expect((await del1({ confirmName: "FIXTURE A", cascade: true })).status).toBe(204);
    expect(await Prospect.countDocuments()).toBe(0);
    expect(await Communication.countDocuments()).toBe(0);
    expect(await FollowUp.countDocuments()).toBe(0);
    const log = await ActivityLog.findOne({ action: "prospect.deleted" });
    expect(log!.summary).toContain("1 communications, 1 follow-ups");
  });
  it("404 for a missing prospect and 400 for a bad id", async () => {
    expect((await del(send("DELETE", { confirmName: "x" }), ctx("c".repeat(24)))).status).toBe(404);
    expect((await del(send("DELETE", { confirmName: "x" }), ctx("zz"))).status).toBe(400);
  });
});

describe("convert to lead", () => {
  it("creates one linked lead, copies contacts, keeps history on the prospect, and refuses a second conversion", async () => {
    const audit = await Audit.create({ url: "https://x.example.test/", businessName: "FIXTURE X", checks: [] });
    const { id } = await add({ businessName: "FIXTURE X", email: "x@example.test", phone: "555", contactName: "Dr X", estimatedValue: 900, currency: "usd" });
    await Prospect.updateOne({ _id: id }, { auditIds: [audit._id] });
    await Communication.create({ entityType: "prospect", entityId: id, direction: "outbound", channel: "note", body: "n", at: new Date() });
    const res = await convert(send("POST"), ctx(id));
    expect(res.status).toBe(201);
    const { leadId } = await res.json();
    const lead = await Lead.findById(leadId).lean();
    expect(lead).toMatchObject({ source: "prospect", businessName: "FIXTURE X", email: "x@example.test", contactName: "Dr X", phone: "555", dealValue: 900, currency: "USD", status: "new" });
    expect(String(lead!.prospectId)).toBe(id);
    expect(String(lead!.auditId)).toBe(String(audit._id));
    expect(lead!.statusHistory).toHaveLength(1);
    expect(await Prospect.findById(id).lean()).toMatchObject({ status: "converted" });
    expect(String((await Prospect.findById(id))!.leadId)).toBe(leadId);
    expect(await Communication.countDocuments()).toBe(1); // not duplicated
    expect((await convert(send("POST"), ctx(id))).status).toBe(409);
    expect(await Lead.countDocuments()).toBe(1);
  });
  it("two simultaneous conversions create exactly one lead", async () => {
    const { id } = await add({ businessName: "FIXTURE Race", email: "r@example.test" });
    const results = await Promise.all([convert(send("POST"), ctx(id)), convert(send("POST"), ctx(id))]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await Lead.countDocuments()).toBe(1);
  });
});
