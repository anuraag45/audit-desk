import { Types } from "mongoose";
import { toRichChecks } from "@/lib/audit-v2/adapter";
import { compare, historyPoints, sameBusiness, type CompareSide, type Comparison, type HistoryPoint } from "@/lib/audit-v2/compare";
import { withPsiDefaults, type PsiMetrics } from "@/lib/audit-v2/psi-metrics";
import { readExtended } from "@/lib/audit-v2/types";
import { shareLabel, type ShareLabel } from "@/lib/share";
import { Audit } from "@/models/Audit";

export type Doc = {
  _id: Types.ObjectId;
  slug: string;
  businessName: string;
  url: string;
  normalizedUrl?: string;
  host?: string;
  finalUrl?: string;
  createdAt: Date;
  checks: never[];
  extended?: unknown;
  extendedAt?: Date;
  scoreVersion?: string;
  auditScore?: number;
  speedScore?: number;
  psiMetrics?: PsiMetrics;
  psiMetricsDesktop?: PsiMetrics;
  psi?: { fetchedAt?: string } | null;
  share?: Parameters<typeof shareLabel>[0];
  competitorOf?: Types.ObjectId;
  hasFinalShot?: boolean;
};

// Everything except the megabyte screenshots, which are reduced to a flag inside the database.
const isImage = (path: string) => ({ $and: [{ $eq: [{ $type: path }, "string"] }, { $regexMatch: { input: { $ifNull: [path, ""] }, regex: /^data:image\/(jpeg|png|webp);base64,/ } }] });
export async function loadDocs(ids: string[]): Promise<Doc[]> {
  return Audit.aggregate<Doc>([
    { $match: { _id: { $in: ids.map((i) => new Types.ObjectId(i)) } } },
    { $addFields: { hasFinalShot: isImage("$psi.finalScreenshot") } },
    { $project: { slug: 1, businessName: 1, url: 1, normalizedUrl: 1, host: 1, finalUrl: 1, createdAt: 1, checks: 1, extended: 1, extendedAt: 1, scoreVersion: 1, auditScore: 1, speedScore: 1, psiMetrics: 1, psiMetricsDesktop: 1, "psi.fetchedAt": 1, share: 1, competitorOf: 1, hasFinalShot: 1 } },
  ]);
}

export const toSide = (d: Doc): CompareSide => ({
  id: String(d._id),
  createdAt: d.createdAt,
  finalUrl: d.finalUrl || d.url,
  checks: [...toRichChecks({ checks: d.checks, createdAt: d.createdAt, psi: d.psi }), ...readExtended(d.extended)],
  hasExtended: !!d.extendedAt,
  scoreVersion: d.scoreVersion ?? null,
  auditScore: typeof d.auditScore === "number" ? d.auditScore : null,
  psiMobile: withPsiDefaults(d.psiMetrics),
  psiDesktop: withPsiDefaults(d.psiMetricsDesktop),
  speedScore: typeof d.speedScore === "number" ? d.speedScore : null,
});

export type AuditMeta = { id: string; slug: string; businessName: string; createdAt: Date; finalUrl: string; hasFinalShot: boolean; shareLabel: ShareLabel };
export type CompareOutcome =
  | { ok: true; comparison: Comparison; before: AuditMeta; after: AuditMeta; history: HistoryPoint[]; businessName: string }
  | { ok: false; status: 400 | 404 | 409; error: string; reasons?: string[] };

const meta = (d: Doc): AuditMeta => ({ id: String(d._id), slug: d.slug, businessName: d.businessName, createdAt: d.createdAt, finalUrl: d.finalUrl || d.url, hasFinalShot: !!d.hasFinalShot, shareLabel: shareLabel(d.share) });

/** The gate shared by the private page, the API and the public link: two different audits of one business. Competitor audits are never compared with the audit they were made for. */
export function gate(a: Doc, b: Doc): string | null {
  if (String(a._id) === String(b._id)) return "Pick two different audits.";
  if (a.competitorOf || b.competitorOf) return "Competitor audits belong to another business and are not compared over time.";
  if (!sameBusiness({ id: String(a._id), url: a.normalizedUrl || a.url }, { id: String(b._id), url: b.normalizedUrl || b.url })) return "These audits are for different websites. Only two audits of the same business can be compared.";
  return null;
}

export async function compareAudits(idA: string, idB: string): Promise<CompareOutcome> {
  const docs = await loadDocs([idA, idB]);
  const a = docs.find((d) => String(d._id) === idA);
  const b = docs.find((d) => String(d._id) === idB);
  if (!a || !b) return { ok: false, status: 404, error: "Not found" };
  const refused = gate(a, b);
  if (refused) return { ok: false, status: 409, error: "incompatible", reasons: [refused] };
  const comparison = compare(toSide(a), toSide(b));
  const [early, late] = comparison.before.id === String(a._id) ? [a, b] : [b, a];

  // History of the business: every non-competitor audit of the same host, newest 20.
  const host = late.host || (late.normalizedUrl ? new URL(late.normalizedUrl).host : "");
  const chain = host ? await Audit.find({ host, competitorOf: { $exists: false } }).sort({ createdAt: -1 }).limit(20).select("_id").lean<{ _id: Types.ObjectId }[]>() : [];
  const chainDocs = chain.length ? await loadDocs(chain.map((c) => String(c._id))) : [];
  return { ok: true, comparison, before: meta(early), after: meta(late), history: historyPoints(chainDocs.map(toSide)), businessName: late.businessName };
}
