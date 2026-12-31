import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { authedAs, state } from "./harness";
import { crossSite, ctx, get, login, send } from "../phase2-helpers";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));

import { GET as list, POST as create } from "@/app/api/follow-ups/route";
import { PATCH as act } from "@/app/api/follow-ups/[id]/route";
import { GET as notifications } from "@/app/api/notifications/route";
import { POST as logComm, GET as listComm } from "@/app/api/communications/route";
import { actOnFollowUp, createFollowUp, followUpCounts, nextFollowUps, resolveWhen, syncFollowUpNotifications } from "@/lib/services/followups";
import { AgencySettings } from "@/models/AgencySettings";
import { Audit } from "@/models/Audit";
import { Communication } from "@/models/Communication";
import { FollowUp } from "@/models/FollowUp";
import { Lead } from "@/models/Lead";
import { Notification } from "@/models/Notification";
import { Prospect } from "@/models/Prospect";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(async () => {
  await clearAll();
  await login();
});

const NOW = new Date("2026-06-15T12:00:00Z"); // a Monday, noon UTC
const prospect = (over: object = {}) => Prospect.create({ businessName: "FIXTURE Prospect", ...over });
const at = (iso: string, over: object = {}) => ({ dueAt: new Date(iso), effectiveDueAt: new Date(iso), timeZone: "UTC", ...over });

describe("time zones: stored as UTC with the IANA zone", () => {
  it("converts local wall time to the right UTC instant, across daylight saving", () => {
    expect(resolveWhen("2026-07-01", "09:00", "America/New_York")!.toISOString()).toBe("2026-07-01T13:00:00.000Z"); // EDT, UTC-4
    expect(resolveWhen("2026-01-15", "09:00", "America/New_York")!.toISOString()).toBe("2026-01-15T14:00:00.000Z"); // EST, UTC-5
    expect(resolveWhen("2026-07-01", "09:00", "Asia/Kolkata")!.toISOString()).toBe("2026-07-01T03:30:00.000Z"); // half-hour zone
    expect(resolveWhen("2026-07-01", "09:00", "UTC")!.toISOString()).toBe("2026-07-01T09:00:00.000Z");
    // Spring forward 2026-03-08 02:30 does not exist in New York: it resolves to just after the jump.
    expect(resolveWhen("2026-03-08", "02:30", "America/New_York")!.toISOString()).toBe("2026-03-08T07:30:00.000Z");
  });
  it("a repeated time after clocks go back resolves to its first occurrence", () => {
    expect(resolveWhen("2026-11-01", "01:30", "America/New_York")!.toISOString()).toBe("2026-11-01T05:30:00.000Z"); // EDT, not EST
  });
  it("rejects dates and times that do not exist", () => {
    expect(resolveWhen("2026-02-30", "09:00", "UTC")).toBeNull();
    expect(resolveWhen("2026-02-01", "25:00", "UTC")).toBeNull();
    expect(resolveWhen("tomorrow", "09:00", "UTC")).toBeNull();
  });
  it("create stores dueAt in UTC plus the zone, and rejects an invalid zone", async () => {
    const p = await prospect();
    const ok = await create(send("POST", { date: "2026-07-01", time: "09:00", timeZone: "America/New_York", prospectId: String(p._id), type: "call", note: "ask about the quote" }));
    expect(ok.status).toBe(201);
    const fu = await FollowUp.findOne().lean();
    expect(fu).toMatchObject({ timeZone: "America/New_York", type: "call", state: "open" });
    expect(fu!.dueAt.toISOString()).toBe("2026-07-01T13:00:00.000Z");
    for (const timeZone of ["Mars/Phobos", "EST5EDTX", "../../etc/passwd", "x".repeat(65)]) {
      expect((await create(send("POST", { date: "2026-07-01", time: "09:00", timeZone, prospectId: String(p._id) }))).status, timeZone).toBe(400);
    }
    expect(await FollowUp.countDocuments()).toBe(1);
  });
  it("uses the agency time zone when none is given", async () => {
    await AgencySettings.create({ key: "agency", timeZone: "Europe/London" });
    const p = await prospect();
    await create(send("POST", { date: "2026-07-01", time: "09:00", prospectId: String(p._id) }));
    const fu = await FollowUp.findOne().lean();
    expect(fu).toMatchObject({ timeZone: "Europe/London" });
    expect(fu!.dueAt.toISOString()).toBe("2026-07-01T08:00:00.000Z");
  });
});

