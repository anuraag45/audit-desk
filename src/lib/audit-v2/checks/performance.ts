// Performance block, read from a PageSpeed result ALREADY stored on the audit (no new PSI call).
// The legacy `speed` check already reports the mobile performance score and LCP, so they are not
// repeated here. LAB and FIELD are separate checks with separate wording and never substitute for
// each other: missing field data is "unknown", it is never replaced by lab numbers.
//
// Thresholds (read 2026-12-30):
//   Core Web Vitals, good at the 75th percentile: LCP 2.5 s, INP 200 ms, CLS 0.1  https://web.dev/articles/vitals
//   CLS poor above 0.25  https://web.dev/articles/defining-core-web-vitals-thresholds
//   FCP good 1.8 s or less, poor above 3.0 s  https://web.dev/articles/fcp
//   TBT good below 200 ms on average mobile hardware  https://web.dev/articles/tbt ; poor above 600 ms
//     (Lighthouse bands) https://developer.chrome.com/docs/lighthouse/performance/lighthouse-total-blocking-time
//   Speed Index mobile: 3.4 s green, above 5.8 s red  https://developer.chrome.com/docs/lighthouse/performance/speed-index
//   PSI field blocks and categories: https://developers.google.com/speed/docs/insights/v5/reference/pagespeedapi/runpagespeed
// Lab values come from one simulated run and vary between runs. Mobile strategy only is stored today.
import type { Def, Outcome } from "../define";
import type { PsiMetrics } from "../psi-metrics";

const LAB = "Lab data: one simulated Lighthouse run on emulated mobile hardware. It varies between runs and is not what real visitors experienced.";
const NONE = "No PageSpeed metrics are stored for this audit. Run the speed test again to record them.";

type LabSpec = { id: string; name: string; explanation: string; pick: (m: PsiMetrics) => number | undefined; good: number; poor: number; fmt: (v: number) => string; source: string; rec: string };

const LABS: LabSpec[] = [
  { id: "perf.cls", name: "Layout shift (lab CLS)", explanation: "How much content jumps while the page loads, measured in the lab.", pick: (m) => m.lab.cls, good: 0.1, poor: 0.25, fmt: (v) => v.toFixed(3), source: "https://web.dev/articles/defining-core-web-vitals-thresholds", rec: "Set width and height on images and embeds and avoid inserting content above existing content." },
  { id: "perf.fcp", name: "First Contentful Paint (lab)", explanation: "When the first text or image appears, measured in the lab.", pick: (m) => m.lab.fcpMs, good: 1800, poor: 3000, fmt: (v) => `${(v / 1000).toFixed(1)} s`, source: "https://web.dev/articles/fcp", rec: "Reduce render-blocking CSS and scripts and speed up the server response." },
  { id: "perf.tbt", name: "Total Blocking Time (lab)", explanation: "How long the page is too busy to respond to taps, measured in the lab. Stands in for responsiveness in the lab only.", pick: (m) => m.lab.tbtMs, good: 200, poor: 600, fmt: (v) => `${Math.round(v)} ms`, source: "https://web.dev/articles/tbt", rec: "Remove or defer third-party scripts and split long JavaScript tasks." },
  { id: "perf.speed_index", name: "Speed Index (lab)", explanation: "How quickly the visible page fills in, measured in the lab.", pick: (m) => m.lab.speedIndexMs, good: 3400, poor: 5800, fmt: (v) => `${(v / 1000).toFixed(1)} s`, source: "https://developer.chrome.com/docs/lighthouse/performance/speed-index", rec: "Optimise above-the-fold images and fonts and defer unused scripts." },
];

export function labOutcomes(m: PsiMetrics | undefined): { def: Def; outcome: Outcome }[] {
  return LABS.map((s) => {
    const def: Def = { id: s.id, name: s.name, category: "performance", service: "Web development", source: "psi-mobile", explanation: s.explanation };
    if (!m) return { def, outcome: { status: "unknown", evidence: NONE, limitations: [LAB] } };
    const v = s.pick(m);
    if (v === undefined) return { def, outcome: { status: "unknown", evidence: "The stored PageSpeed result has no value for this metric.", limitations: [LAB] } };
    const evidence = `${s.fmt(v)} (lab, mobile). Good is ${s.fmt(s.good)} or better, poor is above ${s.fmt(s.poor)}.`;
    const status = v <= s.good ? "pass" : v > s.poor ? "fail" : "warning";
    return { def, outcome: { status, evidence, thresholdSource: s.source, limitations: [LAB], ...(status === "pass" ? {} : { recommendation: s.rec }) } };
  });
}

const FIELD_SRC = "https://web.dev/articles/vitals";

export function fieldOutcome(m: PsiMetrics | undefined): { def: Def; outcome: Outcome } {
  const def: Def = { id: "perf.field", name: "Real-user Core Web Vitals (field)", category: "performance", service: "Web development", source: "crux", explanation: "What real Chrome visitors experienced over 28 days (75th percentile), from the Chrome UX Report through PageSpeed Insights. Separate from lab numbers." };
  const FIELD = "Field data: real Chrome users, 75th percentile, rolling 28 days. Only exists when the page or site has enough traffic.";
  if (!m) return { def, outcome: { status: "unknown", evidence: NONE, limitations: [FIELD] } };
  const f = m.field;
  if (!f.present) return { def, outcome: { status: "unknown", evidence: "Not enough real-user data for this page or site. Lab values are not used instead.", limitations: [FIELD] } };
  const parts: string[] = [];
  const cats: (string | undefined)[] = [];
  if (f.lcp) {
    parts.push(`LCP ${(f.lcp.ms / 1000).toFixed(1)} s (${f.lcp.category ?? "no category"})`);
    cats.push(f.lcp.category);
  }
  if (f.cls) {
    parts.push(`CLS ${f.cls.value.toFixed(2)} (${f.cls.category ?? "no category"})`);
    cats.push(f.cls.category);
  }
  if (f.inp) {
    parts.push(`INP ${Math.round(f.inp.ms)} ms (${f.inp.category ?? "no category"})`);
    cats.push(f.inp.category);
  }
  const scope = f.scope === "origin" ? "whole site (origin)" : "this page";
  const evidence = `Field, ${scope}: ${parts.join("; ")}.`;
  const limits = [FIELD, ...(f.scope === "origin" ? ["Data is for the whole site, not only this page."] : [])];
  const rec = "Work through the Lighthouse opportunities for the metric in the poor or needs-improvement band.";
  if (cats.includes("SLOW")) return { def, outcome: { status: "fail", evidence, recommendation: rec, thresholdSource: FIELD_SRC, limitations: limits } };
  if (cats.length < 3 || cats.some((c) => c === undefined)) {
    if (cats.includes("AVERAGE")) return { def, outcome: { status: "warning", evidence, recommendation: rec, thresholdSource: FIELD_SRC, limitations: [...limits, "Not all three Core Web Vitals were reported."] } };
    return { def, outcome: { status: "unknown", evidence: `${evidence} Not all three Core Web Vitals were reported, so no overall verdict.`, limitations: limits } };
  }
  if (cats.includes("AVERAGE")) return { def, outcome: { status: "warning", evidence, recommendation: rec, thresholdSource: FIELD_SRC, limitations: limits } };
  return { def, outcome: { status: "pass", evidence, thresholdSource: FIELD_SRC, limitations: limits } };
}
