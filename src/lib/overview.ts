import { Audit } from "@/models/Audit";
import { LEAD_STATUSES } from "@/lib/crm-constants";
import { Lead } from "@/models/Lead";
import { Prospect } from "@/models/Prospect";
import { followUpCounts, nextFollowUps } from "@/lib/services/followups";
import { ActivityLog } from "@/models/ActivityLog";
import {
  addDays,
  formatDateKey,
  localDateParts,
  parseDateInput,
  startOfLocalDay,
  startOfLocalMonth,
} from "@/lib/time-zone";

// ---- Date range (a URL search parameter, so a view can be shared and reloaded) ----

export const RANGE_PRESETS = ["7d", "30d", "90d", "month", "all", "custom"] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];

export type OverviewRange = {
  preset: RangePreset;
  /** Inclusive UTC lower bound. Undefined for "all". */
  from?: Date;
  /** Exclusive UTC upper bound. Undefined for "all". */
  to?: Date;
  label: string;
  /** Echo of custom inputs for the form. */
  fromInput: string;
  toInput: string;
};

type Params = { range?: string; from?: string; to?: string };

// Invalid input falls back to the default (last 30 days) instead of failing the page.
export function parseRange(params: Params, timeZone: string, now = new Date()): OverviewRange {
  const today = localDateParts(now, timeZone);
  const tomorrow = startOfLocalDay(addDays(today, 1), timeZone);
  const days = (n: number, label: string, preset: RangePreset): OverviewRange => ({
    preset,
    from: startOfLocalDay(addDays(today, -(n - 1)), timeZone),
    to: tomorrow,
    label,
    fromInput: "",
    toInput: "",
  });
  switch (params.range) {
    case "7d":
      return days(7, "Last 7 days", "7d");
    case "90d":
      return days(90, "Last 90 days", "90d");
    case "month":
      return { preset: "month", from: startOfLocalMonth(now, timeZone), to: tomorrow, label: "This month", fromInput: "", toInput: "" };
    case "all":
      return { preset: "all", label: "All time", fromInput: "", toInput: "" };
    case "custom": {
      const f = parseDateInput(params.from);
      const t = parseDateInput(params.to);
      if (f && t) {
        const from = startOfLocalDay(f, timeZone);
        const to = startOfLocalDay(addDays(t, 1), timeZone); // "to" day is inclusive
        if (from < to) {
          return { preset: "custom", from, to, label: `${formatDateKey(f)} to ${formatDateKey(t)}`, fromInput: formatDateKey(f), toInput: formatDateKey(t) };
        }
      }
      return days(30, "Last 30 days", "30d");
    }
    default:
      return days(30, "Last 30 days", "30d");
  }
}

const createdIn = (range: OverviewRange) =>
  range.from && range.to ? { createdAt: { $gte: range.from, $lt: range.to } } : {};

// ---- Metrics ----
// Definitions are shown on the page next to each number (see METRIC_DEFINITIONS).

export type AuditMetrics = { total: number; completed: number; failed: number; pending: number; thisMonth: number };
export type LeadMetrics = {
  total: number;
  new: number;
  contacted: number;
  won: number;
  lost: number;
  replied: number;
  qualified: number;
  proposal_sent: number;
  negotiation: number;
  /** Count for every status in display order, for the chart. */
  byStatus: { status: string; count: number }[];
  conversion: { won: number; denominator: number };
};

