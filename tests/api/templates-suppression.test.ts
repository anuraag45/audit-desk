import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { authedAs, state } from "./harness";
import { crossSite, ctx, get, login, send } from "../phase2-helpers";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));

import { GET as listTpl, POST as createTpl } from "@/app/api/templates/route";
import { DELETE as delTpl, GET as getTpl, PATCH as patchTpl } from "@/app/api/templates/[id]/route";
import { POST as dupTpl } from "@/app/api/templates/[id]/duplicate/route";
import { POST as previewTpl } from "@/app/api/templates/[id]/preview/route";
import { POST as starters } from "@/app/api/templates/starters/route";
import { DELETE as delSup, GET as listSup, POST as addSup } from "@/app/api/suppression/route";
import { POST as optOutProspect } from "@/app/api/prospects/[id]/opt-out/route";
import { POST as eraseProspect } from "@/app/api/prospects/[id]/erase/route";
import { POST as optOutLead } from "@/app/api/leads/[id]/opt-out/route";
import { POST as eraseLead } from "@/app/api/leads/[id]/erase/route";
import { ActivityLog } from "@/models/ActivityLog";
import { Audit } from "@/models/Audit";
import { Communication } from "@/models/Communication";
import { EmailTemplate } from "@/models/EmailTemplate";
import { FollowUp } from "@/models/FollowUp";
import { Lead } from "@/models/Lead";
import { OutreachDraft } from "@/models/OutreachDraft";
import { Prospect } from "@/models/Prospect";
import { Suppression } from "@/models/Suppression";
import { STARTERS } from "@/lib/templates/starters";
import { hashEmail, outreachBlock } from "@/lib/services/suppression";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(async () => {
  await clearAll();
  await login();
});

const mk = async (over: object = {}) => {
  const res = await createTpl(send("POST", { name: "FIXTURE T", category: "seo", subject: "Hi {{business_name}}", body: "Hello {{contact_name}}\n{{verified_issues}}", ...over }));
  expect(res.status).toBe(201);
  return (await res.json()).template as { id: string; isDefault: boolean };
};

