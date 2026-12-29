import { describe, expect, it } from "vitest";
import { runAuditWithEvents, SPEED_PENDING_CHECK, type FetchFn } from "@/lib/audit-runner";
import { runChecks } from "@/lib/checks";
import type { Fetched } from "@/lib/checks";
import fs from "node:fs";
import path from "node:path";

const fx = (n: string) => fs.readFileSync(path.join(import.meta.dirname, "checks/fixtures", n), "utf8");
const result = (body: string) => ({ status: 200, body, xRobotsTag: [] as string[], finalUrl: "https://clinic.test/" }) as Awaited<ReturnType<FetchFn>>;

// runAuditWithEvents rebuilds the composition of runChecks by hand. These tests pin the two together,
// so a check added to runChecks without being added to the runner fails here.
describe("runAuditWithEvents vs runChecks", () => {
  const cases: Record<string, FetchFn> = {
    "bad page, robots blocks all": async (u) => {
      if (u.endsWith("/robots.txt")) return result(fx("robots-block-all.txt"));
      if (u.endsWith("/sitemap.xml")) return { ...result(""), status: 404 };
      return result(fx("bad-page.html"));
    },
    "nothing reachable": async () => {
      throw new Error("down");
    },
  };

  for (const [name, fetchFn] of Object.entries(cases)) {
    it(`same checks, same order, same results: ${name}`, async () => {
      const run = await runAuditWithEvents("https://clinic.test/", () => {}, fetchFn);

      // Rebuild the same inputs the runner saw and give runChecks no speed data.
      const get = async (u: string): Promise<Fetched> => {
        try {
          const r = await fetchFn(u);
          return { ok: true, status: r.status, body: r.body, xRobotsTag: r.xRobotsTag };
        } catch {
          return { ok: false, reason: "unexpected error while fetching" };
        }
      };
      const page = await get("https://clinic.test/");
      const robots = await get("https://clinic.test/robots.txt");
      const sitemap = await get("https://clinic.test/sitemap.xml");
      const expected = runChecks({ page, robots, sitemap, sitemapDeclared: false, psi: { ok: false, reason: "pending" } as never });

      expect(run.checks.map((c) => c.id)).toEqual(expected.map((c) => c.id));
      for (const [i, c] of run.checks.entries()) {
        if (c.id === "speed") expect(c).toEqual(SPEED_PENDING_CHECK);
        else expect(c).toEqual(expected[i]);
      }
    });
  }
});
