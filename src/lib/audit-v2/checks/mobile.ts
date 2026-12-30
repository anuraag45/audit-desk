// Mobile basics (spec R4). Viewport comes from the HTML. Tap targets come ONLY from a stored
// Lighthouse audit. Responsive images are informational and never worse than a low warning.
//
// Sources (read 2026-12-30):
//   viewport: https://developer.chrome.com/docs/lighthouse/pwa/viewport (meta viewport with width) and the
//     Lighthouse accessibility list https://developer.chrome.com/docs/lighthouse/accessibility/scoring
//     (meta-viewport audit: user-scalable=no or maximum-scale below 5 fails in Lighthouse).
//   zoom, WCAG 1.4.4 Resize Text (text must scale to 200 percent): https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html
//     Our rule is therefore: user-scalable=no/0 or maximum-scale below 2 is a warning. A maximum
//     between 2 and 5 passes with a note that Lighthouse is stricter.
//   responsive images: https://developer.mozilla.org/en-US/docs/Web/HTML/Guides/Responsive_images
//     Our own heuristic: warn when fewer than half of the bitmap images have srcset.
import { attr, findAll } from "@/lib/checks/html";
import { JS_LIMIT, type Def, type HtmlCheckDef, type Outcome } from "../define";
import type { PsiMetrics } from "../psi-metrics";

const WCAG_RESIZE = "https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html";

export const mobileHtmlChecks: HtmlCheckDef[] = [
  {
    id: "mobile.viewport",
    name: "Viewport tag",
    category: "mobile",
    service: "Web development",
    source: "html",
    explanation: "The viewport meta tag makes the page fit a phone screen and must not stop visitors from zooming.",
    run: ({ doc, jsRendered }) => {
      const tag = findAll(doc, "meta").find((m) => (attr(m, "name") ?? "").toLowerCase() === "viewport");
      if (!tag) {
        if (jsRendered) return { status: "unknown", evidence: "No viewport tag found, but the page sends almost no content without JavaScript.", limitations: [JS_LIMIT] };
        return { status: "fail", evidence: "No meta viewport tag in the HTML.", recommendation: 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.', thresholdSource: "https://developer.chrome.com/docs/lighthouse/pwa/viewport" };
      }
      const content = (attr(tag, "content") ?? "").toLowerCase();
      const kv = new Map<string, string>();
      for (const part of content.split(/[,;]/)) {
        const [k, v] = part.split("=").map((x) => x.trim());
        if (k) kv.set(k, v ?? "");
      }
      if (!kv.has("width")) return { status: "warning", evidence: `Viewport has no width value ("${content.slice(0, 60)}").`, recommendation: "Add width=device-width.", severity: ["medium", "Without width=device-width phones may still use a desktop width."], thresholdSource: "https://developer.chrome.com/docs/lighthouse/pwa/viewport" };
      const us = kv.get("user-scalable");
      const max = Number(kv.get("maximum-scale"));
      if (us === "no" || us === "0" || (kv.has("maximum-scale") && Number.isFinite(max) && max < 2))
        return { status: "warning", evidence: `Viewport limits zoom ("${content.slice(0, 80)}").`, recommendation: "Remove user-scalable=no and maximum-scale below 2 so visitors can zoom.", thresholdSource: WCAG_RESIZE };
      const note = kv.has("maximum-scale") && Number.isFinite(max) && max < 5 ? " Lighthouse asks for a maximum scale of at least 5." : "";
      return { status: "pass", evidence: `Viewport "${content.slice(0, 80)}" allows zoom.${note}`, thresholdSource: WCAG_RESIZE };
    },
  },
  {
    id: "mobile.responsive_images",
    name: "Responsive images",
    category: "mobile",
    service: "Web development",
    source: "html",
    explanation: "Images with srcset let phones download a smaller file. Informational only.",
    run: ({ doc, jsRendered }) => {
      const t = "https://developer.mozilla.org/en-US/docs/Web/HTML/Guides/Responsive_images";
      const imgs = findAll(doc, "img").filter((i) => {
        const src = (attr(i, "src") ?? "").toLowerCase();
        return !src.endsWith(".svg") && !src.startsWith("data:");
      });
      if (imgs.length === 0) return jsRendered ? { status: "unknown", evidence: "No bitmap images found, but the page sends almost no content without JavaScript.", limitations: [JS_LIMIT] } : { status: "not_applicable", evidence: "No bitmap images in the HTML." };
      const withSet = imgs.filter((i) => attr(i, "srcset") || (i.parentNode && "tagName" in i.parentNode && i.parentNode.tagName === "picture")).length;
      if (withSet / imgs.length >= 0.5) return { status: "pass", evidence: `${withSet} of ${imgs.length} bitmap images have srcset or sit in a picture element.`, thresholdSource: t, limitations: ["Informational heuristic, not a standard."] };
      return { status: "warning", evidence: `Only ${withSet} of ${imgs.length} bitmap images have srcset.`, recommendation: "Serve several image sizes with srcset, or use the CMS image sizes feature.", thresholdSource: t, limitations: ["Informational heuristic, not a standard.", JS_LIMIT] };
    },
  },
];

export function tapTargetsOutcome(m: PsiMetrics | undefined): { def: Def; outcome: Outcome } {
  const def: Def = { id: "mobile.tap_targets", name: "Tap target size (Lighthouse audit)", category: "mobile", service: "Web development", source: "psi-mobile", explanation: "Whether Lighthouse found buttons or links that are too small or too close together on a phone. We do not measure this ourselves." };
  const s = m?.audits["target-size"] ?? m?.audits["tap-targets"];
  const limits = ["Lab result from one Lighthouse run through PageSpeed Insights.", ...(m ? [] : ["No PageSpeed result is stored for this audit."])];
  if (s === undefined) return { def, outcome: { status: "unknown", evidence: "No tap target audit is in the stored PageSpeed result.", limitations: limits } };
  if (s >= 1) return { def, outcome: { status: "pass", evidence: "Lighthouse tap target audit passed.", thresholdSource: "https://developer.chrome.com/docs/lighthouse/accessibility/scoring", limitations: limits } };
  return { def, outcome: { status: "warning", evidence: "Lighthouse tap target audit failed.", recommendation: "Make tap targets at least 48 by 48 CSS pixels with space between them.", thresholdSource: "https://developer.chrome.com/docs/lighthouse/accessibility/scoring", limitations: limits } };
}
