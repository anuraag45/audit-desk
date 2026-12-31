// Accessibility basics that static HTML can show reliably (spec R4). Automated checks find only a
// minority of accessibility problems, so a pass here is never a claim of WCAG conformance.
//
// Sources (read 2026-12-30):
//   page language, WCAG 3.1.1: https://www.w3.org/WAI/WCAG22/Understanding/language-of-page.html
//   alt text, WCAG 1.1.1: https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html
//     (alt="" is the correct markup for decorative images, so it is counted as valid.)
//   labels, WCAG 3.3.2 and 4.1.2: https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html
//   Lighthouse accessibility score bands and audit list: https://developer.chrome.com/docs/lighthouse/accessibility/scoring
//     (90 to 100 good, 50 to 89 needs improvement, 0 to 49 poor, same bands as performance).
// The Lighthouse items come ONLY from a PSI result already stored for the audit. The speed route
// requests the performance category only, so these stay "unknown" until a result contains them.
import { attr, findAll, type El } from "@/lib/checks/html";
import { JS_LIMIT, quote, type Def, type HtmlCheckDef, type Outcome } from "../define";
import type { PsiMetrics } from "../psi-metrics";

const LIGHTHOUSE_SCORING = "https://developer.chrome.com/docs/lighthouse/accessibility/scoring";
const FEW = "Automated checks find only a minority of accessibility problems. This is not a conformance statement.";

function hasText(el: El | undefined, name: string) {
  return !!el && (attr(el, name) ?? "").trim() !== "";
}

export const accessibilityHtmlChecks: HtmlCheckDef[] = [
  {
    id: "a11y.lang",
    name: "Page language",
    category: "accessibility",
    service: "Web development",
    source: "html",
    explanation: "The lang attribute on the html element lets screen readers pick the right pronunciation.",
    run: ({ doc, jsRendered }) => {
      const html = findAll(doc, "html")[0];
      const lang = (html && attr(html, "lang"))?.trim() ?? "";
      const t = "https://www.w3.org/WAI/WCAG22/Understanding/language-of-page.html";
      if (!lang) {
        if (jsRendered) return { status: "unknown", evidence: "No lang attribute, but the page sends almost no content without JavaScript.", limitations: [JS_LIMIT, FEW] };
        return { status: "fail", evidence: "The html element has no lang attribute.", recommendation: 'Add a language, for example <html lang="en">.', thresholdSource: t, limitations: [FEW] };
      }
      if (!/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(lang)) return { status: "warning", evidence: `lang is "${quote(lang, 20)}", which does not look like a language tag.`, recommendation: "Use a BCP 47 tag such as en or en-US.", thresholdSource: t, limitations: [FEW] };
      return { status: "pass", evidence: `lang="${quote(lang, 20)}".`, thresholdSource: t, limitations: [FEW] };
    },
  },
  {
    id: "a11y.img_alt",
    name: "Image alt text",
    category: "accessibility",
    service: "Web development",
    source: "html",
    explanation: "Every informative image needs a text alternative. Decorative images use an empty alt. One result shared with SEO, counted once.",
    run: ({ doc, jsRendered }) => {
      const imgs = findAll(doc, "img").filter((i) => !["presentation", "none"].includes((attr(i, "role") ?? "").toLowerCase()) && (attr(i, "aria-hidden") ?? "") !== "true");
      const t = "https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html";
      if (imgs.length === 0) return jsRendered ? { status: "unknown", evidence: "No images found, but the page sends almost no content without JavaScript.", limitations: [JS_LIMIT] } : { status: "not_applicable", evidence: "No img elements in the HTML." };
      const missing = imgs.filter((i) => attr(i, "alt") === undefined);
      const decorative = imgs.filter((i) => attr(i, "alt") === "").length;
      if (missing.length === 0) return { status: "pass", evidence: `${imgs.length} images, all with an alt attribute (${decorative} empty for decoration).`, thresholdSource: t, limitations: [FEW, "We cannot judge whether the alt text is accurate."] };
      return {
        status: "fail",
        evidence: `${missing.length} of ${imgs.length} images have no alt attribute.`,
        recommendation: "Describe informative images in alt text and use alt=\"\" for decorative ones.",
        thresholdSource: t,
        limitations: [FEW, JS_LIMIT],
      };
    },
  },
  {
    id: "a11y.form_labels",
    name: "Form field labels",
    category: "accessibility",
    service: "Web development",
    source: "html",
    explanation: "Each form field needs a label that assistive technology can read. A placeholder alone does not count.",
    run: ({ doc, jsRendered }) => {
      const labelFor = new Set(findAll(doc, "label").map((l) => attr(l, "for")).filter((v): v is string => !!v));
      const skip = new Set(["hidden", "submit", "button", "image", "reset"]);
      const controls = [...findAll(doc, "input").filter((i) => !skip.has((attr(i, "type") ?? "text").toLowerCase())), ...findAll(doc, "select"), ...findAll(doc, "textarea")];
      const t = "https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html";
      if (controls.length === 0) return jsRendered ? { status: "unknown", evidence: "No form fields found, but the page sends almost no content without JavaScript.", limitations: [JS_LIMIT] } : { status: "not_applicable", evidence: "No form fields in the HTML." };
      const unlabeled = controls.filter((c) => {
        if (hasText(c, "aria-label") || hasText(c, "aria-labelledby") || hasText(c, "title")) return false;
        const id = attr(c, "id");
        if (id && labelFor.has(id)) return false;
        for (let p = c.parentNode; p; p = "parentNode" in p ? (p.parentNode as typeof p | null) : null) if ("tagName" in p && p.tagName === "label") return false;
        return true;
      });
      if (unlabeled.length === 0) return { status: "pass", evidence: `${controls.length} form fields, all with a label.`, thresholdSource: t, limitations: [FEW] };
      return {
        status: "fail",
        evidence: `${unlabeled.length} of ${controls.length} form fields have no label (no label element, aria-label, aria-labelledby or title).`,
        recommendation: "Connect each field to a visible label with for and id, or wrap the field in a label.",
        thresholdSource: t,
        limitations: [FEW, "Forms added by scripts after load are not seen."],
      };
    },
  },
];

