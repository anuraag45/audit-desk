// Audit Desk score (spec R2). Optional, documented in docs/audit-checks.md, versioned, weighted.
// It is NOT a Lighthouse score, is never shown next to Lighthouse numbers as if comparable, and is
// not derived from any search engine ranking claim: the weights are our own judgement of how much
// each area matters to a local practice's website, written down so they can be argued with.
//
// value = 100 x  sum(w x (pass + 0.5 x warning)) / sum(w x measured)     over measured checks
// measured = pass, fail or warning. unknown and not_applicable are excluded from both sides.
// coverage = measured / (measured + unknown). null score when coverage < 0.5 or nothing measured.
// Category `technology` has weight 0: it only reports indicators and is left out entirely.
// Changing a weight or the formula means a NEW SCORE_VERSION. Old results are not recomputed, and
// comparing scores with different versions is refused (scoresComparable).
import type { Category, RichCheck } from "./types";

export const SCORE_VERSION = "1";
export const MIN_COVERAGE = 0.5;

export const WEIGHTS: Record<Category, number> = {
  configuration: 20,
  seo: 20,
  performance: 25,
  accessibility: 15,
  mobile: 10,
  business: 10,
  technology: 0,
};

export type ScoreResult = {
  version: string;
  /** 0 to 100, or null when coverage is below 50 percent or nothing was measured. */
  value: number | null;
  /** 0 to 1, measured / (measured + unknown). */
  coverage: number;
  measured: number;
  unknown: number;
  notApplicable: number;
};

export function computeScore(checks: RichCheck[]): ScoreResult {
  let num = 0;
  let den = 0;
  let measured = 0;
  let unknown = 0;
  let notApplicable = 0;
  for (const c of checks) {
    const w = WEIGHTS[c.category] ?? 0;
    if (w === 0) continue;
    if (c.status === "not_applicable") notApplicable++;
    else if (c.status === "unknown") unknown++;
    else {
      measured++;
      den += w;
      num += w * (c.status === "pass" ? 1 : c.status === "warning" ? 0.5 : 0);
    }
  }
  const total = measured + unknown;
  const coverage = total === 0 ? 0 : measured / total;
  const value = coverage < MIN_COVERAGE || den === 0 ? null : Math.round((num / den) * 100);
  return { version: SCORE_VERSION, value, coverage: Math.round(coverage * 100) / 100, measured, unknown, notApplicable };
}

/** Scores from different score versions must not be compared (spec R2.4). */
export const scoresComparable = (a: { version?: string | null }, b: { version?: string | null }) => !!a.version && a.version === b.version;
