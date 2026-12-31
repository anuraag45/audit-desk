import { describe, expect, it } from "vitest";
import { NOISE, compare, historyPoints, sameBusiness, type CompareSide } from "@/lib/audit-v2/compare";
import type { PsiMetrics } from "@/lib/audit-v2/psi-metrics";
import type { RichCheck, RichStatus } from "@/lib/audit-v2/types";

// FIXTURE data built by hand. Nothing here is a real measurement.
const chk = (id: string, status: RichStatus, source: RichCheck["source"] = "html"): RichCheck => ({ id, name: id, category: "seo", status, ...(status === "fail" || status === "warning" ? { severity: "medium", severityReason: "r" } : {}), evidence: "e", explanation: "x", recommendation: "r", service: "SEO", source, measuredAt: "2026-01-01T00:00:00.000Z", limitations: [] });
const psi = (over: Partial<PsiMetrics> & { perf?: number; a11y?: number; lcp?: number; cls?: number } = {}): PsiMetrics => ({
  strategy: "mobile",
  fetchedAt: "2026-01-01T00:00:00.000Z",
  lighthouseVersion: "13.0.0",
  scores: { performance: over.perf, accessibility: over.a11y },
  lab: { lcpMs: over.lcp, cls: over.cls },
  field: over.field ?? { present: false },
  audits: {},
  opportunities: [],
});
const side = (id: string, day: number, o: Partial<CompareSide> = {}): CompareSide => ({ id, createdAt: new Date(Date.UTC(2026, 0, day)), finalUrl: "https://clinic.example.test/", checks: [], hasExtended: true, ...o });
const verdict = (c: ReturnType<typeof compare>, id: string) => c.metrics.find((m) => m.id === id)!;

describe("sameBusiness", () => {
  it("needs the same host (www ignored) and two different audits", () => {
    expect(sameBusiness({ id: "a", url: "https://www.x.test/" }, { id: "b", url: "https://x.test/about" })).toBe(true);
    expect(sameBusiness({ id: "a", url: "https://x.test/" }, { id: "a", url: "https://x.test/" })).toBe(false);
    expect(sameBusiness({ id: "a", url: "https://x.test/" }, { id: "b", url: "https://y.test/" })).toBe(false);
    expect(sameBusiness({ id: "a", url: "https://blog.x.test/" }, { id: "b", url: "https://x.test/" })).toBe(false);
  });
});

describe("check classes", () => {
  it("resolved, new, unchanged, previously unavailable, now unavailable", () => {
    const before = side("a", 1, { checks: [chk("r", "fail"), chk("n", "pass"), chk("u", "pass"), chk("p", "unknown"), chk("q", "pass"), chk("w", "warning")] });
    const after = side("b", 10, { checks: [chk("r", "pass"), chk("n", "fail"), chk("u", "pass"), chk("p", "fail"), chk("q", "unknown"), chk("w", "fail")] });
    const c = compare(before, after).checks;
    expect(c.resolved.map((x) => x.id)).toEqual(["r"]);
    expect(c.new.map((x) => x.id)).toEqual(["n"]);
    expect(c.unchanged.map((x) => x.id)).toEqual(["u", "w"]);
    expect(c.previouslyUnavailable.map((x) => x.id)).toEqual(["p"]);
    expect(c.nowUnavailable.map((x) => x.id)).toEqual(["q"]);
  });
  it("a check missing from the older audit is previously unavailable, never new", () => {
    const c = compare(side("a", 1, { hasExtended: false }), side("b", 5, { checks: [chk("seo.h1", "fail")] })).checks;
    expect(c.new).toHaveLength(0);
    expect(c.previouslyUnavailable.map((x) => x.id)).toEqual(["seo.h1"]);
  });
  it("unknown on both sides is only counted", () => {
    const c = compare(side("a", 1, { checks: [chk("x", "unknown")] }), side("b", 2, { checks: [chk("x", "unknown")] })).checks;
    expect(c.stillUnavailable).toBe(1);
    expect(c.unchanged).toHaveLength(0);
  });
  it("the same check measured by different sources is not compared", () => {
    const r = compare(side("a", 1, { checks: [chk("x", "fail", "psi-mobile")] }), side("b", 2, { checks: [chk("x", "pass", "psi-desktop")] }));
    expect(r.checks.methodsDiffer.map((x) => x.id)).toEqual(["x"]);
    expect(r.checks.resolved).toHaveLength(0);
    expect(r.improvedCount).toBe(0);
  });
  it("orders the audits by date whichever way they are passed", () => {
    const r = compare(side("late", 20), side("early", 2));
    expect(r.before.id).toBe("early");
    expect(r.after.id).toBe("late");
  });
});

