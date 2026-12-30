// Report view model (spec R10). Pure: no database, no clock, no network.
//
// ONE function decides what each report variant may contain. The components only render the model, so a
// component cannot show a field the model does not carry. Private data (owner notes, estimated values) enters
// ONLY through the separate `internal` argument and ONLY when the variant is "internal"; the public input type
// has no field for them at all. tests/report/view-model.test.ts plants sentinel strings and checks every variant.
import { toRichChecks, type LegacyCheck } from "@/lib/audit-v2/adapter";
import { withPsiDefaults, type PsiMetrics } from "@/lib/audit-v2/psi-metrics";
import { computeScore } from "@/lib/audit-v2/score";
import { CATEGORIES, readExtended, SEVERITIES, type Category, type RichCheck, type Severity } from "@/lib/audit-v2/types";

export type Variant = "public" | "internal" | "summary" | "before-after";
export const VARIANTS: readonly Variant[] = ["public", "internal", "summary", "before-after"];

export type AgencyIn = {
  agency: { name: string; contactPerson: string; email: string; phone: string; whatsapp: string; website: string };
  branding: { displayName: string; contactLines: string[]; introduction: string; ctaLabel: string; ctaUrl: string };
};

export type PageIn = { url: string; state: string; title?: string; checks: RichCheck[] };

export type ReportInput = {
  audit: {
    businessName: string;
    url: string;
    finalUrl?: string;
    vertical: string;
    speedState?: string;
    createdAt: Date | string;
    checks: LegacyCheck[];
    extended?: unknown;
    extendedAt?: Date | string | null;
    auditScore?: number | null;
    coverage?: number | null;
    scoreVersion?: string | null;
    psiMetrics?: unknown;
    psiMetricsDesktop?: unknown;
    psi?: { fetchedAt?: string } | null;
  };
  agency: AgencyIn | null;
  pages?: PageIn[];
  /** Present only when a public before and after link for this audit exists and is visible. */
  beforeAfter?: { href: string; earlierDate: Date | string; resolved: number; newProblems: number; unchanged: number; compatible: boolean } | null;
};

/** Owner-only data. Accepted by the builder only for the internal variant. */
export type InternalInput = { privateNotes: string; estimates: { label: string; kind: "estimate" | "recorded"; amount: number; currency: string }[] };

export type Finding = { id: string; name: string; category: Category; status: "fail" | "warning"; severity: Severity; severityReason: string; evidence: string; recommendation: string; service: string };
export type CategorySection = { category: Category; label: string; counts: { pass: number; fail: number; warning: number; unknown: number; notApplicable: number }; items: { name: string; status: string; severity?: Severity; evidence: string }[] };

export type ReportModel = {
  variant: Variant;
  cover: { businessName: string; url: string; dateIso: string; preparedBy: string; introduction: string };
  business: { name: string; url: string; finalUrl: string; type: string; dateIso: string; pagesAudited: number | null };
  summary: {
    problems: number;
    bySeverity: Record<Severity, number>;
    passed: number;
    unverified: number;
    coverage: number | null;
    score: { value: number | null; version: string } | null;
  };
  keyFindings: Finding[];
  moreFindings: Finding[];
  unverifiedNames: string[];
  categories: CategorySection[];
  metrics: { mobile: PsiMetrics | null; desktop: PsiMetrics | null } | null;
  pages: { url: string; title: string; problems: number; unverified: number }[];
  beforeAfter: ReportInput["beforeAfter"];
  nextSteps: { text: string; service: string }[];
  contact: { lines: { label: string; value: string; href?: string }[] };
  cta: { label: string; url: string } | null;
  internal: InternalInput | null;
};

export const CATEGORY_LABEL: Record<Category, string> = { seo: "Search visibility", performance: "Speed", accessibility: "Accessibility", mobile: "Mobile", configuration: "Security and set-up", business: "Business information", technology: "Technology indicators" };
export const SEVERITY_LABEL: Record<Severity, string> = { critical: "Critical", high: "High", medium: "Medium", low: "Low", info: "Info" };
const SEV_RANK: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };
const TYPE_LABEL: Record<string, string> = { dental: "Dental clinic", other: "Other" };
export const KEY_FINDINGS = 3;
const MAX_FINDINGS = 40;
const MAX_PAGES = 10;

const iso = (d: Date | string) => new Date(d).toISOString();
const httpUrl = (u: string) => (/^https?:\/\//i.test(u) ? u : undefined);

/** Severity first, then service name, then check name. Stable and explainable. */
export function prioritise(checks: RichCheck[]): Finding[] {
  return checks
    .filter((c): c is RichCheck & { status: "fail" | "warning"; severity: Severity } => (c.status === "fail" || c.status === "warning") && !!c.severity && SEVERITIES.includes(c.severity))
    .map((c) => ({ id: c.id, name: c.name, category: c.category, status: c.status, severity: c.severity, severityReason: c.severityReason ?? "", evidence: c.evidence, recommendation: c.recommendation, service: c.service }))
    .sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity] || (a.status === b.status ? 0 : a.status === "fail" ? -1 : 1) || a.service.localeCompare(b.service) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .slice(0, MAX_FINDINGS);
}