describe("templates API", () => {
  it("401 without a session, 403 across sites", async () => {
    authedAs(undefined);
    const id = "a".repeat(24);
    expect((await listTpl(get("/api/templates"))).status).toBe(401);
    expect((await createTpl(send("POST", {}))).status).toBe(401);
    expect((await getTpl(get("/x"), ctx(id))).status).toBe(401);
    expect((await patchTpl(send("PATCH", { name: "x" }), ctx(id))).status).toBe(401);
    expect((await delTpl(send("DELETE"), ctx(id))).status).toBe(401);
    expect((await dupTpl(send("POST"), ctx(id))).status).toBe(401);
    expect((await previewTpl(send("POST"), ctx(id))).status).toBe(401);
    expect((await starters(send("POST"))).status).toBe(401);
    await login();
    expect((await createTpl(send("POST", { name: "x", category: "seo", subject: "", body: "" }, "/api/x", crossSite))).status).toBe(403);
    expect((await starters(send("POST", undefined, "/api/x", crossSite))).status).toBe(403);
    expect(await EmailTemplate.countDocuments()).toBe(0);
  });
  it("creates, reads, edits, lists with a category filter and deletes", async () => {
    const t = await mk();
    await mk({ name: "FIXTURE U", category: "speed" });
    expect(((await (await listTpl(get("/api/templates"))).json()).items as unknown[]).length).toBe(2);
    expect(((await (await listTpl(get("/api/templates?category=seo"))).json()).items as { id: string }[]).map((i) => i.id)).toEqual([t.id]);
    const patched = await patchTpl(send("PATCH", { name: "FIXTURE renamed", body: "New {{signature}}" }), ctx(t.id));
    expect(patched.status).toBe(200);
    expect((await (await getTpl(get("/x"), ctx(t.id))).json()).template.body).toBe("New {{signature}}");
    expect((await delTpl(send("DELETE"), ctx(t.id))).status).toBe(204);
    expect((await getTpl(get("/x"), ctx(t.id))).status).toBe(404);
    expect((await ActivityLog.find({ action: /^template\./ }).lean()).length).toBe(3);
  });
  it("rejects unknown variables, code-like tokens, extra fields and bad ids", async () => {
    for (const body of ["{{evil}}", "{{ 7*7 }}", "{{process.env.X}}"]) {
      const res = await createTpl(send("POST", { name: "x", category: "seo", subject: "s", body }));
      expect(res.status, body).toBe(400);
      expect(JSON.stringify(await res.json())).toContain("{{business_name}}");
    }
    expect((await createTpl(send("POST", { name: "x", category: "seo", subject: "{{nope}}", body: "" }))).status).toBe(400);
    expect((await createTpl(send("POST", { name: "x", category: "seo", subject: "line\nbreak", body: "" }))).status).toBe(400);
    expect((await createTpl(send("POST", { name: "x", category: "zzz", subject: "", body: "" }))).status).toBe(400);
    expect((await createTpl(send("POST", { name: "x", category: "seo", subject: "", body: "", isDefault: true }))).status).toBe(400);
    expect((await patchTpl(send("PATCH", {}), ctx("a".repeat(24)))).status).toBe(400);
    expect((await patchTpl(send("PATCH", { name: "x" }), ctx("nope"))).status).toBe(400);
    expect((await patchTpl(send("PATCH", { name: "x" }), ctx("b".repeat(24)))).status).toBe(404);
  });
  it("keeps one default per category and unsets it when the category changes", async () => {
    const a = await mk({ name: "A" });
    const b = await mk({ name: "B" });
    await patchTpl(send("PATCH", { isDefault: true }), ctx(a.id));
    await patchTpl(send("PATCH", { isDefault: true }), ctx(b.id));
    expect((await EmailTemplate.find({ category: "seo", isDefault: true }).lean()).map((t) => String(t._id))).toEqual([b.id]);
    const moved = await (await patchTpl(send("PATCH", { category: "speed" }), ctx(b.id))).json();
    expect(moved.template.isDefault).toBe(false);
    await patchTpl(send("PATCH", { isDefault: false }), ctx(a.id));
    expect(await EmailTemplate.countDocuments({ isDefault: true })).toBe(0);
  });
  it("duplicates as a non-default, non-starter copy", async () => {
    const t = await mk();
    await patchTpl(send("PATCH", { isDefault: true }), ctx(t.id));
    const res = await dupTpl(send("POST"), ctx(t.id));
    expect(res.status).toBe(201);
    const copy = (await res.json()).template;
    expect(copy).toMatchObject({ name: "FIXTURE T (copy)", isDefault: false, isStarter: false });
    expect(copy.id).not.toBe(t.id);
  });
  it("previews with labelled sample values and reports missing and unknown variables", async () => {
    const t = await mk({ subject: "About {{business_name}}", body: "{{contact_name}} {{agency_phone}}" });
    const p = await (await previewTpl(send("POST"), ctx(t.id))).json();
    expect(p.sample).toBe(true);
    expect(p.subject).toBe("About Sample Business");
    expect(p.missing).toEqual([]);
    await EmailTemplate.updateOne({ _id: t.id }, { $set: { body: "{{future_var}}" } });
    const q = await (await previewTpl(send("POST"), ctx(t.id))).json();
    expect(q.unknown).toEqual(["future_var"]);
  });
  it("adds starters only on request, as editable copies, and never twice", async () => {
    expect(await EmailTemplate.countDocuments()).toBe(0);
    const r1 = await (await starters(send("POST"))).json();
    expect(r1).toEqual({ added: STARTERS.length, existing: 0 });
    expect(await EmailTemplate.countDocuments({ isStarter: true })).toBe(10);
    const one = await EmailTemplate.findOne({ starterKey: "seo" });
    await patchTpl(send("PATCH", { body: "My own words {{business_name}}" }), ctx(String(one!._id)));
    await delTpl(send("DELETE"), ctx(String((await EmailTemplate.findOne({ starterKey: "speed" }))!._id)));
    const r2 = await (await starters(send("POST"))).json();
    expect(r2).toEqual({ added: 1, existing: 9 });
    expect((await EmailTemplate.findOne({ starterKey: "seo" }))!.body).toBe("My own words {{business_name}}"); // not overwritten
    expect(new Set((await EmailTemplate.find().lean()).map((t) => t.category)).size).toBe(10);
  });
});

