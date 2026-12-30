import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { build } from "@/lib/audit-v2/define";
import { extractPsiMetrics, MAX_OPPORTUNITIES, type PsiMetrics } from "@/lib/audit-v2/psi-metrics";
import { fieldOutcome, labOutcomes } from "@/lib/audit-v2/checks/performance";
import { contrastOutcome, lighthouseA11yOutcome } from "@/lib/audit-v2/checks/accessibility";
import { tapTargetsOutcome } from "@/lib/audit-v2/checks/mobile";
import { ctx } from "./helpers";

const woodland = JSON.parse(readFileSync(path.join(__dirname, "..", "fixtures", "woodland-psi-mobile.json"), "utf8"));
const run = (x: { def: Parameters<typeof build>[0]; outcome: Parameters<typeof build>[1] }) => build(x.def, x.outcome, ctx);

// HAND-BUILT PSI-shaped bodies (labelled): the saved real fixture has no field block and only 6 audits.
const lab = (o: Record<string, number>) => ({
  lighthouseResult: {
    lighthouseVersion: "13.0.0",
    categories: { performance: { score: 0.5 }, accessibility: { score: 0.72 } },
    audits: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { numericValue: v, score: 0.5 }])),
  },
});
const withField = (cat: [string, string, string], extra: object = {}) => ({
  ...lab({}),
  loadingExperience: {
    metrics: {
      LARGEST_CONTENTFUL_PAINT_MS: { percentile: 2100, category: cat[0] },
      CUMULATIVE_LAYOUT_SHIFT_SCORE: { percentile: 4, category: cat[1] },
      INTERACTION_TO_NEXT_PAINT: { percentile: 180, category: cat[2] },
    },
    ...extra,
  },
});

describe("extractPsiMetrics", () => {
  it("reads the saved real Woodland fixture: LCP lab only, no field data", () => {
    const m = extractPsiMetrics(woodland, "mobile", new Date("2026-12-30T00:00:00Z"))!;
    expect(m.lab.lcpMs).toBeCloseTo(2852, 0);
    expect(m.scores.performance).toBeGreaterThan(0);
    expect(m.field.present).toBe(false);
    expect(m.lab.cls).toBeUndefined();
  });
  it("keeps field apart from lab and divides the CLS percentile by 100", () => {
    const m = extractPsiMetrics({ ...withField(["FAST", "FAST", "FAST"]), ...lab({ "cumulative-layout-shift": 0.3 }) }, "mobile")!;
    expect(m.lab.cls).toBe(0.3);
    expect(m.field).toMatchObject({ present: true, scope: "url", lcp: { ms: 2100 }, cls: { value: 0.04 }, inp: { ms: 180 } });
  });
  it("origin_fallback marks scope origin", () => {
    expect(extractPsiMetrics(withField(["FAST", "FAST", "FAST"], { origin_fallback: true }), "mobile")!.field.scope).toBe("origin");
  });
  it("returns null for a Lighthouse runtime error and for junk", () => {
    expect(extractPsiMetrics({ lighthouseResult: { runtimeError: { code: "X" } } })).toBeNull();
    expect(extractPsiMetrics("nope")).toBeNull();
  });
  it("bounds opportunities and cleans titles", () => {
    const audits: Record<string, unknown> = {};
    for (let i = 0; i < 25; i++) audits[`a${i}`] = { title: `T${i}\u0000 ${"x".repeat(400)}`, details: { type: "opportunity", overallSavingsMs: i + 1 } };
    const m = extractPsiMetrics({ lighthouseResult: { audits } })!;
    expect(m.opportunities).toHaveLength(MAX_OPPORTUNITIES);
    expect(m.opportunities[0].savingsMs).toBe(25);
    expect(m.opportunities[0].title.length).toBeLessThanOrEqual(160);
    expect(m.opportunities[0].title).not.toMatch(/\u0000/);
  });
});

