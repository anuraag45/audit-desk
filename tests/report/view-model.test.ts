import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { ExecutiveSummary, InternalPanel, ReportExtras } from "@/components/report/sections";
import { buildReportModel, prioritise, VARIANTS, type InternalInput, type ReportInput } from "@/lib/report/view-model";
import type { RichCheck } from "@/lib/audit-v2/types";

// FIXTURE data. The sentinels are planted in every private place and must never reach a non-internal variant.
const SECRET_NOTE = "SENTINEL-PRIVATE-NOTE-9f3";
const SECRET_VALUE = "SENTINEL-VALUE-777123";
const internal: InternalInput = { privateNotes: SECRET_NOTE, estimates: [{ label: `Prospect ${SECRET_VALUE}`, kind: "estimate", amount: 777123, currency: "EUR" }] };

const ext = (id: string, status: RichCheck["status"], severity?: RichCheck["severity"]): RichCheck => ({
  id, name: `Check ${id}`, category: id.startsWith("seo") ? "seo" : "accessibility", status,
  ...(severity ? { severity, severityReason: `Because ${id}` } : {}),
  evidence: `Evidence ${id}`, explanation: "x", recommendation: `Fix ${id}`, service: id.startsWith("seo") ? "SEO" : "Web development", source: "html", measuredAt: "2026-06-01T09:00:00.000Z", limitations: [],
});

const input = (over: Partial<ReportInput> = {}): ReportInput => ({
  audit: {
    businessName: "FIXTURE Dental", url: "https://fixture.example.test/", vertical: "dental", createdAt: "2026-06-01T09:00:00.000Z",
    checks: [{ id: "meta", status: "fail", evidence: "Title missing", recommendation: "Add a title", service: "SEO" }, { id: "contact", status: "unknown", evidence: "Could not tell" }, { id: "schema", status: "pass", evidence: "ok" }],
    extended: [ext("seo.h1", "fail", "high"), ext("a11y.lang", "warning", "low"), ext("seo.canonical", "fail", "medium"), ext("a11y.img_alt", "unknown")],
    auditScore: 61, coverage: 0.8, scoreVersion: "1",
    // A private note placed where it should never be read from, to prove the builder ignores unknown fields.
    ...({ privateNotes: SECRET_NOTE } as object),
  },
  agency: { agency: { name: "FIXTURE Agency", contactPerson: "Pat", email: "a@fixture.test", phone: "+1 555 0100", whatsapp: "", website: "https://agency.example.test" }, branding: { displayName: "", contactLines: [], introduction: "Hello", ctaLabel: "Book a call", ctaUrl: "https://agency.example.test/call" } },
  pages: [{ url: "https://fixture.example.test/about", state: "done", title: "About", checks: [ext("seo.h1", "fail", "high")] }],
  ...over,
});

describe("buildReportModel", () => {
  it("prioritises by severity, then fail before warning, then service, and never lists unknown as a problem", () => {
    const list = prioritise([ext("a11y.lang", "warning", "low"), ext("seo.h1", "fail", "high"), ext("seo.canonical", "fail", "medium"), ext("a11y.img_alt", "unknown")]);
    expect(list.map((f) => f.id)).toEqual(["seo.h1", "seo.canonical", "a11y.lang"]);
  });

  it("counts problems and unverified separately and carries score, coverage and the Lighthouse disclaimer data", () => {
    const m = buildReportModel(input(), "public");
    expect(m.summary.problems).toBe(4); // legacy meta + 3 extended
    expect(m.summary.unverified).toBe(2);
    expect(m.summary.coverage).toBe(0.8);
    expect(m.summary.score).toEqual({ value: 61, version: "1" });
    expect(m.keyFindings).toHaveLength(3);
    expect(m.moreFindings).toHaveLength(1);
    const html = renderToStaticMarkup(createElement(ExecutiveSummary, { m }));
    expect(html).toContain("not a Lighthouse score");
    expect(html).toContain("could not be verified. These are not counted as problems");
  });

  it("summary variant is short: no categories, metrics, pages or before/after", () => {
    const m = buildReportModel(input({ beforeAfter: { href: "/r/compare/x", earlierDate: "2026-05-01", resolved: 1, newProblems: 0, unchanged: 2, compatible: true } }), "summary");
    expect(m.categories).toEqual([]);
    expect(m.metrics).toBeNull();
    expect(m.pages).toEqual([]);
    expect(m.beforeAfter).toBeNull();
    expect(m.moreFindings).toEqual([]);
    expect(m.keyFindings.length).toBeGreaterThan(0);
  });

  it("a pending speed test is not reported as unverified", () => {
    const base = input();
    const a = { ...base.audit, speedState: "pending", checks: [{ id: "speed", status: "unknown", evidence: "The speed test has not finished yet." }] };
    const m = buildReportModel({ ...base, audit: a }, "public");
    const done = buildReportModel({ ...base, audit: { ...a, speedState: "done" } }, "public");
    expect(done.unverifiedNames.length).toBe(m.unverifiedNames.length + 1); // only the pending one is left out
    expect(JSON.stringify(m)).not.toContain("has not finished");
  });

  it("contact and CTA come from agency settings; a non-http CTA is dropped", () => {
    const m = buildReportModel(input(), "public");
    expect(m.contact.lines.map((l) => l.label)).toEqual(["Contact", "Email", "Phone", "Website"]);
    expect(m.cta).toEqual({ label: "Book a call", url: "https://agency.example.test/call" });
    const bad = input();
    bad.agency!.branding.ctaUrl = "javascript:alert(1)";
    expect(buildReportModel(bad, "public").cta).toBeNull();
  });
});

describe("privacy: public variants never carry private fields", () => {
  for (const variant of VARIANTS.filter((v) => v !== "internal")) {
    it(`${variant} model and rendered HTML contain no sentinel, even if internal data is passed in`, () => {
      const m = buildReportModel(input(), variant, internal); // internal argument must be ignored for this variant
      expect(m.internal).toBeNull();
      expect(JSON.stringify(m)).not.toContain("SENTINEL");
      const html = renderToStaticMarkup(createElement("div", null, createElement(ReportExtras, { m, tz: "UTC" }), createElement(InternalPanel, { m })));
      expect(html).not.toContain("SENTINEL");
      expect(html).not.toContain("Internal only");
    });
  }
  it("internal variant includes the notes and labels estimates as estimates", () => {
    const m = buildReportModel(input(), "internal", internal);
    const html = renderToStaticMarkup(createElement(InternalPanel, { m }));
    expect(html).toContain(SECRET_NOTE);
    expect(html).toContain("Estimate, not revenue");
    expect(html).toContain("EUR");
  });
  it("internal variant without the internal argument has no panel", () => {
    expect(buildReportModel(input(), "internal").internal).toBeNull();
  });
});
