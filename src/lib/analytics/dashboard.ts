// Analytics for /dashboard/analytics (spec R12). Real collections only, every figure with its numerator and
// denominator so the page can show them and tests can check the definition. No sampling, no demo data.
//
// Rules that apply to every function here:
//  - The date range is applied to the creation time of the thing being counted ("cohort"): "leads created in the
//    range, by their current status". It is not the time a status changed. The page says so.
//  - A rate with a denominator of 0 is null ("No data"), never 0.
//  - Money is grouped by currency and NEVER added across currencies. No exchange rates are used. A record with no
//    currency is its own group ("Not set"), never assumed to be the agency currency.
//  - Competitor audits are not the owner's audits (same rule as the Overview). Archived records are left out.
import { Types } from "mongoose";
import { compare } from "@/lib/audit-v2/compare";
import { loadDocs, toSide } from "@/lib/services/compare";
import { siteAnalytics, type SiteAnalytics } from "@/lib/analytics/queries";
import { getAuditActivity, getAuditMetrics, getLeadMetrics, getProspectMetrics, type AuditMetrics, type Bucket, type LeadMetrics, type OverviewRange, type ProspectMetrics } from "@/lib/overview";
import { Audit } from "@/models/Audit";
import { Communication } from "@/models/Communication";
import { FollowUp } from "@/models/FollowUp";
import { Lead } from "@/models/Lead";
import { OutreachDraft } from "@/models/OutreachDraft";
import { Prospect } from "@/models/Prospect";

export const NO_CURRENCY = "Not set";

/** numerator / denominator, or null when there is nothing to divide by. Never a made-up 0. */
export const rate = (numerator: number, denominator: number): number | null => (denominator > 0 ? numerator / denominator : null);
export type Ratio = { numerator: number; denominator: number; rate: number | null };
export const ratio = (numerator: number, denominator: number): Ratio => ({ numerator, denominator, rate: rate(numerator, denominator) });

const inRange = (field: string, range: OverviewRange) => (range.from && range.to ? { [field]: { $gte: range.from, $lt: range.to } } : {});
const OWN = { competitorOf: { $exists: false }, archivedAt: null };

// ---- Audit volume and common failures ----

export type FailureRow = { id: string; name: string; count: number };
export type FailureStats = { auditsConsidered: number; rows: FailureRow[] };

/** Checks with status "fail" (never unknown or warning) across the owner's audits created in the range. */
export async function commonFailures(range: OverviewRange): Promise<FailureStats> {
  const match = { $match: { ...OWN, status: "complete", ...inRange("createdAt", range) } };
  const [legacy, extended, considered] = await Promise.all([
    Audit.aggregate<{ _id: string; n: number }>([match, { $unwind: "$checks" }, { $match: { "checks.status": "fail" } }, { $group: { _id: "$checks.id", n: { $sum: 1 } } }]),
    Audit.aggregate<{ _id: string; name: string; n: number }>([match, { $unwind: "$extended" }, { $match: { "extended.status": "fail" } }, { $group: { _id: "$extended.id", name: { $first: "$extended.name" }, n: { $sum: 1 } } }]),
    Audit.countDocuments({ ...OWN, status: "complete", ...inRange("createdAt", range) }),
  ]);
  const LEGACY: Record<string, string> = { meta: "Title and description", crawl: "Search crawling and sitemap", schema: "Structured data", speed: "Mobile speed", contact: "Contact and booking" };
  const rows = [...legacy.map((r) => ({ id: r._id, name: LEGACY[r._id] ?? r._id, count: r.n })), ...extended.map((r) => ({ id: r._id, name: String(r.name ?? r._id).slice(0, 120), count: r.n }))].sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)).slice(0, 10);
  return { auditsConsidered: considered, rows };
}

// ---- Industries ----

export type IndustryRow = { label: string; count: number };
export async function industries(range: OverviewRange): Promise<{ prospects: IndustryRow[]; audits: IndustryRow[] }> {
  const [p, a] = await Promise.all([
    Prospect.aggregate<{ _id: string; n: number }>([{ $match: { archivedAt: null, ...inRange("createdAt", range) } }, { $group: { _id: { $cond: [{ $gt: [{ $strLenCP: { $ifNull: ["$industry", ""] } }, 0] }, "$industry", "Not set"] }, n: { $sum: 1 } } }]),
    Audit.aggregate<{ _id: string; n: number }>([{ $match: { ...OWN, ...inRange("createdAt", range) } }, { $group: { _id: { $ifNull: ["$vertical", "Not set"] }, n: { $sum: 1 } } }]),
  ]);
  const rows = (x: { _id: string; n: number }[]) => x.map((r) => ({ label: r._id, count: r.n })).sort((m, n) => n.count - m.count || m.label.localeCompare(n.label));
  return { prospects: rows(p), audits: rows(a) };
}

// ---- Outreach, response and conversion ----

