// Comparison of two audits of one business (spec R8). Pure: no database, no network, no clock.
//
// Rules that keep the comparison honest:
//  - Only like with like. A check is compared only when both sides were measured by the same source
//    (html, psi-mobile, http...). A metric is compared only when both sides come from the same strategy
//    (mobile with mobile, desktop with desktop) and the same kind (lab with lab, field with field), and the
//    Lighthouse major versions are known and equal. Everything else is listed as "methods differ" and left
//    out of every count. Lab numbers are never put against field numbers.
//  - "unknown" is not a result. Unknown to measured is "previously unavailable", measured to unknown is
//    "now unavailable" (a gap in measuring, not a change in the site). A check that was absent from the
//    older audit (for example because the extended checks had not been run) counts as unavailable, never as "new".
//  - Lab metrics move between identical runs. Changes smaller than the noise band are labelled "within normal
//    variation" and are not counted as improvements or regressions. Bands (our choice, documented in
//    docs/audit-checks.md): performance and accessibility scores +/-5 points, LCP +/-10 percent of the earlier
//    value, CLS +/-0.02. Lighthouse itself documents run to run variability:
//    https://developer.chrome.com/docs/lighthouse/overview#variability
//  - The result never says anything about traffic, enquiries, rankings or revenue.
import type { PsiMetrics } from "./psi-metrics";
import type { RichCheck, RichStatus } from "./types";

export const NOISE = { scorePoints: 5, lcpRatio: 0.1, cls: 0.02 } as const;

export type CompareSide = {
  id: string;
  createdAt: Date | string;
  /** Address after redirects, or the audited address when none is stored. */
  finalUrl: string;
  /** Legacy checks (wrapped) plus extended checks. */
  checks: RichCheck[];
  /** True when the extended checks were run for this audit. */
  hasExtended: boolean;
  scoreVersion?: string | null;
  auditScore?: number | null;
  psiMobile?: PsiMetrics | null;
  psiDesktop?: PsiMetrics | null;
  /** Legacy mobile performance score (same method as psiMobile.scores.performance). */
  speedScore?: number | null;
};

const MEASURED: RichStatus[] = ["pass", "fail", "warning"];
const isMeasured = (s?: RichStatus) => !!s && MEASURED.includes(s);
const isProblem = (s?: RichStatus) => s === "fail" || s === "warning";

export type CheckChange = { id: string; name: string; category: string; from: RichStatus | "absent"; to: RichStatus | "absent"; severity?: string };
export type CheckClasses = {
  resolved: CheckChange[];
  new: CheckChange[];
  unchanged: CheckChange[];
  previouslyUnavailable: CheckChange[];
  nowUnavailable: CheckChange[];
  /** Same check, different measurement source: not compared. */
  methodsDiffer: CheckChange[];
  /** Unknown or absent on both sides. */
  stillUnavailable: number;
};

export type MetricVerdict = "improved" | "worse" | "within_variation" | "unchanged" | "not_comparable" | "unavailable";
export type MetricRow = {
  id: "mobile_performance" | "desktop_performance" | "accessibility" | "lcp_lab" | "cls_lab" | "lcp_field" | "cls_field";
  label: string;
  kind: "lab" | "field";
  unit: "score" | "ms" | "cls";
  before: number | null;
  after: number | null;
  delta: number | null;
  verdict: MetricVerdict;
  /** Plain explanation shown beside the verdict. */
  note: string;
};

export type Comparison = {
  before: { id: string; createdAt: string };
  after: { id: string; createdAt: string };
  checks: CheckClasses;
  metrics: MetricRow[];
  /** Differences in how the two audits were measured. Shown to the owner; each blocks the related claims. */
  conditionsDiffer: string[];
  /** Resolved checks plus metrics that improved outside the noise band, only from compatible, comparable data. */
  improvedCount: number;
  worseCount: number;
  /** False when the audits are too different (other host) for any count to mean anything. */
  countsComparable: boolean;
};

const noWww = (host: string) => host.toLowerCase().replace(/^www\./, "");
const hostOf = (u: string) => {
  try {
    return noWww(new URL(u).host);
  } catch {
    return "";
  }
};
const iso = (d: Date | string) => (typeof d === "string" ? d : d.toISOString());
const major = (v?: string) => {
  const m = /^(\d+)\./.exec(v ?? "");
  return m ? Number(m[1]) : null;
};

/** Both audits must be of one business: the same host once www is ignored, and not the same audit. */
export function sameBusiness(a: { id: string; url: string }, b: { id: string; url: string }): boolean {
  return a.id !== b.id && hostOf(a.url) !== "" && hostOf(a.url) === hostOf(b.url);
}

