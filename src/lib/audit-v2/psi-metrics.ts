// Extracts the numbers phase 3 needs from a PageSpeed Insights v5 response, keeping LAB and FIELD
// apart. Lab = one simulated Lighthouse run (varies between runs). Field = Chrome UX Report data
// from real visitors (75th percentile, rolling 28 days), only present when the page or origin has
// enough traffic. A missing field block is never filled from lab numbers.
//
// PSI v5 reference (read 2026-12-30):
//   https://developers.google.com/speed/docs/insights/v5/reference/pagespeedapi/runpagespeed
//   loadingExperience.metrics.{LARGEST_CONTENTFUL_PAINT_MS, CUMULATIVE_LAYOUT_SHIFT_SCORE,
//   INTERACTION_TO_NEXT_PAINT} each { percentile, category: FAST|AVERAGE|SLOW }.
//   CUMULATIVE_LAYOUT_SHIFT_SCORE.percentile is the CLS multiplied by 100 (PSI quirk), so we divide.
//   loadingExperience.origin_fallback is true when the data is for the whole origin.
// Only values PSI really returned are stored. Nothing is defaulted.
import type { Category } from "./types";

const rec = (v: unknown): Record<string, unknown> | null => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const str = (v: unknown, max = 160): string | undefined => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : undefined);

export type FieldCategory = "FAST" | "AVERAGE" | "SLOW";
const fieldCat = (v: unknown): FieldCategory | undefined => (v === "FAST" || v === "AVERAGE" || v === "SLOW" ? v : undefined);

export type PsiMetrics = {
  strategy: "mobile" | "desktop";
  fetchedAt: string;
  lighthouseVersion?: string;
  /** Lighthouse category scores 0 to 100 (only categories PSI returned; the speed route asks for performance only). */
  scores: { performance?: number; accessibility?: number; bestPractices?: number; seo?: number };
  /** LAB values from one simulated run. */
  lab: { lcpMs?: number; cls?: number; fcpMs?: number; tbtMs?: number; speedIndexMs?: number };
  /** FIELD values from real Chrome users. present=false means "not enough real-user data". */
  field: {
    present: boolean;
    scope?: "url" | "origin";
    lcp?: { ms: number; category?: FieldCategory };
    cls?: { value: number; category?: FieldCategory };
    inp?: { ms: number; category?: FieldCategory };
  };
  /** Score (0 or 1, or fractional) of a few Lighthouse audits, only when present in the response. */
  audits: Record<string, number>;
  /** Lighthouse opportunities with real savings, titles are untrusted text and length limited. */
  opportunities: { id: string; title: string; savingsMs?: number; savingsBytes?: number }[];
};

const AUDIT_IDS = ["color-contrast", "tap-targets", "target-size", "viewport", "tabindex"] as const;
export const MAX_OPPORTUNITIES = 10;

export function extractPsiMetrics(json: unknown, strategy: "mobile" | "desktop" = "mobile", now: Date = new Date()): PsiMetrics | null {
  const root = rec(json);
  const lh = rec(root?.lighthouseResult);
  if (!lh || lh.runtimeError) return null;
  const audits = rec(lh.audits) ?? {};
  const cats = rec(lh.categories) ?? {};
  const score = (k: string) => {
    const s = num(rec(cats[k])?.score);
    return s === undefined ? undefined : Math.round(s * 100);
  };
  const av = (id: string) => num(rec(audits[id])?.numericValue);

  const out: PsiMetrics = {
    strategy,
    fetchedAt: now.toISOString(),
    scores: {},
    lab: {},
    field: { present: false },
    audits: {},
    opportunities: [],
  };
  if (typeof lh.lighthouseVersion === "string") out.lighthouseVersion = str(lh.lighthouseVersion, 20);
  for (const [k, from] of [["performance", "performance"], ["accessibility", "accessibility"], ["bestPractices", "best-practices"], ["seo", "seo"]] as const) {
    const s = score(from);
    if (s !== undefined) out.scores[k] = s;
  }
  const labPairs = [["lcpMs", "largest-contentful-paint"], ["cls", "cumulative-layout-shift"], ["fcpMs", "first-contentful-paint"], ["tbtMs", "total-blocking-time"], ["speedIndexMs", "speed-index"]] as const;
  for (const [k, id] of labPairs) {
    const v = av(id);
    if (v !== undefined) out.lab[k] = v;
  }
  for (const id of AUDIT_IDS) {
    const s = num(rec(audits[id])?.score);
    if (s !== undefined) out.audits[id] = s;
  }

  const opps: PsiMetrics["opportunities"] = [];
  for (const [id, a] of Object.entries(audits)) {
    const d = rec(rec(a)?.details);
    if (d?.type !== "opportunity") continue;
    const ms = num(d.overallSavingsMs);
    const bytes = num(d.overallSavingsBytes);
    if (!((ms ?? 0) > 0 || (bytes ?? 0) > 0)) continue;
    opps.push({ id: id.slice(0, 80), title: str(rec(a)?.title) ?? id, ...(ms !== undefined ? { savingsMs: Math.round(ms) } : {}), ...(bytes !== undefined ? { savingsBytes: Math.round(bytes) } : {}) });
  }
  out.opportunities = opps.sort((a, b) => (b.savingsMs ?? 0) - (a.savingsMs ?? 0)).slice(0, MAX_OPPORTUNITIES);

  // Field data: prefer the page itself, fall back to the origin block PSI returns separately.
  const le = rec(root?.loadingExperience);
  const ole = rec(root?.originLoadingExperience);
  const pick = (x: Record<string, unknown> | null) => (rec(x?.metrics) && Object.keys(rec(x?.metrics) ?? {}).length > 0 ? x : null);
  const src = pick(le) ?? pick(ole);
  if (src) {
    const m = rec(src.metrics) ?? {};
    const lcp = rec(m.LARGEST_CONTENTFUL_PAINT_MS);
    const cls = rec(m.CUMULATIVE_LAYOUT_SHIFT_SCORE);
    const inp = rec(m.INTERACTION_TO_NEXT_PAINT);
    const f: PsiMetrics["field"] = { present: false, scope: src === le && le?.origin_fallback !== true ? "url" : "origin" };
    if (num(lcp?.percentile) !== undefined) f.lcp = { ms: num(lcp?.percentile)!, category: fieldCat(lcp?.category) };
    if (num(cls?.percentile) !== undefined) f.cls = { value: num(cls?.percentile)! / 100, category: fieldCat(cls?.category) };
    if (num(inp?.percentile) !== undefined) f.inp = { ms: num(inp?.percentile)!, category: fieldCat(inp?.category) };
    f.present = !!(f.lcp || f.cls || f.inp);
    out.field = f;
  }
  return out;
}

export type { Category };

/**
 * Mongoose drops empty objects and arrays when a document is saved with the default `minimize` option, so a stored
 * PsiMetrics can lack `audits`, `opportunities`, `lab` or `scores` that the extractor had set to empty. Readers call
 * this to get the full shape back. It adds nothing that was measured.
 */
export function withPsiDefaults(m: unknown): PsiMetrics | null {
  const r = rec(m);
  if (!r) return null;
  return { scores: {}, lab: {}, field: { present: false }, audits: {}, opportunities: [], ...(r as object) } as unknown as PsiMetrics;
}
