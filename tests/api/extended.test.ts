import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { authedAs, goodSite, listen, siteHandler, state, type Routes } from "./harness";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));
// Real fetcher, fake DNS, TCP redirected to the local test server after validation (same as audits.test.ts).
vi.mock("@/lib/fetcher", async (orig) => {
  const real = await orig<typeof import("@/lib/fetcher")>();
  const { fetchSafeWith } = await import("@/lib/fetcher/fetch");
  return {
    ...real,
    fetchSafe: (url: string) => fetchSafeWith(url, { resolve: async () => [{ address: "93.184.216.34", family: 4 }], connect: () => ({ address: "127.0.0.1", port: state.sitePort }) }),
  };
});
vi.mock("@/lib/psi", async (orig) => {
  const real = await orig<typeof import("@/lib/psi")>();
  return { ...real, fetchPsi: (u: string, o = {}) => real.fetchPsi(u, { ...o, endpoint: state.psiEndpoint }) };
});

import { POST as createAudit } from "@/app/api/audits/route";
import { POST as runSpeed } from "@/app/api/audits/[id]/speed/route";
import { POST as runExtended } from "@/app/api/audits/[id]/extended/route";
import { signSession } from "@/lib/auth";
import { Audit } from "@/models/Audit";

let site: Awaited<ReturnType<typeof listen>>;
let psi: Awaited<ReturnType<typeof listen>>;
let routes: Routes;
// Hand-built PSI-shaped body (labelled): lab values plus a field block.
const psiBody = {
  lighthouseResult: {
    lighthouseVersion: "13.0.0",
    configSettings: { emulatedFormFactor: "mobile" },
    categories: { performance: { score: 0.8 } },
    audits: { "largest-contentful-paint": { numericValue: 2000 }, "cumulative-layout-shift": { numericValue: 0.02 }, "first-contentful-paint": { numericValue: 1200 }, "total-blocking-time": { numericValue: 100 }, "speed-index": { numericValue: 2000 } },
  },
  loadingExperience: { metrics: { LARGEST_CONTENTFUL_PAINT_MS: { percentile: 2000, category: "FAST" }, CUMULATIVE_LAYOUT_SHIFT_SCORE: { percentile: 3, category: "FAST" }, INTERACTION_TO_NEXT_PAINT: { percentile: 150, category: "FAST" } } },
};

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
  psi = await listen((_q, s) => {
    s.writeHead(200, { "content-type": "application/json" });
    s.end(JSON.stringify(psiBody));
  });
  state.psiEndpoint = `http://127.0.0.1:${psi.port}/runPagespeed`;
});
afterAll(async () => {
  await psi.close();
  await stopDb();
});
beforeEach(async () => {
  await clearAll();
  routes = goodSite();
  routes["/robots.txt"].body = "User-agent: *\nDisallow: /admin/\n";
  site = await listen((q, s) => siteHandler(routes)(q, s));
  state.sitePort = site.port;
  authedAs(await signSession("64b000000000000000000001", "admin@example.com"));
});
afterEach(async () => {
  await site.close();
});

