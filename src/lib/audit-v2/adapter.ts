// Wraps the five legacy checks into the rich shape WITHOUT changing them. Audits saved before
// phase 3 have only `checks[]` and stay valid; nothing here writes to the database.
// Reuse rule (spec R1.4): each legacy id maps to exactly one rich check and no extended module
// measures the same thing again: title and description length (meta), robots, sitemap and noindex
// (crawl), structured data (schema), mobile score and LCP (speed), contact form, booking link and
// chat widget (contact).
import { JS_CAVEAT } from "@/lib/checks/types";
import type { Category, RichCheck, Source } from "./types";
import { sanitizeRichChecks } from "./types";
import { severityFor } from "./severity";

export type LegacyCheck = { id: string; status: string; evidence?: string; recommendation?: string; service?: string };
export type LegacyAudit = { checks: LegacyCheck[]; createdAt: Date | string; psi?: { fetchedAt?: string } | null };

const META: Record<string, { name: string; category: Category; source: Source; explanation: string; limitations: string[]; service: RichCheck["service"] }> = {
  meta: { name: "Title and description", category: "seo", source: "html", service: "SEO", explanation: "Whether the page title and meta description exist and have a useful length.", limitations: [JS_CAVEAT] },
  crawl: { name: "Crawlability", category: "seo", source: "robots", service: "SEO", explanation: "Whether robots.txt, the sitemap and indexing directives let search engines read the site.", limitations: [JS_CAVEAT] },
  schema: { name: "Structured data", category: "seo", source: "html", service: "SEO", explanation: "Whether the page declares the practice as a LocalBusiness in structured data.", limitations: [JS_CAVEAT] },
  speed: { name: "Mobile speed", category: "performance", source: "psi-mobile", service: "Web development", explanation: "Mobile performance score and Largest Contentful Paint from PageSpeed Insights.", limitations: ["Lab data from one simulated mobile run. It varies between runs and is not field data."] },
  contact: { name: "Contact and booking options", category: "business", source: "html", service: "AI chatbot or voice agent", explanation: "Whether a visitor can send an enquiry, book online or chat from the home page.", limitations: [JS_CAVEAT] },
};
const SERVICES = new Set(["SEO", "Web development", "AI chatbot or voice agent"]);

export const LEGACY_IDS = Object.keys(META);

export function toRichChecks(audit: LegacyAudit): RichCheck[] {
  const created = new Date(audit.createdAt);
  const at = (d: unknown) => (typeof d === "string" && !Number.isNaN(Date.parse(d)) ? new Date(d) : created);
  const out: RichCheck[] = [];
  for (const id of LEGACY_IDS) {
    const c = audit.checks.find((x) => x.id === id);
    if (!c) continue;
    const m = META[id];
    const status = c.status === "pass" || c.status === "fail" || c.status === "unknown" ? c.status : "unknown";
    const sev = severityFor(id, status);
    out.push({
      id,
      name: m.name,
      category: m.category,
      status,
      ...(sev ? { severity: sev[0], severityReason: sev[1] } : {}),
      evidence: c.evidence ?? "",
      explanation: m.explanation,
      recommendation: c.recommendation ?? "",
      service: SERVICES.has(c.service ?? "") ? (c.service as RichCheck["service"]) : m.service,
      source: m.source,
      measuredAt: (id === "speed" ? at(audit.psi?.fetchedAt) : created).toISOString(),
      limitations: m.limitations,
    });
  }
  return sanitizeRichChecks(out);
}
