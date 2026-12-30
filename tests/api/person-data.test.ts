import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { authedAs, state } from "./harness";
import { ctx, get, login, send } from "../phase2-helpers";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));

import { GET as prospectExport } from "@/app/api/prospects/[id]/data-export/route";
import { GET as leadExport } from "@/app/api/leads/[id]/data-export/route";
import { POST as prospectErase } from "@/app/api/prospects/[id]/erase/route";
import { POST as leadErase } from "@/app/api/leads/[id]/erase/route";
import { ActivityLog } from "@/models/ActivityLog";
import { Audit } from "@/models/Audit";
import { Communication } from "@/models/Communication";
import { FollowUp } from "@/models/FollowUp";
import { Lead } from "@/models/Lead";
import { Prospect } from "@/models/Prospect";
import { OutreachDraft } from "@/models/OutreachDraft";
import { leadSummary } from "@/lib/services/leads";

beforeAll(async () => { await startDb(); await syncAllIndexes(); });
afterAll(stopDb);
beforeEach(async () => { await clearAll(); await login(); });

async function fixture() {
  const a = await Audit.create({ url: "https://fixture-person.example.test/", businessName: "FIXTURE Person Co", status: "complete", privateNotes: "AUDIT-PRIVATE" });
  const p = await Prospect.create({ businessName: "FIXTURE Person Co", website: "https://fixture-person.example.test", domain: "fixture-person.example.test", contactName: "Pat Person", email: "pat@fixture-person.example.test", phone: "+44 1111 111111", notes: "Likes tea", auditIds: [a._id] });
  const l = await Lead.create({ source: "prospect", prospectId: p._id, businessName: "FIXTURE Person Co", contactName: "Pat Person", email: "pat@fixture-person.example.test", status: "won", dealValue: 900, currency: "USD", auditId: a._id });
  await Prospect.updateOne({ _id: p._id }, { $set: { leadId: l._id } });
  await Communication.create({ entityType: "prospect", entityId: p._id, direction: "outbound", channel: "email", subject: "Hello Pat", body: "Body text", at: new Date() });
  await Communication.create({ entityType: "lead", entityId: l._id, direction: "inbound", channel: "email", subject: "Re", body: "Reply text", at: new Date() });
  await FollowUp.create({ dueAt: new Date(), effectiveDueAt: new Date(), timeZone: "UTC", prospectId: p._id, note: "call Pat" });
  await OutreachDraft.create({ auditId: a._id, prospectId: p._id, recipientName: "Pat", recipientEmail: "pat@fixture-person.example.test", subject: "Draft subject", body: "Draft body", footer: "f", source: "template" });
  return { a, p, l };
}

describe("export of one person's data", () => {
  it("returns the record, communications, follow-ups and drafts, and nothing about the audit internals", async () => {
    const { p, l } = await fixture();
    const res = await prospectExport(get("/x"), ctx(String(p._id)));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toContain("attachment");
    const data = await res.json();
    expect(data.prospect).toMatchObject({ contactName: "Pat Person", email: "pat@fixture-person.example.test", notes: "Likes tea" });
    expect(data.lead).toMatchObject({ status: "won", dealValue: 900 });
    expect(data.communications.map((c: { subject: string }) => c.subject).sort()).toEqual(["Hello Pat", "Re"]);
    expect(data.followUps).toHaveLength(1);
    expect(data.outreachDrafts[0].subject).toBe("Draft subject");
    expect(JSON.stringify(data)).not.toContain("AUDIT-PRIVATE");
    const fromLead = await (await leadExport(get("/x"), ctx(String(l._id)))).json();
    expect(fromLead.communications).toHaveLength(2);
    expect(await ActivityLog.countDocuments({ action: { $in: ["prospect.data_exported", "lead.data_exported"] } })).toBe(2);
    const log = await ActivityLog.findOne({ action: "prospect.data_exported" }).lean();
    expect(JSON.stringify(log)).not.toContain("pat@");
  });
  it("needs a session, rejects bad ids, 404s unknown records and refuses erased records", async () => {
    const { p } = await fixture();
    authedAs(undefined);
    expect((await prospectExport(get("/x"), ctx(String(p._id)))).status).toBe(401);
    await login();
    expect((await prospectExport(get("/x"), ctx("nope"))).status).toBe(400);
    expect((await prospectExport(get("/x"), ctx("a".repeat(24)))).status).toBe(404);
    await prospectErase(send("POST", { confirmName: "FIXTURE Person Co" }), ctx(String(p._id)));
    expect((await prospectExport(get("/x"), ctx(String(p._id)))).status).toBe(409);
  });
});

describe("erase keeps anonymised aggregates and logs it", () => {
  it("removes the personal data, keeps the won lead in the totals and writes an ActivityLog entry without personal data", async () => {
    const { p, l } = await fixture();
    const before = await leadSummary();
    expect((await leadErase(send("POST", { confirmName: "FIXTURE Person Co" }), ctx(String(l._id)))).status).toBe(200);
    const lead = (await Lead.findById(l._id).lean()) as any;
    expect(lead).toMatchObject({ status: "won", dealValue: 900, currency: "USD", email: "", contactName: "Erased contact" });
    const prospect = (await Prospect.findById(p._id).lean()) as any;
    expect(prospect).toMatchObject({ email: "", contactName: "", notes: "", status: "do_not_contact" });
    expect(await Communication.countDocuments()).toBe(0);
    expect(await OutreachDraft.countDocuments()).toBe(0);
    const after = await leadSummary();
    expect(after).toEqual(before); // counts and value by currency are unchanged
    const log = await ActivityLog.findOne({ action: "lead.erased" }).lean();
    expect(log).toBeTruthy();
    expect(JSON.stringify(log)).not.toMatch(/pat@|Pat Person/);
  });
});