function classify(before: CompareSide, after: CompareSide): CheckClasses {
  const out: CheckClasses = { resolved: [], new: [], unchanged: [], previouslyUnavailable: [], nowUnavailable: [], methodsDiffer: [], stillUnavailable: 0 };
  const b = new Map(before.checks.map((c) => [c.id, c]));
  const a = new Map(after.checks.map((c) => [c.id, c]));
  const ids = [...new Set([...b.keys(), ...a.keys()])];
  for (const id of ids) {
    const x = b.get(id);
    const y = a.get(id);
    const ref = y ?? x!;
    const change: CheckChange = { id, name: ref.name, category: ref.category, from: x?.status ?? "absent", to: y?.status ?? "absent", ...(y?.severity ? { severity: y.severity } : x?.severity ? { severity: x.severity } : {}) };
    const bm = isMeasured(x?.status);
    const am = isMeasured(y?.status);
    if (!bm && !am) {
      out.stillUnavailable++;
      continue;
    }
    if (bm && am && x!.source !== y!.source) {
      out.methodsDiffer.push(change);
      continue;
    }
    if (!bm && am) out.previouslyUnavailable.push(change);
    else if (bm && !am) out.nowUnavailable.push(change);
    else if (isProblem(x!.status) && y!.status === "pass") out.resolved.push(change);
    else if (x!.status === "pass" && isProblem(y!.status)) out.new.push(change);
    else out.unchanged.push(change);
  }
  const byName = (p: CheckChange, q: CheckChange) => p.id.localeCompare(q.id);
  for (const k of ["resolved", "new", "unchanged", "previouslyUnavailable", "nowUnavailable", "methodsDiffer"] as const) out[k].sort(byName);
  return out;
}

type Pick = { value: number | undefined; version?: string };
const labScore = (m: PsiMetrics | null | undefined, k: "performance" | "accessibility"): Pick => ({ value: m?.scores[k], version: m?.lighthouseVersion });

function metric(
  id: MetricRow["id"],
  label: string,
  kind: MetricRow["kind"],
  unit: MetricRow["unit"],
  b: Pick,
  a: Pick,
  band: (before: number) => number,
  lowerIsBetter: boolean,
  extraIncompatible?: string,
): MetricRow {
  const row = (verdict: MetricVerdict, note: string, delta: number | null = null): MetricRow => ({ id, label, kind, unit, before: b.value ?? null, after: a.value ?? null, delta, verdict, note });
  if (b.value === undefined && a.value === undefined) return row("unavailable", "Not measured in either audit.");
  if (b.value === undefined || a.value === undefined) return row("not_comparable", `Only one audit has this measurement (${b.value === undefined ? "the earlier" : "the later"} one has none), so there is nothing to compare.`);
  if (extraIncompatible) return row("not_comparable", extraIncompatible);
  if (kind === "lab") {
    const mb = major(b.version);
    const ma = major(a.version);
    if (mb === null || ma === null) return row("not_comparable", "The Lighthouse version of one run is not recorded, so the two runs cannot be shown to use the same method.");
    if (mb !== ma) return row("not_comparable", `Different Lighthouse versions (${mb} and ${ma}) score pages differently, so the numbers are not compared.`);
  }
  const delta = a.value - b.value;
  if (delta === 0) return row("unchanged", "Same value in both audits.", 0);
  if (Math.abs(delta) <= band(b.value) + 1e-9) return row("within_variation", kind === "lab" ? "Within normal variation between two runs of the same test. Not counted as a change." : "A small difference in real-user data. Not counted as a change.", delta);
  const better = lowerIsBetter ? delta < 0 : delta > 0;
  return row(better ? "improved" : "worse", better ? "Moved outside normal variation in the better direction." : "Moved outside normal variation in the worse direction.", delta);
}

function metrics(before: CompareSide, after: CompareSide): MetricRow[] {
  const bm = before.psiMobile ?? undefined;
  const am = after.psiMobile ?? undefined;
  // The legacy speedScore is the same mobile lab performance score; use it only when psiMetrics holds none.
  const mobPerf = (s: CompareSide, m?: PsiMetrics): Pick => ({ value: m?.scores.performance ?? s.speedScore ?? undefined, version: m?.lighthouseVersion });
  const rows: MetricRow[] = [
    metric("mobile_performance", "Mobile performance score (lab)", "lab", "score", mobPerf(before, bm), mobPerf(after, am), () => NOISE.scorePoints, false),
    metric("desktop_performance", "Desktop performance score (lab)", "lab", "score", labScore(before.psiDesktop, "performance"), labScore(after.psiDesktop, "performance"), () => NOISE.scorePoints, false),
    metric("accessibility", "Lighthouse accessibility score (mobile run)", "lab", "score", labScore(bm, "accessibility"), labScore(am, "accessibility"), () => NOISE.scorePoints, false),
    metric("lcp_lab", "Largest Contentful Paint (mobile, lab)", "lab", "ms", { value: bm?.lab.lcpMs, version: bm?.lighthouseVersion }, { value: am?.lab.lcpMs, version: am?.lighthouseVersion }, (v) => v * NOISE.lcpRatio, true),
    metric("cls_lab", "Cumulative Layout Shift (mobile, lab)", "lab", "cls", { value: bm?.lab.cls, version: bm?.lighthouseVersion }, { value: am?.lab.cls, version: am?.lighthouseVersion }, () => NOISE.cls, true),
  ];
  // Field data (real Chrome users) only against field data, and only when both describe the same scope.
  const fb = bm?.field;
  const fa = am?.field;
  const scopeMismatch = fb?.present && fa?.present && fb.scope !== fa.scope ? "One audit has data for the page and the other for the whole site, so they are not compared." : undefined;
  rows.push(metric("lcp_field", "Largest Contentful Paint (real users, field)", "field", "ms", { value: fb?.present ? fb.lcp?.ms : undefined }, { value: fa?.present ? fa.lcp?.ms : undefined }, (v) => v * NOISE.lcpRatio, true, scopeMismatch));
  rows.push(metric("cls_field", "Cumulative Layout Shift (real users, field)", "field", "cls", { value: fb?.present ? fb.cls?.value : undefined }, { value: fa?.present ? fa.cls?.value : undefined }, () => NOISE.cls, true, scopeMismatch));
  return rows;
}

