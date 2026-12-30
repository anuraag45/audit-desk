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
vi.mock("@/lib/psi", async (orig) => {
  const real = await orig<typeof import("@/lib/psi")>();
  return { ...real, fetchPsi: (u: string, o = {}) => real.fetchPsi(u, { ...o, endpoint: state.psiEndpoint }) };
});

import { POST as createAudit } from "@/app/api/audits/route";
import { POST as runLighthouse } from "@/app/api/audits/[id]/lighthouse/route";
import { POST as runExtended } from "@/app/api/audits/[id]/extended/route";
import { signSession } from "@/lib/auth";
import { Audit } from "@/models/Audit";

let site: Awaited<ReturnType<typeof listen>>;
let psi: Awaited<ReturnType<typeof listen>>;
const seen: URL[] = [];
let psiStatus = 200;
// Hand-built PSI-shaped body (FIXTURE). Not a real Lighthouse result.
const body = (strategy: string) => ({
  lighthouseResult: {
    lighthouseVersion: "13.0.0",
    configSettings: { emulatedFormFactor: strategy },
    categories: { performance: { score: strategy === "desktop" ? 0.97 : 0.8 }, accessibility: { score: 0.91 }, "best-practices": { score: 0.96 } },
    audits: { "largest-contentful-paint": { numericValue: strategy === "desktop" ? 900 : 2000 }, "cumulative-layout-shift": { numericValue: 0.01 }, "color-contrast": { score: 1 }, "target-size": { score: 1 } },
  },
});

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
  psi = await listen((q, s) => {
    const u = new URL(q.url ?? "/", "http://x");
    seen.push(u);
    s.writeHead(psiStatus, { "content-type": "application/json" });
    s.end(JSON.stringify(psiStatus === 200 ? body(u.searchParams.get("strategy") ?? "mobile") : { error: { status: "RESOURCE_EXHAUSTED" } }));
  });
  state.psiEndpoint = `http://127.0.0.1:${psi.port}/runPagespeed`;
});
afterAll(async () => {
  await psi.close();
  await stopDb();
});
beforeEach(async () => {
  await clearAll();
  seen.length = 0;
  psiStatus = 200;
  site = await listen((q, s) => siteHandler(goodSite())(q, s));
  state.sitePort = site.port;
  authedAs(await signSession("64b000000000000000000001", "admin@example.com"));
});
afterEach(async () => {
  await site.close();
});

const req = (b?: unknown) => new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" }, body: b ? JSON.stringify(b) : undefined });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const create = async () => (await (await createAudit(new Request("http://localhost/api/audits", { method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" }, body: JSON.stringify({ url: "http://site.test/", businessName: "Bright Smile" }) }))).json()).id as string;

describe("POST /api/audits/[id]/lighthouse", () => {
  it("401, 403, 400 and 404", async () => {
    authedAs(undefined);
    expect((await runLighthouse(req({ strategy: "desktop" }), ctx("64b000000000000000000002"))).status).toBe(401);
    authedAs(await signSession("64b000000000000000000001", "admin@example.com"));
    const cross = new Request("http://localhost/x", { method: "POST", headers: { origin: "https://evil.example" } });
    expect((await runLighthouse(cross, ctx("64b000000000000000000002"))).status).toBe(403);
    expect((await runLighthouse(req({ strategy: "tablet" }), ctx("64b000000000000000000002"))).status).toBe(400);
    expect((await runLighthouse(req({ strategy: "desktop" }), ctx("nope"))).status).toBe(400);
    expect((await runLighthouse(req({ strategy: "desktop" }), ctx("64b000000000000000000002"))).status).toBe(404);
  });

  it("desktop run asks PSI for desktop with three categories and stores psiMetricsDesktop only", async () => {
    const id = await create();
    const before = await Audit.findById(id).lean();
    const res = await runLighthouse(req({ strategy: "desktop" }), ctx(id));
    expect(res.status).toBe(200);
    expect(seen[0].searchParams.get("strategy")).toBe("desktop");
    expect(seen[0].searchParams.getAll("category")).toEqual(["performance", "accessibility", "best-practices"]);
    const a = (await Audit.findById(id).lean())!;
    expect(a.psiMetricsDesktop).toMatchObject({ strategy: "desktop", scores: { performance: 97, accessibility: 91, bestPractices: 96 }, lab: { lcpMs: 900 } });
    expect(a.psiMetrics).toBeUndefined();
    // Legacy speed state, speed check and score are untouched.
    expect(a.speedState).toBe(before!.speedState);
    expect(JSON.stringify(a.checks)).toBe(JSON.stringify(before!.checks));
    expect(a.speedScore).toBe(before!.speedScore);
  });

  it("a mobile run makes the Lighthouse accessibility and contrast checks measurable", async () => {
    const id = await create();
    await runExtended(req(), ctx(id));
    const unknown = (await Audit.findById(id).lean())!.extended as { id: string; status: string }[];
    expect(unknown.find((c) => c.id === "a11y.lighthouse")?.status).toBe("unknown");
    expect((await runLighthouse(req({ strategy: "mobile" }), ctx(id))).status).toBe(200);
    await runExtended(req(), ctx(id));
    const a = (await Audit.findById(id).lean())!;
    const by = Object.fromEntries((a.extended as { id: string; status: string }[]).map((c) => [c.id, c.status]));
    expect(by["a11y.lighthouse"]).not.toBe("unknown");
    expect(by["a11y.contrast"]).toBe("pass");
  });

  it("PSI failure stores nothing and answers 502 with the reason, never a number from elsewhere", async () => {
    const id = await create();
    psiStatus = 429;
    const res = await runLighthouse(req({ strategy: "desktop" }), ctx(id));
    expect(res.status).toBe(502);
    expect((await res.json()).error).toMatch(/429/);
    expect((await Audit.findById(id).lean())!.psiMetricsDesktop).toBeUndefined();
  });
});
