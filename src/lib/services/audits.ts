import { Types } from "mongoose";
import { logActivity } from "@/lib/activity";
import { normaliseUrl } from "@/lib/url-normalise";
import { revokeComparisonsForAudits } from "@/lib/services/comparison-share";
import { Audit } from "@/models/Audit";
import { AuditPage } from "@/models/AuditPage";
import { AuditRun } from "@/models/AuditRun";
import { BeforeAfterShare } from "@/models/BeforeAfterShare";
import { FollowUp } from "@/models/FollowUp";
import { Lead } from "@/models/Lead";
import { OutreachDraft } from "@/models/OutreachDraft";
import { Prospect } from "@/models/Prospect";
import { ReportView } from "@/models/ReportView";
import { ScheduledAudit } from "@/models/ScheduledAudit";

// All audit writes of the audits list and detail pages go through here, so the rules (history,
// archive effects, delete guards) live in one place and are tested without HTTP.

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

type Match = { _id: Types.ObjectId; businessName: string; createdAt: Date; status: string; slug: string; archivedAt?: Date | null; rootAuditId?: Types.ObjectId | null };

// Every audit of the same normalised URL, oldest first. Audits saved before phase 1 have no
// `normalizedUrl` until the migration runs, so they are found by host and compared on read.
export async function auditsForUrl(url: string): Promise<Match[]> {
  const n = normaliseUrl(url);
  if (!n) return [];
  const host = new URL(n).hostname;
  const fields = "businessName createdAt status slug archivedAt rootAuditId url normalizedUrl";
  const [current, legacy] = await Promise.all([
    Audit.find({ normalizedUrl: n, competitorOf: { $exists: false } }).select(fields).sort({ createdAt: 1 }).limit(100).lean(),
    Audit.find({ normalizedUrl: { $exists: false }, competitorOf: { $exists: false }, url: new RegExp(`^https?://(www\\.)?${escapeRegex(host)}([:/?#]|$)`, "i") })
      .select(fields)
      .sort({ createdAt: 1 })
      .limit(100)
      .lean(),
  ]);
  const legacyMatches = legacy.filter((a) => normaliseUrl(a.url) === n);
  return [...current, ...legacyMatches].sort((a, b) => +a.createdAt - +b.createdAt) as unknown as Match[];
}

// Most recent ACTIVE (not archived) audit of this site, or null.
export async function findDuplicate(url: string) {
  const all = await auditsForUrl(url);
  const active = all.filter((a) => !a.archivedAt);
  const last = active.at(-1);
  return last ? { id: String(last._id), businessName: last.businessName, createdAt: last.createdAt, status: last.status, slug: last.slug } : null;
}

// History links for a new audit: previous = most recent audit of the site, root = the first one.
export async function lineageFor(url: string) {
  const all = await auditsForUrl(url);
  if (all.length === 0) return {};
  const first = all[0];
  const last = all.at(-1)!;
  return { previousAuditId: last._id, rootAuditId: first.rootAuditId ?? first._id };
}

export async function setArchived(ids: string[], archived: boolean, alsoRevoke = false) {
  const now = new Date();
  const set: Record<string, unknown> = { archivedAt: archived ? now : null };
  // Archiving never changes sharing unless the owner asks for it (report links clients already hold keep working).
  if (archived && alsoRevoke) {
    set["share.enabled"] = false;
    set["share.revokedAt"] = now;
  }
  const filter = { _id: { $in: ids }, archivedAt: archived ? null : { $ne: null } };
  const res = await Audit.updateMany(filter, { $set: set });
  const count = res.modifiedCount;
  if (count > 0 && archived && alsoRevoke) await revokeComparisonsForAudits(ids, now);
  if (count > 0)
    await logActivity({
      action: archived ? "audit.archived" : "audit.restored",
      targetType: "audit",
      targetId: ids.length === 1 ? ids[0] : "",
      summary: `${archived ? "Archived" : "Restored"} ${count} audit${count === 1 ? "" : "s"}${archived && alsoRevoke ? " and revoked the public link" : ""}`,
    });
  return count;
}

