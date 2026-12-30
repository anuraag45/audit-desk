import { Types } from "mongoose";
import { shareLabel, type ShareLabel } from "@/lib/share";
import { Audit } from "@/models/Audit";
import { Lead } from "@/models/Lead";

export type DetailCheck = { id: string; status: "pass" | "fail" | "unknown"; evidence: string; recommendation: string; service: string };
export type HistoryItem = { id: string; businessName: string; createdAt: Date; status: string; speedScore: number | null; passCount: number; failCount: number; unknownCount: number; archived: boolean };

export type AuditDetail = {
  id: string;
  slug: string;
  businessName: string;
  url: string;
  finalUrl: string;
  vertical: string;
  status: string;
  speedState: string;
  speedScore: number | null;
  checks: DetailCheck[];
  privateNotes: string;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
  share: { label: ShareLabel; expiresAt: Date | null; revoked: boolean };
  hasFinalShot: boolean;
  /** Age of the audit at read time, used to tell a running speed test from a stalled one. */
  ageMs: number;
  history: HistoryItem[];
  leads: { id: string; contactName: string; email: string; status: string; createdAt: Date }[];
};

const isImage = (path: string) => ({
  $and: [{ $eq: [{ $type: path }, "string"] }, { $regexMatch: { input: { $ifNull: [path, ""] }, regex: /^data:image\/(jpeg|png|webp);base64,/ } }],
});

// One audit for the private detail page. The megabyte screenshots are dropped inside the database and only
// a flag is returned; the image itself is served by the existing /r/[slug]/screenshot route (no copy kept here).
export async function getAuditDetail(id: string, now = new Date()): Promise<AuditDetail | null> {
  const [a] = await Audit.aggregate([
    { $match: { _id: new Types.ObjectId(id) } },
    { $limit: 1 },
    { $addFields: { hasFinalShot: isImage("$psi.finalScreenshot") } },
    { $project: { psi: 0, aiCrawlers: 0, extended: 0 } },
  ]);
  if (!a) return null;

  const root = a.rootAuditId ?? a._id;
  const [chain, leads] = await Promise.all([
    Audit.find({ $or: [{ _id: root }, { rootAuditId: root }] })
      .sort({ createdAt: -1 })
      .limit(50)
      .select("businessName createdAt status speedScore passCount failCount unknownCount archivedAt checks.status")
      .lean(),
    Lead.find({ auditId: a._id }).sort({ createdAt: -1 }).limit(50).select("contactName email status createdAt").lean(),
  ]);
  const count = (c: { status: string }[] | undefined, s: string) => (c ?? []).filter((x) => x.status === s).length;

  return {
    id: String(a._id),
    slug: a.slug,
    businessName: a.businessName,
    url: a.url,
    finalUrl: a.finalUrl ?? "",
    vertical: a.vertical,
    status: a.status,
    speedState: a.speedState,
    speedScore: typeof a.speedScore === "number" ? a.speedScore : null,
    checks: (a.checks ?? []) as DetailCheck[],
    privateNotes: a.privateNotes ?? "",
    createdAt: a.createdAt,
    updatedAt: a.updatedAt ?? a.createdAt,
    archivedAt: a.archivedAt ?? null,
    share: { label: shareLabel(a.share, now), expiresAt: a.share?.expiresAt ?? null, revoked: !!a.share?.revokedAt },
    hasFinalShot: !!a.hasFinalShot,
    ageMs: now.getTime() - a.createdAt.getTime(),
    history: chain.map((h) => ({
      id: String(h._id),
      businessName: h.businessName as string,
      createdAt: h.createdAt as Date,
      status: h.status as string,
      speedScore: typeof h.speedScore === "number" ? h.speedScore : null,
      passCount: (h.passCount as number | undefined) ?? count(h.checks as { status: string }[], "pass"),
      failCount: (h.failCount as number | undefined) ?? count(h.checks as { status: string }[], "fail"),
      unknownCount: (h.unknownCount as number | undefined) ?? count(h.checks as { status: string }[], "unknown"),
      archived: !!h.archivedAt,
    })),
    leads: leads.map((l) => ({ id: String(l._id), contactName: l.contactName as string, email: l.email as string, status: l.status as string, createdAt: l.createdAt as Date })),
  };
}
