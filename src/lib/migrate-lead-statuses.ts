import { LEAD_STATUSES } from "@/models/Lead";
import { Lead } from "@/models/Lead";

// Prepares leads saved before phase 2 for the new fields. The new status set is a superset of the old one,
// so NO status is ever rewritten. Rules:
//  - only fills a field that is missing (the update filter repeats the check, so a concurrent edit is never overwritten);
//  - idempotent: a second run finds nothing to do;
//  - dry run unless apply is true;
//  - a lead whose stored status is not in the known set is reported and left untouched.
// Fills: source = "enquiry", and a one-entry statusHistory ({current status, createdAt, note}) so the history
// view starts from what is known. Nothing else is invented.
export type LeadMigrationReport = {
  scanned: number;
  changed: number;
  fields: { source: number; statusHistory: number };
  unknownStatus: { id: string; status: string }[];
  applied: boolean;
};

export async function migrateLeadStatuses(opts: { apply: boolean }): Promise<LeadMigrationReport> {
  const report: LeadMigrationReport = { scanned: 0, changed: 0, fields: { source: 0, statusHistory: 0 }, unknownStatus: [], applied: opts.apply };
  const cursor = Lead.find({ $or: [{ source: { $exists: false } }, { statusHistory: { $exists: false } }, { statusHistory: { $size: 0 } }] })
    .select("source status statusHistory createdAt")
    .lean()
    .cursor();
  for await (const l of cursor) {
    report.scanned++;
    const status = l.status as string;
    const known = (LEAD_STATUSES as readonly string[]).includes(status);
    if (!known) report.unknownStatus.push({ id: String(l._id), status });
    const needSource = l.source === undefined || l.source === null;
    const needHistory = known && (!l.statusHistory || l.statusHistory.length === 0);
    if (!needSource && !needHistory) continue;
    report.changed++;
    if (needSource) report.fields.source++;
    if (needHistory) report.fields.statusHistory++;
    if (!opts.apply) continue;
    if (needSource) await Lead.collection.updateOne({ _id: l._id, source: { $exists: false } }, { $set: { source: "enquiry" } });
    if (needHistory) {
      await Lead.collection.updateOne(
        { _id: l._id, $or: [{ statusHistory: { $exists: false } }, { statusHistory: { $size: 0 } }] },
        { $set: { statusHistory: [{ status, at: l.createdAt, note: "Recorded by migration" }] } },
      );
    }
  }
  return report;
}
