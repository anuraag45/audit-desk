// Rich check result for phase 3 (brief section 6, spec R1). Legacy results (src/lib/checks) are
// wrapped into this shape by adapter.ts and are never changed. New checks live in Audit.extended[].
import { z } from "zod";
import type { Service } from "@/lib/checks/types";

export const CATEGORIES = ["seo", "performance", "accessibility", "mobile", "configuration", "business", "technology"] as const;
export const STATUSES = ["pass", "fail", "warning", "unknown", "not_applicable"] as const;
export const SEVERITIES = ["critical", "high", "medium", "low", "info"] as const;
export const SOURCES = ["html", "robots", "sitemap", "psi-mobile", "psi-desktop", "crux", "tls", "http"] as const;
export const SERVICES = ["SEO", "Web development", "AI chatbot or voice agent"] as const;

export type Category = (typeof CATEGORIES)[number];
export type RichStatus = (typeof STATUSES)[number];
export type Severity = (typeof SEVERITIES)[number];
export type Source = (typeof SOURCES)[number];

// Limits from spec R1.5 and design section 3. Enforced by sanitizeRichChecks before every write.
export const MAX_EXTENDED = 80;
export const MAX_EVIDENCE = 400;
export const MAX_LIMITATIONS = 5;
export const MAX_LIMITATION_LEN = 200;
export const MAX_TEXT = 600;

export type RichCheck = {
  /** Stable id such as "seo.h1". Legacy ids are "meta", "crawl", "schema", "speed", "contact". */
  id: string;
  name: string;
  category: Category;
  status: RichStatus;
  /** Only for fail and warning, always with severityReason. Never critical on unknown evidence. */
  severity?: Severity;
  severityReason?: string;
  /** Built by the app from counts and short quoted values, never raw HTML. */
  evidence: string;
  explanation: string;
  recommendation: string;
  service: Service;
  source: Source;
  /** ISO 8601 UTC. */
  measuredAt: string;
  limitations: string[];
  /** URL of the standard or documentation that decided the status, when a threshold did. */
  thresholdSource?: string;
  pageUrl?: string;
};

export const richCheckSchema = z
  .object({
    id: z.string().min(1).max(60),
    name: z.string().min(1).max(120),
    category: z.enum(CATEGORIES),
    status: z.enum(STATUSES),
    severity: z.enum(SEVERITIES).optional(),
    severityReason: z.string().max(MAX_TEXT).optional(),
    evidence: z.string().max(MAX_EVIDENCE),
    explanation: z.string().max(MAX_TEXT),
    recommendation: z.string().max(MAX_TEXT),
    service: z.enum(SERVICES),
    source: z.enum(SOURCES),
    measuredAt: z.string().datetime(),
    limitations: z.array(z.string().max(MAX_LIMITATION_LEN)).max(MAX_LIMITATIONS),
    thresholdSource: z.string().url().optional(),
    pageUrl: z.string().max(2000).optional(),
  })
  .superRefine((c, ctx) => {
    const needs = c.status === "fail" || c.status === "warning";
    if (needs && (!c.severity || !c.severityReason)) ctx.addIssue({ code: "custom", message: "fail and warning need severity and severityReason" });
    if (!needs && (c.severity || c.severityReason)) ctx.addIssue({ code: "custom", message: "severity is only for fail and warning" });
  });

const stripControl = (s: string) => s.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
const cap = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

/** Cleans untrusted-derived text, applies every length cap and the 80 item cap. */
export function sanitizeRichChecks(list: RichCheck[]): RichCheck[] {
  return list.slice(0, MAX_EXTENDED).map((c) => ({
    ...c,
    name: cap(stripControl(c.name), 120),
    evidence: cap(stripControl(c.evidence), MAX_EVIDENCE),
    explanation: cap(stripControl(c.explanation), MAX_TEXT),
    recommendation: cap(stripControl(c.recommendation), MAX_TEXT),
    ...(c.severityReason ? { severityReason: cap(stripControl(c.severityReason), MAX_TEXT) } : {}),
    limitations: c.limitations.slice(0, MAX_LIMITATIONS).map((l) => cap(stripControl(l), MAX_LIMITATION_LEN)),
  }));
}

/** Reads stored `extended` from a document and drops anything that is not a valid RichCheck. */
export function readExtended(raw: unknown): RichCheck[] {
  if (!Array.isArray(raw)) return [];
  const out: RichCheck[] = [];
  for (const r of raw.slice(0, MAX_EXTENDED)) {
    const p = richCheckSchema.safeParse(r);
    if (p.success) out.push(p.data as RichCheck);
  }
  return out;
}
