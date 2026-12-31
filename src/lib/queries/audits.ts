import type { PipelineStage } from "mongoose";
import type { AuditListQuery } from "@/lib/schemas";
import { shareLabel, type ShareLabel } from "@/lib/share";
import { addDays, parseDateInput, startOfLocalDay } from "@/lib/time-zone";
import { Audit } from "@/models/Audit";

export type AuditRow = {
  id: string;
  slug: string;
  businessName: string;
  url: string;
  vertical: string;
  status: string;
  speedState: string;
  passCount: number;
  failCount: number;
  unknownCount: number;
  speedScore: number | null;
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
  shareState: ShareLabel;
};

export type AuditList = { items: AuditRow[]; total: number; page: number; pageSize: number };

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function buildAuditFilter(q: AuditListQuery, timeZone: string): Record<string, unknown> {
  // Competitor audits (phase 3) belong to another audit's competitor table and are reached from there.
  const f: Record<string, unknown> = { competitorOf: { $exists: false } };
  if (q.archived === "active") f.archivedAt = null;
  else if (q.archived === "archived") f.archivedAt = { $ne: null };
  if (q.status) f.status = q.status;
  if (q.speed) f.speedState = q.speed;
  if (q.type) f.vertical = q.type;
  if (q.q) {
    const re = new RegExp(escapeRegex(q.q), "i");
    f.$or = [{ businessName: re }, { url: re }];
  }
  const from = parseDateInput(q.from);
  const to = parseDateInput(q.to);
  if (from || to) {
    const range: Record<string, Date> = {};
    if (from) range.$gte = startOfLocalDay(from, timeZone);
    if (to) range.$lt = startOfLocalDay(addDays(to, 1), timeZone); // "to" day is inclusive
    f.createdAt = range;
  }
  return f;
}

type Raw = {
  _id: unknown;
  slug: string;
  businessName: string;
  url: string;
  vertical: string;
  status: string;
  speedState: string;
  passCount?: number;
  failCount?: number;
  unknownCount?: number;
  speedScore?: number;
  checks?: { status: string }[];
  createdAt: Date;
  updatedAt?: Date;
  archivedAt?: Date | null;
  share?: { enabled?: boolean | null; expiresAt?: Date | null; revokedAt?: Date | null } | null;
};

// Rows saved before the denormalised counts existed compute them from the checks (status only is read).
function toRow(a: Raw, now: Date): AuditRow {
  const count = (s: string) => (a.checks ?? []).filter((c) => c.status === s).length;
  return {
    id: String(a._id),
    slug: a.slug,
    businessName: a.businessName,
    url: a.url,
    vertical: a.vertical,
    status: a.status,
    speedState: a.speedState,
    passCount: a.passCount ?? count("pass"),
    failCount: a.failCount ?? count("fail"),
    unknownCount: a.unknownCount ?? count("unknown"),
    speedScore: typeof a.speedScore === "number" ? a.speedScore : null,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt ?? a.createdAt,
    archivedAt: a.archivedAt ?? null,
    shareState: shareLabel(a.share, now),
  };
}

// Never selected: psi (megabytes), privateNotes, check evidence. Only check statuses are read.
const PROJECTION = "slug businessName url vertical status speedState passCount failCount unknownCount speedScore createdAt updatedAt archivedAt share checks.status";

export async function listAudits(q: AuditListQuery, timeZone: string, now = new Date()): Promise<AuditList> {
  const filter = buildAuditFilter(q, timeZone);
  const dir = q.order === "asc" ? 1 : -1;
  const skip = (q.page - 1) * q.pageSize;
  const total = await Audit.countDocuments(filter);

  let rows: Raw[];
  if (q.sort === "speedScore" || q.sort === "failCount") {
    // Rows without a value sort last in BOTH directions (a plain sort would put them first when ascending).
    const field = q.sort;
    const pipeline: PipelineStage[] = [
      { $match: filter },
      { $addFields: { _missing: { $cond: [{ $isNumber: `$${field}` }, 0, 1] } } },
      { $sort: { _missing: 1, [field]: dir, createdAt: -1, _id: -1 } },
      { $skip: skip },
      { $limit: q.pageSize },
      { $project: Object.fromEntries(PROJECTION.split(" ").map((k) => [k, 1])) },
    ];
    rows = (await Audit.aggregate(pipeline)) as Raw[];
  } else {
    const query = Audit.find(filter).select(PROJECTION).sort({ [q.sort]: dir, _id: dir }).skip(skip).limit(q.pageSize);
    if (q.sort === "businessName") query.collation({ locale: "en", strength: 2 });
    rows = (await query.lean()) as unknown as Raw[];
  }
  return { items: rows.map((r) => toRow(r, now)), total, page: q.page, pageSize: q.pageSize };
}
