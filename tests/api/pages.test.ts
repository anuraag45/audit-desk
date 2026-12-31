import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { authedAs, goodSite, listen, siteHandler, state, type Routes } from "./harness";
import { html } from "../audit-v2/crawl-helpers";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));
// Real fetcher, fake DNS, TCP redirected to the local fixture server after validation.
vi.mock("@/lib/fetcher", async (orig) => {
  const real = await orig<typeof import("@/lib/fetcher")>();
  const { fetchSafeWith } = await import("@/lib/fetcher/fetch");
  return { ...real, fetchSafe: (url: string) => fetchSafeWith(url, { resolve: async () => [{ address: "93.184.216.34", family: 4 }], connect: () => ({ address: "127.0.0.1", port: state.sitePort }) }) };
});

import { POST as createAudit } from "@/app/api/audits/route";
import { GET as getPages, POST as startPages } from "@/app/api/audits/[id]/pages/route";
import { POST as runPages } from "@/app/api/audits/[id]/pages/run/route";
import { signSession } from "@/lib/auth";
import { Audit } from "@/models/Audit";
import { AuditRun } from "@/models/AuditRun";

let site: Awaited<ReturnType<typeof listen>>;
let routes: Routes;
const hits: string[] = [];
beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(async () => {
  await clearAll();
  hits.length = 0;
  routes = {
    ...goodSite(),
    "/": { body: html("Home", ["/about", "/services", "/logout", "https://other.example.test/x"]) },
    "/about": { body: html("About") },
    "/services": { body: html("Services") },
  };
  routes["/robots.txt"] = { type: "text/plain", body: "User-agent: *\nDisallow:\n" };
  site = await listen((q, s) => {
    hits.push(q.url ?? "");
    siteHandler(routes)(q, s);
  });
  state.sitePort = site.port;
  authedAs(await signSession("64b000000000000000000001", "admin@example.com"));
});
afterEach(async () => {
  await site.close();
});

const post = (b?: unknown, extra: Record<string, string> = {}) => new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", ...extra }, body: b ? JSON.stringify(b) : undefined });
const get = () => new Request("http://localhost/x");
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const MISSING = "64b000000000000000000002";
const create = async () =>
  (await (await createAudit(post({ url: "http://site.test/", businessName: "Bright Smile" }))).json()).id as string;

describe("authentication and input on every pages route", () => {
  it("401 without a session on GET, POST and run", async () => {
    authedAs(undefined);
    expect((await getPages(get(), ctx(MISSING))).status).toBe(401);
    expect((await startPages(post({ mode: "crawl" }), ctx(MISSING))).status).toBe(401);
    expect((await runPages(post(), ctx(MISSING))).status).toBe(401);
  });
  it("403 for cross-site POSTs", async () => {
    const cross = new Request("http://localhost/x", { method: "POST", headers: { origin: "https://evil.example" }, body: "{}" });
    expect((await startPages(cross, ctx(MISSING))).status).toBe(403);
    expect((await runPages(cross, ctx(MISSING))).status).toBe(403);
  });
  it("400 on a bad id or body, 404 on a missing audit or run", async () => {
    expect((await getPages(get(), ctx("nope"))).status).toBe(400);
    expect((await startPages(post({ mode: "everything" }), ctx(MISSING))).status).toBe(400);
    expect((await startPages(post({ mode: "crawl", maxPages: 50 }), ctx(MISSING))).status).toBe(400);
    expect((await startPages(post({ mode: "crawl" }), ctx(MISSING))).status).toBe(404);
    expect((await getPages(get(), ctx(MISSING))).status).toBe(404);
    expect((await runPages(post(), ctx(MISSING))).status).toBe(404);
  });
  it("409 while the audit is pending", async () => {
    const id = await create();
    await Audit.updateOne({ _id: id }, { status: "pending" });
    expect((await startPages(post({ mode: "crawl" }), ctx(id))).status).toBe(409);
  });
});

describe("page run flow", () => {
  it("crawl: start, run, read results; off-site and logout links are never requested", async () => {
    const id = await create();
    hits.length = 0;
    expect((await startPages(post({ mode: "crawl" }), ctx(id))).status).toBe(201);
    expect(hits).toHaveLength(0); // creating the run makes no request
    const r = await runPages(post(), ctx(id));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ done: true, processed: 3 });
    expect(hits.filter((h) => h !== "/robots.txt" && h !== "/sitemap.xml").sort()).toEqual(["/", "/about", "/services"]);
    const v = await (await getPages(get(), ctx(id))).json();
    expect(v.run).toMatchObject({ mode: "crawl", state: "done", fetched: 3 });
    expect(v.pages.map((p: { state: string }) => p.state)).toEqual(["done", "done", "done"]);
    expect(v.run.offSite).toBe(1);
  });
  it("a second start needs reset; reset replaces results", async () => {
    const id = await create();
    await startPages(post({ mode: "homepage" }), ctx(id));
    expect((await startPages(post({ mode: "homepage" }), ctx(id))).status).toBe(409);
    expect((await startPages(post({ mode: "crawl", reset: true }), ctx(id))).status).toBe(201);
  });
  it("selected: off-site, forbidden and private addresses are rejected in the answer", async () => {
    const id = await create();
    const res = await startPages(post({ mode: "selected", urls: ["http://site.test/about", "https://other.example.test/", "http://site.test/logout", "http://169.254.169.254/latest"] }), ctx(id));
    expect(res.status).toBe(201);
    expect((await res.json()).rejected).toHaveLength(3);
    expect((await startPages(post({ mode: "selected" }), ctx(id))).status).toBe(400);
  });
  it("run answers 409 locked while another request holds the run", async () => {
    const id = await create();
    await startPages(post({ mode: "crawl" }), ctx(id));
    await AuditRun.updateOne({ auditId: id }, { $set: { state: "running", lockedUntil: new Date(Date.now() + 60_000) } });
    const r = await runPages(post(), ctx(id));
    expect(r.status).toBe(409);
    expect((await r.json()).error).toBe("locked");
  });
});
