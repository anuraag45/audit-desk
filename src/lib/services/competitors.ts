import { Types } from "mongoose";
import { buildFindings, buildTable, MAX_COMPETITORS, type Findings, type Subject, type Table } from "@/lib/audit-v2/competitors";
import { sameSite } from "@/lib/audit-v2/crawl";
import { loadDocs, toSide, type Doc } from "@/lib/services/compare";
import { normaliseUrl } from "@/lib/url-normalise";
import { Audit } from "@/models/Audit";

export { MAX_COMPETITORS };

const subjectOf = (d: Doc): Subject => {
  const side = toSide(d);
  return { id: side.id, businessName: d.businessName, url: d.finalUrl || d.url, checks: side.checks, psiMobile: side.psiMobile, psiDesktop: side.psiDesktop, speedScore: side.speedScore };
};

export type CompetitorRow = { id: string; businessName: string; url: string; status: string; speedState: string; hasExtended: boolean; hasMobileMetrics: boolean };
export type CompetitorView = { audit: { id: string; businessName: string; url: string }; competitors: CompetitorRow[]; table: Table; findings: { competitor: string; competitorId: string; findings: Findings }[]; remaining: number };

export async function competitorIds(auditId: string): Promise<string[]> {
  const rows = await Audit.find({ competitorOf: auditId, archivedAt: null }).sort({ createdAt: 1 }).limit(MAX_COMPETITORS + 1).select("_id").lean<{ _id: Types.ObjectId }[]>();
  return rows.map((r) => String(r._id));
}

export async function competitorView(auditId: string): Promise<CompetitorView | null> {
  const ids = [auditId, ...(await competitorIds(auditId))];
  const docs = await loadDocs(ids);
  const mine = docs.find((d) => String(d._id) === auditId);
  if (!mine) return null;
  const others = ids.slice(1).map((i) => docs.find((d) => String(d._id) === i)).filter((d): d is Doc => !!d);
  const subjects = [subjectOf(mine), ...others.map(subjectOf)];
  const extra = await Audit.find({ _id: { $in: others.map((o) => o._id) } }).select("status speedState extendedAt").lean<{ _id: Types.ObjectId; status: string; speedState: string; extendedAt?: Date }[]>();
  return {
    audit: { id: auditId, businessName: mine.businessName, url: mine.finalUrl || mine.url },
    competitors: others.map((o, i) => {
      const e = extra.find((x) => String(x._id) === String(o._id));
      return { id: String(o._id), businessName: o.businessName, url: o.finalUrl || o.url, status: e?.status ?? "complete", speedState: e?.speedState ?? "pending", hasExtended: !!e?.extendedAt, hasMobileMetrics: !!subjects[i + 1].psiMobile };
    }),
    table: buildTable(subjects),
    findings: others.map((o, i) => ({ competitor: o.businessName, competitorId: String(o._id), findings: buildFindings(subjects[0], subjects[i + 1]) })),
    remaining: Math.max(0, MAX_COMPETITORS - others.length),
  };
}

export type AddCheck = { ok: true; vertical: string } | { ok: false; status: 404 | 409; error: string };

/** Pre-flight for adding a competitor: at most 3, not the audited site itself, not added twice. */
export async function canAddCompetitor(auditId: string, url: string): Promise<AddCheck> {
  const audit = await Audit.findById(auditId).select("url finalUrl status vertical competitorOf").lean<{ url: string; finalUrl?: string; status: string; vertical: string; competitorOf?: unknown } | null>();
  if (!audit) return { ok: false, status: 404, error: "Not found" };
  if (audit.competitorOf) return { ok: false, status: 409, error: "A competitor audit cannot have competitors of its own." };
  if (audit.status !== "complete") return { ok: false, status: 409, error: "The audit has not finished yet." };
  if (sameSite(url, audit.finalUrl || audit.url) || sameSite(url, audit.url)) return { ok: false, status: 409, error: "That is the audited website itself. Enter a different website." };
  const existing = await Audit.find({ competitorOf: auditId, archivedAt: null }).select("url normalizedUrl").lean<{ url: string; normalizedUrl?: string }[]>();
  if (existing.length >= MAX_COMPETITORS) return { ok: false, status: 409, error: `An audit can have at most ${MAX_COMPETITORS} competitors. Remove one from the table first.` };
  const n = normaliseUrl(url);
  if (n && existing.some((e) => (e.normalizedUrl ?? normaliseUrl(e.url)) === n)) return { ok: false, status: 409, error: "That competitor is already in the table." };
  return { ok: true, vertical: audit.vertical };
}
