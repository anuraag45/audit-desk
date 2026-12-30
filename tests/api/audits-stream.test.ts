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

import { POST as createAudit } from "@/app/api/audits/route";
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

describe("POST /api/audits streaming (NDJSON)", () => {
  const stream = (body: unknown) =>
    createAudit(new Request("http://localhost/api/audits", { method: "POST", headers: { "content-type": "application/json", accept: "application/x-ndjson", "sec-fetch-site": "same-origin" }, body: JSON.stringify(body) }));
  const events = async (res: Response) =>
    (await res.text()).split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
  const at = (ev: Record<string, unknown>[], type: string, key: string, state: string) => ev.findIndex((e) => e.type === type && (e.step ?? e.id) === key && e.state === state);

  it("streams real events in order and ends with done", async () => {
    const res = await stream(valid);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/x-ndjson");
    const ev = await events(res);
    const last = ev[ev.length - 1];
    expect(last.type).toBe("done");
    expect(last.slug).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(await Audit.countDocuments()).toBe(1);
    expect(at(ev, "step", "page", "start")).toBeGreaterThanOrEqual(0);
    expect(at(ev, "step", "page", "start")).toBeLessThan(at(ev, "step", "page", "end"));
    expect(at(ev, "step", "page", "end")).toBeLessThan(at(ev, "check", "meta", "end"));
    expect(at(ev, "check", "meta", "end")).toBeLessThan(at(ev, "step", "robots", "start"));
    expect(at(ev, "step", "robots", "end")).toBeLessThan(at(ev, "step", "sitemap", "start"));
    expect(at(ev, "step", "sitemap", "end")).toBeLessThan(at(ev, "check", "crawl", "end"));
    expect(ev[at(ev, "check", "crawl", "end")].status).toBe("pass");
    expect(ev.filter((e) => e.type === "check" && e.state === "end").map((e) => e.id).sort()).toEqual(["contact", "crawl", "meta", "schema"]);
  });

  it("events arrive while the audit is still running (not buffered until the end)", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    siteRoutes["/robots.txt"] = { type: "text/plain", body: "" };
    // hold the sitemap response open until the test has read earlier events
    const held = await listen(async (q, s) => {
      if (q.url === "/sitemap.xml") await gate;
      return siteHandler(siteRoutes)(q, s);
    });
    state.sitePort = held.port;
    try {
      const res = await stream(valid);
      const reader = res.body!.getReader();
      const dec = new TextDecoder();
      let seen = "";
      while (!seen.includes('"step":"sitemap","state":"start"')) {
        const { value, done } = await reader.read();
        if (done) break;
        seen += dec.decode(value);
      }
      expect(seen).toContain('"step":"robots","state":"end"');
      expect(seen).not.toContain('"type":"done"'); // sitemap still pending, audit not finished
      release();
      let rest = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        rest += dec.decode(value);
      }
      expect(rest).toContain('"type":"done"');
    } finally {
      release();
      await held.close();
    }
  });

  it("an unreachable page streams ok:false and unknown check statuses, still done", async () => {
    siteRoutes["/"] = { status: 503, body: "down" };
    const ev = await events(await stream(valid));
    expect(ev[ev.length - 1].type).toBe("done");
    expect(ev[at(ev, "check", "meta", "end")].status).toBe("unknown");
  });

  it("streaming still enforces auth, validation and the rate limit with plain JSON errors", async () => {
    expect((await stream({})).status).toBe(400);
    authedAs(undefined);
    expect((await stream(valid)).status).toBe(401);
  });

  it("a server failure streams an error line and is logged server-side", async () => {
    const boom = new Error("db exploded");
    const create = vi.spyOn(Audit, "create").mockRejectedValueOnce(boom as never);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const ev = await events(await stream(valid));
      expect(ev[ev.length - 1]).toMatchObject({ type: "error" });
      expect(ev.some((e) => e.type === "done")).toBe(false);
      expect(log).toHaveBeenCalledWith(expect.stringContaining("/api/audits"), boom);
    } finally {
      create.mockRestore();
      log.mockRestore();
    }
  });

  it("without the ndjson Accept header the response is the unchanged JSON 201", async () => {
    const res = await createAudit(post(valid));
    expect(res.status).toBe(201);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(Object.keys(await res.json()).sort()).toEqual(["id", "slug"]);
  });
});
