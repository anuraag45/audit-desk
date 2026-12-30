// Severity table (spec R5). Every fail or warning gets a severity AND a reason, shown to the owner.
// Rules: critical is reserved for a site that cannot be reached safely over HTTPS; nothing is ever
// critical on unknown evidence (unknown has no severity at all). Severity is our judgement of
// customer impact, not a standard; the reasons say why. The table is repeated in docs/audit-checks.md.
import type { RichStatus, Severity } from "./types";

type Entry = Partial<Record<"fail" | "warning", [Severity, string]>>;

export const SEVERITY: Record<string, Entry> = {
  "seo.canonical": {
    warning: ["low", "Google treats rel=canonical as optional, so a missing or cross-site one is a risk, not a fault."],
    fail: ["medium", "Conflicting canonical links give search engines contradictory signals."],
  },
  "seo.h1": {
    fail: ["high", "A page without a main heading gives visitors and search engines no clear topic."],
    warning: ["low", "More than one h1 is allowed by HTML but weakens the page outline."],
  },
  "seo.heading_order": { warning: ["low", "Skipped heading levels make the outline harder to follow for screen reader users."] },
  "seo.social_tags": { warning: ["low", "Missing Open Graph tags only change how a shared link looks."] },
  "seo.internal_links": { warning: ["low", "Generic link text carries little meaning for search engines and screen reader users."] },
  "a11y.lang": { fail: ["medium", "Without a page language, screen readers may pronounce the text wrongly (WCAG 3.1.1, level A)."], warning: ["low", "The lang value does not look like a valid language tag."] },
  "a11y.img_alt": { fail: ["medium", "Images without alt text are invisible to screen reader users (WCAG 1.1.1, level A)."] },
  "a11y.form_labels": { fail: ["medium", "Fields without a label are hard to use with a screen reader (WCAG 3.3.2 and 4.1.2)."] },
  "a11y.lighthouse": {
    fail: ["medium", "Lighthouse scored accessibility below 50, its poor band."],
    warning: ["low", "Lighthouse scored accessibility between 50 and 89, its needs-improvement band."],
  },
  "a11y.contrast": { fail: ["medium", "Lighthouse reported text with too little contrast (WCAG 1.4.3)."] },
  "mobile.viewport": {
    fail: ["high", "Without a viewport tag phones show a zoomed-out desktop layout."],
    warning: ["medium", "The viewport blocks or limits pinch zoom, which low-vision visitors rely on (WCAG 1.4.4)."],
  },
  "mobile.tap_targets": { warning: ["medium", "Lighthouse found tap targets that are small or too close together."] },
  "mobile.responsive_images": { warning: ["low", "Images without srcset may send oversized files to phones. Informational only."] },
  "config.https": { fail: ["high", "Browsers label pages served over plain HTTP as not secure."] },
  "config.http_redirect": { fail: ["medium", "Visitors typing the http address stay on an unencrypted page."] },
  "config.tls": { fail: ["critical", "The browser-grade TLS handshake failed, so visitors would see a certificate warning."] },
  "config.mixed_content": {
    fail: ["medium", "An https page loads scripts, styles or frames over http, which browsers block."],
    warning: ["low", "An https page loads images over http, which browsers warn about or upgrade."],
  },
  "perf.cls": { fail: ["medium", "Lab layout shift is above the poor threshold."], warning: ["low", "Lab layout shift is above the good threshold."] },
  "perf.fcp": { fail: ["medium", "Lab First Contentful Paint is above the poor threshold."], warning: ["low", "Lab First Contentful Paint is above the good threshold."] },
  "perf.tbt": { fail: ["medium", "Lab Total Blocking Time is above the poor threshold."], warning: ["low", "Lab Total Blocking Time is above the good threshold."] },
  "perf.speed_index": { fail: ["medium", "Lab Speed Index is above the poor threshold."], warning: ["low", "Lab Speed Index is above the good threshold."] },
  "perf.field": {
    fail: ["high", "Real visitors experience at least one Core Web Vital in the poor band."],
    warning: ["medium", "Real visitors experience at least one Core Web Vital in the needs-improvement band."],
  },
  // Legacy checks wrapped by the adapter. Only `fail` can occur there.
  meta: { fail: ["medium", "Title or description is missing or outside the length range, which affects how the result appears in search."] },
  crawl: { fail: ["high", "A blocking robots rule, noindex or missing sitemap can keep pages out of search."] },
  schema: { fail: ["medium", "No LocalBusiness structured data means search engines get less detail about the practice."] },
  speed: { fail: ["high", "Mobile performance is below the good thresholds, which affects visitors on phones."] },
  contact: { fail: ["medium", "Visitors have no obvious way to enquire or book online."] },
};

export function severityFor(id: string, status: RichStatus): [Severity, string] | undefined {
  if (status !== "fail" && status !== "warning") return undefined;
  return SEVERITY[id]?.[status];
}
