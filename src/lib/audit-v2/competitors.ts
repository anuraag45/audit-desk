// Competitor comparison table and rule-based strengths and opportunities (spec R9). Pure.
//
// Competitors are other websites the owner typed in. Each was audited through the same pipeline as any audit,
// so every cell here is something that was measured on that site's public home page (static HTML, robots.txt,
// sitemap, PageSpeed). Nothing is estimated and nothing is said about revenue, rankings, customers, traffic,
// visitors or market share. The sentences are fixed templates filled with measured values and they always
// name their source; when either side is unknown, no sentence is produced for that check.
import type { PsiMetrics } from "./psi-metrics";
import type { RichCheck, RichStatus } from "./types";

export const MAX_COMPETITORS = 3;

export type Subject = {
  id: string;
  businessName: string;
  url: string;
  checks: RichCheck[];
  psiMobile?: PsiMetrics | null;
  psiDesktop?: PsiMetrics | null;
  speedScore?: number | null;
};

export type Cell =
  | { kind: "score"; value: number | null; note: string }
  | { kind: "checks"; items: { id: string; name: string; status: RichStatus | "absent"; evidence: string }[] };

export type Row = { id: string; label: string; what: string; cells: Cell[] };
export type Table = { subjects: { id: string; businessName: string; url: string }[]; rows: Row[] };

const GROUPS: { id: string; label: string; what: string; ids: string[] }[] = [
  { id: "seo", label: "SEO checks", what: "Title and description, crawlability, canonical link, main heading and social tags.", ids: ["meta", "crawl", "seo.canonical", "seo.h1", "seo.social_tags"] },
  { id: "contact", label: "Contact", what: "Visible ways to get in touch: contact page, phone, email, WhatsApp.", ids: ["business.contact_page", "business.phone", "business.email", "business.whatsapp"] },
  { id: "booking", label: "Booking and enquiry", what: "Contact form, online booking link or chat widget (the existing contact check).", ids: ["contact"] },
  { id: "public", label: "Public information", what: "Opening hours, location and reviews in structured data or links.", ids: ["business.hours", "business.location", "business.reviews"] },
  { id: "structured", label: "Structured data", what: "LocalBusiness structured data (the existing schema check).", ids: ["schema"] },
  { id: "quality", label: "Page quality", what: "Mobile viewport, one main heading, canonical link and page language.", ids: ["mobile.viewport", "seo.h1", "seo.canonical", "a11y.lang"] },
];

const mobileScore = (s: Subject) => s.psiMobile?.scores.performance ?? s.speedScore ?? null;

export function buildTable(subjects: Subject[]): Table {
  const cells = (f: (s: Subject) => Cell) => subjects.map(f);
  const rows: Row[] = [
    { id: "speed_mobile", label: "Mobile speed", what: "Lighthouse performance score from one simulated mobile test (lab). It varies between runs.", cells: cells((s) => ({ kind: "score", value: mobileScore(s), note: mobileScore(s) === null ? "Not measured" : "Lab, mobile" })) },
    { id: "speed_desktop", label: "Desktop speed", what: "Lighthouse performance score from one simulated desktop test (lab). Only present when a desktop run was made.", cells: cells((s) => ({ kind: "score", value: s.psiDesktop?.scores.performance ?? null, note: s.psiDesktop?.scores.performance === undefined ? "Not measured" : "Lab, desktop" })) },
    { id: "accessibility", label: "Accessibility score", what: "Lighthouse accessibility score from the mobile run, when that category was requested. It cannot find every accessibility problem.", cells: cells((s) => ({ kind: "score", value: s.psiMobile?.scores.accessibility ?? null, note: s.psiMobile?.scores.accessibility === undefined ? "Not measured" : "Lab, mobile run" })) },
  ];
  for (const g of GROUPS)
    rows.push({
      id: g.id,
      label: g.label,
      what: g.what,
      cells: cells((s) => ({ kind: "checks", items: g.ids.map((id) => { const c = s.checks.find((x) => x.id === id); return { id, name: c?.name ?? id, status: c?.status ?? ("absent" as const), evidence: c?.evidence ?? "This check has not been run for this site." }; }) })),
    });
  return { subjects: subjects.map(({ id, businessName, url }) => ({ id, businessName, url })), rows };
}