describe("suppression API", () => {
  it("401 and 403 first", async () => {
    authedAs(undefined);
    expect((await listSup(get("/api/suppression"))).status).toBe(401);
    expect((await addSup(send("POST", { type: "email", value: "a@b.test" }))).status).toBe(401);
    expect((await delSup(send("DELETE", { id: "a".repeat(24) }))).status).toBe(401);
    await login();
    expect((await addSup(send("POST", { type: "email", value: "a@b.test" }, "/api/x", crossSite))).status).toBe(403);
    expect((await delSup(send("DELETE", { id: "a".repeat(24) }, "/api/x", crossSite))).status).toBe(403);
  });
  it("adds normalised emails and domains once, lists them and removes with a log entry", async () => {
    expect((await addSup(send("POST", { type: "email", value: " Dana@Clinic.EXAMPLE.test " }))).status).toBe(201);
    expect((await addSup(send("POST", { type: "email", value: "dana@clinic.example.test" }))).status).toBe(200);
    expect((await addSup(send("POST", { type: "domain", value: "https://www.Clinic.Example.test/about" }))).status).toBe(201);
    const list = await (await listSup(get("/api/suppression"))).json();
    expect(list.total).toBe(2);
    expect(list.items.map((i: { value: string }) => i.value).sort()).toEqual(["clinic.example.test", "dana@clinic.example.test"]);
    expect((await addSup(send("POST", { type: "email", value: "not an email" }))).status).toBe(400);
    expect((await addSup(send("POST", { type: "domain", value: "localhost" }))).status).toBe(400);
    expect((await addSup(send("POST", { type: "phone", value: "1" }))).status).toBe(400);
    const id = list.items[0].id;
    expect((await delSup(send("DELETE", { id }))).status).toBe(204);
    expect((await delSup(send("DELETE", { id }))).status).toBe(404);
    expect(await ActivityLog.countDocuments({ action: "suppression.removed" })).toBe(1);
    expect(await Suppression.countDocuments()).toBe(1);
  });
  it("a suppressed address is blocked for any audit until it is removed", async () => {
    const audit = await Audit.create({ url: "https://x.example.test/", businessName: "FIXTURE X", status: "complete", checks: [] });
    await addSup(send("POST", { type: "email", value: "who@else.example.test" }));
    expect(await outreachBlock({ auditId: String(audit._id), email: "WHO@else.example.test" })).toMatchObject({ code: "suppressed" });
    const id = (await Suppression.findOne().lean())!._id;
    await delSup(send("DELETE", { id: String(id) }));
    expect(await outreachBlock({ auditId: String(audit._id), email: "who@else.example.test" })).toBeNull();
  });
});

describe("opt-out", () => {
  it("prospect: suppresses email and domain, sets do not contact, cancels follow-ups, logs a note", async () => {
    const p = await Prospect.create({ businessName: "FIXTURE P", email: "p@fixture-p.example.test", domain: "fixture-p.example.test", status: "contacted" });
    await FollowUp.create({ dueAt: new Date(Date.now() + 86_400_000), effectiveDueAt: new Date(Date.now() + 86_400_000), timeZone: "UTC", type: "email", prospectId: p._id, state: "open" });
    const res = await optOutProspect(send("POST", { includeDomain: true }), ctx(String(p._id)));
    expect(res.status).toBe(200);
    expect((await res.json()).cancelledFollowUps).toBe(1);
    expect((await Prospect.findById(p._id).lean())?.status).toBe("do_not_contact");
    expect((await Suppression.find().lean()).map((s) => `${s.type}:${s.value}`).sort()).toEqual(["domain:fixture-p.example.test", "email:p@fixture-p.example.test"]);
    expect(await FollowUp.countDocuments({ state: "open" })).toBe(0);
    expect(await Communication.findOne({ entityId: p._id }).lean()).toMatchObject({ direction: "inbound", channel: "note", body: "Opt-out recorded by owner" });
    expect(await outreachBlock({ prospectId: String(p._id) })).toMatchObject({ code: "suppressed" });
  });
  it("can leave the website domain off the list", async () => {
    const p = await Prospect.create({ businessName: "FIXTURE P", email: "p@fixture-p.example.test", domain: "fixture-p.example.test" });
    await optOutProspect(send("POST", { includeDomain: false }), ctx(String(p._id)));
    expect((await Suppression.find().lean()).map((s) => s.type)).toEqual(["email"]);
  });
  it("lead: suppresses its email, marks the linked prospect and cancels follow-ups", async () => {
    const p = await Prospect.create({ businessName: "FIXTURE P", domain: "fixture-p.example.test", status: "converted" });
    const l = await Lead.create({ source: "prospect", prospectId: p._id, businessName: "FIXTURE P", email: "l@fixture-p.example.test", status: "contacted" });
    expect((await optOutLead(send("POST", {}), ctx(String(l._id)))).status).toBe(200);
    expect((await Prospect.findById(p._id).lean())?.status).toBe("do_not_contact");
    expect((await Suppression.find().lean()).map((s) => s.value).sort()).toEqual(["fixture-p.example.test", "l@fixture-p.example.test"]);
  });
  it("auth, CSRF and ids", async () => {
    const id = "a".repeat(24);
    expect((await optOutProspect(send("POST", {}, "/api/x", crossSite), ctx(id))).status).toBe(403);
    expect((await optOutProspect(send("POST", {}), ctx("bad"))).status).toBe(400);
    expect((await optOutProspect(send("POST", {}), ctx(id))).status).toBe(404);
    authedAs(undefined);
    expect((await optOutProspect(send("POST", {}), ctx(id))).status).toBe(401);
    expect((await optOutLead(send("POST", {}), ctx(id))).status).toBe(401);
    expect((await eraseProspect(send("POST", { confirmName: "x" }), ctx(id))).status).toBe(401);
    expect((await eraseLead(send("POST", { confirmName: "x" }), ctx(id))).status).toBe(401);
  });
});