export type OutreachStats = { draftsSaved: number; markedContacted: number; outboundLogged: number; inboundLogged: number };
export async function outreach(range: OverviewRange): Promise<OutreachStats> {
  const [draftsSaved, markedContacted, outboundLogged, inboundLogged] = await Promise.all([
    OutreachDraft.countDocuments({ ...inRange("createdAt", range) }),
    OutreachDraft.countDocuments({ contactedAt: { $exists: true }, ...inRange("contactedAt", range) }),
    Communication.countDocuments({ direction: "outbound", ...inRange("at", range) }),
    Communication.countDocuments({ direction: "inbound", ...inRange("at", range) }),
  ]);
  return { draftsSaved, markedContacted, outboundLogged, inboundLogged };
}

/**
 * Response rate: of the prospects and leads you contacted (an outbound message logged in the range), the share with an
 * inbound reply logged AFTER their first outbound message in the range. Replies logged after the range ends are not
 * counted, so the rate for a recent range can still rise.
 */
export async function responseRate(range: OverviewRange): Promise<Ratio> {
  const rows = await Communication.aggregate<{ contacted: number; replied: number }>([
    { $match: { ...inRange("at", range) } },
    { $group: { _id: { t: "$entityType", i: "$entityId" }, firstOut: { $min: { $cond: [{ $eq: ["$direction", "outbound"] }, "$at", null] } }, lastIn: { $max: { $cond: [{ $eq: ["$direction", "inbound"] }, "$at", null] } } } },
    { $match: { firstOut: { $ne: null } } },
    { $group: { _id: null, contacted: { $sum: 1 }, replied: { $sum: { $cond: [{ $and: [{ $ne: ["$lastIn", null] }, { $gt: ["$lastIn", "$firstOut"] }] }, 1, 0] } } } },
  ]);
  return ratio(rows[0]?.replied ?? 0, rows[0]?.contacted ?? 0);
}

export type Conversion = { prospectToLead: Ratio; leadToWon: Ratio; winRate: Ratio };
export async function conversion(range: OverviewRange, leads: LeadMetrics): Promise<Conversion> {
  const base = { archivedAt: null, ...inRange("createdAt", range) };
  const [prospects, converted] = await Promise.all([Prospect.countDocuments(base), Prospect.countDocuments({ ...base, status: "converted" })]);
  const lost = leads.lost;
  return {
    prospectToLead: ratio(converted, prospects),
    leadToWon: ratio(leads.won, leads.conversion.denominator), // same definition as the Overview
    winRate: ratio(leads.won, leads.won + lost), // of the deals that ended
  };
}

// ---- Money, always per currency ----

export type MoneyRow = {
  currency: string;
  /** Sum of recorded values of open leads and open prospects. An estimate, not revenue. */
  estimatedPipeline: number;
  estimatedCount: number;
  /** Sum of dealValue of won leads. Recorded by the owner. */
  closedWon: number;
  wonWithValue: number;
  /** closedWon / wonWithValue, or null when no won deal has a value. */
  averageDeal: number | null;
  lostValue: number;
};

/** Pure: turns grouped rows into per-currency rows. Exported for tests. Never adds two different currencies. */
export function toMoneyRows(groups: { currency: string; kind: "open_lead" | "open_prospect" | "won" | "lost"; sum: number; withValue: number }[]): MoneyRow[] {
  const by = new Map<string, MoneyRow>();
  for (const g of groups) {
    const key = g.currency.trim() === "" ? NO_CURRENCY : g.currency.trim().toUpperCase();
    const row = by.get(key) ?? { currency: key, estimatedPipeline: 0, estimatedCount: 0, closedWon: 0, wonWithValue: 0, averageDeal: null, lostValue: 0 };
    if (g.kind === "open_lead" || g.kind === "open_prospect") {
      row.estimatedPipeline += g.sum;
      row.estimatedCount += g.withValue;
    } else if (g.kind === "won") {
      row.closedWon += g.sum;
      row.wonWithValue += g.withValue;
    } else row.lostValue += g.sum;
    by.set(key, row);
  }
  return [...by.values()]
    .map((r) => ({ ...r, averageDeal: r.wonWithValue > 0 ? r.closedWon / r.wonWithValue : null }))
    .sort((a, b) => (a.currency === NO_CURRENCY ? 1 : b.currency === NO_CURRENCY ? -1 : a.currency.localeCompare(b.currency)));
}

