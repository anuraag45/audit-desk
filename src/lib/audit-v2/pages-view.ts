// Plain, serialisable view of a page run for the API and the pages screen. Pure.
import type { DuplicateGroup } from "./crawl";
import type { RichCheck } from "./types";

type PageIn = { url: string; state: string; reason?: string; httpStatus?: number; depth?: number; title?: string; description?: string; h1?: string; h1Count?: number; checks: RichCheck[] };
type RunIn = { mode: string; state: string; origin: string; limits: { maxPages: number; maxDepth: number; concurrency: number }; queue: { url: string; depth: number }[]; fetched: number; offSite: number; forbidden: number; queueTruncated: boolean; robots: { state: string; crawlDelaySec?: number } } | null;

export type SiteCheckRow = { id: string; name: string; failing: string[]; warning: string[]; unknown: number; passing: number };

/** Site-level result: for every check, which pages fail or warn. Unknown stays separate and is never counted as failing. */
export function siteResults(pages: PageIn[]): SiteCheckRow[] {
  const by = new Map<string, SiteCheckRow>();
  for (const p of pages.filter((x) => x.state === "done")) {
    for (const c of p.checks) {
      const row = by.get(c.id) ?? { id: c.id, name: c.name, failing: [], warning: [], unknown: 0, passing: 0 };
      if (c.status === "fail") row.failing.push(p.url);
      else if (c.status === "warning") row.warning.push(p.url);
      else if (c.status === "unknown") row.unknown++;
      else if (c.status === "pass") row.passing++;
      by.set(c.id, row);
    }
  }
  return [...by.values()].filter((r) => r.failing.length + r.warning.length > 0).sort((a, b) => b.failing.length - a.failing.length || b.warning.length - a.warning.length || a.id.localeCompare(b.id));
}

export function pagesView(d: { run: RunIn; pages: PageIn[]; duplicates: DuplicateGroup[] }) {
  return {
    run: d.run && { mode: d.run.mode, state: d.run.state, origin: d.run.origin, limits: d.run.limits, fetched: d.run.fetched, remaining: d.run.state === "done" ? 0 : d.run.queue.length, queue: d.run.queue.map((q) => q.url), offSite: d.run.offSite, forbidden: d.run.forbidden, queueTruncated: d.run.queueTruncated, robots: d.run.robots },
    pages: d.pages.map((p) => ({
      url: p.url,
      state: p.state,
      reason: p.reason ?? "",
      httpStatus: p.httpStatus ?? null,
      depth: p.depth ?? 0,
      title: p.title ?? null,
      description: p.description ?? null,
      h1: p.h1 ?? null,
      h1Count: p.h1Count ?? null,
      issues: p.checks.filter((c) => c.status === "fail" || c.status === "warning").map((c) => ({ id: c.id, name: c.name, status: c.status, severity: c.severity ?? null, evidence: c.evidence })),
      unknown: p.checks.filter((c) => c.status === "unknown").length,
      measured: p.checks.filter((c) => c.status !== "unknown" && c.status !== "not_applicable").length,
    })),
    site: siteResults(d.pages),
    duplicates: d.duplicates,
  };
}
export type PagesView = ReturnType<typeof pagesView>;
