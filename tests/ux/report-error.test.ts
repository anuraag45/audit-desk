import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReportError from "@/app/r/[slug]/error";
import DashboardError from "@/app/dashboard/error";

// H-04 (docs/ux/heuristic-evaluation.md): the report error page's retry button matches the dashboard one.
// The error boundary cannot be triggered in the e2e fixture server, so this checks the rendered markup.
const button = (html: string) => html.match(/<button[^>]*>/)![0];
const classes = (html: string) => new Set(/class="([^"]*)"/.exec(button(html))![1].split(" "));

describe("report error page", () => {
  const props = { error: new Error("x"), reset: () => {} };
  const report = renderToStaticMarkup(createElement(ReportError, props));
  const dashboard = renderToStaticMarkup(createElement(DashboardError, props));

  it("has a 44 px, bordered, typed retry button like the dashboard error page", () => {
    expect(button(report)).toContain('type="button"');
    for (const c of ["min-h-11", "border-2", "border-ink", "font-semibold"]) expect(classes(report).has(c), c).toBe(true);
    expect([...classes(report)].sort()).toEqual([...classes(dashboard)].sort());
    expect(report).toContain(">Try again</button>");
  });
});
