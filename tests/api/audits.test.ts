import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { authedAs, fixture, goodSite, listen, siteHandler, state, type Routes } from "./harness";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));
// The real fetcher, with fake DNS (a public-looking IP) and the TCP connection redirected to our local
// test server AFTER validation. Same injection points the fetcher tests use; no bypass in production code.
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
// Real fetchPsi, pointed at a local fake PSI server.
vi.mock("@/lib/psi", async (orig) => {
  const real = await orig<typeof import("@/lib/psi")>();
  return { ...real, fetchPsi: (u: string, o = {}) => real.fetchPsi(u, { ...o, endpoint: state.psiEndpoint }) };
});

import { POST as createAudit, maxDuration as auditMaxDuration } from "@/app/api/audits/route";
import { GET as getAudit } from "@/app/api/audits/[id]/route";
import { POST as runSpeed } from "@/app/api/audits/[id]/speed/route";
import { signSession } from "@/lib/auth";
import { Audit } from "@/models/Audit";

let site: Awaited<ReturnType<typeof listen>>;
let psi: Awaited<ReturnType<typeof listen>>;
let psiBehaviour: "ok" | "429" = "ok";
const psiQueries: URLSearchParams[] = [];
let siteRoutes: Routes;

// A PSI-shaped success body in the documented/Lighthouse shape. Hand-built test data: the keyless
// real PSI call returns 429, so there was no real success body to save.
const psiOk = {
  lighthouseResult: {
    lighthouseVersion: "12.0.0",
    finalUrl: "http://site.test/",
    configSettings: { emulatedFormFactor: "mobile" },
    categories: { performance: { score: 0.5 } },
    audits: {
      "largest-contentful-paint": { numericValue: 5200 },
      "final-screenshot": { details: { type: "screenshot", data: "data:image/jpeg;base64,AAAA" } },
      "unsized-images": {
        details: { items: [{ node: { type: "node", lhId: "1-0-IMG", selector: "img.hero", snippet: "<img>", boundingRect: { top: 10, left: 0, right: 100, bottom: 60, width: 100, height: 50 } } }] },
      },
    },
    fullPageScreenshot: {
      screenshot: { data: "data:image/jpeg;base64,BBBB", width: 412, height: 2000 },
      nodes: { "1-0-IMG": { top: 10, left: 0, right: 100, bottom: 60, width: 100, height: 50 } },
    },
  },
};

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
  psi = await listen((req, res) => {
    psiQueries.push(new URL(req.url!, "http://x").searchParams);
    res.writeHead(psiBehaviour === "ok" ? 200 : 429, { "content-type": "application/json" });
    res.end(psiBehaviour === "ok" ? JSON.stringify(psiOk) : fixture("psi-error-429.json"));
  });
  state.psiEndpoint = `http://127.0.0.1:${psi.port}/runPagespeed`;
});
afterAll(async () => {
  await psi.close();
  await stopDb();
});
beforeEach(async () => {
  await clearAll();
  siteRoutes = goodSite();
  // The fixture declares an https sitemap on another host; here only plain http reaches the local server.
  siteRoutes["/robots.txt"].body = "User-agent: *\nDisallow: /admin/\n";
  site = await listen((q, s) => siteHandler(siteRoutes)(q, s));
  state.sitePort = site.port;
  psiBehaviour = "ok";
  psiQueries.length = 0;
  authedAs(await signSession("64b000000000000000000001", "admin@example.com"));
});
afterEach(async () => {
  await site.close();
  vi.unstubAllEnvs();
});

