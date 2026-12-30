import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "./db-helper";
import { authedAs, state } from "./api/harness";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));

import { GET as listRoute } from "@/app/api/notifications/route";
import { POST as readRoute } from "@/app/api/notifications/read/route";
import { POST as enquiry } from "@/app/api/r/[slug]/enquiry/route";
import { POST as draft } from "@/app/api/leads/[id]/draft/route";
import { createNotification, markRead, notificationPrefs, syncExpiryNotifications } from "@/lib/notifications";
import { signSession } from "@/lib/auth";
import { Audit } from "@/models/Audit";
import { Lead } from "@/models/Lead";
import { Notification } from "@/models/Notification";
import { AgencySettings } from "@/models/AgencySettings";
import { ApiEvent } from "@/models/ApiEvent";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(async () => {
  await clearAll();
  authedAs(await signSession("64b000000000000000000001", "admin@example.com"));
});

const n = (key: string, over: object = {}) => ({ type: "new_lead" as const, title: "FIXTURE title", href: "/dashboard/leads", dedupeKey: key, ...over });
const post = (fn: typeof readRoute, body: unknown, origin = "http://x") => fn(new Request("http://x/api/notifications/read", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body) }));

describe("createNotification", () => {
  it("is deduplicated by key, also when called concurrently", async () => {
    const results = await Promise.all([1, 2, 3, 4, 5].map(() => createNotification(n("k1"))));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await Notification.countDocuments({})).toBe(1);
    expect(await createNotification(n("k1"))).toBe(false);
    expect(await createNotification(n("k2"))).toBe(true);
    expect(await Notification.countDocuments({})).toBe(2);
  });
  it("a disabled type is not created, other types still are", async () => {
    await AgencySettings.create({ key: "agency", notificationPrefs: { new_lead: false } });
    expect((await notificationPrefs()).new_lead).toBe(false);
    expect(await createNotification(n("a"))).toBe(false);
    expect(await createNotification(n("b", { type: "audit_complete" }))).toBe(true);
    expect(await Notification.countDocuments({})).toBe(1);
  });
  it("only keeps in-app paths and truncates long text", async () => {
    await createNotification(n("x", { href: "https://evil.example/", title: "t".repeat(500) }));
    await createNotification(n("y", { href: "//evil.example/" }));
    const [a, b] = await Notification.find({}).sort({ dedupeKey: 1 }).lean();
    expect(a.href).toBe("");
    expect(a.title).toHaveLength(120);
    expect(b.href).toBe("");
  });
});

describe("mark read", () => {
  it("marks one, then all, and sets a 90 day expiry only on read items", async () => {
    await createNotification(n("1"));
    await createNotification(n("2"));
    await createNotification(n("3"));
    const first = await Notification.findOne({ dedupeKey: "1" }).lean();
    expect(await markRead(String(first!._id))).toBe(1);
    expect(await markRead(String(first!._id))).toBe(0); // already read
    const read = await Notification.findOne({ dedupeKey: "1" }).lean();
    const days = (read!.expireAt!.getTime() - read!.readAt!.getTime()) / 86400000;
    expect(Math.round(days)).toBe(90);
    expect((await Notification.findOne({ dedupeKey: "2" }).lean())?.expireAt).toBeUndefined();
    expect(await markRead("all")).toBe(2);
    expect(await Notification.countDocuments({ readAt: { $exists: false } })).toBe(0);
  });
});

describe("API", () => {
  const list = (qs = "") => listRoute(new Request(`http://x/api/notifications${qs}`));
  it("count only by default, history with ?list=1, newest first, paginated, unread filter", async () => {
    for (let i = 0; i < 5; i++) await Notification.create({ type: "new_lead", title: `FIXTURE ${i}`, createdAt: new Date(2026, 0, 1 + i) });
    await Notification.updateOne({ title: "FIXTURE 4" }, { $set: { readAt: new Date() } });
    expect(await (await list()).json()).toEqual({ unreadCount: 4 });
    const page1 = await (await list("?list=1&pageSize=2")).json();
    expect(page1.items.map((i: { title: string }) => i.title)).toEqual(["FIXTURE 4", "FIXTURE 3"]);
    expect(page1).toMatchObject({ total: 5, unreadCount: 4, page: 1, pageSize: 2 });
    const page3 = await (await list("?list=1&pageSize=2&page=3")).json();
    expect(page3.items.map((i: { title: string }) => i.title)).toEqual(["FIXTURE 0"]);
    const unread = await (await list("?list=1&unread=1")).json();
    expect(unread.total).toBe(4);
    expect(unread.items.every((i: { read: boolean }) => !i.read)).toBe(true);
  });
  it("401 without a session on list and read, 403 cross-origin, 400 junk", async () => {
    authedAs(undefined);
    expect((await list("?list=1")).status).toBe(401);
    expect((await post(readRoute, { all: true })).status).toBe(401);
    authedAs(await signSession("64b000000000000000000001", "admin@example.com"));
    expect((await post(readRoute, { all: true }, "http://evil.example")).status).toBe(403);
    expect((await post(readRoute, { id: "nope" })).status).toBe(400);
    expect((await post(readRoute, {})).status).toBe(400);
  });
  it("mark one and mark all return the new unread count", async () => {
    await createNotification(n("1"));
    await createNotification(n("2"));
    const first = await Notification.findOne({ dedupeKey: "1" }).lean();
    expect(await (await post(readRoute, { id: String(first!._id) })).json()).toEqual({ changed: 1, unreadCount: 1 });
    expect(await (await post(readRoute, { all: true })).json()).toEqual({ changed: 1, unreadCount: 0 });
  });
});