export type DeleteOutcome = { ok: true } | { ok: false; status: 400 | 404 | 409; error: string };

// Permanent delete. Only archived audits, only with the business name typed.
// Refused while client records still depend on the audit: leads (as their audit or a merged one), later audits
// of the site, and follow-ups that link to nothing else. Removed with it: its competitor audits, schedule, pages,
// crawl run, report views, outreach drafts and before/after links. Prospects lose the id from their audit list.
// The audit document goes last, so a failure part way leaves a deletable audit and no orphan.
export async function deleteAudit(id: string, confirmName: string): Promise<DeleteOutcome> {
  const audit = await Audit.findById(id).select("businessName url archivedAt").lean();
  if (!audit) return { ok: false, status: 404, error: "Not found" };
  if (!audit.archivedAt) return { ok: false, status: 409, error: "Archive this audit before deleting it permanently." };
  if (confirmName.trim() !== audit.businessName) return { ok: false, status: 400, error: "The name you typed does not match." };

  const competitors = await Audit.find({ competitorOf: audit._id }).select("_id").lean();
  const ids = [audit._id, ...competitors.map((c) => c._id)];
  if (await OutreachDraft.exists({ auditId: { $in: ids }, $or: [{ status: "contacted" }, { contactedAt: { $ne: null } }] })) {
    return { ok: false, status: 409, error: "Contacted outreach is linked to this audit or a competitor. Keep it archived to preserve contact history." };
  }
  const leads = await Lead.countDocuments({ $or: [{ auditId: { $in: ids } }, { linkedAuditIds: { $in: ids } }] });
  if (leads > 0) return { ok: false, status: 409, error: `${leads} lead${leads === 1 ? " is" : "s are"} linked. Keep this audit archived, or remove the leads first.` };
  const chain = await Audit.countDocuments({ $or: [{ previousAuditId: { $in: ids } }, { rootAuditId: { $in: ids } }] });
  if (chain > 0) return { ok: false, status: 409, error: "Later audits of this site build on this one. Keep it archived to preserve the history." };

  const onlyAudit = { auditId: { $in: ids }, prospectId: { $exists: false }, leadId: { $exists: false } };
  const followUps = await FollowUp.countDocuments(onlyAudit);
  if (followUps > 0) return { ok: false, status: 409, error: `${followUps} follow-up${followUps === 1 ? " is" : "s are"} linked only to this audit. Complete or delete ${followUps === 1 ? "it" : "them"} first.` };

  await FollowUp.updateMany({ auditId: { $in: ids } }, { $unset: { auditId: 1 } });
  await Prospect.updateMany({ auditIds: { $in: ids } }, { $pull: { auditIds: { $in: ids } } });
  const [schedules, , , , drafts, links] = await Promise.all([
    ScheduledAudit.deleteMany({ auditId: { $in: ids } }),
    AuditPage.deleteMany({ auditId: { $in: ids } }),
    AuditRun.deleteMany({ auditId: { $in: ids } }),
    ReportView.deleteMany({ auditId: { $in: ids } }),
    OutreachDraft.deleteMany({ auditId: { $in: ids }, status: { $ne: "contacted" }, contactedAt: null }),
    BeforeAfterShare.deleteMany({ $or: [{ fromAuditId: { $in: ids } }, { toAuditId: { $in: ids } }] }),
  ]);
  await Audit.deleteMany({ _id: { $in: ids } });
  const removed = [
    [schedules.deletedCount, "schedule"],
    [competitors.length, "competitor audit"],
    [links.deletedCount, "before/after link"],
    [drafts.deletedCount, "outreach draft"],
  ]
    .filter(([n]) => Number(n) > 0)
    .map(([n, w]) => `${n} ${w}${n === 1 ? "" : "s"}`);
  await logActivity({
    action: "audit.deleted",
    targetType: "audit",
    targetId: String(audit._id),
    summary: `Deleted audit${removed.length ? ` and ${removed.join(", ")}` : ""}: ${audit.businessName} (${audit.url})`,
  });
  return { ok: true };
}