export type Finding = { kind: "strength" | "opportunity"; text: string; sources: { auditId: string; checkId: string; label: string }[] };
export type Findings = { strengths: Finding[]; opportunities: Finding[]; notCompared: number };

const SOURCE_LABEL: Record<string, string> = { html: "static HTML of the home page", robots: "robots.txt", sitemap: "sitemap", "psi-mobile": "PageSpeed mobile run", "psi-desktop": "PageSpeed desktop run", crux: "Chrome UX Report", http: "HTTP request", tls: "TLS" };
const problem = (s?: RichStatus) => s === "fail" || s === "warning";
const ALL_IDS = [...new Set(GROUPS.flatMap((g) => g.ids))];

/**
 * One finding per check where one side passes and the other has a problem, both measured by the same
 * source. Perspective is the audited business: its strengths are checks it passes and the competitor does not,
 * its opportunities are checks the competitor passes and it does not.
 */
export function buildFindings(me: Subject, competitor: Subject): Findings {
  const out: Findings = { strengths: [], opportunities: [], notCompared: 0 };
  const src = (c: RichCheck) => SOURCE_LABEL[c.source] ?? c.source;
  for (const id of ALL_IDS) {
    const a = me.checks.find((c) => c.id === id);
    const b = competitor.checks.find((c) => c.id === id);
    const am = a && ["pass", "fail", "warning"].includes(a.status);
    const bm = b && ["pass", "fail", "warning"].includes(b.status);
    if (!am || !bm) {
      out.notCompared++;
      continue;
    }
    if (a.source !== b.source) {
      out.notCompared++;
      continue;
    }
    const sources = [
      { auditId: me.id, checkId: id, label: `${me.businessName}: ${a.name}` },
      { auditId: competitor.id, checkId: id, label: `${competitor.businessName}: ${b.name}` },
    ];
    if (a.status === "pass" && problem(b.status)) out.strengths.push({ kind: "strength", text: `${me.businessName} passes "${a.name}" and ${competitor.businessName} does not (source: ${src(a)} of both sites).`, sources });
    else if (problem(a.status) && b.status === "pass") out.opportunities.push({ kind: "opportunity", text: `${competitor.businessName} passes "${b.name}" and ${me.businessName} does not (source: ${src(a)} of both sites).`, sources });
  }
  // Scores: same strategy, same Lighthouse major version, outside the lab noise band of 5 points.
  const pairs: [string, number | null, number | null, string | undefined, string | undefined, string][] = [
    ["mobile performance score", mobileScore(me), mobileScore(competitor), me.psiMobile?.lighthouseVersion, competitor.psiMobile?.lighthouseVersion, "PageSpeed mobile run, lab"],
    ["desktop performance score", me.psiDesktop?.scores.performance ?? null, competitor.psiDesktop?.scores.performance ?? null, me.psiDesktop?.lighthouseVersion, competitor.psiDesktop?.lighthouseVersion, "PageSpeed desktop run, lab"],
    ["Lighthouse accessibility score", me.psiMobile?.scores.accessibility ?? null, competitor.psiMobile?.scores.accessibility ?? null, me.psiMobile?.lighthouseVersion, competitor.psiMobile?.lighthouseVersion, "PageSpeed mobile run, lab"],
  ];
  const major = (v?: string) => /^(\d+)\./.exec(v ?? "")?.[1] ?? null;
  for (const [name, x, y, vx, vy, source] of pairs) {
    // The legacy speedScore has no recorded version, so only runs with a stored Lighthouse version are compared.
    if (x === null || y === null || major(vx) === null || major(vx) !== major(vy)) {
      out.notCompared++;
      continue;
    }
    if (Math.abs(x - y) <= 5) continue; // within normal variation between runs: no claim either way
    const sources = [
      { auditId: me.id, checkId: name, label: `${me.businessName}: ${name}` },
      { auditId: competitor.id, checkId: name, label: `${competitor.businessName}: ${name}` },
    ];
    if (x > y) out.strengths.push({ kind: "strength", text: `${me.businessName} has the higher ${name} (${x} against ${y}) (source: ${source}; scores vary between runs).`, sources });
    else out.opportunities.push({ kind: "opportunity", text: `${competitor.businessName} has the higher ${name} (${y} against ${x}) (source: ${source}; scores vary between runs).`, sources });
  }
  return out;
}