describe("metrics", () => {
  const v = "13.0.0";
  it("changes inside the noise band are normal variation and not counted", () => {
    const r = compare(side("a", 1, { psiMobile: psi({ perf: 70, a11y: 90, lcp: 3000, cls: 0.1 }) }), side("b", 2, { psiMobile: psi({ perf: 70 + NOISE.scorePoints, a11y: 90 - 5, lcp: 3000 - 300, cls: 0.1 + 0.02 }) }));
    for (const id of ["mobile_performance", "accessibility", "lcp_lab", "cls_lab"]) expect(verdict(r, id).verdict, id).toBe("within_variation");
    expect(r.improvedCount).toBe(0);
    expect(r.worseCount).toBe(0);
    void v;
  });
  it("outside the band: improved and worse, with direction per metric", () => {
    const r = compare(side("a", 1, { psiMobile: psi({ perf: 50, a11y: 95, lcp: 4000, cls: 0.05 }) }), side("b", 2, { psiMobile: psi({ perf: 80, a11y: 80, lcp: 2500, cls: 0.2 }) }));
    expect(verdict(r, "mobile_performance")).toMatchObject({ verdict: "improved", delta: 30 });
    expect(verdict(r, "accessibility").verdict).toBe("worse");
    expect(verdict(r, "lcp_lab").verdict).toBe("improved");
    expect(verdict(r, "cls_lab").verdict).toBe("worse");
    expect(r.improvedCount).toBe(2);
    expect(r.worseCount).toBe(2);
  });
  it("different Lighthouse major versions are not compared and are flagged", () => {
    const r = compare(side("a", 1, { psiMobile: { ...psi({ perf: 40, lcp: 5000 }), lighthouseVersion: "12.1.0" } }), side("b", 2, { psiMobile: psi({ perf: 90, lcp: 1500 }) }));
    expect(verdict(r, "mobile_performance").verdict).toBe("not_comparable");
    expect(verdict(r, "lcp_lab").verdict).toBe("not_comparable");
    expect(r.improvedCount).toBe(0);
    expect(r.conditionsDiffer.join(" ")).toMatch(/different Lighthouse versions \(12 and 13\)/);
  });
  it("an unrecorded Lighthouse version cannot be shown to match", () => {
    const r = compare(side("a", 1, { psiMobile: { ...psi({ perf: 40 }), lighthouseVersion: undefined } }), side("b", 2, { psiMobile: psi({ perf: 90 }) }));
    expect(verdict(r, "mobile_performance").verdict).toBe("not_comparable");
  });
  it("a run on one side only (no PageSpeed key, or desktop run missing) is not compared and is flagged", () => {
    const r = compare(side("a", 1, { psiMobile: null, psiDesktop: null }), side("b", 2, { psiMobile: psi({ perf: 90 }), psiDesktop: psi({ perf: 99 }) }));
    expect(verdict(r, "mobile_performance")).toMatchObject({ verdict: "not_comparable", before: null, after: 90, delta: null });
    expect(verdict(r, "desktop_performance").verdict).toBe("not_comparable");
    expect(r.conditionsDiffer.join(" ")).toMatch(/mobile PageSpeed run exists for the later audit only/);
    expect(r.conditionsDiffer.join(" ")).toMatch(/desktop PageSpeed run exists for the later audit only/);
  });
  it("mobile and desktop are never compared with each other", () => {
    const r = compare(side("a", 1, { psiMobile: psi({ perf: 40 }) }), side("b", 2, { psiDesktop: psi({ perf: 95 }) }));
    expect(verdict(r, "mobile_performance").verdict).toBe("not_comparable");
    expect(verdict(r, "desktop_performance").verdict).toBe("not_comparable");
  });
  it("the legacy speedScore stands in for the mobile score of the same method", () => {
    const r = compare(side("a", 1, { speedScore: 40, psiMobile: { ...psi({}), lighthouseVersion: "13.0.0", scores: {} } }), side("b", 2, { speedScore: 80, psiMobile: psi({}) }));
    expect(verdict(r, "mobile_performance")).toMatchObject({ before: 40, after: 80, verdict: "improved" });
  });
  it("field data only against field data of the same scope; lab never stands in for field", () => {
    const field = (scope: "url" | "origin", ms: number): PsiMetrics["field"] => ({ present: true, scope, lcp: { ms }, cls: { value: 0.05 } });
    const mismatch = compare(side("a", 1, { psiMobile: psi({ field: field("url", 3000) }) }), side("b", 2, { psiMobile: psi({ field: field("origin", 2000) }) }));
    expect(verdict(mismatch, "lcp_field").verdict).toBe("not_comparable");
    const same = compare(side("a", 1, { psiMobile: psi({ field: field("origin", 3000) }) }), side("b", 2, { psiMobile: psi({ field: field("origin", 2000) }) }));
    expect(verdict(same, "lcp_field")).toMatchObject({ kind: "field", verdict: "improved" });
    const onlyLab = compare(side("a", 1, { psiMobile: psi({ lcp: 3000 }) }), side("b", 2, { psiMobile: psi({ lcp: 1000, field: field("origin", 900) }) }));
    expect(verdict(onlyLab, "lcp_field")).toMatchObject({ verdict: "not_comparable", before: null });
    expect(onlyLab.conditionsDiffer.join(" ")).toMatch(/Real-user \(field\) data exists for one audit only/);
  });
  it("a different final host disables every count and is flagged", () => {
    const r = compare(side("a", 1, { checks: [chk("x", "fail")] }), side("b", 2, { finalUrl: "https://new-brand.example.test/", checks: [chk("x", "pass")] }));
    expect(r.checks.resolved).toHaveLength(1);
    expect(r.countsComparable).toBe(false);
    expect(r.improvedCount).toBe(0);
    expect(r.conditionsDiffer[0]).toMatch(/changed host/);
  });
  it("different score versions and extended-on-one-side are flagged", () => {
    const r = compare(side("a", 1, { scoreVersion: "1", hasExtended: false }), side("b", 2, { scoreVersion: "2" }));
    expect(r.conditionsDiffer.join(" ")).toMatch(/extended checks were run for the later audit only/);
    expect(r.conditionsDiffer.join(" ")).toMatch(/different versions \(1 and 2\)/);
  });
  it("never produces business claims", () => {
    const r = compare(side("a", 1, { psiMobile: psi({ perf: 20 }) }), side("b", 2, { psiMobile: psi({ perf: 95 }) }));
    expect(JSON.stringify(r)).not.toMatch(/revenue|traffic|enquir|ranking|customers|conversion|gain/i);
  });
});

