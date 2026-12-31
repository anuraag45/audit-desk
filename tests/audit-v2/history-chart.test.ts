import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import HistoryChart from "@/components/compare/history-chart";
import type { HistoryPoint } from "@/lib/audit-v2/compare";

const pt = (id: string, day: number, o: Partial<HistoryPoint> = {}): HistoryPoint => ({ id, createdAt: `2026-01-${String(day).padStart(2, "0")}T00:00:00.000Z`, mobile: null, desktop: null, accessibility: null, auditScore: null, scoreVersion: null, ...o });
const render = (points: HistoryPoint[]) => renderToStaticMarkup(createElement(HistoryChart, { points, fmt: (i: string) => i.slice(0, 10) }));
// Lines inside the chart itself, not the legend swatches.
const lines = (html: string) => (html.split("</svg>")[0].match(/<line [^>]*stroke-width="2"/g) ?? []).length;

describe("HistoryChart", () => {
  it("needs two audits", () => {
    expect(render([pt("a", 1, { mobile: 50 })])).toContain("at least two audits");
  });
  it("has an accessible SVG, a table with the same numbers, and shows gaps as 'Not measured'", () => {
    const html = render([pt("a", 1, { mobile: 50 }), pt("b", 10, { mobile: 70, desktop: 90 })]);
    expect(html).toContain('role="img"');
    expect(html).toContain("<title");
    expect(html).toContain("<table");
    expect(html).toContain("Not measured");
    expect(html).toContain("<td");
    expect(html).toMatch(/>70</);
  });
  it("draws no line across a gap and none between different Audit Desk score versions", () => {
    const gap = render([pt("a", 1, { mobile: 50 }), pt("b", 5), pt("c", 10, { mobile: 60 })]);
    expect(lines(gap)).toBe(0);
    const versions = render([pt("a", 1, { auditScore: 50, scoreVersion: "1" }), pt("b", 5, { auditScore: 60, scoreVersion: "2" })]);
    expect(lines(versions)).toBe(0);
    expect(versions).toContain("(v2)");
    const joined = render([pt("a", 1, { mobile: 50 }), pt("b", 5, { mobile: 60 })]);
    expect(lines(joined)).toBe(1);
  });
  it("labels the Audit Desk score as not Lighthouse", () => {
    expect(render([pt("a", 1, { auditScore: 50, scoreVersion: "1" }), pt("b", 2, { auditScore: 55, scoreVersion: "1" })])).toContain("not Lighthouse");
  });
});