const post = (body: unknown) =>
  new Request("http://localhost/api/audits", { method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" }, body: JSON.stringify(body) });
const valid = { url: "http://site.test/", businessName: "Bright Smile" };
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

describe("POST /api/audits", () => {
  it("401 without a session", async () => {
    authedAs(undefined);
    expect((await createAudit(post(valid))).status).toBe(401);
    expect(await Audit.countDocuments()).toBe(0);
  });

  it("401 with a tampered session token", async () => {
    authedAs("not.a.jwt");
    expect((await createAudit(post(valid))).status).toBe(401);
  });

  it("400 on invalid input", async () => {
    for (const bad of [{}, { url: "ftp://site.test", businessName: "x" }, { url: "http://127.0.0.1/", businessName: "x" }, { url: "http://site.test:8080/", businessName: "x" }, { url: valid.url, businessName: "  " }, { ...valid, vertical: "hotel" }]) {
      expect((await createAudit(post(bad))).status, JSON.stringify(bad)).toBe(400);
    }
    expect(await Audit.countDocuments()).toBe(0);
  });

  it("fetches the site, saves the audit with speed pending", async () => {
    const res = await createAudit(post(valid));
    expect(res.status).toBe(201);
    const { id, slug } = await res.json();
    expect(slug).toMatch(/^[A-Za-z0-9_-]{22}$/);
    const a = await Audit.findById(id).lean();
    expect(a!.vertical).toBe("dental");
    expect(a!.speedState).toBe("pending");
    expect(a!.checks.map((c: { id: string }) => c.id)).toEqual(["meta", "crawl", "schema", "speed", "contact"]);
    const by = Object.fromEntries(a!.checks.map((c: { id: string; status: string }) => [c.id, c.status]));
    expect(by).toMatchObject({ meta: "pass", crawl: "pass", schema: "pass", speed: "unknown" });
    expect(a!.aiCrawlers.search.length).toBeGreaterThan(0);
  });

  it("follows a Sitemap line from robots.txt through the safe fetcher", async () => {
    siteRoutes["/robots.txt"].body = "User-agent: *\nDisallow:\nSitemap: http://site.test/my-map.xml\n";
    delete siteRoutes["/sitemap.xml"]; // only the declared path exists
    siteRoutes["/my-map.xml"] = { type: "application/xml", body: fixture("sitemap.xml") };
    const { id } = await (await createAudit(post(valid))).json();
    const crawl = (await Audit.findById(id).lean())!.checks.find((c: { id: string }) => c.id === "crawl");
    expect(crawl.status).toBe("pass");
  });

  it("a site that cannot be fetched still saves an audit with unknown checks", async () => {
    siteRoutes["/"] = { status: 503, body: "down" };
    const res = await createAudit(post(valid));
    expect(res.status).toBe(201);
    const { id } = await res.json();
    const a = await Audit.findById(id).lean();
    expect(a!.checks.find((c: { id: string }) => c.id === "meta").status).toBe("unknown");
  });

  it("an unreachable robots.txt gives unknown, not fail", async () => {
    siteRoutes["/robots.txt"] = { status: 503, type: "text/plain", body: "down" };
    const { id } = await (await createAudit(post(valid))).json();
    const crawl = (await Audit.findById(id).lean())!.checks.find((c: { id: string }) => c.id === "crawl");
    expect(crawl.status).toBe("unknown");
  });

  it("a missing robots.txt is reported as not found by our crawler", async () => {
    delete siteRoutes["/robots.txt"];
    const { id } = await (await createAudit(post(valid))).json();
    const crawl = (await Audit.findById(id).lean())!.checks.find((c: { id: string }) => c.id === "crawl");
    expect(crawl.status).toBe("fail");
    expect(crawl.evidence).toMatch(/not found by our crawler/);
  });

  it("runs inside a 60 s function budget (three sequential fetches)", () => {
    expect(auditMaxDuration).toBe(60);
  });

  it("crawl fails when noindex comes only from the X-Robots-Tag header (header really read)", async () => {
    siteRoutes["/"].headers = { "x-robots-tag": "noindex" };
    const { id } = await (await createAudit(post(valid))).json();
    const crawl = (await Audit.findById(id).lean())!.checks.find((c: { id: string }) => c.id === "crawl");
    expect(crawl.status).toBe("fail");
    expect(crawl.evidence).toContain("X-Robots-Tag header");
    expect(crawl.evidence).not.toContain("was not checked");
  });

  it("crawl passes with the header read and no noindex in it", async () => {
    siteRoutes["/"].headers = { "x-robots-tag": "nosnippet" };
    const { id } = await (await createAudit(post(valid))).json();
    const crawl = (await Audit.findById(id).lean())!.checks.find((c: { id: string }) => c.id === "crawl");
    expect(crawl.status).toBe("pass");
    expect(crawl.evidence).not.toContain("was not checked");
  });

  it("no sitemap at the default path and none declared is unknown, not fail", async () => {
    delete siteRoutes["/sitemap.xml"];
    const { id } = await (await createAudit(post(valid))).json();
    const crawl = (await Audit.findById(id).lean())!.checks.find((c: { id: string }) => c.id === "crawl");
    expect(crawl.status).toBe("unknown");
    expect(crawl.evidence).toContain("does not declare one");
  });

  it("a sitemap that robots.txt DECLARES but is missing is still a fail", async () => {
    siteRoutes["/robots.txt"].body = "User-agent: *\nDisallow:\nSitemap: http://site.test/gone.xml\n";
    const { id } = await (await createAudit(post(valid))).json();
    const crawl = (await Audit.findById(id).lean())!.checks.find((c: { id: string }) => c.id === "crawl");
    expect(crawl.status).toBe("fail");
    expect(crawl.evidence).toContain("sitemap was not found by our crawler");
  });

  it("robots.txt answered with a 200 HTML page is unknown, not a passing empty file", async () => {
    siteRoutes["/robots.txt"] = { type: "text/html", body: "<!DOCTYPE html><html><body>Page not found</body></html>" };
    const { id } = await (await createAudit(post(valid))).json();
    const crawl = (await Audit.findById(id).lean())!.checks.find((c: { id: string }) => c.id === "crawl");
    expect(crawl.status).toBe("unknown");
    expect(crawl.evidence).toContain("not a robots.txt file");
  });

  it("429 after 20 audits in an hour", async () => {
    for (let i = 0; i < 20; i++) expect((await createAudit(post({ ...valid, allowDuplicate: true }))).status).toBe(201);
    const res = await createAudit(post({ ...valid, allowDuplicate: true }));
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});

describe("GET /api/audits/[id]", () => {
  it("401 without a session", async () => {
    authedAs(undefined);
    expect((await getAudit(new Request("http://x/api/audits/1"), ctx("64b000000000000000000002"))).status).toBe(401);
  });
  it("400 for a malformed id, 404 for an unknown id", async () => {
    expect((await getAudit(new Request("http://x"), ctx("nope"))).status).toBe(400);
    expect((await getAudit(new Request("http://x"), ctx("64b000000000000000000002"))).status).toBe(404);
  });
  it("returns the audit; psi blob only with ?psi=1", async () => {
    const { id } = await (await createAudit(post(valid))).json();
    await runSpeed(new Request("http://x", { method: "POST", headers: { "sec-fetch-site": "same-origin" } }), ctx(id));
    const plain = await (await getAudit(new Request("http://x/api/audits/" + id), ctx(id))).json();
    expect(plain.businessName).toBe("Bright Smile");
    expect(plain.psi).toBeUndefined();
    const full = await (await getAudit(new Request("http://x/api/audits/" + id + "?psi=1"), ctx(id))).json();
    expect(full.psi.finalScreenshot).toBe("data:image/jpeg;base64,AAAA");
  });
});

describe("POST /api/audits/[id]/speed", () => {
  const run = (id: string) => runSpeed(new Request("http://x", { method: "POST", headers: { "sec-fetch-site": "same-origin" } }), ctx(id));

  it("401 without a session", async () => {
    authedAs(undefined);
    expect((await run("64b000000000000000000002")).status).toBe(401);
  });
  it("400 for a malformed id, 404 for an unknown id", async () => {
    expect((await run("zzz")).status).toBe(400);
    expect((await run("64b000000000000000000002")).status).toBe(404);
  });

  it("stores the speed check, screenshots and node rects when PSI returns them", async () => {
    vi.stubEnv("PAGESPEED_API_KEY", "test-key");
    const { id } = await (await createAudit(post(valid))).json();
    const res = await run(id);
    expect(res.status).toBe(200);
    expect(psiQueries[0].get("strategy")).toBe("mobile");
    expect(psiQueries[0].get("key")).toBe("test-key");
    expect(psiQueries[0].get("url")).toBe("http://site.test/");
    const a = await Audit.findById(id).lean();
    expect(a!.speedState).toBe("done");
    const speed = a!.checks.find((c: { id: string }) => c.id === "speed");
    expect(speed.status).toBe("fail"); // score 50, LCP 5.2 s
    expect(a!.checks).toHaveLength(5);
    expect(a!.psi.fullPageScreenshot.screenshot).toMatchObject({ width: 412, height: 2000 });
    expect(a!.psi.fullPageScreenshot.nodes["1-0-IMG"].width).toBe(100);
    expect(a!.psi.auditNodes["unsized-images"][0].selector).toBe("img.hero");
    expect(a!.psi.finalScreenshot).toMatch(/^data:image\/jpeg/);
  });

  it("sends no key when none is configured", async () => {
    const { id } = await (await createAudit(post(valid))).json();
    await run(id);
    expect(psiQueries[0].has("key")).toBe(false);
  });

  it("PSI 429 leaves the check unknown (never fail), marks speed failed and stores no psi data", async () => {
    psiBehaviour = "429";
    const { id } = await (await createAudit(post(valid))).json();
    const res = await run(id);
    expect(res.status).toBe(200);
    const a = await Audit.findById(id).lean();
    expect(a!.speedState).toBe("failed");
    const speed = a!.checks.find((c: { id: string }) => c.id === "speed");
    expect(speed.status).toBe("unknown");
    expect(speed.evidence).toMatch(/429/);
    expect(a!.psi).toBeNull();
  });

  it("409 when the speed test is already done", async () => {
    const { id } = await (await createAudit(post(valid))).json();
    await run(id);
    expect((await run(id)).status).toBe(409);
  });

  it("429 after 30 runs in an hour", async () => {
    const { id } = await (await createAudit(post(valid))).json();
    psiBehaviour = "429"; // failed runs may be retried, so they count toward the limit
    for (let i = 0; i < 30; i++) expect((await run(id)).status).toBe(200);
    expect((await run(id)).status).toBe(429);
  });
});
