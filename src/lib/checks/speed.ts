// Check: speed (mobile performance). Service: Web development.
// Input is the JSON from PageSpeed Insights v5 (runPagespeed with strategy=mobile).
//
// Fields used (PSI v5 reference, read 2026-12-29:
// https://developers.google.com/speed/docs/insights/v5/reference/pagespeedapi/runpagespeed):
//   lighthouseResult.categories.performance.score      0 to 1 (null when Lighthouse could not score)
//   lighthouseResult.audits["largest-contentful-paint"].numericValue   milliseconds (Lighthouse
//        result format; the PSI page lists audits.(key) as a map and details as free-form)
//   lighthouseResult.configSettings.emulatedFormFactor "mobile" | "desktop" ...
//   lighthouseResult.runtimeError                      set by Lighthouse when the run failed
//   error                                              top-level error object when PSI itself fails
//
// Thresholds:
//   Score, Lighthouse docs https://developer.chrome.com/docs/lighthouse/performance/performance-scoring :
//     90 to 100 good, 50 to 89 needs improvement, 0 to 49 poor.
//   LCP, web.dev https://web.dev/articles/lcp (last updated 2025-09-04, read 2026-12-29):
//     good <= 2.5 s, poor > 4.0 s, in between needs improvement.
// We only have pass/fail/unknown, so: pass needs BOTH good. Not good on either = fail, and the
// evidence names the band. These are lab (simulated) numbers from one run, not field data from
// real visitors, and they vary between runs. The report must say so.
import type { CheckResult, PsiData } from "./types";

export const SCORE_GOOD = 0.9;
export const SCORE_POOR = 0.5;
export const LCP_GOOD_MS = 2500;
export const LCP_POOR_MS = 4000;

const asRecord = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

const band = (good: boolean, poor: boolean) => (good ? "good" : poor ? "poor" : "needs improvement");

export function checkSpeed(psi: PsiData): CheckResult {
  const base = { id: "speed", service: "Web development" } as const;
  const unknown = (why: string): CheckResult => ({
    ...base,
    status: "unknown",
    evidence: `We could not measure speed because ${why}.`,
    recommendation: "Re-run the audit later, or test the page at pagespeed.web.dev.",
  });

  if (!psi.ok) return unknown(`PageSpeed Insights was unavailable (${psi.reason})`);
  const root = asRecord(psi.json);
  if (!root) return unknown("PageSpeed Insights returned an unreadable response");
  if (root.error) return unknown("PageSpeed Insights returned an error for this page");
  const lh = asRecord(root.lighthouseResult);
  if (!lh) return unknown("PageSpeed Insights returned no Lighthouse result");
  if (lh.runtimeError) return unknown("Lighthouse could not complete the test on this page");

  // We asked for mobile. If the result says otherwise, it is not the number we promised to report.
  const form = asRecord(lh.configSettings)?.emulatedFormFactor;
  if (typeof form === "string" && form !== "mobile") return unknown(`the result was not a mobile test (${form})`);

  const score = num(asRecord(asRecord(asRecord(lh.categories)?.performance))?.score);
  const lcp = num(asRecord(asRecord(lh.audits)?.["largest-contentful-paint"])?.numericValue);
  if (score === null && lcp === null) return unknown("the result had no performance score or LCP value");

  const parts: string[] = [];
  let anyBad = false;
  let allGoodSeen = true;
  if (score !== null) {
    const good = score >= SCORE_GOOD;
    parts.push(`mobile performance score ${Math.round(score * 100)}/100 (${band(good, score < SCORE_POOR)})`);
    if (!good) anyBad = true;
  } else allGoodSeen = false;
  if (lcp !== null) {
    const good = lcp <= LCP_GOOD_MS;
    parts.push(`Largest Contentful Paint ${(lcp / 1000).toFixed(1)} s (${band(good, lcp > LCP_POOR_MS)})`);
    if (!good) anyBad = true;
  } else allGoodSeen = false;

  const lab = " This is a single simulated mobile test (lab data) and can vary between runs.";
  if (anyBad) {
    return {
      ...base,
      status: "fail",
      evidence: `${parts.join("; ")}.${lab}`,
      recommendation: "Reduce image sizes, defer unused scripts and improve the largest above-the-fold element so the main content shows within 2.5 seconds.",
    };
  }
  // Everything we could read is good. If one metric is missing we cannot call it a full pass.
  if (!allGoodSeen) return unknown(`only part of the result was available (${parts.join("; ")})`);
  return { ...base, status: "pass", evidence: `${parts.join("; ")}.${lab}`, recommendation: "Keep checking after adding new plugins, images or scripts." };
}
