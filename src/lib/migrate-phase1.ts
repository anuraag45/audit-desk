import { normaliseUrl } from "@/lib/url-normalise";
import { Audit } from "@/models/Audit";

// Backfill of the phase 1 derived fields on audits saved before phase 1. Rules:
//  - only fills a field that is missing (undefined or null); an existing value is never overwritten;
//  - idempotent: a second run finds nothing to do;
//  - dry run unless apply is true;
//  - speedScore is taken only from the stored speed check evidence ("mobile performance score N/100"),
//    which is real PageSpeed output. When it is not there the field stays unset (unknown, not zero).
export type MigrationReport = {
  scanned: number;
  changed: number;
  fields: { counts: number; normalizedUrl: number; speedScore: number };
  applied: boolean;
};

const SCORE = /mobile performance score (\d{1,3})\/100/;
const missing = (v: unknown) => v === undefined || v === null;

type Doc = {
  _id: unknown;
  url?: string;
  checks?: { id: string; status: string; evidence?: string }[];
  passCount?: number | null;
  failCount?: number | null;
  unknownCount?: number | null;
  normalizedUrl?: string | null;
  host?: string | null;
  speedScore?: number | null;
};

export function planAuditMigration(a: Doc): Record<string, unknown> {
  const set: Record<string, unknown> = {};
  const checks = a.checks ?? [];
  const n = (st: string) => checks.filter((c) => c.status === st).length;
  if (missing(a.passCount)) set.passCount = n("pass");
  if (missing(a.failCount)) set.failCount = n("fail");
  if (missing(a.unknownCount)) set.unknownCount = n("unknown");
  if (missing(a.normalizedUrl) && a.url) {
    const norm = normaliseUrl(a.url);
    if (norm) {
      set.normalizedUrl = norm;
      if (missing(a.host)) set.host = new URL(norm).host;
    }
  }
  if (missing(a.speedScore)) {
    const speed = checks.find((c) => c.id === "speed");
    const m = speed && speed.status !== "unknown" ? SCORE.exec(speed.evidence ?? "") : null;
    const v = m ? Number(m[1]) : NaN;
    if (Number.isInteger(v) && v >= 0 && v <= 100) set.speedScore = v;
  }
  return set;
}

export async function migratePhase1(opts: { apply: boolean }): Promise<MigrationReport> {
  const report: MigrationReport = { scanned: 0, changed: 0, fields: { counts: 0, normalizedUrl: 0, speedScore: 0 }, applied: opts.apply };
  const cursor = Audit.find({
    $or: ["passCount", "failCount", "unknownCount", "normalizedUrl", "host", "speedScore"].map((f) => ({ [f]: { $in: [null] } })),
  })
    .select("url checks passCount failCount unknownCount normalizedUrl host speedScore")
    .lean()
    .cursor();
  for await (const a of cursor) {
    report.scanned++;
    const set = planAuditMigration(a as unknown as Doc);
    if (Object.keys(set).length === 0) continue;
    report.changed++;
    if ("failCount" in set || "passCount" in set || "unknownCount" in set) report.fields.counts++;
    if ("normalizedUrl" in set) report.fields.normalizedUrl++;
    if ("speedScore" in set) report.fields.speedScore++;
    if (opts.apply) {
      // Filter repeats "still missing" per field so a concurrent write is never overwritten.
      const filter: Record<string, unknown> = { _id: a._id };
      for (const k of Object.keys(set)) filter[k] = { $in: [null] };
      await Audit.collection.updateOne(filter, { $set: set });
    }
  }
  return report;
}
