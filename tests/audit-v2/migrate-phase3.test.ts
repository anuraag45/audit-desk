import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startDb, stopDb } from "../db-helper";
import { migratePhase3 } from "@/lib/migrate-phase3";
import { Audit } from "@/models/Audit";

beforeAll(startDb);
afterAll(stopDb);

describe("migratePhase3", () => {
  it("dry run reports missing indexes and changes nothing; apply creates them; second apply is a no-op", async () => {
    const legacy = await Audit.collection.insertOne({ slug: "x".repeat(22), url: "https://old.example.test/", businessName: "FIXTURE legacy", checks: [], status: "complete" });
    // Mongoose builds indexes on its own at startup; drop them to stand in for an existing production database.
    await Audit.init();
    await Audit.collection.dropIndexes();
    const listNames = async () => (await Audit.collection.listIndexes().toArray()).map((i) => String(i.name)).sort();
    const before = await listNames();
    const dry = await migratePhase3({ apply: false });
    expect(dry.applied).toBe(false);
    expect(dry.missingTotal).toBeGreaterThan(0);
    expect(await Audit.collection.countDocuments()).toBe(1);
    expect(await listNames()).toEqual(before); // a dry run creates nothing

    const applied = await migratePhase3({ apply: true });
    expect(applied.missingTotal).toBe(dry.missingTotal);
    const names = (await Audit.collection.listIndexes().toArray()).map((i) => i.name);
    expect(names).toEqual(expect.arrayContaining(["competitorOf_1", "scheduleId_1_scheduledFor_1"]));
    expect((await migratePhase3({ apply: true })).missingTotal).toBe(0);
    // The legacy document is untouched.
    expect(await Audit.collection.findOne({ _id: legacy.insertedId })).toMatchObject({ businessName: "FIXTURE legacy" });
  });
});