export const METRIC_DEFINITIONS = {
  total: "Audits created in the selected range. Archived audits are left out unless you include them.",
  completed: "Audits in the range whose scan finished. The separate speed test is not part of this.",
  failed: "Audits in the range whose scan could not be completed. A check that could not be verified is not a failed audit.",
  pending: "Audits in the range that were created but whose scan has not finished.",
  thisMonth: "Audits created since the start of the current calendar month in the agency time zone. It ignores the date range.",
  leads: "Enquiries received in the range, counted once each. Leads are never added to the audit counts.",
  new: "Leads in the range that nobody has acted on yet.",
  contacted: "Leads in the range marked contacted.",
  won: "Leads in the range marked won.",
  lost: "Leads in the range marked lost.",
  conversion: "Leads marked won divided by leads that have moved past new (every other status, including lost), in the range. Archived leads are left out.",
  prospects: "Prospects added in the range that are not archived and not yet converted. A converted prospect is counted as the lead it became, never twice.",
  pipeline: "People in the pipeline in the range: prospects that are not converted plus leads, each person once. Archived records are left out.",
  reportViews: "Estimate. Page loads of public reports in the range, excluding known bots, empty user agents, owner previews and revoked or expired reports. Not a count of people.",
  reportUnique: "Estimate. Distinct daily visitor tokens summed over days, so one person on two days counts twice. No IP address or cookie is stored.",
  reportEnquiries: "Enquiries received from public reports in the range, counted once each.",
  reportConversion: "Estimate. Enquiries divided by approximate unique views. Treat it as a rough ratio, not a rate.",
  overdue: "Open follow-ups whose due time (or snoozed-until time, when later) has passed. It ignores the date range.",
  dueToday: "Open follow-ups due later today in the agency time zone. It ignores the date range.",
} as const;

// Competitor audits (phase 3) belong to another audit's competitor table and are not counted as the owner's audits.
const OWN_AUDITS = { competitorOf: { $exists: false } };