function conditions(before: CompareSide, after: CompareSide): { list: string[]; hostDiffers: boolean } {
  const list: string[] = [];
  const hb = hostOf(before.finalUrl);
  const ha = hostOf(after.finalUrl);
  const hostDiffers = hb !== "" && ha !== "" && hb !== ha;
  if (hostDiffers) list.push(`The final address changed host (${hb} then ${ha}). The audits may describe different sites.`);
  if (before.hasExtended !== after.hasExtended) list.push(`The extended checks were run for the ${before.hasExtended ? "earlier" : "later"} audit only, so many checks are unavailable on one side.`);
  if (before.scoreVersion && after.scoreVersion && before.scoreVersion !== after.scoreVersion) list.push(`The Audit Desk score was computed with different versions (${before.scoreVersion} and ${after.scoreVersion}), so the scores are not compared.`);
  const pair = (what: string, b?: PsiMetrics | null, a?: PsiMetrics | null) => {
    if (!!b !== !!a) list.push(`A ${what} PageSpeed run exists for the ${b ? "earlier" : "later"} audit only.`);
    else if (b && a) {
      const mb = major(b.lighthouseVersion);
      const ma = major(a.lighthouseVersion);
      if (mb !== null && ma !== null && mb !== ma) list.push(`The ${what} PageSpeed runs used different Lighthouse versions (${mb} and ${ma}).`);
      if (mb === null || ma === null) list.push(`The Lighthouse version of a ${what} PageSpeed run is not recorded.`);
    }
  };
  pair("mobile", before.psiMobile, after.psiMobile);
  pair("desktop", before.psiDesktop, after.psiDesktop);
  const fb = before.psiMobile?.field;
  const fa = after.psiMobile?.field;
  if (fb?.present && fa?.present && fb.scope !== fa.scope) list.push("Real-user (field) data covers the page in one audit and the whole site in the other.");
  if (fb?.present !== fa?.present && before.psiMobile && after.psiMobile) list.push("Real-user (field) data exists for one audit only. It depends on how many people visit, not on the site's quality.");
  return { list, hostDiffers };
}

export function compare(beforeIn: CompareSide, afterIn: CompareSide): Comparison {
  // Older audit first, whichever order the caller used.
  const [before, after] = new Date(beforeIn.createdAt).getTime() <= new Date(afterIn.createdAt).getTime() ? [beforeIn, afterIn] : [afterIn, beforeIn];
  const checks = classify(before, after);
  const rows = metrics(before, after);
  const cond = conditions(before, after);
  const countsComparable = !cond.hostDiffers;
  const improvedCount = countsComparable ? checks.resolved.length + rows.filter((r) => r.verdict === "improved").length : 0;
  const worseCount = countsComparable ? checks.new.length + rows.filter((r) => r.verdict === "worse").length : 0;
  return { before: { id: before.id, createdAt: iso(before.createdAt) }, after: { id: after.id, createdAt: iso(after.createdAt) }, checks, metrics: rows, conditionsDiffer: cond.list, improvedCount, worseCount, countsComparable };
}

// ---------- history chart data ----------

export type HistoryPoint = { id: string; createdAt: string; mobile: number | null; desktop: number | null; accessibility: number | null; auditScore: number | null; scoreVersion: string | null };

/** One point per audit of the business. Missing values stay null so the chart shows a gap, never a zero. */
export function historyPoints(sides: CompareSide[]): HistoryPoint[] {
  return [...sides]
    .sort((p, q) => new Date(p.createdAt).getTime() - new Date(q.createdAt).getTime())
    .map((s) => ({
      id: s.id,
      createdAt: iso(s.createdAt),
      mobile: s.psiMobile?.scores.performance ?? s.speedScore ?? null,
      desktop: s.psiDesktop?.scores.performance ?? null,
      accessibility: s.psiMobile?.scores.accessibility ?? null,
      auditScore: s.auditScore ?? null,
      scoreVersion: s.scoreVersion ?? null,
    }));
}
