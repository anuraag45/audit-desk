import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { authedAs, goodSite, listen, siteHandler, state } from "./harness";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));
// Same injection points the fetcher tests use: fake DNS, TCP redirected to a local test server after validation.
vi.mock("@/lib/fetcher", async (orig) => {
  const real = await orig<typeof import("@/lib/fetcher")>();
  const { fetchSafeWith } = await import("@/lib/fetcher/fetch");
  return {
    ...real,
    fetchSafe: (url: string) =>
      fetchSafeWith(url, {
        resolve: async () => [{ address: "93.184.216.34", family: 4 }],
        connect: () => ({ address: "127.0.0.1", port: state.sitePort }),
      }),
  };
});
vi.mock("@/lib/psi", async (orig) => {
  const real = await orig<typeof import("@/lib/psi")>();
  return { ...real, fetchPsi: (u: string, o = {}) => real.fetchPsi(u, { ...o, endpoint: state.psiEndpoint }) };
});

import { GET as listAudits, POST as createAudit } from "@/app/api/audits/route";
import { GET as getAudit, PATCH as patchAudit, DELETE as deleteAudit } from "@/app/api/audits/[id]/route";
import { POST as rerun } from "@/app/api/audits/[id]/rerun/route";
import { POST as bulk } from "@/app/api/audits/bulk/route";
import { GET as duplicate } from "@/app/api/audits/duplicate/route";
import { POST as runSpeed } from "@/app/api/audits/[id]/speed/route";
import { signSession } from "@/lib/auth";
import { Audit } from "@/models/Audit";
import { ApiEvent } from "@/models/ApiEvent";
import { Lead } from "@/models/Lead";
import { ActivityLog } from "@/models/ActivityLog";

let site: Awaited<ReturnType<typeof listen>>;
let psi: Awaited<ReturnType<typeof listen>>;
let psiStatus = 200;

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
  // Fixture PSI response (hand-built, labelled): a performance score of 0.42.
  psi = await listen((_req, res) => {
    res.writeHead(psiStatus, { "content-type": "application/json" });
    res.end(
      psiStatus === 200
        ? JSON.stringify({ lighthouseResult: { configSettings: { emulatedFormFactor: "mobile" }, categories: { performance: { score: 0.42 } }, audits: { "largest-contentful-paint": { numericValue: 5000 } } } })
        : JSON.stringify({ error: { status: "RESOURCE_EXHAUSTED" } }),
    );
  });
  state.psiEndpoint = `http://127.0.0.1:${psi.port}/runPagespeed`;
});
afterAll(async () => {
  await psi.close();
  await stopDb();
});
beforeEach(async () => {
  await clearAll();
  const routes = goodSite();
  routes["/robots.txt"].body = "User-agent: *\nDisallow: /admin/\n";
  site = await listen((q, s) => siteHandler(routes)(q, s));
  state.sitePort = site.port;
  psiStatus = 200;
  authedAs(await signSession("64b000000000000000000001", "admin@example.com"));
});
afterEach(async () => {
  await site.close();
});

