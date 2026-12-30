import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { startDb, stopDb, syncAllIndexes, clearAll } from "./db-helper";

// Request scope for the page hook. FIXTURE values only.
const req = vi.hoisted(() => ({ headers: {} as Record<string, string>, cookie: undefined as string | undefined, scope: true, queued: [] as (() => unknown)[] }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }), notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.mock("next/headers", () => ({
  headers: async () => { if (!req.scope) throw new Error("outside a request scope"); return new Headers(req.headers); },
  cookies: async () => ({ get: (n: string) => (n === "session" && req.cookie ? { value: req.cookie } : undefined) }),
}));
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: (fn: () => unknown) => { req.queued.push(fn); } }));

import ReportPage from "@/app/r/[slug]/page";
import { isBot } from "@/lib/analytics/bots";
import { auditAnalytics } from "@/lib/analytics/queries";
import { recordView } from "@/lib/analytics/record-view";
import { visitorHash } from "@/lib/analytics/visitor-hash";
import { signSession } from "@/lib/auth";
import { Audit } from "@/models/Audit";
import { Lead } from "@/models/Lead";
import { ReportView } from "@/models/ReportView";

beforeAll(async () => { await startDb(); await syncAllIndexes(); });
afterAll(stopDb);
beforeEach(async () => { await clearAll(); req.headers = { "user-agent": "Mozilla/5.0 (X11; Linux) Firefox/130.0", "x-forwarded-for": "203.0.113.7" }; req.cookie = undefined; req.scope = true; req.queued = []; });

const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36";
const mk = () => Audit.create({ url: "http://site.test/", businessName: "FIXTURE Clinic", status: "complete", speedState: "done", checks: [] });
const render = async (slug: string) => {
  const stream = await renderToReadableStream(createElement(ReportPage, { params: Promise.resolve({ slug }) }));
  await stream.allReady;
  const html = await new Response(stream).text();
  for (const fn of req.queued.splice(0)) await fn(); // what Next runs after the response
  return html;
};

describe("bot list and visitor hash", () => {
  it("flags crawlers, previews, headless tools and a missing agent, not ordinary browsers", () => {
    for (const ua of ["Googlebot/2.1", "facebookexternalhit/1.1", "WhatsApp/2.23", "Slackbot-LinkExpanding", "Twitterbot/1.0", "LinkedInBot/1.0", "Applebot/0.1", "bingbot/2.0", "HeadlessChrome/120", "Chrome-Lighthouse", "curl/8.0", "", null, undefined]) expect(isBot(ua), String(ua)).toBe(true);
    expect(isBot(BROWSER)).toBe(false);
    expect(isBot("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1")).toBe(false);
  });
  it("is 16 hex chars, stable within a day, different across days, ips and agents, and does not contain its inputs", () => {
    const a = visitorHash("203.0.113.7", BROWSER, "2026-12-30");
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(visitorHash("203.0.113.7", BROWSER, "2026-12-30")).toBe(a);
    expect(visitorHash("203.0.113.7", BROWSER, "2026-12-31")).not.toBe(a);
    expect(visitorHash("203.0.113.8", BROWSER, "2026-12-30")).not.toBe(a);
    expect(visitorHash("203.0.113.7", BROWSER + "x", "2026-12-30")).not.toBe(a);
  });
});