const req = (url: string, body?: unknown) => new Request(url, { method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" }, body: body ? JSON.stringify(body) : undefined });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const create = async () => (await (await createAudit(req("http://localhost/api/audits", { url: "http://site.test/", businessName: "Bright Smile" }))).json()).id as string;

describe("POST /api/audits/[id]/extended", () => {
  it("401 without a session, 400 on a bad id, 404 on a missing audit", async () => {
    authedAs(undefined);
    expect((await runExtended(req("http://localhost/x"), ctx("64b000000000000000000002"))).status).toBe(401);
    authedAs(await signSession("64b000000000000000000001", "admin@example.com"));
    expect((await runExtended(req("http://localhost/x"), ctx("nope"))).status).toBe(400);
    expect((await runExtended(req("http://localhost/x"), ctx("64b000000000000000000002"))).status).toBe(404);
  });

  it("403 for a cross-site request", async () => {
    const id = await create();
    const r = new Request("http://localhost/x", { method: "POST", headers: { "sec-fetch-site": "cross-site", origin: "https://evil.example" } });
    expect((await runExtended(r, ctx(id))).status).toBe(403);
  });

  it("409 while the audit is not complete", async () => {
    const id = await create();
    await Audit.updateOne({ _id: id }, { status: "pending" });
    expect((await runExtended(req("http://localhost/x"), ctx(id))).status).toBe(409);
  });

  it("stores extended results beside legacy checks, which stay byte-for-byte unchanged", async () => {
    const id = await create();
    const before = JSON.stringify((await Audit.findById(id).lean())!.checks);
    const res = await runExtended(req("http://localhost/x"), ctx(id));
    expect(res.status).toBe(200);
    const a = (await Audit.findById(id).lean())!;
    expect(JSON.stringify(a.checks)).toBe(before);
    expect(a.checks).toHaveLength(5);
    expect(a.extended.length).toBeGreaterThan(20);
    expect(a.extended.length).toBeLessThanOrEqual(80);
    expect(a.scoreVersion).toBe("1");
    expect(typeof a.coverage).toBe("number");
    expect(a.extendedAt).toBeInstanceOf(Date);
    // The page is plain http here, so the HTTPS check is a verified fail and TLS is unknown.
    const by = Object.fromEntries(a.extended.map((c: { id: string; status: string }) => [c.id, c.status]));
    expect(by["config.https"]).toBe("fail");
    expect(by["config.tls"]).toBe("unknown");
    expect(by["config.tls_expiry"]).toBe("unknown");
  });

  it("the speed route stores PSI metrics, and the extended run then reads lab and field from them", async () => {
    const id = await create();
    expect((await runSpeed(req("http://localhost/x"), ctx(id))).status).toBe(200);
    const stored = (await Audit.findById(id).lean())!;
    expect(stored.psiMetrics.lab.lcpMs).toBe(2000);
    expect(stored.psiMetrics.field.present).toBe(true);
    expect(stored.speedScore).toBe(80);
    await runExtended(req("http://localhost/x"), ctx(id));
    const a = (await Audit.findById(id).lean())!;
    const by = Object.fromEntries(a.extended.map((c: { id: string; status: string }) => [c.id, c.status]));
    expect(by["perf.cls"]).toBe("pass");
    expect(by["perf.field"]).toBe("pass");
  });

  it("a site that stopped answering still saves, with unknown results and the reason", async () => {
    const id = await create();
    routes["/"] = { status: 503, body: "down" };
    await runExtended(req("http://localhost/x"), ctx(id));
    const a = (await Audit.findById(id).lean())!;
    const h1 = a.extended.find((c: { id: string }) => c.id === "seo.h1");
    expect(h1.status).toBe("unknown");
    expect(h1.evidence).toMatch(/503/);
  });

  it("is rate limited (30 per hour per user)", async () => {
    const id = await create();
    let last = 200;
    for (let i = 0; i < 31; i++) last = (await runExtended(req("http://localhost/x"), ctx(id))).status;
    expect(last).toBe(429);
  }, 60000);
});

describe("legacy audits stay valid", () => {
  it("an audit saved without any phase 3 field validates and reads as having no extended results", async () => {
    const a = await Audit.create({ url: "https://old.example/", businessName: "Old", checks: [{ id: "meta", status: "pass" }] });
    const raw = (await Audit.findById(a._id).lean())!;
    expect(raw.extended).toEqual([]);
    expect(raw.psiMetrics).toBeUndefined();
    expect(raw.scoreVersion).toBeUndefined();
  });
  it("81 extended results are rejected by the model", async () => {
    await expect(Audit.create({ url: "https://old.example/", businessName: "Old", extended: Array.from({ length: 81 }, () => ({})) })).rejects.toThrow(/limited to 80/);
  });
});