const ORIGIN = { origin: "http://localhost", host: "localhost" };
const json = (url: string, method: string, body?: unknown, headers: Record<string, string> = ORIGIN) =>
  new Request(`http://localhost${url}`, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const list = async (qs = "") => (await listAudits(new Request(`http://localhost/api/audits${qs}`))).json();

const mk = (name: string, over: Record<string, unknown> = {}) =>
  Audit.create({ url: `https://${name.toLowerCase().replace(/\W+/g, "")}.example.com/`, businessName: name, status: "complete", speedState: "done", checks: [{ id: "meta", status: "pass" }, { id: "crawl", status: "fail" }, { id: "speed", status: "unknown" }], ...over });

describe("GET /api/audits (list)", () => {
  it("paginates on the server and reports the total", async () => {
    for (let i = 0; i < 25; i++) await mk(`Clinic ${String(i).padStart(2, "0")}`, { createdAt: new Date(2026, 0, 1 + i) });
    const p1 = await list();
    expect(p1).toMatchObject({ total: 25, page: 1, pageSize: 20 });
    expect(p1.items).toHaveLength(20);
    expect(p1.items[0].businessName).toBe("Clinic 24"); // newest first
    const p2 = await list("?page=2");
    expect(p2.items).toHaveLength(5);
    expect((await list("?pageSize=10&page=3")).items).toHaveLength(5);
    expect((await list("?pageSize=7")).pageSize).toBe(20); // only 10, 20, 50 allowed
    expect((await list("?page=abc")).page).toBe(1);
  });

  it("searches name or URL case-insensitively and treats regex characters literally", async () => {
    await mk("Bright Smile");
    await mk("Dr. (Lee) Dental+");
    await Audit.create({ url: "https://zzz.example.org/", businessName: "Other" });
    expect((await list("?q=bright")).items.map((i: { businessName: string }) => i.businessName)).toEqual(["Bright Smile"]);
    expect((await list("?q=ZZZ.EXAMPLE")).total).toBe(1);
    expect((await list(`?q=${encodeURIComponent("(Lee) Dental+")}`)).total).toBe(1);
    expect((await list(`?q=${encodeURIComponent(".*")}`)).total).toBe(0);
    expect((await list(`?q=${encodeURIComponent("[")}`)).total).toBe(0);
  });

  it("filters by audit status, speed status, type, date and archived", async () => {
    await mk("A", { status: "failed", speedState: "failed", createdAt: new Date("2026-01-10T12:00:00Z") });
    await mk("B", { status: "complete", speedState: "pending", vertical: "other", createdAt: new Date("2026-02-10T12:00:00Z") });
    await mk("C", { status: "pending", speedState: "done", createdAt: new Date("2026-03-10T12:00:00Z"), archivedAt: new Date() });
    const names = async (qs: string) => (await list(qs)).items.map((i: { businessName: string }) => i.businessName).sort();
    expect(await names("")).toEqual(["A", "B"]); // archived hidden by default
    expect(await names("?archived=archived")).toEqual(["C"]);
    expect(await names("?archived=all")).toEqual(["A", "B", "C"]);
    expect(await names("?archived=all&status=failed")).toEqual(["A"]);
    expect(await names("?speed=pending")).toEqual(["B"]);
    expect(await names("?type=other")).toEqual(["B"]);
    expect(await names("?archived=all&from=2026-02-01&to=2026-02-28")).toEqual(["B"]);
    expect(await names("?archived=all&from=2026-02-10&to=2026-02-10")).toEqual(["B"]); // inclusive day
    expect(await names("?status=bogus")).toEqual(["A", "B"]); // bad filter value is ignored
  });

  it("sorts by name and by metrics, with rows lacking a value last in both directions", async () => {
    await mk("beta", { speedScore: 40 });
    await mk("Alpha", { speedScore: 90 });
    await mk("gamma"); // no speedScore and, set below, no failCount
    // Counts are derived on create, so set the distinct values the sort needs directly.
    await Audit.updateOne({ businessName: "beta" }, { failCount: 3 });
    await Audit.updateOne({ businessName: "Alpha" }, { failCount: 1 });
    await Audit.updateOne({ businessName: "gamma" }, { $unset: { failCount: 1 } });
    const order = async (qs: string) => (await list(qs)).items.map((i: { businessName: string }) => i.businessName);
    expect(await order("?sort=businessName&order=asc")).toEqual(["Alpha", "beta", "gamma"]); // case-insensitive
    expect(await order("?sort=businessName&order=desc")).toEqual(["gamma", "beta", "Alpha"]);
    expect(await order("?sort=speedScore&order=asc")).toEqual(["beta", "Alpha", "gamma"]);
    expect(await order("?sort=speedScore&order=desc")).toEqual(["Alpha", "beta", "gamma"]);
    expect(await order("?sort=failCount&order=asc")).toEqual(["Alpha", "beta", "gamma"]);
    expect(await order("?sort=failCount&order=desc")).toEqual(["beta", "Alpha", "gamma"]);
  });

  it("returns real row data: counts, score or null, share state, and no private or heavy fields", async () => {
    await mk("Scored", { speedScore: 77, privateNotes: "SECRET-NOTE", psi: { finalScreenshot: "data:image/png;base64,AAAA" }, share: { enabled: false } });
    const { items } = await list();
    expect(items[0]).toMatchObject({ businessName: "Scored", passCount: 1, failCount: 1, unknownCount: 1, speedScore: 77, shareState: "disabled", archivedAt: null });
    const raw = JSON.stringify(items);
    expect(raw).not.toContain("SECRET-NOTE");
    expect(raw).not.toContain("finalScreenshot");
    expect(raw).not.toContain("evidence");
    await Audit.collection.insertOne({ url: "https://legacy.example.com/", businessName: "Legacy", slug: "L".repeat(22), vertical: "dental", status: "complete", speedState: "done", createdAt: new Date(0), checks: [{ id: "meta", status: "pass" }, { id: "schema", status: "pass" }] });
    const legacy = (await list("?q=legacy")).items[0];
    expect(legacy).toMatchObject({ passCount: 2, failCount: 0, speedScore: null, shareState: "public" }); // computed from checks, unknown stays null
  });
});

describe("PATCH, archive, restore, delete", () => {
  it("edits name, type and notes", async () => {
    const a = await mk("Old");
    const res = await patchAudit(json(`/api/audits/${a._id}`, "PATCH", { businessName: " New ", vertical: "other", privateNotes: "call Tuesday" }), ctx(String(a._id)));
    expect(res.status).toBe(200);
    expect(await Audit.findById(a._id).lean()).toMatchObject({ businessName: "New", vertical: "other", privateNotes: "call Tuesday" });
  });

  it("rejects empty, unknown or inconsistent bodies", async () => {
    const a = await mk("X");
    for (const bad of [{}, { url: "https://evil.test" }, { businessName: "" }, { alsoRevoke: true }, { privateNotes: "x".repeat(5001) }]) {
      expect((await patchAudit(json(`/api/audits/${a._id}`, "PATCH", bad), ctx(String(a._id)))).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await patchAudit(json("/api/audits/64b0000000000000000000ff", "PATCH", { businessName: "Y" }), ctx("64b0000000000000000000ff"))).status).toBe(404);
  });

  it("archive hides the audit from the default list but keeps leads, data and the public link", async () => {
    const a = await mk("Keep", { psi: { finalScreenshot: "data:image/png;base64,AAAA" } });
    await Lead.create({ auditId: a._id, contactName: "Dr", email: "d@example.com" });
    const res = await patchAudit(json(`/api/audits/${a._id}`, "PATCH", { archived: true }), ctx(String(a._id)));
    expect(res.status).toBe(200);
    const after = await Audit.findById(a._id).lean();
    expect(after!.archivedAt).toBeTruthy();
    expect(after!.share?.enabled).toBe(true); // sharing untouched
    expect(after!.share?.revokedAt ?? null).toBeNull();
    expect(after!.psi).toBeTruthy();
    expect(await Lead.countDocuments()).toBe(1);
    expect((await list()).total).toBe(0);
    expect((await list("?archived=archived")).total).toBe(1);
    expect(await ActivityLog.countDocuments({ action: "audit.archived" })).toBe(1);

    await patchAudit(json(`/api/audits/${a._id}`, "PATCH", { archived: false }), ctx(String(a._id)));
    expect((await Audit.findById(a._id).lean())!.archivedAt).toBeNull();
    expect((await list()).total).toBe(1);
  });

  it("archive with alsoRevoke disables the public link", async () => {
    const a = await mk("Revoke");
    await patchAudit(json(`/api/audits/${a._id}`, "PATCH", { archived: true, alsoRevoke: true }), ctx(String(a._id)));
    const after = await Audit.findById(a._id).lean();
    expect(after!.share?.enabled).toBe(false);
    expect(after!.share?.revokedAt).toBeTruthy();
  });

  it("delete: only archived, name must match, refused while leads or later audits refer to it", async () => {
    const a = await mk("Gone Dental");
    const del = (id: unknown, body: unknown) => deleteAudit(json(`/api/audits/${id}`, "DELETE", body), ctx(String(id)));
    expect((await del(a._id, { confirmName: "Gone Dental" })).status).toBe(409); // not archived
    await Audit.updateOne({ _id: a._id }, { archivedAt: new Date() });
    expect((await del(a._id, { confirmName: "wrong" })).status).toBe(400);
    expect((await del(a._id, {})).status).toBe(400);

    const lead = await Lead.create({ auditId: a._id, contactName: "Dr", email: "d@example.com" });
    const withLead = await del(a._id, { confirmName: "Gone Dental" });
    expect(withLead.status).toBe(409);
    expect((await withLead.json()).error).toMatch(/1 lead is linked/);
    await lead.deleteOne();

    const later = await mk("Later", { previousAuditId: a._id });
    expect((await del(a._id, { confirmName: "Gone Dental" })).status).toBe(409); // history chain
    await later.deleteOne();

    expect(await Audit.countDocuments()).toBe(1);
    const ok = await del(a._id, { confirmName: "Gone Dental" });
    expect(ok.status).toBe(204);
    expect(await Audit.countDocuments()).toBe(0);
    const log = await ActivityLog.findOne({ action: "audit.deleted" }).lean();
    expect(log!.summary).toContain("Gone Dental");
    expect((await del(a._id, { confirmName: "Gone Dental" })).status).toBe(404);
  });

  it("bulk archive and restore, capped at 50 ids, no deletion", async () => {
    const [a, b, c] = [await mk("A"), await mk("B"), await mk("C")];
    const call = (body: unknown) => bulk(json("/api/audits/bulk", "POST", body));
    expect(await (await call({ action: "archive", ids: [String(a._id), String(b._id), String(a._id)] })).json()).toEqual({ updated: 2 });
    expect(await Audit.countDocuments({ archivedAt: { $ne: null } })).toBe(2);
    expect(await (await call({ action: "restore", ids: [String(a._id), String(c._id)] })).json()).toEqual({ updated: 1 }); // c was not archived
    expect(await Audit.countDocuments()).toBe(3);
    expect((await call({ action: "delete", ids: [String(a._id)] })).status).toBe(400);
    expect((await call({ action: "archive", ids: [] })).status).toBe(400);
    expect((await call({ action: "archive", ids: Array.from({ length: 51 }, () => String(a._id)) })).status).toBe(400);
    expect((await call({ action: "archive", ids: ["nope"] })).status).toBe(400);
  });
});

describe("duplicates and re-audits", () => {
  const create = (body: unknown, headers?: Record<string, string>) => createAudit(json("/api/audits", "POST", body, headers));
  const site1 = () => ({ url: "http://site.test/", businessName: "Bright Smile" });

  it("answers 409 with the previous audit before fetching, and normalises the URL", async () => {
    expect((await create(site1())).status).toBe(201);
    const fetchesBefore = await Audit.countDocuments();
    for (const url of ["http://SITE.test", "http://www.site.test/?utm_source=x", "http://site.test/#top"]) {
      const res = await create({ ...site1(), url });
      expect(res.status, url).toBe(409);
      const body = await res.json();
      expect(body.error).toBe("duplicate");
      expect(body.existing).toMatchObject({ businessName: "Bright Smile", status: "complete" });
      expect(body.existing.slug).toMatch(/^[A-Za-z0-9_-]{22}$/);
    }
    expect(await Audit.countDocuments()).toBe(fetchesBefore);
    // Different path stays distinct.
    expect((await create({ ...site1(), url: "http://site.test/shop" })).status).toBe(201);
  });

  it("does not count archived audits as duplicates", async () => {
    await create(site1());
    await Audit.updateMany({}, { archivedAt: new Date() });
    expect((await create(site1())).status).toBe(201);
  });

  it("Audit anyway keeps history: previous and root links, nothing overwritten", async () => {
    const first = await (await create(site1())).json();
    const second = await (await create({ ...site1(), allowDuplicate: true })).json();
    const third = await (await create({ ...site1(), allowDuplicate: true })).json();
    const [a, b, c] = await Promise.all([first, second, third].map((x) => Audit.findById(x.id).lean()));
    expect(a!.previousAuditId).toBeUndefined();
    expect(String(b!.previousAuditId)).toBe(first.id);
    expect(String(b!.rootAuditId)).toBe(first.id);
    expect(String(c!.previousAuditId)).toBe(second.id);
    expect(String(c!.rootAuditId)).toBe(first.id);
    expect(await Audit.countDocuments()).toBe(3);
  });

  it("finds audits saved before phase 1 that have no normalizedUrl", async () => {
    await Audit.collection.insertOne({ url: "https://www.site.test/", businessName: "Legacy", slug: "L".repeat(22), vertical: "dental", status: "complete", speedState: "done", createdAt: new Date(0), checks: [] });
    const res = await create({ ...site1(), url: "http://site.test/" });
    expect(res.status).toBe(409);
    expect((await res.json()).existing.businessName).toBe("Legacy");
  });

  it("GET /api/audits/duplicate returns the match or null, and 400 for a bad url", async () => {
    await create(site1());
    const q = (u: string) => duplicate(new Request(`http://localhost/api/audits/duplicate?url=${encodeURIComponent(u)}`));
    expect((await (await q("http://www.site.test")).json()).existing.businessName).toBe("Bright Smile");
    expect((await (await q("http://other.test")).json()).existing).toBeNull();
    expect((await q("ftp://site.test")).status).toBe(400);
    expect((await q("")).status).toBe(400);
  });

  it("re-run creates a new linked audit with the same url, name and type", async () => {
    const first = await (await create({ ...site1(), vertical: "other" })).json();
    const res = await rerun(json(`/api/audits/${first.id}/rerun`, "POST"), ctx(first.id));
    expect(res.status).toBe(201);
    const { id } = await res.json();
    expect(id).not.toBe(first.id);
    const b = await Audit.findById(id).lean();
    expect(b).toMatchObject({ url: "http://site.test/", businessName: "Bright Smile", vertical: "other" });
    expect(String(b!.previousAuditId)).toBe(first.id);
    expect(String(b!.rootAuditId)).toBe(first.id);
    expect(await Audit.countDocuments()).toBe(2);
    expect((await rerun(json("/api/audits/64b0000000000000000000ff/rerun", "POST"), ctx("64b0000000000000000000ff"))).status).toBe(404);
  });
});

describe("speed route additions", () => {
  it("stores the real mobile score and refreshed counts, and records an ApiEvent", async () => {
    const a = await Audit.create({ url: "http://site.test/", businessName: "S", speedState: "pending", checks: [{ id: "meta", status: "pass" }, { id: "speed", status: "unknown" }] });
    expect((await runSpeed(json(`/api/audits/${a._id}/speed`, "POST"), ctx(String(a._id)))).status).toBe(200);
    const after = await Audit.findById(a._id).lean();
    expect(after).toMatchObject({ speedState: "done", speedScore: 42, passCount: 1, failCount: 1, unknownCount: 0 });
    expect(await ApiEvent.findOne({ provider: "pagespeed" }).lean()).toMatchObject({ ok: true });
  });

  it("leaves speedScore unset and records a redacted failure when PageSpeed fails", async () => {
    psiStatus = 429;
    const a = await Audit.create({ url: "http://site.test/", businessName: "S", speedState: "pending", checks: [{ id: "speed", status: "unknown" }] });
    await runSpeed(json(`/api/audits/${a._id}/speed`, "POST"), ctx(String(a._id)));
    const after = await Audit.findById(a._id).lean();
    expect(after!.speedState).toBe("failed");
    expect(after!.speedScore).toBeUndefined();
    const ev = await ApiEvent.findOne({ provider: "pagespeed" }).lean();
    expect(ev).toMatchObject({ ok: false });
    expect(ev!.reason).toContain("429");
  });
});

describe("auth and origin on every audit route", () => {
  const id = "64b000000000000000000002";
  const calls: [string, () => Promise<Response>][] = [
    ["GET list", () => listAudits(new Request("http://localhost/api/audits"))],
    ["GET one", () => getAudit(new Request("http://localhost/api/audits/x"), ctx(id))],
    ["PATCH", () => patchAudit(json(`/api/audits/${id}`, "PATCH", { businessName: "x" }), ctx(id))],
    ["DELETE", () => deleteAudit(json(`/api/audits/${id}`, "DELETE", { confirmName: "x" }), ctx(id))],
    ["rerun", () => rerun(json(`/api/audits/${id}/rerun`, "POST"), ctx(id))],
    ["bulk", () => bulk(json("/api/audits/bulk", "POST", { action: "archive", ids: [id] }))],
    ["duplicate", () => duplicate(new Request("http://localhost/api/audits/duplicate?url=http%3A%2F%2Fsite.test"))],
  ];
  it.each(calls)("%s answers 401 without a session", async (_n, call) => {
    authedAs(undefined);
    expect((await call()).status).toBe(401);
  });

  const mutating = calls.filter(([n]) => ["PATCH", "DELETE", "rerun", "bulk"].includes(n));
  it.each(mutating)("%s refuses a cross-origin request with 403 and changes nothing", async (name) => {
    const a = await mk("Safe");
    const evil = { origin: "https://evil.example", host: "localhost" };
    const bodyFor: Record<string, unknown> = { PATCH: { archived: true }, DELETE: { confirmName: "Safe" }, rerun: undefined, bulk: { action: "archive", ids: [String(a._id)] } };
    const url = name === "bulk" ? "/api/audits/bulk" : name === "rerun" ? `/api/audits/${a._id}/rerun` : `/api/audits/${a._id}`;
    const method = name === "PATCH" ? "PATCH" : name === "DELETE" ? "DELETE" : "POST";
    const req = json(url, method, bodyFor[name], evil);
    const res = name === "bulk" ? await bulk(req) : name === "rerun" ? await rerun(req, ctx(String(a._id))) : name === "PATCH" ? await patchAudit(req, ctx(String(a._id))) : await deleteAudit(req, ctx(String(a._id)));
    expect(res.status).toBe(403);
    expect((await Audit.findById(a._id).lean())!.archivedAt).toBeNull();
    expect(await Audit.countDocuments()).toBe(1);
  });

  it("a request with no Origin and no same-origin fetch metadata is refused", async () => {
    const a = await mk("Safe");
    const res = await patchAudit(new Request(`http://localhost/api/audits/${a._id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ archived: true }) }), ctx(String(a._id)));
    expect(res.status).toBe(403);
  });
});
