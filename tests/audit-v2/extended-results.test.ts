import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
import ExtendedResults, { type ExtendedView } from "@/components/audits/extended-results";
import type { RichCheck } from "@/lib/audit-v2/types";

const c = (over: Partial<RichCheck>): RichCheck => ({ id: "seo.h1", name: "Main heading (h1)", category: "seo", status: "pass", evidence: "ok", explanation: "x", recommendation: "r", service: "SEO", source: "html", measuredAt: "2026-12-30T12:00:00.000Z", limitations: [], ...over });
const render = (v: ExtendedView) => renderToStaticMarkup(createElement(ExtendedResults, { v }));
const view = (over: Partial<ExtendedView> = {}): ExtendedView => ({ id: "a", checks: [], legacy: [], extendedAt: "2026-12-30T12:00:00.000Z", score: { value: 72, coverage: 0.8, version: "1" }, psiMetrics: null, when: (i) => i, ...over });

describe("ExtendedResults", () => {
  it("labels the score as not a Lighthouse score and shows coverage and version", () => {
    const html = render(view());
    expect(html).toContain("Audit Desk score (not a Lighthouse score)");
    expect(html).toContain("80% of applicable checks were measured");
    expect(html).toContain("Score version 1");
  });
  it("shows 'Score not available' when the score is null", () => {
    expect(render(view({ score: { value: null, coverage: 0.3, version: "1" } }))).toContain("Score not available");
  });
  it("renders unknown as 'Could not verify' and escapes text from the audited site", () => {
    const html = render(view({ checks: [c({ status: "unknown", evidence: '<img src=x onerror=alert(1)> "quoted"' })] }));
    expect(html).toContain("Could not verify");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x");
  });
  it("keeps lab and field in separate labelled blocks and never fills field from lab", () => {
    const html = render(view({ psiMetrics: { strategy: "mobile", fetchedAt: "x", scores: { performance: 80 }, lab: { lcpMs: 2000 }, field: { present: false }, audits: {}, opportunities: [] } }));
    expect(html).toContain("Lab data (simulated, mobile)");
    expect(html).toContain("Field data (real Chrome users)");
    expect(html).toContain("Not enough real-user data");
  });
  it("before the first run only the button is shown", () => {
    const html = render(view({ extendedAt: null }));
    expect(html).toContain("Run extended checks");
    expect(html).not.toContain("Audit Desk score");
  });
});
