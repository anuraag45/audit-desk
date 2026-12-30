import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "./db-helper";
import { Communication } from "@/models/Communication";
import { FollowUp } from "@/models/FollowUp";
import { Lead, LEAD_STATUSES } from "@/models/Lead";
import { Notification, NOTIFICATION_TYPES } from "@/models/Notification";
import { Prospect } from "@/models/Prospect";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(clearAll);

const keys = async (m: typeof Lead) => (await m.collection.indexes()).map((i) => Object.keys(i.key as object).join(","));

describe("Lead compatibility", () => {
  it("accepts every old and new status, in display order", () => {
    expect([...LEAD_STATUSES]).toEqual(["new", "contacted", "replied", "qualified", "proposal_sent", "negotiation", "won", "lost"]);
    for (const old of ["new", "contacted", "replied", "won", "lost"]) expect(LEAD_STATUSES).toContain(old);
  });
  it("reads a document saved before phase 2 and lets it be saved again", async () => {
    const auditId = new mongoose.Types.ObjectId();
    // FIXTURE: shaped like a pre-phase-2 lead, inserted around Mongoose so no default is applied.
    const { insertedId } = await Lead.collection.insertOne({ auditId, contactName: "FIXTURE Person", email: "p@example.test", checkIds: ["meta"], status: "replied", notes: "", createdAt: new Date("2026-01-01"), updatedAt: new Date("2026-01-01") });
    const lean = await Lead.findById(insertedId).lean();
    expect(lean).toMatchObject({ status: "replied", contactName: "FIXTURE Person" });
    expect(lean!.source).toBeUndefined();
    const doc = await Lead.findById(insertedId);
    expect(doc!.source).toBe("enquiry");
    doc!.status = "qualified";
    await expect(doc!.save()).resolves.toBeTruthy();
  });
  it("still requires audit, name and email for an enquiry but not for a manual lead", async () => {
    await expect(Lead.create({ contactName: "x", email: "x@example.test" })).rejects.toThrow(/auditId/);
    await expect(Lead.create({ auditId: new mongoose.Types.ObjectId(), contactName: "", email: "" })).rejects.toThrow();
    await expect(Lead.create({ source: "manual", businessName: "FIXTURE Manual", phone: "123" })).resolves.toBeTruthy();
  });
  it("rejects an unknown status and a negative value", async () => {
    await expect(Lead.create({ source: "manual", businessName: "x", status: "bogus" })).rejects.toThrow();
    await expect(Lead.create({ source: "manual", businessName: "x", dealValue: -1 })).rejects.toThrow();
  });
  it("declares the new indexes", async () => {
    const k = await keys(Lead);
    expect(k).toEqual(expect.arrayContaining(["auditId", "status,createdAt", "archivedAt,status,createdAt", "prospectId", "email", "followUpAt"]));
  });
});

describe("Prospect", () => {
  it("applies defaults and normalises email and tags limit", async () => {
    const p = await Prospect.create({ businessName: "FIXTURE Dental", email: "A@Example.TEST" });
    expect(p).toMatchObject({ status: "new", priority: "normal", source: "manual", email: "a@example.test", domain: "" });
    await expect(Prospect.create({ businessName: "x", tags: Array.from({ length: 11 }, (_, i) => `t${i}`) })).rejects.toThrow();
    await expect(Prospect.create({ businessName: "x", status: "bogus" })).rejects.toThrow();
    await expect(Prospect.create({ businessName: "" })).rejects.toThrow();
  });
  it("declares its indexes", async () => {
    expect(await keys(Prospect)).toEqual(expect.arrayContaining(["archivedAt,status,createdAt", "domain", "email", "nextFollowUpAt", "auditIds", "businessName"]));
  });
});

describe("FollowUp and Communication", () => {
  it("needs a link and an effective due time", async () => {
    const at = new Date();
    await expect(FollowUp.create({ dueAt: at, effectiveDueAt: at, timeZone: "UTC" })).rejects.toThrow(/link/);
    const ok = await FollowUp.create({ dueAt: at, effectiveDueAt: at, timeZone: "UTC", prospectId: new mongoose.Types.ObjectId() });
    expect(ok.state).toBe("open");
    expect(ok.type).toBe("email");
    expect(await keys(FollowUp)).toEqual(expect.arrayContaining(["state,effectiveDueAt", "prospectId,state", "leadId,state"]));
  });
  it("validates communication fields", async () => {
    const base = { entityType: "prospect", entityId: new mongoose.Types.ObjectId(), direction: "outbound", channel: "email", at: new Date() };
    await expect(Communication.create(base)).resolves.toBeTruthy();
    await expect(Communication.create({ ...base, channel: "carrier-pigeon" })).rejects.toThrow();
    await expect(Communication.create({ ...base, body: "x".repeat(5001) })).rejects.toThrow();
  });
});

describe("Notification types", () => {
  it("includes the follow-up types", () => {
    expect(NOTIFICATION_TYPES).toEqual(expect.arrayContaining(["follow_up_due", "follow_up_overdue"]));
    return expect(Notification.create({ type: "follow_up_due", title: "FIXTURE" })).resolves.toBeTruthy();
  });
});