describe("performance checks", () => {
  it("no stored metrics: every performance check is unknown", () => {
    for (const x of [...labOutcomes(undefined), fieldOutcome(undefined)]) expect(run(x).status).toBe("unknown");
  });
  it("lab thresholds: pass, warning, fail, each citing a source", () => {
    const m = extractPsiMetrics(lab({ "cumulative-layout-shift": 0.05, "first-contentful-paint": 2500, "total-blocking-time": 900, "speed-index": 3000 }))!;
    const by = Object.fromEntries(labOutcomes(m).map(run).map((c) => [c.id, c]));
    expect(by["perf.cls"].status).toBe("pass");
    expect(by["perf.fcp"]).toMatchObject({ status: "warning", severity: "low" });
    expect(by["perf.tbt"]).toMatchObject({ status: "fail", severity: "medium" });
    expect(by["perf.speed_index"].status).toBe("pass");
    for (const c of Object.values(by)) {
      expect(c.thresholdSource).toMatch(/^https:\/\//);
      expect(c.limitations.join(" ")).toMatch(/Lab data/);
    }
  });
  it("a metric missing from the stored result is unknown, not pass", () => {
    const m = extractPsiMetrics(lab({ "cumulative-layout-shift": 0.05 }))!;
    const by = Object.fromEntries(labOutcomes(m).map(run).map((c) => [c.id, c.status]));
    expect(by["perf.fcp"]).toBe("unknown");
  });
  it("field absent is unknown with the real-user wording and is NOT replaced by lab data", () => {
    const m = extractPsiMetrics(lab({ "largest-contentful-paint": 1000 }))!;
    const c = run(fieldOutcome(m));
    expect(c.status).toBe("unknown");
    expect(c.evidence).toMatch(/Not enough real-user data/);
    expect(c.evidence).not.toMatch(/1\.0 s/);
  });
  it("field verdicts: all FAST pass, AVERAGE warning, SLOW fail, partial data unknown", () => {
    const f = (cat: [string, string, string]) => run(fieldOutcome(extractPsiMetrics(withField(cat))!));
    expect(f(["FAST", "FAST", "FAST"]).status).toBe("pass");
    expect(f(["FAST", "AVERAGE", "FAST"])).toMatchObject({ status: "warning", severity: "medium" });
    expect(f(["FAST", "FAST", "SLOW"])).toMatchObject({ status: "fail", severity: "high" });
    const partial = { ...withField(["FAST", "FAST", "FAST"]) };
    delete (partial.loadingExperience.metrics as Record<string, unknown>).INTERACTION_TO_NEXT_PAINT;
    expect(run(fieldOutcome(extractPsiMetrics(partial)!)).status).toBe("unknown");
    expect(f(["FAST", "FAST", "FAST"]).limitations.join(" ")).toMatch(/real Chrome users/);
  });
});

describe("Lighthouse-derived accessibility and mobile items", () => {
  it("unknown unless the stored result contains them", () => {
    const m = extractPsiMetrics(woodland)!;
    for (const x of [lighthouseA11yOutcome(m), contrastOutcome(m), tapTargetsOutcome(m), lighthouseA11yOutcome(undefined), contrastOutcome(undefined), tapTargetsOutcome(undefined)]) expect(run(x).status).toBe("unknown");
  });
  it("uses the stored Lighthouse score bands and audits when present", () => {
    const mk = (a: number): PsiMetrics => ({ ...extractPsiMetrics(lab({}))!, scores: { accessibility: a }, audits: { "color-contrast": 0, "target-size": 0 } });
    expect(run(lighthouseA11yOutcome(mk(95))).status).toBe("pass");
    expect(run(lighthouseA11yOutcome(mk(72)))).toMatchObject({ status: "warning", severity: "low" });
    expect(run(lighthouseA11yOutcome(mk(30)))).toMatchObject({ status: "fail", severity: "medium" });
    expect(run(contrastOutcome(mk(95))).status).toBe("fail");
    expect(run(tapTargetsOutcome(mk(95))).status).toBe("warning");
  });
});
