import { writeCsv } from "@/lib/csv";
import { isPubliclyVisible } from "@/lib/share";
import { Audit } from "@/models/Audit";
import { FollowUp } from "@/models/FollowUp";
import { Lead } from "@/models/Lead";
import { Prospect } from "@/models/Prospect";

// CSV export of the owner's own records. What is NEVER exported: password hashes or sessions (not in these models),
// PageSpeed data and screenshots (`psi`), the slug of a report that is not publicly visible, erased records, and
// private notes unless the owner ticks "include notes". Dates are ISO 8601 UTC. Bounded to MAX_EXPORT_ROWS rows.

export const EXPORT_TYPES = ["audits", "prospects", "leads", "follow-ups"] as const;
export type ExportType = (typeof EXPORT_TYPES)[number];
export const MAX_EXPORT_ROWS = 5000;

const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : "");
const s = (v: unknown) => (typeof v === "string" ? v : "");
const n = (v: unknown) => (typeof v === "number" ? v : null);

type Opts = { includeNotes: boolean; includeArchived: boolean; origin: string };
export type ExportResult = { csv: string; rows: number; truncated: boolean };

function finish(header: string[], rows: (string | number | boolean | null)[][]): ExportResult {
  const truncated = rows.length > MAX_EXPORT_ROWS;
  const kept = truncated ? rows.slice(0, MAX_EXPORT_ROWS) : rows;
  return { csv: writeCsv([header, ...kept], { bom: true }), rows: kept.length, truncated };
}

export async function buildExport(type: ExportType, o: Opts): Promise<ExportResult> {
  const limit = MAX_EXPORT_ROWS + 1; // one extra row tells us the export was cut
  if (type === "audits") {
    const docs = await Audit.find({ competitorOf: { $exists: false }, ...(o.includeArchived ? {} : { archivedAt: null }) })
      .select("businessName url vertical status speedState speedScore passCount failCount unknownCount slug share archivedAt createdAt updatedAt privateNotes")
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
    const header = ["id", "business_name", "url", "type", "status", "speed_state", "mobile_speed_score", "pass", "fail", "could_not_verify", "report_url", "archived", "created_at", "updated_at", ...(o.includeNotes ? ["private_notes"] : [])];
    return finish(header, docs.map((d) => [
      String(d._id), s(d.businessName), s(d.url), s(d.vertical), s(d.status), s(d.speedState), n(d.speedScore), n(d.passCount), n(d.failCount), n(d.unknownCount),
      isPubliclyVisible(d.share) ? `${o.origin}/r/${d.slug}` : "", !!d.archivedAt, iso(d.createdAt), iso(d.updatedAt), ...(o.includeNotes ? [s(d.privateNotes)] : []),
    ]));
  }
  if (type === "prospects") {
    const docs = await Prospect.find({ anonymisedAt: null, ...(o.includeArchived ? {} : { archivedAt: null }) }).sort({ createdAt: -1 }).limit(limit).lean();
    const header = ["id", "business_name", "website", "contact_name", "email", "phone", "whatsapp", "city", "country", "industry", "source", "status", "priority", "tags", "estimated_value", "currency", "last_contacted_at", "next_follow_up_at", "archived", "created_at", ...(o.includeNotes ? ["notes"] : [])];
    return finish(header, docs.map((d) => [
      String(d._id), s(d.businessName), s(d.website), s(d.contactName), s(d.email), s(d.phone), s(d.whatsapp), s(d.city), s(d.country), s(d.industry), s(d.source), s(d.status), s(d.priority),
      ((d.tags as string[]) ?? []).join("; "), n(d.estimatedValue), s(d.currency), iso(d.lastContactedAt), iso(d.nextFollowUpAt), !!d.archivedAt, iso(d.createdAt), ...(o.includeNotes ? [s(d.notes)] : []),
    ]));
  }
  if (type === "leads") {
    const docs = await Lead.find({ erasedAt: null, mergedIntoId: null, ...(o.includeArchived ? {} : { archivedAt: null }) }).sort({ createdAt: -1 }).limit(limit).lean();
    const header = ["id", "business_name", "contact_name", "email", "phone", "whatsapp", "status", "source", "deal_value", "currency", "owner", "audit_id", "prospect_id", "follow_up_at", "last_contacted_at", "archived", "created_at", ...(o.includeNotes ? ["notes"] : [])];
    return finish(header, docs.map((d) => [
      String(d._id), s(d.businessName), s(d.contactName), s(d.email), s(d.phone), s(d.whatsapp), s(d.status), s(d.source) || "enquiry", n(d.dealValue), s(d.currency), s(d.owner),
      d.auditId ? String(d.auditId) : "", d.prospectId ? String(d.prospectId) : "", iso(d.followUpAt), iso(d.lastContactedAt), !!d.archivedAt, iso(d.createdAt), ...(o.includeNotes ? [s(d.notes)] : []),
    ]));
  }
  const docs = await FollowUp.find({}).sort({ effectiveDueAt: 1 }).limit(limit).lean();
  const header = ["id", "state", "type", "due_at", "time_zone", "snoozed_until", "completed_at", "prospect_id", "lead_id", "audit_id", "created_at", ...(o.includeNotes ? ["note"] : [])];
  return finish(header, docs.map((d) => [
    String(d._id), s(d.state), s(d.type), iso(d.dueAt), s(d.timeZone), iso(d.snoozedUntil), iso(d.completedAt), d.prospectId ? String(d.prospectId) : "", d.leadId ? String(d.leadId) : "", d.auditId ? String(d.auditId) : "", iso(d.createdAt), ...(o.includeNotes ? [s(d.note)] : []),
  ]));
}
