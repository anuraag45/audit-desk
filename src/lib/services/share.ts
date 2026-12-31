import crypto from "node:crypto";
import { logActivity } from "@/lib/activity";
import { shareLabel, type ShareLabel } from "@/lib/share";
import { revokeComparisonsForAudits } from "@/lib/services/comparison-share";
import { Audit } from "@/models/Audit";

export type ShareView = { slug: string; label: ShareLabel; enabled: boolean; expiresAt: string | null; revokedAt: string | null; regeneratedAt: string | null };
export type ShareOutcome = { ok: true; share: ShareView } | { ok: false; status: 400 | 404 | 409 | 503; error: string };

const MAX_EXPIRY_MS = 5 * 365 * 86_400_000;

type Doc = { slug: string; share?: { enabled?: boolean | null; expiresAt?: Date | null; revokedAt?: Date | null; regeneratedAt?: Date | null } | null };
const iso = (d?: Date | null) => (d ? d.toISOString() : null);
export const toShareView = (a: Doc, now = new Date()): ShareView => ({
  slug: a.slug,
  label: shareLabel(a.share, now),
  enabled: a.share?.enabled !== false && !a.share?.revokedAt,
  expiresAt: iso(a.share?.expiresAt),
  revokedAt: iso(a.share?.revokedAt),
  regeneratedAt: iso(a.share?.regeneratedAt),
});

const load = (id: string) => Audit.findById(id).select("slug share businessName").lean();

// Enable or disable the public link, set or clear its expiry. A revoked link stays off: regenerate instead.
export async function updateShare(id: string, patch: { enabled?: boolean; expiresAt?: string | null }, now = new Date()): Promise<ShareOutcome> {
  const audit = await load(id);
  if (!audit) return { ok: false, status: 404, error: "Not found" };
  const set: Record<string, unknown> = {};
  const unset: Record<string, 1> = {};
  if (patch.expiresAt !== undefined) {
    if (patch.expiresAt === null) unset["share.expiresAt"] = 1;
    else {
      const at = new Date(patch.expiresAt);
      if (at.getTime() <= now.getTime()) return { ok: false, status: 400, error: "The expiry must be in the future." };
      if (at.getTime() - now.getTime() > MAX_EXPIRY_MS) return { ok: false, status: 400, error: "The expiry can be at most 5 years ahead." };
      set["share.expiresAt"] = at;
    }
  }
  if (patch.enabled !== undefined) {
    if (patch.enabled && audit.share?.revokedAt) return { ok: false, status: 409, error: "A revoked link cannot be turned back on. Regenerate the link to get a new one." };
    set["share.enabled"] = patch.enabled;
  }
  await Audit.updateOne({ _id: id }, { ...(Object.keys(set).length ? { $set: set } : {}), ...(Object.keys(unset).length ? { $unset: unset } : {}) });
  await logActivity({
    action: "share.updated",
    targetType: "audit",
    targetId: id,
    summary: `Public link for ${audit.businessName}: ${[patch.enabled !== undefined ? (patch.enabled ? "turned on" : "turned off") : "", patch.expiresAt !== undefined ? (patch.expiresAt ? "expiry set" : "expiry cleared") : ""].filter(Boolean).join(", ")}`,
  });
  return { ok: true, share: toShareView((await load(id))!, now) };
}

// New unguessable slug: the old URL stops resolving at once. The link is switched on and any revoke mark is cleared.
export async function regenerateShare(id: string, now = new Date()): Promise<ShareOutcome> {
  const audit = await load(id);
  if (!audit) return { ok: false, status: 404, error: "Not found" };
  const slug = crypto.randomBytes(16).toString("base64url");
  await Audit.updateOne({ _id: id }, { $set: { slug, "share.enabled": true, "share.regeneratedAt": now }, $unset: { "share.revokedAt": 1 } });
  await logActivity({ action: "share.regenerated", targetType: "audit", targetId: id, summary: `Regenerated the public link for ${audit.businessName}. The old link no longer works.` });
  return { ok: true, share: toShareView((await load(id))!, now) };
}

export async function revokeShare(id: string, now = new Date()): Promise<ShareOutcome> {
  const audit = await load(id);
  if (!audit) return { ok: false, status: 404, error: "Not found" };
  try {
    await revokeComparisonsForAudits([id], now);
  } catch {
    return { ok: false, status: 503, error: "Some before/after links may still be public. Retry revoking the report link." };
  }
  await Audit.updateOne({ _id: id }, { $set: { "share.enabled": false, "share.revokedAt": now } });
  await logActivity({ action: "share.revoked", targetType: "audit", targetId: id, summary: `Revoked the public link for ${audit.businessName}. Before/after links that show it are revoked too.` });
  return { ok: true, share: toShareView((await load(id))!, now) };
}