describe("delete personal data", () => {
  it("prospect: needs the typed name, removes history and drafts, keeps a shell and a hashed suppression", async () => {
    const audit = await Audit.create({ url: "https://fixture-p.example.test/", businessName: "FIXTURE P", status: "complete", checks: [] });
    const p = await Prospect.create({ businessName: "FIXTURE P", contactName: "Dana", email: "dana@fixture-p.example.test", phone: "555 0100", whatsapp: "555", notes: "private", tags: ["a"], domain: "fixture-p.example.test", website: "https://fixture-p.example.test", auditIds: [audit._id], status: "contacted" });
    await Suppression.create({ type: "email", value: "dana@fixture-p.example.test", reason: "opted_out" }); // from an earlier opt-out
    await Communication.create({ entityType: "prospect", entityId: p._id, direction: "outbound", channel: "email", subject: "s", body: "b", at: new Date() });
    await FollowUp.create({ dueAt: new Date(), effectiveDueAt: new Date(), timeZone: "UTC", type: "email", prospectId: p._id, state: "open" });
    await OutreachDraft.create({ auditId: audit._id, prospectId: p._id, recipientEmail: "dana@fixture-p.example.test", subject: "s", body: "b", source: "template" });
    await OutreachDraft.create({ auditId: audit._id, recipientEmail: "dana@fixture-p.example.test", subject: "other", body: "b", source: "template" });
    expect((await eraseProspect(send("POST", { confirmName: "wrong" }), ctx(String(p._id)))).status).toBe(400);
    expect(await Communication.countDocuments()).toBe(1);
    const res = await eraseProspect(send("POST", { confirmName: "FIXTURE P" }), ctx(String(p._id)));
    expect(res.status).toBe(200);
    expect((await res.json()).removed).toEqual({ communications: 1, followUps: 1, drafts: 2 });
    const shell = await Prospect.findById(p._id).lean();
    expect(shell).toMatchObject({ businessName: "Erased prospect", contactName: "", email: "", phone: "", whatsapp: "", notes: "", tags: [], status: "do_not_contact", domain: "fixture-p.example.test" });
    expect(shell?.anonymisedAt).toBeTruthy();
    const sup = await Suppression.find().lean();
    expect(sup.map((s) => s.value).sort()).toEqual(["fixture-p.example.test", hashEmail("dana@fixture-p.example.test")].sort());
    expect(JSON.stringify(sup)).not.toContain("dana@fixture-p");
    expect(sup).toHaveLength(2);
    expect(await outreachBlock({ email: "Dana@fixture-p.example.test" })).toMatchObject({ code: "suppressed" });
    expect((await eraseProspect(send("POST", { confirmName: "Erased prospect" }), ctx(String(p._id)))).status).toBe(409);
    const log = await ActivityLog.findOne({ action: "prospect.erased" }).lean();
    expect(log?.summary).not.toContain("Dana");
  });
  it("lead: removes personal data, keeps a placeholder record, also erases the linked prospect", async () => {
    const audit = await Audit.create({ url: "https://fixture-l.example.test/", businessName: "FIXTURE Lead Audit", status: "complete", checks: [] });
    const p = await Prospect.create({ businessName: "FIXTURE L", email: "l@fixture-l.example.test", contactName: "Lee", status: "converted" });
    const l = await Lead.create({ auditId: audit._id, source: "enquiry", prospectId: p._id, contactName: "Lee", email: "l@fixture-l.example.test", phone: "5", notes: "private", status: "new" });
    await Communication.create({ entityType: "lead", entityId: l._id, direction: "inbound", channel: "note", body: "hi", at: new Date() });
    expect((await eraseLead(send("POST", { confirmName: "nope" }), ctx(String(l._id)))).status).toBe(400);
    expect((await eraseLead(send("POST", { confirmName: "FIXTURE Lead Audit" }), ctx(String(l._id)))).status).toBe(200); // the name the page shows
    const after = await Lead.findById(l._id).lean();
    expect(after).toMatchObject({ contactName: "Erased contact", email: "", notes: "", businessName: "Erased lead" });
    expect(after?.phone).toBeUndefined();
    expect(await Communication.countDocuments()).toBe(0);
    expect((await Prospect.findById(p._id).lean())?.contactName).toBe("");
    expect((await Suppression.find({ type: "email" }).lean()).map((s) => s.value)).toEqual([hashEmail("l@fixture-l.example.test")]);
    expect((await eraseLead(send("POST", { confirmName: "Erased lead" }), ctx(String(l._id)))).status).toBe(409);
  });
});