describe("report_expiring (lazy, bounded)", () => {
  const now = new Date("2026-06-01T12:00:00Z");
  const mk = (name: string, expiresAt: Date, share: object = {}) => Audit.create({ url: "http://a.test/", businessName: name, share: { enabled: true, expiresAt, ...share } });
  it("notifies once for links ending within 48 hours, not for later, past, off or revoked links", async () => {
    await mk("Soon", new Date(now.getTime() + 3600_000));
    await mk("Edge", new Date(now.getTime() + 48 * 3600_000));
    await mk("Later", new Date(now.getTime() + 49 * 3600_000));
    await mk("Past", new Date(now.getTime() - 1000));
    await mk("Off", new Date(now.getTime() + 3600_000), { enabled: false });
    await mk("Revoked", new Date(now.getTime() + 3600_000), { revokedAt: now });
    expect(await syncExpiryNotifications(now)).toBe(2);
    expect(await syncExpiryNotifications(now)).toBe(0); // deduplicated
    const titles = (await Notification.find({ type: "report_expiring" }).lean()).map((x) => x.title).sort();
    expect(titles).toEqual(["Public report expires soon: Edge", "Public report expires soon: Soon"]);
  });
  it("a new expiry date makes a new notification", async () => {
    const a = await mk("Moved", new Date(now.getTime() + 3600_000));
    await syncExpiryNotifications(now);
    await Audit.updateOne({ _id: a._id }, { $set: { "share.expiresAt": new Date(now.getTime() + 7200_000) } });
    expect(await syncExpiryNotifications(now)).toBe(1);
  });
});

describe("hooks", () => {
  it("a public enquiry creates one new_lead notification linked to the leads page", async () => {
    const a = await Audit.create({ url: "http://a.test/", businessName: "Hooks Dental" });
    const res = await enquiry(new Request("http://x", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "5.5.5.5" }, body: JSON.stringify({ contactName: "Dr", email: "d@example.com", checkIds: [] }) }), { params: Promise.resolve({ slug: a.slug }) });
    expect(res.status).toBe(201);
    const items = await Notification.find({}).lean();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ type: "new_lead", href: "/dashboard/leads" });
  });
  it("a failed Gemini draft records an api event and one gemini_failed notification per hour, without the key", async () => {
    const key = "gem-test-key-1234567890-abcdef";
    const prev = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = key;
    // Local fake Gemini that always answers 500 (labelled fixture). The route calls the real host, so intercept at fetch.
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes("generativelanguage.googleapis.com") ? new Response("{}", { status: 500 }) : realFetch(input, init)) as typeof fetch;
    try {
      const a = await Audit.create({ url: "http://a.test/", businessName: "Draft Dental", checks: [{ id: "meta", status: "fail", evidence: "e", recommendation: "r", service: "seo" }] });
      const lead = await Lead.create({ auditId: a._id, contactName: "Dr", email: "d@example.com", checkIds: [] });
      for (let i = 0; i < 2; i++) expect((await draft(new Request("http://x", { method: "POST", headers: { "sec-fetch-site": "same-origin" } }), { params: Promise.resolve({ id: String(lead._id) }) })).status).toBe(502);
      expect(await Notification.countDocuments({ type: "gemini_failed" })).toBe(1);
      expect(await ApiEvent.countDocuments({ provider: "gemini", ok: false })).toBe(2);
      expect(JSON.stringify(await Notification.find({}).lean())).not.toContain(key);
      expect(JSON.stringify(await ApiEvent.find({}).lean())).not.toContain(key);
    } finally {
      globalThis.fetch = realFetch;
      if (prev === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = prev;
    }
  });
});