export function buildReportModel(input: ReportInput, variant: Variant, internal?: InternalInput): ReportModel {
  const a = input.audit;
  // While the speed test is still running its check says "not finished": that is not a result, so it is left out.
  const legacy = toRichChecks({ checks: a.checks, createdAt: a.createdAt, psi: a.psi ?? null }).filter((c) => !(c.id === "speed" && a.speedState === "pending" && c.status === "unknown"));
  const extended = readExtended(a.extended);
  const all = [...legacy, ...extended];
  const findings = prioritise(all);
  const count = (s: string) => all.filter((c) => c.status === s).length;
  const bySeverity = Object.fromEntries(SEVERITIES.map((s) => [s, findings.filter((f) => f.severity === s).length])) as Record<Severity, number>;
  const hasExtended = extended.length > 0;
  const fresh = hasExtended ? computeScore(all) : null;
  const scoreValue = typeof a.auditScore === "number" ? a.auditScore : null;

  const full = variant !== "summary";
  const pages = (input.pages ?? []).filter((p) => p.state === "done").slice(0, MAX_PAGES);
  const ag = input.agency;
  const name = ag ? ag.branding.displayName || ag.agency.name : "";
  const lines: { label: string; value: string; href?: string }[] = [];
  if (ag) {
    const x = ag.agency;
    if (x.contactPerson) lines.push({ label: "Contact", value: x.contactPerson });
    if (x.email) lines.push({ label: "Email", value: x.email, href: `mailto:${x.email}` });
    if (x.phone) lines.push({ label: "Phone", value: x.phone, href: `tel:${x.phone.replace(/[^\d+]/g, "")}` });
    if (x.whatsapp) lines.push({ label: "WhatsApp", value: x.whatsapp });
    if (x.website && httpUrl(x.website)) lines.push({ label: "Website", value: x.website, href: x.website });
  }
  const steps = findings.slice(0, KEY_FINDINGS).filter((f) => f.recommendation).map((f) => ({ text: f.recommendation, service: f.service }));

  return {
    variant,
    cover: { businessName: a.businessName, url: a.finalUrl || a.url, dateIso: iso(a.createdAt), preparedBy: name, introduction: ag?.branding.introduction ?? "" },
    business: { name: a.businessName, url: a.url, finalUrl: a.finalUrl || "", type: TYPE_LABEL[a.vertical] ?? a.vertical, dateIso: iso(a.createdAt), pagesAudited: pages.length > 0 ? pages.length : null },
    summary: {
      problems: findings.length,
      bySeverity,
      passed: count("pass"),
      unverified: count("unknown"),
      coverage: typeof a.coverage === "number" ? a.coverage : fresh ? fresh.coverage : null,
      score: hasExtended && a.scoreVersion ? { value: scoreValue, version: a.scoreVersion } : null,
    },
    keyFindings: findings.slice(0, KEY_FINDINGS),
    moreFindings: full ? findings.slice(KEY_FINDINGS) : [],
    unverifiedNames: full ? all.filter((c) => c.status === "unknown").map((c) => c.name).slice(0, 30) : [],
    categories: full
      ? CATEGORIES.map((category) => {
          const list = all.filter((c) => c.category === category);
          const n = (s: string) => list.filter((c) => c.status === s).length;
          return {
            category,
            label: CATEGORY_LABEL[category],
            counts: { pass: n("pass"), fail: n("fail"), warning: n("warning"), unknown: n("unknown"), notApplicable: n("not_applicable") },
            items: list.filter((c) => c.status !== "not_applicable").map((c) => ({ name: c.name, status: c.status, severity: c.severity, evidence: c.evidence })),
          };
        }).filter((c) => c.items.length > 0)
      : [],
    metrics: full ? { mobile: withPsiDefaults(a.psiMetrics), desktop: withPsiDefaults(a.psiMetricsDesktop) } : null,
    pages: full ? pages.map((p) => ({ url: p.url, title: p.title ?? "", problems: p.checks.filter((c) => c.status === "fail" || c.status === "warning").length, unverified: p.checks.filter((c) => c.status === "unknown").length })) : [],
    beforeAfter: full ? (input.beforeAfter ?? null) : null,
    nextSteps: steps,
    contact: { lines },
    cta: ag && ag.branding.ctaUrl && httpUrl(ag.branding.ctaUrl) ? { label: ag.branding.ctaLabel || "Get in touch", url: ag.branding.ctaUrl } : null,
    internal: variant === "internal" && internal ? internal : null,
  };
}
