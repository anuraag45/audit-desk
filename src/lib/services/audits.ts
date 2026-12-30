import { Types } from "mongoose";
import { logActivity } from "@/lib/activity";
import { normaliseUrl } from "@/lib/url-normalise";
import { revokeComparisonsForAudits } from "@/lib/services/comparison-share";
import { Audit } from "@/models/Audit";
import { Lead } from "@/models/Lead";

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

// Permanent delete. Only archived audits, only with the business name typed, never when other data refers to it.
export async function deleteAudit(id: string, confirmName: string): Promise<DeleteOutcome> {
  const audit = await Audit.findById(id).select("businessName url archivedAt").lean();
  if (!audit) return { ok: false, status: 404, error: "Not found" };
  if (!audit.archivedAt) return { ok: false, status: 409, error: "Archive this audit before deleting it permanently." };
  if (confirmName.trim() !== audit.businessName) return { ok: false, status: 400, error: "The name you typed does not match." };

  const leads = await Lead.countDocuments({ auditId: audit._id });
  if (leads > 0) return { ok: false, status: 409, error: `${leads} lead${leads === 1 ? " is" : "s are"} linked. Keep this audit archived, or remove the leads first.` };
  const chain = await Audit.countDocuments({ $or: [{ previousAuditId: audit._id }, { rootAuditId: audit._id }] });
  if (chain > 0) return { ok: false, status: 409, error: "Later audits of this site build on this one. Keep it archived to preserve the history." };

  await Audit.deleteOne({ _id: audit._id });
  await logActivity({ action: "audit.deleted", targetType: "audit", targetId: String(audit._id), summary: `Deleted audit ${audit.businessName} (${audit.url})` });
  return { ok: true };
}