export async function getAuditMetrics(range: OverviewRange, includeArchived: boolean, timeZone: string, now = new Date()): Promise<AuditMetrics> {
  const live = { ...OWN_AUDITS, ...(includeArchived ? {} : { archivedAt: null }) };
  const [byStatus, thisMonth] = await Promise.all([
    Audit.aggregate<{ _id: string; n: number }>([{ $match: { ...live, ...createdIn(range) } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
    Audit.countDocuments({ ...live, createdAt: { $gte: startOfLocalMonth(now, timeZone) } }),
  ]);
  const n = (s: string) => byStatus.find((r) => r._id === s)?.n ?? 0;
  return { total: byStatus.reduce((a, r) => a + r.n, 0), completed: n("complete"), failed: n("failed"), pending: n("pending"), thisMonth };
}

// Archived leads (including the source of a merge) are not part of the pipeline. archivedAt: null also matches
// leads saved before phase 2, which have no such field.
export async function getLeadMetrics(range: OverviewRange): Promise<LeadMetrics> {
  const byStatus = await Lead.aggregate<{ _id: string; n: number }>([{ $match: { archivedAt: null, ...createdIn(range) } }, { $group: { _id: "$status", n: { $sum: 1 } } }]);
  const n = (s: string) => byStatus.find((r) => r._id === s)?.n ?? 0;
  const total = byStatus.reduce((a, r) => a + r.n, 0);
  return {
    total,
    new: n("new"),
    contacted: n("contacted"),
    replied: n("replied"),
    qualified: n("qualified"),
    proposal_sent: n("proposal_sent"),
    negotiation: n("negotiation"),
    won: n("won"),
    lost: n("lost"),
    byStatus: LEAD_STATUSES.map((status) => ({ status, count: n(status) })),
    conversion: { won: n("won"), denominator: total - n("new") },
  };
}

// ---- Prospects and follow-ups (phase 2) ----

export type ProspectMetrics = { prospects: number; byStatus: { status: string; count: number }[]; leads: number; pipeline: number };

// A prospect that was converted is represented by its lead: it is excluded here and the lead is counted in
// getLeadMetrics. So a converted prospect adds exactly 1 to the pipeline, not 2.
export async function getProspectMetrics(range: OverviewRange, leadTotal: number): Promise<ProspectMetrics> {
  const rows = await Prospect.aggregate<{ _id: string; n: number }>([
    { $match: { archivedAt: null, status: { $ne: "converted" }, ...createdIn(range) } },
    { $group: { _id: "$status", n: { $sum: 1 } } },
  ]);
  const prospects = rows.reduce((a, r) => a + r.n, 0);
  return { prospects, byStatus: rows.map((r) => ({ status: r._id, count: r.n })), leads: leadTotal, pipeline: prospects + leadTotal };
}

export type FollowUpOverview = { overdue: number; dueToday: number; upcoming: { id: string; type: string; label: string; href: string; effectiveDueAt: Date; timeZone: string }[] };

export async function getFollowUpOverview(timeZone: string, now = new Date()): Promise<FollowUpOverview> {
  const [counts, upcoming] = await Promise.all([followUpCounts(now, timeZone), nextFollowUps(5, now)]);
  return { overdue: counts.overdue, dueToday: counts.today, upcoming };
}

// ---- Charts ----

export type Bucket = { key: string; label: string; count: number };

// Audits per local day (up to 92 days) or per month, with empty buckets filled so gaps are visible.
export async function getAuditActivity(range: OverviewRange, includeArchived: boolean, timeZone: string, now = new Date()): Promise<{ unit: "day" | "month"; buckets: Bucket[] }> {
  const live = { ...OWN_AUDITS, ...(includeArchived ? {} : { archivedAt: null }) };
  let from = range.from;
  const to = range.to ?? new Date(startOfLocalDay(addDays(localDateParts(now, timeZone), 1), timeZone));
  if (!from) {
    const first = await Audit.findOne(live).sort({ createdAt: 1 }).select("createdAt").lean();
    if (!first) return { unit: "day", buckets: [] };
    from = first.createdAt as Date;
  }
  const spanDays = Math.ceil((to.getTime() - from.getTime()) / 86_400_000);
  const unit = spanDays > 92 ? "month" : "day";
  const format = unit === "day" ? "%Y-%m-%d" : "%Y-%m";
  const rows = await Audit.aggregate<{ _id: string; n: number }>([
    { $match: { ...live, createdAt: { $gte: from, $lt: to } } },
    { $group: { _id: { $dateToString: { format, date: "$createdAt", timezone: timeZone } }, n: { $sum: 1 } } },
  ]);
  const counts = new Map(rows.map((r) => [r._id, r.n]));

  const keys: string[] = [];
  const start = localDateParts(from, timeZone);
  const last = localDateParts(new Date(to.getTime() - 1), timeZone);
  if (unit === "day") {
    for (let d = start; formatDateKey(d) <= formatDateKey(last); d = addDays(d, 1)) keys.push(formatDateKey(d));
  } else {
    let y = start.y;
    let m = start.m;
    while (y < last.y || (y === last.y && m <= last.m)) {
      keys.push(`${y}-${String(m).padStart(2, "0")}`);
      if (m === 12) {
        y += 1;
        m = 1;
      } else m += 1;
    }
  }
  return { unit, buckets: keys.map((key) => ({ key, label: key, count: counts.get(key) ?? 0 })) };
}

// ---- Recent items ----

export async function getRecentAudits(includeArchived: boolean) {
  return Audit.find({ ...OWN_AUDITS, ...(includeArchived ? {} : { archivedAt: null }) })
    .sort({ createdAt: -1 })
    .limit(5)
    .select("slug businessName url status speedState createdAt")
    .lean();
}

export async function getRecentLeads() {
  const leads = await Lead.find().sort({ createdAt: -1 }).limit(5).select("auditId contactName businessName status createdAt").lean();
  const audits = await Audit.find({ _id: { $in: leads.map((l) => l.auditId) } }).select("businessName").lean();
  const names = new Map(audits.map((a) => [String(a._id), a.businessName as string]));
  return leads.map((l) => ({ id: String(l._id), // Manual leads may have only a business name, so the link text always has something to read.
    contactName: ((l.contactName as string | undefined) || (l.businessName as string | undefined) || "Unnamed lead") as string,
    status: l.status as string,
    createdAt: l.createdAt as Date,
    businessName: names.get(String(l.auditId)) ?? ((l.businessName as string | undefined) || null),
  }));
}

export async function getRecentActivity() {
  return ActivityLog.find().sort({ createdAt: -1 }).limit(10).select("action summary createdAt").lean();
}

export async function countAllAudits() {
  return Audit.estimatedDocumentCount();
}
