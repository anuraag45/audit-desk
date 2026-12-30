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

import { POST as createAudit } from "@/app/api/audits/route";
import { GET as list } from "@/app/api/audits/route";
import { GET as getCompetitors, POST as addCompetitor } from "@/app/api/audits/[id]/competitors/route";
import { DELETE as removeCompetitor } from "@/app/api/audits/[id]/competitors/[cid]/route";
import { POST as runExtended } from "@/app/api/audits/[id]/extended/route";
import { signSession } from "@/lib/auth";
import { getAuditMetrics, parseRange } from "@/lib/overview";
import { Audit } from "@/models/Audit";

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
});
afterEach(() => site.close());

const post = (b?: unknown, extra: Record<string, string> = {}) => new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", ...extra }, body: b ? JSON.stringify(b) : undefined });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const MISSING = "64b000000000000000000002";
const mine = async () => (await (await createAudit(post({ url: "http://clinic.example.test/", businessName: "Me Dental" }))).json()).id as string;
const add = (id: string, n: number) => addCompetitor(post({ url: `http://rival${n}.example.test/`, businessName: `Rival ${n}` }), ctx(id));

describe("auth and input", () => {
  it("401 without a session on every competitor route", async () => {
    authedAs(undefined);
    expect((await getCompetitors(new Request("http://x/"), ctx(MISSING))).status).toBe(401);
    expect((await addCompetitor(post({ url: "http://a.test/", businessName: "A" }), ctx(MISSING))).status).toBe(401);
    expect((await removeCompetitor(post(), { params: Promise.resolve({ id: MISSING, cid: MISSING }) })).status).toBe(401);
  });
  it("403 cross-site, 400 bad body, 404 missing audit", async () => {
    const cross = new Request("http://localhost/x", { method: "POST", headers: { origin: "https://evil.example", "content-type": "application/json" }, body: "{}" });
    expect((await addCompetitor(cross, ctx(MISSING))).status).toBe(403);
    expect((await addCompetitor(post({ url: "ftp://x.test", businessName: "A" }), ctx(MISSING))).status).toBe(400);
    expect((await addCompetitor(post({ url: "http://127.0.0.1/", businessName: "A" }), ctx(MISSING))).status).toBe(400); // private address refused by the same schema as audits
    expect((await addCompetitor(post({ url: "http://a.test/", businessName: "A" }), ctx(MISSING))).status).toBe(404);
    expect((await getCompetitors(new Request("http://x/"), ctx(MISSING))).status).toBe(404);
  });
});

describe("cap of three", () => {
  it("accepts three, refuses the fourth with 409, refuses the audited site and duplicates, and a removal frees a place", async () => {
    const id = await mine();
    expect((await addCompetitor(post({ url: "http://clinic.example.test/about", businessName: "Self" }), ctx(id))).status).toBe(409);
    const first = await add(id, 1);
    expect(first.status).toBe(201);
    const cid = (await first.json()).id as string;
    expect((await addCompetitor(post({ url: "http://www.rival1.example.test/", businessName: "Again" }), ctx(id))).status).toBe(409);
    expect((await add(id, 2)).status).toBe(201);
    expect((await add(id, 3)).status).toBe(201);
    const fourth = await add(id, 4);
    expect(fourth.status).toBe(409);
    expect((await fourth.json()).error).toMatch(/at most 3/);
    expect(await Audit.countDocuments({ competitorOf: id })).toBe(3);

    expect((await removeCompetitor(post(), { params: Promise.resolve({ id, cid }) })).status).toBe(200);
    expect((await removeCompetitor(post(), { params: Promise.resolve({ id, cid }) })).status).toBe(404); // already removed
    expect((await add(id, 4)).status).toBe(201);
    expect(await Audit.countDocuments({ competitorOf: id })).toBe(4); // the removed one is archived, not deleted
  });
  it("a competitor cannot have competitors of its own, and one audit's competitor cannot be removed through another", async () => {
    const id = await mine();
    const cid = (await (await add(id, 1)).json()).id as string;
    expect((await add(cid, 2)).status).toBe(409);
    const other = (await (await createAudit(post({ url: "http://other.example.test/", businessName: "Other" }))).json()).id as string;
    expect((await removeCompetitor(post(), { params: Promise.resolve({ id: other, cid }) })).status).toBe(404);
  });
});

describe("same pipeline, listing and table", () => {
  it("a competitor is a normal audit with the five checks, hidden from the audits list, and the extended route works on it", async () => {
    const id = await mine();
    const cid = (await (await add(id, 1)).json()).id as string;
    const doc = (await Audit.findById(cid).lean())!;
    expect(doc.checks).toHaveLength(5);
    expect(String(doc.competitorOf)).toBe(id);
    const items = (await (await list(new Request("http://x/api/audits?archived=all"))).json()).items as { id: string }[];
    expect(items.map((i) => i.id)).toEqual([id]);
    expect((await runExtended(post(), ctx(cid))).status).toBe(200);
    expect((await Audit.findById(cid).lean())!.extended.length).toBeGreaterThan(20);
  });
  it("GET returns the table with a column per site and findings per competitor, and unknown is not turned into a result", async () => {
    const id = await mine();
    await add(id, 1);
    const v = await (await getCompetitors(new Request("http://x/"), ctx(id))).json();
    expect(v.table.subjects).toHaveLength(2);
    expect(v.competitors).toHaveLength(1);
    expect(v.remaining).toBe(2);
    expect(v.findings[0].competitor).toBe("Rival 1");
    const speed = v.table.rows.find((r: { id: string }) => r.id === "speed_mobile");
    expect(speed.cells.every((c: { value: number | null }) => c.value === null)).toBe(true); // no PageSpeed run yet: not measured
  });
  it("Overview counts do not include competitor audits", async () => {
    const id = await mine();
    await add(id, 1);
    expect((await getAuditMetrics(parseRange({ range: "all" }, "UTC"), true, "UTC")).total).toBe(1);
  });
  it("a duplicate check for a new audit of the same site ignores competitor audits", async () => {
    const id = await mine();
    await add(id, 1);
    const dup = await createAudit(post({ url: "http://rival1.example.test/", businessName: "Rival 1 as a client" }));
    expect(dup.status).toBe(201); // not reported as a duplicate of the competitor audit
  });
});