describe("create: auth, CSRF and validation", () => {
  it("401, 403 and 400", async () => {
    const p = await prospect();
    const body = { date: "2026-07-01", time: "09:00", prospectId: String(p._id) };
    authedAs(undefined);
    expect((await create(send("POST", body))).status).toBe(401);
    expect((await list(get("/api/follow-ups"))).status).toBe(401);
    expect((await act(send("PATCH", { action: "cancel" }), ctx("a".repeat(24)))).status).toBe(401);
    expect((await logComm(send("POST", {}))).status).toBe(401);
    expect((await listComm(get("/api/communications"))).status).toBe(401);
    await login();
    expect((await create(send("POST", body, "/x", crossSite))).status).toBe(403);
    for (const bad of [{ ...body, prospectId: undefined }, { ...body, date: "2026-13-01" }, { ...body, time: "9am" }, { ...body, type: "fax" }, { ...body, note: "x".repeat(501) }, { ...body, extra: true }]) {
      expect((await create(send("POST", bad))).status, JSON.stringify(bad)).toBe(400);
    }
    expect(await FollowUp.countDocuments()).toBe(0);
  });
  it("404 for an unknown prospect, lead or audit, and 409 for do not contact", async () => {
    const mk = (extra: object) => create(send("POST", { date: "2026-07-01", time: "09:00", ...extra }));
    expect((await mk({ prospectId: "a".repeat(24) })).status).toBe(404);
    expect((await mk({ leadId: "a".repeat(24) })).status).toBe(404);
    expect((await mk({ auditId: "a".repeat(24) })).status).toBe(404);
    const dnc = await prospect({ status: "do_not_contact" });
    expect((await mk({ prospectId: String(dnc._id) })).status).toBe(409);
    const audit = await Audit.create({ url: "https://a.example.test/", businessName: "FIXTURE", checks: [] });
    expect((await mk({ auditId: String(audit._id) })).status).toBe(201);
  });
});

