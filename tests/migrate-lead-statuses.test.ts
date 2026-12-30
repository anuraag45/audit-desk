import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "./db-helper";
import { migrateLeadStatuses } from "@/lib/migrate-lead-statuses";
import { Lead } from "@/models/Lead";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(clearAll);

// FIXTURE: leads as saved before phase 2, inserted around Mongoose so no default is applied.
const raw = (status: string, extra: object = {}) =>
  Lead.collection.insertOne({ auditId: new mongoose.Types.ObjectId(), contactName: `FIXTURE ${status}`, email: `${status}@example.test`, checkIds: [], status, notes: "", createdAt: new Date("2026-02-01T00:00:00Z"), updatedAt: new Date("2026-02-01T00:00:00Z"), ...extra });
const snapshot = async () => JSON.stringify(await Lead.collection.find({}).sort({ _id: 1 }).toArray());

describe("migrate-lead-statuses", () => {
  it("dry run reports what it would do and writes nothing", async () => {
    await raw("won");
    await raw("contacted");
    const before = await snapshot();
    const r = await migrateLeadStatuses({ apply: false });
    expect(r).toMatchObject({ scanned: 2, changed: 2, applied: false, fields: { source: 2, statusHistory: 2 } });
    expect(await snapshot()).toBe(before);
  });
  it("apply fills only the missing fields and never rewrites a status", async () => {
    for (const s of ["new", "contacted", "replied", "won", "lost"]) await raw(s);
    const r = await migrateLeadStatuses({ apply: true });
    expect(r).toMatchObject({ scanned: 5, changed: 5, applied: true });
    const docs = await Lead.collection.find({}).toArray();
    expect(docs.map((d) => d.status).sort()).toEqual(["contacted", "lost", "new", "replied", "won"]);
    for (const d of docs) {
      expect(d.source).toBe("enquiry");
      expect(d.statusHistory).toEqual([{ status: d.status, at: new Date("2026-02-01T00:00:00Z"), note: "Recorded by migration" }]);
    }
  });
  it("is idempotent: the second run finds nothing and changes nothing", async () => {
    await raw("replied");
    await migrateLeadStatuses({ apply: true });
    const after = await snapshot();
    const again = await migrateLeadStatuses({ apply: true });
    expect(again).toMatchObject({ scanned: 0, changed: 0 });
    expect(await snapshot()).toBe(after);
  });
  it("never overwrites an existing source or history", async () => {
    const history = [{ status: "contacted", at: new Date("2026-03-01T00:00:00Z"), note: "owner wrote this" }];
    await raw("contacted", { source: "manual", statusHistory: history });
    await raw("new", { source: "manual" }); // has a source but no history
    const r = await migrateLeadStatuses({ apply: true });
    expect(r.fields).toEqual({ source: 0, statusHistory: 1 });
    const docs = await Lead.collection.find({}).sort({ status: 1 }).toArray();
    expect(docs.find((d) => d.status === "contacted")).toMatchObject({ source: "manual", statusHistory: history });
    expect(docs.find((d) => d.status === "new")!.source).toBe("manual");
  });
  it("reports a status it does not know and leaves that lead untouched", async () => {
    const { insertedId } = await raw("mystery");
    const r = await migrateLeadStatuses({ apply: true });
    expect(r.unknownStatus).toEqual([{ id: String(insertedId), status: "mystery" }]);
    const doc = await Lead.collection.findOne({ _id: insertedId });
    expect(doc!.status).toBe("mystery");
    expect(doc!.statusHistory).toBeUndefined();
  });
  it("legacy leads work in the app without ever running the migration", async () => {
    await raw("replied");
    const lead = await Lead.findOne({ status: "replied" });
    lead!.status = "qualified";
    await lead!.save();
    expect((await Lead.findOne({ status: "qualified" }))!.source).toBe("enquiry");
  });
});