const lhNote = (m: PsiMetrics | undefined): string[] => [
  "Lab result from one Lighthouse run through PageSpeed Insights, not a field measurement.",
  ...(m ? [] : ["No PageSpeed result is stored for this audit."]),
  FEW,
];

const lhDef = (id: string, name: string, explanation: string): Def => ({ id, name, category: "accessibility", service: "Web development", source: "psi-mobile", explanation });

export function lighthouseA11yOutcome(m: PsiMetrics | undefined): { def: Def; outcome: Outcome } {
  const def = lhDef("a11y.lighthouse", "Lighthouse accessibility score (lab)", "Lighthouse's own accessibility score from the stored mobile PageSpeed run. Shown separately from the Audit Desk score.");
  const s = m?.scores.accessibility;
  if (s === undefined)
    return { def, outcome: { status: "unknown", evidence: "No Lighthouse accessibility score is stored. The speed test requests the performance category only.", recommendation: "Run Lighthouse accessibility by hand (Chrome DevTools) if needed.", limitations: lhNote(m) } };
  const evidence = `Lighthouse accessibility score ${s}/100 (lab, mobile).`;
  if (s >= 90) return { def, outcome: { status: "pass", evidence, thresholdSource: LIGHTHOUSE_SCORING, limitations: lhNote(m) } };
  return { def, outcome: { status: s >= 50 ? "warning" : "fail", evidence, recommendation: "Open the Lighthouse report and fix the failed audits, starting with the heaviest weighted ones.", thresholdSource: LIGHTHOUSE_SCORING, limitations: lhNote(m) } };
}

export function contrastOutcome(m: PsiMetrics | undefined): { def: Def; outcome: Outcome } {
  const def = lhDef("a11y.contrast", "Colour contrast (Lighthouse audit)", "Whether Lighthouse found text with too little contrast. We do not measure contrast ourselves.");
  const s = m?.audits["color-contrast"];
  if (s === undefined) return { def, outcome: { status: "unknown", evidence: "The color-contrast audit is not in the stored PageSpeed result.", limitations: lhNote(m) } };
  if (s >= 1) return { def, outcome: { status: "pass", evidence: "Lighthouse color-contrast audit passed.", thresholdSource: LIGHTHOUSE_SCORING, limitations: lhNote(m) } };
  return { def, outcome: { status: "fail", evidence: "Lighthouse color-contrast audit failed.", recommendation: "Raise the contrast of the flagged text to at least 4.5:1 (3:1 for large text).", thresholdSource: "https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html", limitations: lhNote(m) } };
}
