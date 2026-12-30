import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { listen, state } from "./harness";
import { login } from "../phase2-helpers";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));
vi.mock("@/lib/psi", async (orig) => {
  const real = await orig<typeof import("@/lib/psi")>();
  return { ...real, fetchPsi: (u: string, o = {}) => real.fetchPsi(u, { ...o, endpoint: state.psiEndpoint }) };
});

import { POST as speedRoute } from "@/app/api/audits/[id]/speed/route";
import { realDeps } from "@/lib/services/schedules";
import { ApiEvent } from "@/models/ApiEvent";
import { Audit } from "@/models/Audit";
import { Notification } from "@/models/Notification";

let psi: Awaited<ReturnType<typeof listen>>;
let psiStatus = 200;
beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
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
  await login();
  psiStatus = 200;
});

const ck = (id: string, status = "pass") => ({ id, status, evidence: "ok", recommendation: "", service: "SEO" });
const make = () => Audit.create({ url: "http://speed-parity.example.test/", businessName: "FIXTURE Speed", status: "complete", speedState: "pending", checks: [ck("meta"), ck("crawl", "fail"), ck("speed", "unknown")] });
const fields = (id: unknown) => Audit.findById(id).select("speedState passCount failCount unknownCount speedScore psi psiMetrics checks").lean<Record<string, unknown> & { checks: { id: string; status: string }[] }>();

describe("speed route and scheduled run share one implementation", () => {
  for (const ok of [true, false]) {
    it(`write the same fields, health event and notification when PageSpeed ${ok ? "answers" : "fails"}`, async () => {
      psiStatus = ok ? 200 : 429;
      const viaRoute = await make();
      const res = await speedRoute(new Request("http://localhost/x", { method: "POST", headers: { "sec-fetch-site": "same-origin" } }), { params: Promise.resolve({ id: String(viaRoute._id) }) });
      expect(res.status).toBe(200);
      const routeEvents = await ApiEvent.countDocuments({ provider: "pagespeed", ok });
      const routeNotes = await Notification.countDocuments({ type: "speed_failed" });

      await ApiEvent.deleteMany({});
      await Notification.deleteMany({});
      const viaSchedule = await make();
      await realDeps.speed(String(viaSchedule._id));
      expect(await ApiEvent.countDocuments({ provider: "pagespeed", ok })).toBe(routeEvents);
      expect(await Notification.countDocuments({ type: "speed_failed" })).toBe(routeNotes);
      expect(routeEvents).toBe(1);
      expect(routeNotes).toBe(ok ? 0 : 1);

      // fetchedAt is the clock of each call.
      const strip = (o: unknown) => JSON.parse(JSON.stringify(o), (k, v) => (k === "fetchedAt" || k === "_id" ? undefined : v));
      const a = (await fields(viaRoute._id))!;
      const b = (await fields(viaSchedule._id))!;
      expect(strip(b)).toEqual(strip(a));
      expect(a.speedState).toBe(ok ? "done" : "failed");
      if (ok) {
        expect(a.speedScore).toBe(42);
        expect(a.psiMetrics).toBeTruthy();
        expect(a.psi).toBeTruthy();
      }
      expect((a.passCount as number) + (a.failCount as number) + (a.unknownCount as number)).toBe(3);
    });
  }
});
