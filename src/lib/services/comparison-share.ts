import crypto from "node:crypto";
import { logActivity } from "@/lib/activity";
import { shareLabel, type ShareLabel } from "@/lib/share";
import type { ShareOutcome, ShareView } from "@/lib/services/share";
import { Audit } from "@/models/Audit";
import { BeforeAfterShare } from "@/models/BeforeAfterShare";
import { gate } from "@/lib/services/compare";

// Control of the public before/after link. Same behaviour and answer shape as services/share.ts (so the same
// panel drives it) but on its own model: enable, expiry, revoke, regenerate.
const MAX_EXPIRY_MS = 5 * 365 * 86_400_000;
type Doc = { slug: string; enabled?: boolean | null; expiresAt?: Date | null; revokedAt?: Date | null; regeneratedAt?: Date | null };
const iso = (d?: Date | null) => (d ? d.toISOString() : null);

export const toView = (d: Doc, now = new Date()): ShareView => ({
  slug: d.slug,
  label: shareLabel({ enabled: d.enabled, expiresAt: d.expiresAt, revokedAt: d.revokedAt }, now) as ShareLabel,
  enabled: d.enabled !== false && !d.revokedAt,
  expiresAt: iso(d.expiresAt),
  revokedAt: iso(d.revokedAt),
  regeneratedAt: iso(d.regeneratedAt),
});

const load = (id: string) => BeforeAfterShare.findById(id).select("slug enabled expiresAt revokedAt regeneratedAt").lean<Doc | null>();

/** Creates the link for a pair (earlier, later) after the same-business gate. Returns the existing one when there is one. */
export async function createComparisonShare(a: string, b: string): Promise<{ ok: true; id: string; share: ShareView; existing: boolean } | { ok: false; status: 404 | 409; error: string }> {
  const docs = await Audit.find({ _id: { $in: [a, b] } }).select("url normalizedUrl createdAt competitorOf").lean<{ _id: { toString(): string }; url: string; normalizedUrl?: string; createdAt: Date; competitorOf?: unknown }[]>();
  const da = docs.find((d) => String(d._id) === a);
  const db = docs.find((d) => String(d._id) === b);
  if (!da || !db) return { ok: false, status: 404, error: "Not found" };
  const refused = gate(da as never, db as never);
  if (refused) return { ok: false, status: 409, error: refused };
  const [from, to] = da.createdAt <= db.createdAt ? [a, b] : [b, a];
  const found = await BeforeAfterShare.findOne({ fromAuditId: from, toAuditId: to }).select("slug enabled expiresAt revokedAt regeneratedAt").lean<(Doc & { _id: unknown }) | null>();
  if (found) return { ok: true, id: String(found._id), share: toView(found), existing: true };
  const created = await BeforeAfterShare.create({ fromAuditId: from, toAuditId: to });
  await logActivity({ action: "comparison.created", targetType: "audit", targetId: to, summary: "Created a public before/after link" });
  return { ok: true, id: String(created._id), share: toView(created), existing: false };
}

export async function updateComparisonShare(id: string, patch: { enabled?: boolean; expiresAt?: string | null }, now = new Date()): Promise<ShareOutcome> {
  const cur = await load(id);
  if (!cur) return { ok: false, status: 404, error: "Not found" };
  const set: Record<string, unknown> = {};
  const unset: Record<string, 1> = {};
  if (patch.expiresAt !== undefined) {
    if (patch.expiresAt === null) unset.expiresAt = 1;
    else {
      const at = new Date(patch.expiresAt);
      if (at.getTime() <= now.getTime()) return { ok: false, status: 400, error: "The expiry must be in the future." };
      if (at.getTime() - now.getTime() > MAX_EXPIRY_MS) return { ok: false, status: 400, error: "The expiry can be at most 5 years ahead." };
      set.expiresAt = at;
    }
  }
  if (patch.enabled !== undefined) {
    if (patch.enabled && cur.revokedAt) return { ok: false, status: 409, error: "A revoked link cannot be turned back on. Regenerate the link to get a new one." };
    set.enabled = patch.enabled;
  }
  await BeforeAfterShare.updateOne({ _id: id }, { ...(Object.keys(set).length ? { $set: set } : {}), ...(Object.keys(unset).length ? { $unset: unset } : {}) });
  await logActivity({ action: "comparison.share.updated", targetType: "comparison", targetId: id, summary: "Updated the before/after link" });
  return { ok: true, share: toView((await load(id))!, now) };
}

export async function regenerateComparisonShare(id: string, now = new Date()): Promise<ShareOutcome> {
  if (!(await load(id))) return { ok: false, status: 404, error: "Not found" };
  await BeforeAfterShare.updateOne({ _id: id }, { $set: { slug: crypto.randomBytes(16).toString("base64url"), enabled: true, regeneratedAt: now }, $unset: { revokedAt: 1 } });
  await logActivity({ action: "comparison.share.regenerated", targetType: "comparison", targetId: id, summary: "Regenerated the before/after link. The old link no longer works." });
  return { ok: true, share: toView((await load(id))!, now) };
}

export async function revokeComparisonShare(id: string, now = new Date()): Promise<ShareOutcome> {
  if (!(await load(id))) return { ok: false, status: 404, error: "Not found" };
  await BeforeAfterShare.updateOne({ _id: id }, { $set: { enabled: false, revokedAt: now } });
  await logActivity({ action: "comparison.share.revoked", targetType: "comparison", targetId: id, summary: "Revoked the before/after link" });
  return { ok: true, share: toView((await load(id))!, now) };
}

/**
 * Revoking an audit's report link also revokes every live before/after link that shows that audit, because
 * those pages serve the same findings and screenshot. Returns how many links were revoked. Regenerating the
 * audit link does not bring them back: each is regenerated on its own.
 */
export async function revokeComparisonsForAudits(auditIds: string[], now = new Date()): Promise<number> {
  if (auditIds.length === 0) return 0;
  const update = () => BeforeAfterShare.updateMany({ $or: [{ fromAuditId: { $in: auditIds } }, { toAuditId: { $in: auditIds } }], revokedAt: { $exists: false } }, { $set: { enabled: false, revokedAt: now } });
  const res = await update().catch(() => update());
  if (res.modifiedCount > 0) await logActivity({ action: "comparison.share.revoked", targetType: "audit", targetId: auditIds.length === 1 ? auditIds[0] : "", summary: `Revoked ${res.modifiedCount} before/after link${res.modifiedCount === 1 ? "" : "s"} together with the report link` });
  return res.modifiedCount;
}

export const getComparisonShare = async (id: string) => {
  const d = await load(id);
  return d ? toView(d) : null;
};
