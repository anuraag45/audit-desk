import { describe, expect, it } from "vitest";
import { toRichChecks, LEGACY_IDS } from "@/lib/audit-v2/adapter";
import { computeScore, scoresComparable, SCORE_VERSION, WEIGHTS } from "@/lib/audit-v2/score";
import { readExtended, richCheckSchema, sanitizeRichChecks, MAX_EXTENDED, MAX_EVIDENCE, type RichCheck } from "@/lib/audit-v2/types";
import { SEVERITY } from "@/lib/audit-v2/severity";
import { JS_CAVEAT } from "@/lib/checks/types";

const created = new Date("2026-12-01T10:00:00Z");
const legacy = (over: Partial<Record<string, string>> = {}) => ({
  createdAt: created,
  psi: { fetchedAt: "2026-12-01T10:05:00.000Z" },
  checks: LEGACY_IDS.map((id) => ({ id, status: over[id] ?? "pass", evidence: `ev ${id}`, recommendation: `rec ${id}`, service: id === "contact" ? "AI chatbot or voice agent" : id === "speed" ? "Web development" : "SEO" })),
});

describe("legacy adapter", () => {
  it("maps each of the five legacy ids to exactly one valid rich check, carrying their text", () => {
    const r = toRichChecks(legacy({ meta: "fail", speed: "unknown" }));
    expect(r.map((c) => c.id)).toEqual(["meta", "crawl", "schema", "speed", "contact"]);
    for (const c of r) expect(richCheckSchema.safeParse(c).success, c.id).toBe(true);
    expect(r[0]).toMatchObject({ status: "fail", severity: "medium", evidence: "ev meta", recommendation: "rec meta", category: "seo", source: "html" });
    expect(r[0].limitations).toContain(JS_CAVEAT);
    expect(r[3]).toMatchObject({ status: "unknown", category: "performance", source: "psi-mobile", measuredAt: "2026-12-01T10:05:00.000Z" });
    expect(r[3].severity).toBeUndefined();
    expect(r[4].measuredAt).toBe(created.toISOString());
  });
  it("does not change the legacy input", () => {
    const input = legacy();
    const before = JSON.stringify(input);
    toRichChecks(input);
    expect(JSON.stringify(input)).toBe(before);
  });
  it("an old audit with missing or odd fields still adapts (unknown status coerced, no psi date)", () => {
    const r = toRichChecks({ createdAt: "2026-01-01T00:00:00Z", checks: [{ id: "speed", status: "pending-ish" }, { id: "meta", status: "pass" }] });
    expect(r.map((c) => c.id)).toEqual(["meta", "speed"]);
    expect(r[1].status).toBe("unknown");
    expect(r[1].measuredAt).toBe("2026-01-01T00:00:00.000Z");
  });
  it("legacy fail severities all exist in the table", () => {
    for (const id of LEGACY_IDS) expect(SEVERITY[id]?.fail).toBeDefined();
  });
});

const mk = (category: RichCheck["category"], status: RichCheck["status"]): RichCheck => ({
  id: `${category}.${status}.${Math.random()}`, name: "n", category, status,
  ...(status === "fail" || status === "warning" ? { severity: "low" as const, severityReason: "r" } : {}),
  evidence: "e", explanation: "x", recommendation: "r", service: "SEO", source: "html", measuredAt: created.toISOString(), limitations: [],
});

describe("score", () => {
  it("is versioned and documents weights that match the code", () => {
    expect(SCORE_VERSION).toBe("1");
    expect(WEIGHTS).toEqual({ configuration: 20, seo: 20, performance: 25, accessibility: 15, mobile: 10, business: 10, technology: 0 });
  });
  it("formula: weights, warning counts half, unknown and not_applicable excluded", () => {
    // seo(20): pass, fail -> 20 of 40; performance(25): warning -> 12.5 of 25; unknown mobile excluded.
    const r = computeScore([mk("seo", "pass"), mk("seo", "fail"), mk("performance", "warning"), mk("mobile", "unknown"), mk("mobile", "not_applicable")]);
    expect(r.value).toBe(Math.round(((20 + 0 + 12.5) / (20 + 20 + 25)) * 100));
    expect(r).toMatchObject({ version: "1", measured: 3, unknown: 1, notApplicable: 1, coverage: 0.75 });
  });
  it("technology is excluded entirely and unknown is not counted as fail", () => {
    const a = computeScore([mk("seo", "pass"), mk("technology", "pass"), mk("technology", "unknown")]);
    expect(a).toMatchObject({ value: 100, coverage: 1, unknown: 0 });
    const b = computeScore([mk("seo", "pass"), mk("seo", "unknown"), mk("configuration", "pass")]);
    expect(b.value).toBe(100);
  });
  it("coverage under 50 percent gives no score, but still reports coverage", () => {
    const r = computeScore([mk("seo", "pass"), mk("seo", "unknown"), mk("seo", "unknown")]);
    expect(r.value).toBeNull();
    expect(r.coverage).toBeCloseTo(0.33, 2);
    expect(computeScore([]).value).toBeNull();
  });
  it("exactly 50 percent coverage still scores", () => {
    expect(computeScore([mk("seo", "pass"), mk("seo", "unknown")]).value).toBe(100);
  });
  it("scores of different versions are not comparable", () => {
    expect(scoresComparable({ version: "1" }, { version: "1" })).toBe(true);
    expect(scoresComparable({ version: "1" }, { version: "2" })).toBe(false);
    expect(scoresComparable({ version: "1" }, {})).toBe(false);
  });
});

describe("limits and legacy compatibility of stored extended", () => {
  it("caps at 80 results, 400 chars of evidence, 5 limitations of 200 chars, strips control characters", () => {
    const big = { ...mk("seo", "pass"), evidence: "a\u0000b".repeat(500), limitations: Array.from({ length: 9 }, () => "l".repeat(500)) };
    const out = sanitizeRichChecks(Array.from({ length: 120 }, () => big));
    expect(out).toHaveLength(MAX_EXTENDED);
    expect(out[0].evidence.length).toBeLessThanOrEqual(MAX_EVIDENCE);
    expect(out[0].evidence).not.toMatch(/\u0000/);
    expect(out[0].limitations).toHaveLength(5);
    expect(out[0].limitations[0].length).toBeLessThanOrEqual(200);
    expect(richCheckSchema.safeParse(out[0]).success).toBe(true);
  });
  it("contract: fail needs severity and reason; unknown must not carry one", () => {
    const f = { ...mk("seo", "fail") };
    expect(richCheckSchema.safeParse({ ...f, severity: undefined }).success).toBe(false);
    expect(richCheckSchema.safeParse({ ...f, severityReason: undefined }).success).toBe(false);
    expect(richCheckSchema.safeParse({ ...mk("seo", "unknown"), severity: "critical", severityReason: "x" }).success).toBe(false);
    expect(richCheckSchema.safeParse({ ...mk("seo", "pass"), status: "maybe" }).success).toBe(false);
  });
  it("readExtended: legacy documents (undefined, null, empty, junk) read as an empty list", () => {
    expect(readExtended(undefined)).toEqual([]);
    expect(readExtended(null)).toEqual([]);
    expect(readExtended([])).toEqual([]);
    expect(readExtended([{ nonsense: true }, mk("seo", "pass")])).toHaveLength(1);
  });
});