describe("state machine", () => {
  const open = async (iso = "2026-06-20T09:00:00Z") => {
    const p = await prospect();
    const fu = await FollowUp.create({ ...at(iso), prospectId: p._id });
    await Prospect.updateOne({ _id: p._id }, { nextFollowUpAt: fu.dueAt });
    return { p, id: String(fu._id) };
  };
  const call = (id: string, body: object) => act(send("PATCH", body), ctx(id));

  it("complete: done once, with the time recorded; a second action is a 409", async () => {
    const { id, p } = await open();
    expect((await call(id, { action: "complete" })).status).toBe(200);
    expect(await FollowUp.findById(id).lean()).toMatchObject({ state: "done" });
    expect((await FollowUp.findById(id))!.completedAt).toBeTruthy();
    for (const body of [{ action: "complete" }, { action: "cancel" }, { action: "snooze", days: 1 }, { action: "reschedule", date: "2026-07-01", time: "09:00" }]) {
      expect((await call(id, body)).status, JSON.stringify(body)).toBe(409);
    }
    expect((await Prospect.findById(p._id).lean())!.nextFollowUpAt).toBeUndefined(); // mirror cleared
  });
  it("cancel is final", async () => {
    const { id } = await open();
    expect((await call(id, { action: "cancel" })).status).toBe(200);
    expect((await call(id, { action: "complete" })).status).toBe(409);
    expect((await FollowUp.findById(id))!.state).toBe("cancelled");
  });
  it("two quick completes change the record once", async () => {
    const { id } = await open();
    const r = await Promise.all([call(id, { action: "complete", log: "talked" }), call(id, { action: "complete", log: "talked" })]);
    expect(r.map((x) => x.status).sort()).toEqual([200, 409]);
    expect(await Communication.countDocuments()).toBe(1);
  });
  it("snooze moves the effective time, never earlier than the due time, and keeps dueAt", async () => {
    const { id } = await open("2026-06-20T09:00:00Z");
    const r = await actOnFollowUp(id, { action: "snooze", days: 3 }, NOW);
    expect(r.ok).toBe(true);
    const fu = await FollowUp.findById(id).lean();
    expect(fu!.dueAt.toISOString()).toBe("2026-06-20T09:00:00.000Z");
    expect(fu!.effectiveDueAt.toISOString()).toBe("2026-06-23T09:00:00.000Z"); // from the later of now and due
    // A custom snooze must be later than the current effective time.
    expect((await call(id, { action: "snooze", date: "2020-01-01", time: "09:00" })).status).toBe(400);
    expect((await call(id, { action: "snooze" })).status).toBe(400);
    expect((await call(id, { action: "snooze", days: 2 })).status).toBe(400);
  });
  it("reschedule sets a new time and zone and clears the snooze", async () => {
    const { id, p } = await open();
    await actOnFollowUp(id, { action: "snooze", days: 1 }, NOW);
    expect((await call(id, { action: "reschedule", date: "2026-08-03", time: "10:15", timeZone: "Europe/Paris", note: "new plan" })).status).toBe(200);
    const fu = await FollowUp.findById(id).lean();
    expect(fu).toMatchObject({ timeZone: "Europe/Paris", note: "new plan" });
    expect(fu!.dueAt.toISOString()).toBe("2026-08-03T08:15:00.000Z");
    expect(fu!.effectiveDueAt.toISOString()).toBe("2026-08-03T08:15:00.000Z");
    expect(fu!.snoozedUntil).toBeUndefined();
    expect((await Prospect.findById(p._id).lean())!.nextFollowUpAt!.toISOString()).toBe("2026-08-03T08:15:00.000Z");
    expect((await call(id, { action: "reschedule", date: "2026-08-03", time: "10:15", timeZone: "Mars/Base" })).status).toBe(400);
  });
  it("rejects unknown actions, extra fields and bad ids; 404 for a missing follow-up", async () => {
    const { id } = await open();
    for (const body of [{ action: "delete" }, { action: "complete", extra: 1 }, {}, { action: "snooze", days: 9 }]) {
      expect((await call(id, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await call("nope", { action: "cancel" })).status).toBe(400);
    expect((await call("b".repeat(24), { action: "cancel" })).status).toBe(404);
    expect((await act(send("PATCH", { action: "cancel" }, "/x", crossSite), ctx(id))).status).toBe(403);
    expect((await FollowUp.findById(id))!.state).toBe("open");
  });
  it("complete with a log writes a communication note on the lead or prospect", async () => {
    const { id, p } = await open();
    await call(id, { action: "complete", log: "Left a voicemail" });
    const c = await Communication.findOne().lean();
    expect(c).toMatchObject({ entityType: "prospect", channel: "note", body: "Left a voicemail" });
    expect(String(c!.entityId)).toBe(String(p._id));
  });
  it("the mirror on the record always equals the earliest open follow-up", async () => {
    const lead = await Lead.create({ source: "manual", businessName: "FIXTURE L", email: "l@example.test" });
    const mk = async (date: string) => (await (await create(send("POST", { date, time: "09:00", timeZone: "UTC", leadId: String(lead._id) }))).json()).id as string;
    const later = await mk("2026-09-02");
    const sooner = await mk("2026-09-01");
    const mirror = async () => (await Lead.findById(lead._id).lean())!.followUpAt?.toISOString();
    expect(await mirror()).toBe("2026-09-01T09:00:00.000Z");
    await call(sooner, { action: "complete" });
    expect(await mirror()).toBe("2026-09-02T09:00:00.000Z");
    await call(later, { action: "cancel" });
    expect(await mirror()).toBeUndefined();
  });
});

describe("views are disjoint and use the agency zone", () => {
  it("buckets overdue, today, upcoming and completed", async () => {
    const p = await prospect();
    const mk = (iso: string, over: object = {}) => FollowUp.create({ ...at(iso, { timeZone: "UTC" }), prospectId: p._id, ...over });
    await mk("2026-06-14T09:00:00Z"); // overdue
    await mk("2026-06-15T11:59:00Z"); // overdue (before now)
    await mk("2026-06-15T18:00:00Z"); // today
    await mk("2026-06-16T00:00:00Z"); // upcoming (tomorrow starts here)
    await mk("2026-07-14T09:00:00Z"); // upcoming (within 30 days of tomorrow)
    await mk("2026-08-30T09:00:00Z"); // beyond 30 days: in no view
    await mk("2026-06-10T09:00:00Z", { state: "done", completedAt: new Date("2026-06-10T10:00:00Z") });
    await mk("2026-01-10T09:00:00Z", { state: "done", completedAt: new Date("2026-01-10T10:00:00Z") }); // older than 90 days
    await mk("2026-06-14T09:00:00Z", { state: "cancelled" });
    expect(await followUpCounts(NOW, "UTC")).toEqual({ overdue: 2, today: 1, upcoming: 2, completed: 1 });
  });
  it("Today follows the zone's calendar day, not UTC", async () => {
    const p = await prospect();
    // 2026-06-16 02:00 UTC is still the evening of the 15th in Los Angeles (UTC-7) and the 16th in UTC.
    await FollowUp.create({ ...at("2026-06-16T02:00:00Z"), prospectId: p._id });
    expect((await followUpCounts(NOW, "America/Los_Angeles")).today).toBe(1);
    expect((await followUpCounts(NOW, "UTC")).today).toBe(0);
    expect((await followUpCounts(NOW, "UTC")).upcoming).toBe(1);
  });
  it("the list endpoint returns the view with names and counts, and falls back on a bad view", async () => {
    const p = await prospect({ businessName: "FIXTURE Named" });
    await FollowUp.create({ ...at(new Date(Date.now() - 3_600_000).toISOString()), prospectId: p._id });
    const r = await (await list(get("/api/follow-ups?view=overdue"))).json();
    expect(r.items).toHaveLength(1);
    expect(r.items[0].link).toMatchObject({ kind: "prospect", label: "FIXTURE Named" });
    expect(r.counts.overdue).toBe(1);
    expect((await (await list(get("/api/follow-ups?view=bogus"))).json()).items).toHaveLength(1); // falls back to overdue
  });
  it("nextFollowUps lists only open future items, soonest first", async () => {
    const p = await prospect();
    await FollowUp.create({ ...at("2026-06-20T09:00:00Z"), prospectId: p._id });
    await FollowUp.create({ ...at("2026-06-16T09:00:00Z"), prospectId: p._id });
    await FollowUp.create({ ...at("2026-06-10T09:00:00Z"), prospectId: p._id });
    await FollowUp.create({ ...at("2026-06-17T09:00:00Z"), prospectId: p._id, state: "done" });
    expect((await nextFollowUps(5, NOW)).map((f) => f.effectiveDueAt.toISOString())).toEqual(["2026-06-16T09:00:00.000Z", "2026-06-20T09:00:00.000Z"]);
  });
});

describe("notifications", () => {
  it("creates a due notification within 24 h and an overdue one, once each, and not again on repeat calls", async () => {
    const p = await prospect({ businessName: "FIXTURE N" });
    await FollowUp.create({ ...at("2026-06-15T20:00:00Z"), prospectId: p._id }); // due in 8 h
    await FollowUp.create({ ...at("2026-06-14T09:00:00Z"), prospectId: p._id }); // overdue
    await FollowUp.create({ ...at("2026-06-25T09:00:00Z"), prospectId: p._id }); // far away: nothing
    await FollowUp.create({ ...at("2026-06-14T09:00:00Z"), prospectId: p._id, state: "cancelled" }); // cancelled: nothing
    expect(await syncFollowUpNotifications(NOW)).toBe(2);
    expect(await syncFollowUpNotifications(NOW)).toBe(0);
    expect(await Notification.countDocuments({ type: "follow_up_due" })).toBe(1);
    expect(await Notification.countDocuments({ type: "follow_up_overdue" })).toBe(1);
    // The next day the overdue one reminds again (once per day), the due one does not repeat.
    expect(await syncFollowUpNotifications(new Date("2026-06-16T12:00:00Z"))).toBeGreaterThanOrEqual(1);
    expect(await Notification.countDocuments({ type: "follow_up_overdue" })).toBeGreaterThanOrEqual(2);
    expect(await Notification.countDocuments({ type: "follow_up_due", dedupeKey: /20:00/ })).toBe(1);
  });
  it("a snooze earns a new due notification; a disabled type creates none", async () => {
    const p = await prospect();
    const fu = await FollowUp.create({ ...at("2026-06-15T20:00:00Z"), prospectId: p._id });
    await syncFollowUpNotifications(NOW);
    await actOnFollowUp(String(fu._id), { action: "snooze", days: 1 }, NOW);
    await syncFollowUpNotifications(new Date("2026-06-16T12:00:00Z"));
    expect(await Notification.countDocuments({ type: "follow_up_due" })).toBe(2);
    await Notification.deleteMany({});
    await AgencySettings.create({ key: "agency", notificationPrefs: { follow_up_due: false, follow_up_overdue: false } });
    await FollowUp.create({ ...at("2026-06-14T09:00:00Z"), prospectId: p._id });
    expect(await syncFollowUpNotifications(NOW)).toBe(0);
  });
  it("the notifications poll route runs the sweep", async () => {
    const p = await prospect();
    await FollowUp.create({ ...at(new Date(Date.now() - 60_000).toISOString()), prospectId: p._id });
    const res = await notifications(get("/api/notifications"));
    expect((await res.json()).unreadCount).toBe(1);
  });
});

describe("communications API", () => {
  it("logs a contact, updates last contacted and refuses outbound contact to a do-not-contact prospect", async () => {
    const p = await prospect();
    const body = { entityType: "prospect", entityId: String(p._id), direction: "outbound", channel: "email", subject: "Hello", at: "2026-06-01T09:00:00Z" };
    expect((await logComm(send("POST", body))).status).toBe(201);
    expect((await Prospect.findById(p._id))!.lastContactedAt!.toISOString()).toBe("2026-06-01T09:00:00.000Z");
    // an older entry never moves the date backwards
    await logComm(send("POST", { ...body, at: "2026-05-01T09:00:00Z" }));
    expect((await Prospect.findById(p._id))!.lastContactedAt!.toISOString()).toBe("2026-06-01T09:00:00.000Z");
    const items = (await (await listComm(get(`/api/communications?entityType=prospect&entityId=${p._id}`))).json()).items;
    expect(items).toHaveLength(2);
    await Prospect.updateOne({ _id: p._id }, { status: "do_not_contact" });
    expect((await logComm(send("POST", body))).status).toBe(409);
    expect((await logComm(send("POST", { ...body, channel: "note" }))).status).toBe(201); // a private note is fine
    for (const bad of [{ ...body, subject: "", body: "" }, { ...body, channel: "pigeon" }, { ...body, entityId: "x" }]) {
      expect((await logComm(send("POST", bad))).status).toBe(400);
    }
    expect((await logComm(send("POST", { ...body, entityId: "f".repeat(24) }))).status).toBe(404);
    expect((await logComm(send("POST", body, "/x", crossSite))).status).toBe(403);
  });
});

describe("createFollowUp service", () => {
  it("is exercised without HTTP for a lead link", async () => {
    const lead = await Lead.create({ source: "manual", businessName: "FIXTURE", email: "a@example.test" });
    const r = await createFollowUp({ date: "2026-07-01", time: "09:00", timeZone: "UTC", type: "call", note: "", leadId: String(lead._id) });
    expect(r.ok).toBe(true);
    expect((await createFollowUp({ date: "2026-07-01", time: "09:00", timeZone: "UTC", type: "call", note: "" })).ok).toBe(false);
  });
});

describe("enquiry timeline", () => {
  it("a public enquiry logs one inbound communication with app-owned text", async () => {
    const { POST: enquiry } = await import("@/app/api/r/[slug]/enquiry/route");
    const audit = await Audit.create({ url: "https://e.example.test/", businessName: "FIXTURE E", checks: [] });
    const res = await enquiry(new Request("http://x/api/r/x/enquiry", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "10.7.7.7" }, body: JSON.stringify({ contactName: "FIXTURE Visitor <b>", email: "v@example.test", checkIds: ["meta", "speed"] }) }), { params: Promise.resolve({ slug: audit.slug }) });
    expect(res.status).toBe(201);
    const c = await Communication.findOne().lean();
    expect(c).toMatchObject({ entityType: "lead", direction: "inbound", channel: "note", subject: "Enquiry received", body: "Asked for help with: page title and description, mobile speed." });
    expect(String(c!.entityId)).toBe(String((await Lead.findOne())!._id));
  });
});