describe("historyPoints", () => {
  it("sorted by date with gaps as null, never zero", () => {
    const pts = historyPoints([side("b", 9, { speedScore: 80, auditScore: 70, scoreVersion: "1" }), side("a", 1, { psiMobile: psi({ perf: 60, a11y: 90 }), psiDesktop: psi({ perf: 95 }) })]);
    expect(pts.map((p) => p.id)).toEqual(["a", "b"]);
    expect(pts[0]).toMatchObject({ mobile: 60, desktop: 95, accessibility: 90, auditScore: null });
    expect(pts[1]).toMatchObject({ mobile: 80, desktop: null, accessibility: null, auditScore: 70 });
  });
});

describe("withPsiDefaults", () => {
  it("restores the empty parts that a database save drops, and never invents values", async () => {
    const { withPsiDefaults } = await import("@/lib/audit-v2/psi-metrics");
    const m = withPsiDefaults({ strategy: "mobile", fetchedAt: "x", scores: { performance: 50 } })!;
    expect(m.audits).toEqual({});
    expect(m.opportunities).toEqual([]);
    expect(m.lab).toEqual({});
    expect(m.field).toEqual({ present: false });
    expect(m.scores.performance).toBe(50);
    expect(withPsiDefaults(undefined)).toBeNull();
  });
});