describe("recordView", () => {
  it("counts the same visitor once per day with a rising load count, and a new day as a new visitor", async () => {
    const a = await mk();
    const base = { auditId: String(a._id), ip: "203.0.113.7", userAgent: BROWSER, isOwner: false };
    expect(await recordView({ ...base, now: new Date("2026-12-30T10:00:00Z") })).toBe("recorded");
    await recordView({ ...base, now: new Date("2026-12-30T11:00:00Z") });
    await recordView({ ...base, ip: "198.51.100.9", now: new Date("2026-12-30T12:00:00Z") });
    await recordView({ ...base, now: new Date("2026-12-31T09:00:00Z") });
    const s = await auditAnalytics(String(a._id));
    expect(s.totalViews).toBe(4);
    expect(s.approxUniqueViews).toBe(3);
    expect(s.firstViewAt?.toISOString()).toBe("2026-12-30T10:00:00.000Z");
    expect(s.lastViewAt?.toISOString()).toBe("2026-12-31T09:00:00.000Z");
    expect(await ReportView.countDocuments()).toBe(3);
  });
  it("skips bots and the signed-in owner", async () => {
    const a = await mk();
    expect(await recordView({ auditId: String(a._id), ip: "1.1.1.1", userAgent: "Googlebot/2.1", isOwner: false })).toBe("bot");
    expect(await recordView({ auditId: String(a._id), ip: "1.1.1.1", userAgent: BROWSER, isOwner: true })).toBe("owner");
    expect(await ReportView.countDocuments()).toBe(0);
  });
  it("stores no raw IP, no user agent text and only the documented fields", async () => {
    const a = await mk();
    await recordView({ auditId: String(a._id), ip: "203.0.113.7", userAgent: BROWSER, isOwner: false });
    const raw = JSON.stringify(await ReportView.find().lean());
    expect(raw).not.toContain("203.0.113.7");
    expect(raw).not.toContain("Mozilla");
    expect(Object.keys((await ReportView.findOne().lean())!).sort()).toEqual(["_id", "at", "auditId", "day", "lastAt", "views", "visitorHash"]);
  });
  it("never throws when the write fails", async () => {
    const spy = vi.spyOn(ReportView, "updateOne").mockRejectedValue(new Error("db down"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await recordView({ auditId: "a".repeat(24), ip: "1.1.1.1", userAgent: BROWSER, isOwner: false })).toBe("error");
    spy.mockRestore();
    log.mockRestore();
  });
  it("has a 400 day TTL index", async () => {
    const idx = await ReportView.collection.indexes();
    expect(idx.find((i) => i.key.at === 1)?.expireAfterSeconds).toBe(400 * 86_400);
  });
});

describe("analytics numbers", () => {
  it("reports enquiries, ticked fixes and conversion, 'no data' with no views", async () => {
    const a = await mk();
    await Lead.create({ auditId: a._id, contactName: "FIXTURE A", email: "a@example.test", checkIds: ["meta", "speed"] });
    await Lead.create({ auditId: a._id, contactName: "FIXTURE B", email: "b@example.test", checkIds: ["crawl"] });
    await Lead.create({ auditId: a._id, source: "manual", businessName: "FIXTURE manual", email: "m@example.test", checkIds: ["crawl"] });
    let s = await auditAnalytics(String(a._id));
    expect(s).toMatchObject({ totalViews: 0, approxUniqueViews: 0, enquiries: 2, selectedFixes: 3, conversion: null });
    for (const ip of ["1.1.1.1", "2.2.2.2", "3.3.3.3", "4.4.4.4"]) await recordView({ auditId: String(a._id), ip, userAgent: BROWSER, isOwner: false });
    s = await auditAnalytics(String(a._id));
    expect(s.approxUniqueViews).toBe(4);
    expect(s.conversion).toBe(0.5);
  });
});

describe("public report page hook", () => {
  it("records one view after the response for a browser and renders the same page", async () => {
    const a = await mk();
    req.headers["user-agent"] = BROWSER;
    const html = await render(a.slug);
    expect(html).toContain("FIXTURE Clinic");
    expect((await auditAnalytics(String(a._id))).totalViews).toBe(1);
  });
  it("does not record a bot, a signed-in preview, or a revoked report", async () => {
    const a = await mk();
    req.headers["user-agent"] = "Googlebot/2.1";
    await render(a.slug);
    req.headers["user-agent"] = BROWSER;
    req.cookie = await signSession("a".repeat(24), "admin@example.test");
    await render(a.slug);
    req.cookie = undefined;
    await Audit.updateOne({ _id: a._id }, { $set: { "share.revokedAt": new Date() } });
    await expect(render(a.slug)).rejects.toThrow("NEXT_NOT_FOUND");
    expect(await ReportView.countDocuments()).toBe(0);
  });
  it("renders when there is no request scope or the write fails", async () => {
    const a = await mk();
    req.scope = false;
    expect(await render(a.slug)).toContain("FIXTURE Clinic");
    req.scope = true;
    req.headers["user-agent"] = BROWSER;
    const spy = vi.spyOn(ReportView, "updateOne").mockRejectedValue(new Error("db down"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await render(a.slug)).toContain("FIXTURE Clinic");
    spy.mockRestore();
    log.mockRestore();
    expect(await ReportView.countDocuments()).toBe(0);
  });
});
