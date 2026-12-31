import type { Model } from "mongoose";
import { Audit } from "@/models/Audit";
import { AuditPage } from "@/models/AuditPage";
import { AuditRun } from "@/models/AuditRun";
import { BeforeAfterShare } from "@/models/BeforeAfterShare";
import { ScheduledAudit } from "@/models/ScheduledAudit";

// Phase 3 changes are additive: new optional fields on Audit (read as absent on old audits) and new
// collections. The only thing to do on an existing database is create the new indexes. No document is
// read for changes, written, or removed, and existing indexes are never dropped (createIndexes only adds).
// Idempotent. Dry run unless apply is true. Back up the database before --apply anyway.
export type IndexReport = { model: string; missing: string[] };
export type Phase3Report = { applied: boolean; models: IndexReport[]; missingTotal: number };

const indexName = (keys: Record<string, unknown>) => Object.entries(keys).map(([k, v]) => `${k}_${v}`).join("_");

// Models are passed in so a later feature can add its own without editing this function.
export const PHASE3_MODELS: Model<unknown>[] = [Audit, AuditRun, AuditPage, BeforeAfterShare, ScheduledAudit] as unknown as Model<unknown>[];

export async function migratePhase3({ apply, models = PHASE3_MODELS }: { apply: boolean; models?: Model<unknown>[] }): Promise<Phase3Report> {
  const out: IndexReport[] = [];
  for (const m of models) {
    let existing: string[] = [];
    try {
      existing = (await m.collection.listIndexes().toArray()).map((i) => String(i.name));
    } catch {
      existing = []; // collection does not exist yet
    }
    const wanted = m.schema.indexes().map(([keys, opts]) => (opts?.name as string | undefined) ?? indexName(keys as Record<string, unknown>));
    const missing = wanted.filter((n) => !existing.includes(n));
    if (apply && missing.length > 0) await m.createIndexes();
    out.push({ model: m.modelName, missing });
  }
  return { applied: apply, models: out, missingTotal: out.reduce((n, r) => n + r.missing.length, 0) };
}
