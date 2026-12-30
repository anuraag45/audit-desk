import { describe, expect, it } from "vitest";
import { MAX_COMPETITORS, buildFindings, buildTable, type Subject } from "@/lib/audit-v2/competitors";
import type { RichCheck, RichStatus } from "@/lib/audit-v2/types";

// FIXTURE subjects built by hand.
const chk = (id: string, status: RichStatus, source: RichCheck["source"] = "html"): RichCheck => ({ id, name: `Name of ${id}`, category: "business", status, ...(status === "fail" || status === "warning" ? { severity: "medium", severityReason: "r" } : {}), evidence: `evidence for ${id}`, explanation: "x", recommendation: "r", service: "SEO", source, measuredAt: "2026-01-01T00:00:00.000Z", limitations: [] });
const sub = (id: string, name: string, checks: RichCheck[], o: Partial<Subject> = {}): Subject => ({ id, businessName: name, url: `https://${id}.example.test/`, checks, ...o });
const ALL = (f: (id: string) => RichStatus) => ["meta", "crawl", "seo.canonical", "seo.h1", "seo.social_tags", "business.contact_page", "business.phone", "business.email", "business.whatsapp", "contact", "business.hours", "business.location", "business.reviews", "schema", "mobile.viewport", "a11y.lang"].map((id) => chk(id, f(id)));

describe("limits", () => {
  it("the cap is three", () => expect(MAX_COMPETITORS).toBe(3));
});

describe("buildTable", () => {
  it("has the eight required areas and one column per subject, unknown shown as unknown", () => {
    const me = sub("me", "Me Dental", ALL(() => "pass"), { speedScore: 70, psiMobile: { strategy: "mobile", fetchedAt: "x", scores: { accessibility: 95 }, lab: {}, field: { present: false }, audits: {}, opportunities: [] } });
    const them = sub("them", "Them Dental", ALL(() => "unknown"));
    const t = buildTable([me, them]);
    expect(t.rows.map((r) => r.id)).toEqual(["speed_mobile", "speed_desktop", "accessibility", "seo", "contact", "booking", "public", "structured", "quality"]);
    expect(t.subjects).toHaveLength(2);
    const row = (id: string) => t.rows.find((r) => r.id === id)!;
    expect(row("speed_mobile").cells).toEqual([{ kind: "score", value: 70, note: "Lab, mobile" }, { kind: "score", value: null, note: "Not measured" }]);
    expect(row("accessibility").cells[0]).toMatchObject({ value: 95 });
    expect(row("accessibility").cells[1]).toMatchObject({ value: null });
    const cell = row("seo").cells[1];
    expect(cell.kind === "checks" && cell.items.every((i) => i.status === "unknown")).toBe(true);
  });
  it("a check that was never run is 'absent', not pass or fail", () => {
    const t = buildTable([sub("a", "A", []), sub("b", "B", [])]);
    const cell = t.rows.find((r) => r.id === "seo")!.cells[0];
    expect(cell.kind === "checks" && cell.items.every((i) => i.status === "absent")).toBe(true);
  });
});

describe("buildFindings", () => {
  const me = sub("me", "Me Dental", [chk("business.hours", "fail"), chk("business.phone", "pass"), chk("schema", "pass"), chk("business.email", "unknown"), chk("mobile.viewport", "pass", "html")]);
  const them = sub("them", "Them Dental", [chk("business.hours", "pass"), chk("business.phone", "fail"), chk("schema", "pass"), chk("business.email", "pass"), chk("mobile.viewport", "pass", "http")]);

  it("strengths and opportunities come only from measured, same-source differences, each with sources", () => {
    const f = buildFindings(me, them);
    expect(f.opportunities.map((x) => x.text)).toEqual([`Them Dental passes "Name of business.hours" and Me Dental does not (source: static HTML of the home page of both sites).`]);
    expect(f.strengths.map((x) => x.text)).toEqual([`Me Dental passes "Name of business.phone" and Them Dental does not (source: static HTML of the home page of both sites).`]);
    expect(f.opportunities[0].sources).toEqual([
      { auditId: "me", checkId: "business.hours", label: "Me Dental: Name of business.hours" },
      { auditId: "them", checkId: "business.hours", label: "Them Dental: Name of business.hours" },
    ]);
  });
  it("unknown on either side and different sources are not compared and not claimed", () => {
    const f = buildFindings(me, them);
    expect(JSON.stringify(f)).not.toContain("business.email"); // unknown for me
    expect(JSON.stringify(f)).not.toContain("mobile.viewport"); // different source
    expect(f.notCompared).toBeGreaterThan(0);
  });
  it("scores: compared only for the same Lighthouse major version and outside the 5 point band", () => {
    const psi = (perf: number, v = "13.0.0") => ({ strategy: "mobile" as const, fetchedAt: "x", lighthouseVersion: v, scores: { performance: perf }, lab: {}, field: { present: false }, audits: {}, opportunities: [] });
    const a = sub("a", "A", [], { psiMobile: psi(90) });
    expect(buildFindings(a, sub("b", "B", [], { psiMobile: psi(60) })).strengths[0].text).toMatch(/A has the higher mobile performance score \(90 against 60\)/);
    expect(buildFindings(a, sub("b", "B", [], { psiMobile: psi(99) })).opportunities[0].text).toMatch(/B has the higher/);
    const near = buildFindings(a, sub("b", "B", [], { psiMobile: psi(87) }));
    expect(near.strengths.length + near.opportunities.length).toBe(0);
    const other = buildFindings(a, sub("b", "B", [], { psiMobile: psi(20, "12.1.0") }));
    expect(other.strengths.length + other.opportunities.length).toBe(0);
    // The legacy speedScore has no stored version, so it cannot be shown to match and is not compared.
    const legacy = buildFindings(sub("a", "A", [], { speedScore: 90 }), sub("b", "B", [], { speedScore: 10 }));
    expect(legacy.strengths.length + legacy.opportunities.length).toBe(0);
  });
  it("never states revenue, ranking, customer, traffic, patient or market share claims", () => {
    const f = buildFindings(
      sub("me", "Me", ALL(() => "fail"), { psiMobile: { strategy: "mobile", fetchedAt: "x", lighthouseVersion: "13.0.0", scores: { performance: 10, accessibility: 10 }, lab: {}, field: { present: false }, audits: {}, opportunities: [] } }),
      sub("them", "Them", ALL(() => "pass"), { psiMobile: { strategy: "mobile", fetchedAt: "x", lighthouseVersion: "13.0.0", scores: { performance: 99, accessibility: 99 }, lab: {}, field: { present: false }, audits: {}, opportunities: [] } }),
    );
    expect(f.opportunities.length).toBeGreaterThan(10);
    expect(JSON.stringify(f)).not.toMatch(/revenue|rank|customer|patient|traffic|market share|lose|losing|win |sales|more business/i);
  });
});
