import { describe, expect, it } from "vitest";
import { checkSpeed } from "@/lib/checks/speed";
import type { PsiData } from "@/lib/checks/types";
import { psiFixture } from "./helpers";

const psi = (score: number | null, lcp: number | null, form = "mobile"): PsiData => ({
  ok: true,
  json: {
    lighthouseResult: {
      configSettings: { emulatedFormFactor: form },
      categories: { performance: { score } },
      audits: lcp === null ? {} : { "largest-contentful-paint": { numericValue: lcp } },
    },
  },
});

describe("checkSpeed", () => {
  it("pass: good score and LCP", () => {
    const r = checkSpeed(psiFixture("psi-good.json"));
    expect(r.status).toBe("pass");
    expect(r.service).toBe("Web development");
    expect(r.evidence).toContain("96/100");
  });
  it("fail: poor score and LCP", () => {
    const r = checkSpeed(psiFixture("psi-bad.json"));
    expect(r.status).toBe("fail");
    expect(r.evidence).toContain("poor");
  });
  it("boundaries: 0.9 and 2500 ms are still good; just past them is not", () => {
    expect(checkSpeed(psi(0.9, 2500)).status).toBe("pass");
    expect(checkSpeed(psi(0.89, 2500)).status).toBe("fail");
    expect(checkSpeed(psi(0.95, 2501)).status).toBe("fail");
    expect(checkSpeed(psi(0.7, 3000)).evidence).toContain("needs improvement");
  });
  it("unknown: real PSI 429 quota error body", () => {
    expect(checkSpeed(psiFixture("psi-error-429.json")).status).toBe("unknown");
  });
  it("unknown: PSI unavailable", () => {
    expect(checkSpeed({ ok: false, reason: "HTTP 429" }).status).toBe("unknown");
  });
  it("unknown: junk, missing pieces, null score, desktop result, runtime error", () => {
    expect(checkSpeed({ ok: true, json: "nope" }).status).toBe("unknown");
    expect(checkSpeed({ ok: true, json: {} }).status).toBe("unknown");
    expect(checkSpeed(psi(null, null)).status).toBe("unknown");
    expect(checkSpeed(psi(0.95, null)).status).toBe("unknown"); // good score but no LCP: not a full pass
    expect(checkSpeed(psi(0.2, 9000, "desktop")).status).toBe("unknown");
    expect(checkSpeed({ ok: true, json: { lighthouseResult: { runtimeError: { code: "X" } } } }).status).toBe("unknown");
  });
  it("a bad score is still a fail when LCP is missing (we did measure it)", () => {
    expect(checkSpeed(psi(0.3, null)).status).toBe("fail");
  });
});