export async function money(range: OverviewRange): Promise<MoneyRow[]> {
  const grp = (field: string) => ({ $group: { _id: { c: { $ifNull: ["$currency", ""] }, s: "$status" }, sum: { $sum: `$${field}` }, withValue: { $sum: { $cond: [{ $gt: [`$${field}`, 0] }, 1, 0] } } } });
  const [leads, prospects] = await Promise.all([
    Lead.aggregate<{ _id: { c: string; s: string }; sum: number; withValue: number }>([{ $match: { archivedAt: null, dealValue: { $gt: 0 }, ...inRange("createdAt", range) } }, grp("dealValue")]),
    // A converted prospect is represented by its lead, so it is not counted again here.
    Prospect.aggregate<{ _id: { c: string; s: string }; sum: number; withValue: number }>([{ $match: { archivedAt: null, estimatedValue: { $gt: 0 }, status: { $nin: ["converted", "not_interested", "do_not_contact"] }, ...inRange("createdAt", range) } }, grp("estimatedValue")]),
  ]);
  return toMoneyRows([
    ...leads.map((r) => ({ currency: r._id.c, kind: (r._id.s === "won" ? "won" : r._id.s === "lost" ? "lost" : "open_lead") as "won" | "lost" | "open_lead", sum: r.sum, withValue: r.withValue })),
    ...prospects.map((r) => ({ currency: r._id.c, kind: "open_prospect" as const, sum: r.sum, withValue: r.withValue })),
  ]);
}

// ---- Follow-ups ----

/** Completion: follow-ups whose due time fell in the range and has passed, that are done, over all that were due (cancelled ones excluded). */
export async function followUpCompletion(range: OverviewRange, now = new Date()): Promise<Ratio> {
  const dueRange = range.from && range.to ? { effectiveDueAt: { $gte: range.from, $lt: new Date(Math.min(range.to.getTime(), now.getTime() + 1)) } } : { effectiveDueAt: { $lte: now } };
  const [due, done] = await Promise.all([FollowUp.countDocuments({ ...dueRange, state: { $ne: "cancelled" } }), FollowUp.countDocuments({ ...dueRange, state: "done" })]);
  return ratio(done, due);
}

// ---- Audit improvements (from comparison data) ----

export type Improvements = { reAudits: number; compared: number; notComparable: number; resolved: number; newProblems: number; improvedAudits: number; capped: boolean };
const MAX_PAIRS = 50;

/**
 * For each re-audit created in the range (newest 50) that has a previous audit, runs the same comparison the Compare page
 * uses and totals what it found. Pairs measured in ways that cannot be compared are counted separately and add nothing.
 * This says what the checks found, not that any business result changed.
 */
export async function auditImprovements(range: OverviewRange): Promise<Improvements> {
  const rows = await Audit.find({ ...OWN, previousAuditId: { $exists: true }, ...inRange("createdAt", range) })
    .sort({ createdAt: -1 })
    .limit(MAX_PAIRS + 1)
    .select("_id previousAuditId")
    .lean<{ _id: Types.ObjectId; previousAuditId: Types.ObjectId }[]>();
  const capped = rows.length > MAX_PAIRS;
  const pairs = rows.slice(0, MAX_PAIRS);
  const docs = await loadDocs([...new Set(pairs.flatMap((p) => [String(p._id), String(p.previousAuditId)]))]);
  const byId = new Map(docs.map((d) => [String(d._id), d]));
  const out: Improvements = { reAudits: pairs.length, compared: 0, notComparable: 0, resolved: 0, newProblems: 0, improvedAudits: 0, capped };
  for (const p of pairs) {
    const later = byId.get(String(p._id));
    const earlier = byId.get(String(p.previousAuditId));
    if (!later || !earlier) {
      out.notComparable++;
      continue;
    }
    const c = compare(toSide(earlier), toSide(later));
    if (!c.countsComparable) {
      out.notComparable++;
      continue;
    }
    out.compared++;
    out.resolved += c.checks.resolved.length;
    out.newProblems += c.checks.new.length;
    if (c.checks.resolved.length > c.checks.new.length) out.improvedAudits++;
  }
  return out;
}

// ---- Everything for the page ----

export type Analytics = {
  audits: AuditMetrics;
  activity: { unit: "day" | "month"; buckets: Bucket[] };
  failures: FailureStats;
  industries: { prospects: IndustryRow[]; audits: IndustryRow[] };
  leads: LeadMetrics;
  prospects: ProspectMetrics;
  outreach: OutreachStats;
  response: Ratio;
  conversion: Conversion;
  money: MoneyRow[];
  followUps: Ratio;
  engagement: SiteAnalytics;
  improvements: Improvements;
};

/** Each part is loaded separately so one failure shows an error for that block only. */
export const parts = (range: OverviewRange, tz: string) => ({
  audits: () => getAuditMetrics(range, false, tz),
  activity: () => getAuditActivity(range, false, tz),
  failures: () => commonFailures(range),
  industries: () => industries(range),
  leads: () => getLeadMetrics(range),
  prospects: async () => getProspectMetrics(range, (await getLeadMetrics(range)).total),
  outreach: () => outreach(range),
  response: () => responseRate(range),
  conversion: async () => conversion(range, await getLeadMetrics(range)),
  money: () => money(range),
  followUps: () => followUpCompletion(range),
  engagement: () => siteAnalytics(range.from, range.to),
  improvements: () => auditImprovements(range),
});
