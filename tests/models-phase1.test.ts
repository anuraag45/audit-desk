import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "./db-helper";
import { Audit } from "@/models/Audit";
import { User } from "@/models/User";
import { AgencySettings } from "@/models/AgencySettings";
import { ActivityLog } from "@/models/ActivityLog";
import { Notification } from "@/models/Notification";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(clearAll);

// FIXTURE: a document shaped like one saved before phase 1 (no new fields, no updatedAt).
const legacyAudit = {
  slug: "legacySlugLegacySlug01",
  url: "https://old.example/",
  businessName: "FIXTURE legacy",
  vertical: "dental",
  checks: [{ id: "meta", status: "pass" }],
  status: "complete",
  speedState: "done",
  createdAt: new Date("2026-01-01T00:00:00Z"),
};

describe("Audit compatibility", () => {
  it("reads a legacy document with safe defaults: public, not archived, no invented score", async () => {
    await Audit.collection.insertOne({ ...legacyAudit });
    const lean = await Audit.findOne({ slug: legacyAudit.slug }).lean();
    expect(lean!.share?.enabled).not.toBe(false); // lean skips defaults: absence must mean public
    const a = await Audit.findOne({ slug: legacyAudit.slug }); // hydrated: defaults applied
    expect(a).toBeTruthy();
    expect(a!.share?.enabled).toBe(true);
    expect(a!.share?.revokedAt).toBeUndefined();
    expect(a!.archivedAt ?? null).toBeNull();
    expect(a!.speedScore).toBeUndefined();
    expect(a!.privateNotes).toBe("");
    expect(lean!.updatedAt).toBeUndefined();
  });

  it("matches the active-audit filter even without archivedAt in the stored document", async () => {
    await Audit.collection.insertOne({ ...legacyAudit });
    expect(await Audit.countDocuments({ archivedAt: null })).toBe(1);
  });

  it("derives normalizedUrl, host and check counts on create, and keeps unknown separate from fail", async () => {
    const a = await Audit.create({
      url: "http://WWW.Example.com/Shop/?utm_source=x",
      businessName: "FIXTURE new",
      checks: [
        { id: "meta", status: "pass" },
        { id: "crawl", status: "fail" },
        { id: "schema", status: "unknown" },
        { id: "speed", status: "unknown" },
      ],
    });
    expect(a.normalizedUrl).toBe("https://example.com/Shop");
    expect(a.host).toBe("example.com");
    expect([a.passCount, a.failCount, a.unknownCount]).toEqual([1, 1, 2]);
    expect(a.updatedAt).toBeInstanceOf(Date);
    expect(a.share.enabled).toBe(true);
    expect(a.extended).toEqual([]);
  });

  it("recomputes counts when checks change on save", async () => {
    const a = await Audit.create({ url: "https://a.example", businessName: "FIXTURE a", checks: [{ id: "speed", status: "unknown" }] });
    a.checks[0].status = "fail";
    await a.save();
    expect([a.failCount, a.unknownCount]).toEqual([1, 0]);
  });

  it("bounds the notes, the score and the extended array", async () => {
    await expect(Audit.create({ url: "https://a.example", businessName: "x", privateNotes: "n".repeat(5001) })).rejects.toThrow(/privateNotes/);
    await expect(Audit.create({ url: "https://a.example", businessName: "x", speedScore: 101 })).rejects.toThrow(/speedScore/);
    await expect(Audit.create({ url: "https://a.example", businessName: "x", extended: Array.from({ length: 81 }, () => ({})) })).rejects.toThrow(/extended/);
  });

  it("creates the documented indexes", async () => {
    const keys = (await Audit.collection.indexes()).map((i) => JSON.stringify(i.key));
    for (const k of [
      { archivedAt: 1, createdAt: -1 },
      { normalizedUrl: 1, createdAt: -1 },
      { rootAuditId: 1, createdAt: -1 },
      { status: 1, createdAt: -1 },
      { speedScore: 1 },
      { failCount: 1 },
    ]) {
      expect(keys).toContain(JSON.stringify(k));
    }
  });
});

describe("User", () => {
  it("defaults displayName and sessionVersion, also for a legacy document", async () => {
    await User.collection.insertOne({ email: "old@x.com", passwordHash: "h" });
    const u = await User.findOne({ email: "old@x.com" }); // hydrated: lean() would skip schema defaults
    expect(u!.sessionVersion).toBe(0);
    expect(u!.displayName).toBe("");
  });
});

describe("AgencySettings", () => {
  it("is a singleton with documented defaults", async () => {
    const s = await AgencySettings.create({});
    expect([s.key, s.currency, s.timeZone]).toEqual(["agency", "USD", "UTC"]);
    await expect(AgencySettings.create({})).rejects.toThrow(/duplicate key/);
  });
  it("limits contact lines to five and the logo to 200 KB", async () => {
    await expect(AgencySettings.create({ key: "x", branding: { contactLines: ["1", "2", "3", "4", "5", "6"] } })).rejects.toThrow();
    await expect(AgencySettings.create({ key: "y", logo: { mime: "image/png", dataBase64: "AA==", bytes: 200 * 1024 + 1 } })).rejects.toThrow(/bytes/);
  });
});

describe("Notification", () => {
  it("rejects a second notification with the same dedupeKey but allows many without one", async () => {
    await Notification.create({ type: "new_lead", title: "a", dedupeKey: "lead:1" });
    await expect(Notification.create({ type: "new_lead", title: "b", dedupeKey: "lead:1" })).rejects.toThrow(/duplicate key/);
    await Notification.create({ type: "audit_failed", title: "c" });
    await Notification.create({ type: "audit_failed", title: "d" });
    expect(await Notification.countDocuments()).toBe(3);
  });
  it("has a TTL index on expireAt and an unread index", async () => {
    const idx = await Notification.collection.indexes();
    expect(idx.find((i) => JSON.stringify(i.key) === JSON.stringify({ expireAt: 1 }))?.expireAfterSeconds).toBe(0);
    expect(idx.some((i) => JSON.stringify(i.key) === JSON.stringify({ readAt: 1, createdAt: -1 }))).toBe(true);
  });
});

describe("ActivityLog", () => {
  it("stores short entries and expires them after 365 days", async () => {
    await ActivityLog.create({ action: "audit.created", summary: "FIXTURE" });
    await expect(ActivityLog.create({ action: "x", summary: "s".repeat(201) })).rejects.toThrow(/summary/);
    const idx = await ActivityLog.collection.indexes();
    expect(idx.find((i) => JSON.stringify(i.key) === JSON.stringify({ createdAt: -1 }))?.expireAfterSeconds).toBe(60 * 60 * 24 * 365);
  });
});

it("registers every phase 1 model", () => {
  for (const m of ["AgencySettings", "Notification", "ActivityLog"]) expect(mongoose.models[m]).toBeTruthy();
});
