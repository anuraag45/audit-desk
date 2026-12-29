import { describe, expect, it } from "vitest";
import { analyseAiCrawlers } from "@/lib/ai-crawlers";
import { runChecks } from "@/lib/checks";
import type { AuditInput } from "@/lib/checks";
import { failed, fixture, ok, page, psiFixture } from "./helpers";

// Every combination of inputs we have, so wording rules hold for pass, fail and unknown alike.
const inputs: AuditInput[] = [
  { page: page("good-dental.html"), robots: ok(fixture("robots-ok.txt")), sitemap: ok(fixture("sitemap.xml")), psi: psiFixture("psi-good.json") },
  { page: page("bad-page.html"), robots: ok("", 404), sitemap: ok("", 404), psi: psiFixture("psi-bad.json") },
  { page: page("js-shell.html"), robots: failed(), sitemap: failed(), psi: psiFixture("psi-error-429.json") },
  { page: page("malformed-jsonld.html"), robots: ok(fixture("robots-block-all.txt")), sitemap: ok("", 503), psi: { ok: false, reason: "timeout" } },
];

describe("wording and shape", () => {
  const all = inputs.flatMap((i) => runChecks(i));
  const text = JSON.stringify([all, analyseAiCrawlers(inputs[0].robots)]);

  it("returns the five checks in order with the required fields", () => {
    for (const i of inputs) {
      const r = runChecks(i);
      expect(r.map((c) => c.id)).toEqual(["meta", "crawl", "schema", "speed", "contact"]);
      for (const c of r) {
        expect(["pass", "fail", "unknown"]).toContain(c.status);
        expect(c.evidence.length).toBeGreaterThan(0);
        expect(c.recommendation.length).toBeGreaterThan(0);
      }
    }
  });
  it("maps checks to services", () => {
    expect(Object.fromEntries(all.slice(0, 5).map((c) => [c.id, c.service]))).toEqual({
      meta: "SEO", crawl: "SEO", schema: "SEO", speed: "Web development", contact: "AI chatbot or voice agent",
    });
  });
  it("never promises rankings or AI recommendations, never accuses", () => {
    // "does not guarantee" is our own disclaimer, so only affirmative uses are rejected.
    expect(text.replace(/not guarantee/g, "")).not.toMatch(/guarantee|will rank|rank higher|top of google|#1|first page|you don't have|you do not have|will recommend|will be recommended/i);
  });
  it("uses the agreed phrase and the JavaScript caveat in findings", () => {
    expect(text).toContain("not found by our crawler");
    expect(text).toContain("does not run JavaScript");
  });
  it("is pure: same input gives identical output", () => {
    expect(runChecks(inputs[1])).toEqual(runChecks(inputs[1]));
  });
  it("no em dashes in user-facing text", () => {
    expect(text).not.toContain("\u2014");
  });
});
