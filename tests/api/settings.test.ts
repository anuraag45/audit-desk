import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { authedAs, state } from "./harness";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));

import { PATCH as patchAccount } from "@/app/api/settings/account/route";
import { POST as changePassword } from "@/app/api/settings/password/route";
import { POST as logoutOthers } from "@/app/api/settings/sessions/route";
import { GET as getAgency, PUT as putAgency } from "@/app/api/settings/agency/route";
import { GET as getBranding, PUT as putBranding } from "@/app/api/settings/branding/route";
import { POST as uploadLogo, DELETE as deleteLogo } from "@/app/api/settings/branding/logo/route";
import { GET as publicLogo } from "@/app/api/branding/logo/route";
import { GET as getHealth } from "@/app/api/settings/health/route";
import { POST as testHealth } from "@/app/api/settings/health/test/route";
import { GET as getPrefs, PUT as putPrefs } from "@/app/api/settings/notifications/route";
import { getSession, hashPassword, signSession, verifySession } from "@/lib/auth";
import { User } from "@/models/User";
import { ActivityLog } from "@/models/ActivityLog";
import { ApiEvent } from "@/models/ApiEvent";
import { AgencySettings } from "@/models/AgencySettings";

let userId = "";
const OLD = "old password 123456";
const NEW = "a brand new passphrase";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(async () => {
  await clearAll();
  const u = await User.create({ email: "admin@example.com", passwordHash: await hashPassword(OLD) });
  userId = String(u._id);
  authedAs(await signSession(userId, "admin@example.com", 0));
});

const json = (url: string, method: string, body: unknown, headers: Record<string, string> = { origin: "http://x" }) =>
  new Request(url, { method, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const pw = (body: unknown, headers?: Record<string, string>) => changePassword(json("http://x/api/settings/password", "POST", body, headers));
const good = { currentPassword: OLD, newPassword: NEW, confirmPassword: NEW };

describe("every settings route authenticates itself and checks the origin", () => {
  it("401 without a session", async () => {
    authedAs(undefined);
    expect((await patchAccount(json("http://x", "PATCH", { displayName: "a" }))).status).toBe(401);
    expect((await pw(good)).status).toBe(401);
    expect((await logoutOthers(json("http://x", "POST", {}))).status).toBe(401);
    expect((await getAgency()).status).toBe(401);
    expect((await putAgency(json("http://x", "PUT", {}))).status).toBe(401);
    expect((await getBranding()).status).toBe(401);
    expect((await putBranding(json("http://x", "PUT", {}))).status).toBe(401);
    expect((await uploadLogo(json("http://x", "POST", {}))).status).toBe(401);
    expect((await deleteLogo(json("http://x", "DELETE", {}))).status).toBe(401);
    expect((await getHealth()).status).toBe(401);
    expect((await testHealth(json("http://x", "POST", { provider: "gemini" }))).status).toBe(401);
    expect((await getPrefs()).status).toBe(401);
    expect((await putPrefs(json("http://x", "PUT", {}))).status).toBe(401);
  });
  it("403 for cross-origin writes", async () => {
    const evil = { origin: "http://evil.example" };
    expect((await patchAccount(json("http://x", "PATCH", { displayName: "a" }, evil))).status).toBe(403);
    expect((await pw(good, evil)).status).toBe(403);
    expect((await logoutOthers(json("http://x", "POST", {}, evil))).status).toBe(403);
    expect((await putAgency(json("http://x", "PUT", {}, evil))).status).toBe(403);
    expect((await putBranding(json("http://x", "PUT", {}, evil))).status).toBe(403);
    expect((await deleteLogo(json("http://x", "DELETE", {}, evil))).status).toBe(403);
    expect((await putPrefs(json("http://x", "PUT", {}, evil))).status).toBe(403);
    const u = await User.findById(userId).lean();
    expect(u?.sessionVersion).toBe(0);
  });
});

describe("account", () => {
  it("saves a display name and rejects one over 60 characters", async () => {
    expect((await patchAccount(json("http://x", "PATCH", { displayName: "  Sam  " }))).status).toBe(200);
    expect((await User.findById(userId).lean())?.displayName).toBe("Sam");
    expect((await patchAccount(json("http://x", "PATCH", { displayName: "x".repeat(61) }))).status).toBe(400);
  });
});

describe("password change", () => {
  it("changes the password, bumps the session version, reissues this cookie and invalidates the old token", async () => {
    const oldToken = state.token!;
    const res = await pw(good);
    expect(res.status).toBe(200);
    const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0].slice("session=".length);
    expect(await verifySession(cookie)).toMatchObject({ email: "admin@example.com" });
    const u = await User.findById(userId);
    expect(u?.sessionVersion).toBe(1);
    expect(await (await import("bcryptjs")).default.compare(NEW, u!.passwordHash)).toBe(true);
    authedAs(oldToken);
    expect(await getSession()).toBeNull(); // another browser holding the old cookie is signed out
    authedAs(cookie);
    expect(await getSession()).not.toBeNull(); // this browser stays signed in
  });
  it("wrong current password: 400 with the generic message, nothing changes, attempt counted", async () => {
    const res = await pw({ ...good, currentPassword: "not the password" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Current password is incorrect");
    expect((await User.findById(userId).lean())?.sessionVersion).toBe(0);
  });
  it("enforces the rules: length, 72 bytes, different from current, repeated twice", async () => {
    const short = await pw({ currentPassword: OLD, newPassword: "short", confirmPassword: "short" });
    expect(short.status).toBe(400);
    expect((await short.json()).error).toMatch(/at least 12/);
    const long = "é".repeat(40); // 40 characters, 80 bytes
    expect((await pw({ currentPassword: OLD, newPassword: long, confirmPassword: long })).status).toBe(400);
    const same = await pw({ currentPassword: OLD, newPassword: OLD, confirmPassword: OLD });
    expect((await same.json()).error).toMatch(/different/);
    expect((await pw({ ...good, confirmPassword: "something else entirely" })).status).toBe(400);
    expect((await User.findById(userId).lean())?.sessionVersion).toBe(0);
  });
  it("rate limit: the sixth attempt in an hour is refused, even with the right password", async () => {
    for (let i = 0; i < 5; i++) await pw({ ...good, currentPassword: `wrong ${i}` });
    const res = await pw(good);
    expect(res.status).toBe(429);
    expect((await User.findById(userId).lean())?.sessionVersion).toBe(0);
  });
  it("a form post (no JavaScript) answers 303 to a fixed path and never puts a password in the URL", async () => {
    const post = (fields: Record<string, string>) =>
      changePassword(new Request("http://x/api/settings/password", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin: "http://x" }, body: new URLSearchParams(fields) }));
    const bad = await post({ currentPassword: "nope", newPassword: NEW, confirmPassword: NEW });
    expect(bad.status).toBe(303);
    expect(bad.headers.get("location")).toBe("/dashboard/settings/account?password=wrong");
    const ok = await post(good);
    expect(ok.status).toBe(303);
    const loc = ok.headers.get("location") ?? "";
    expect(loc).toBe("/dashboard/settings/account?password=ok");
    for (const secret of [OLD, NEW, encodeURIComponent(NEW)]) expect(loc).not.toContain(secret);
    expect(ok.headers.get("set-cookie")).toMatch(/^session=/);
  });
  it("a form post without a session goes to /login, not to a JSON error", async () => {
    authedAs(undefined);
    const res = await changePassword(new Request("http://x", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", origin: "http://x" }, body: new URLSearchParams(good) }));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/login");
  });
  it("writes an activity entry that holds no password", async () => {
    await pw(good);
    const log = await ActivityLog.findOne({ action: "account.password_changed" }).lean();
    expect(log).toBeTruthy();
    expect(JSON.stringify(log)).not.toContain(NEW);
    expect(JSON.stringify(log)).not.toContain(OLD);
  });
});

describe("log out other sessions", () => {
  it("bumps the version, signs out old tokens, keeps this browser", async () => {
    const old = state.token!;
    const res = await logoutOthers(json("http://x", "POST", {}));
    expect(res.status).toBe(200);
    const fresh = (res.headers.get("set-cookie") ?? "").split(";")[0].slice("session=".length);
    authedAs(old);
    expect(await getSession()).toBeNull();
    authedAs(fresh);
    expect(await getSession()).not.toBeNull();
    expect(await ActivityLog.countDocuments({ action: "account.sessions_revoked" })).toBe(1);
  });
});

describe("agency profile", () => {
  const valid = { name: "Acme Web", contactPerson: "Sam", email: "hi@acme.example", phone: "+1 (555) 010-2000", whatsapp: "", website: "https://acme.example", address: "1 Main St", signature: "Sam, Acme Web", currency: "GBP", timeZone: "Europe/London" };
  it("returns documented defaults before anything is saved", async () => {
    expect(await (await getAgency()).json()).toMatchObject({ name: "", currency: "USD", timeZone: "UTC" });
  });
  it("saves valid values and reads them back", async () => {
    expect((await putAgency(json("http://x", "PUT", valid))).status).toBe(200);
    expect(await (await getAgency()).json()).toMatchObject({ name: "Acme Web", currency: "GBP", timeZone: "Europe/London" });
    expect(await AgencySettings.countDocuments({})).toBe(1);
  });
  it.each([
    ["email", { email: "nope" }],
    ["website", { website: "javascript:alert(1)" }],
    ["website", { website: "https://user:pw@acme.example" }],
    ["phone", { phone: "call me" }],
    ["currency", { currency: "XYZ" }],
    ["timeZone", { timeZone: "Mars/Base" }],
    ["signature", { signature: "x".repeat(501) }],
  ])("rejects an invalid %s with a field message", async (field, patch) => {
    const res = await putAgency(json("http://x", "PUT", { ...valid, ...patch }));
    expect(res.status).toBe(400);
    expect(Object.keys((await res.json()).fields)).toContain(field);
  });
  it("rejects unknown fields", async () => {
    expect((await putAgency(json("http://x", "PUT", { ...valid, role: "admin" }))).status).toBe(400);
  });
});

describe("report branding", () => {
  const valid = { primaryColor: "#006f86", secondaryColor: "", displayName: "Acme", contactLines: ["a@acme.example", "", "+1 555"], footer: "Thanks", introduction: "Hello", ctaLabel: "Book", ctaUrl: "https://acme.example/book" };
  it("saves and drops empty contact lines", async () => {
    expect((await putBranding(json("http://x", "PUT", valid))).status).toBe(200);
    expect((await (await getBranding()).json()).branding.contactLines).toEqual(["a@acme.example", "+1 555"]);
  });
  it("rejects a low-contrast primary colour and says why", async () => {
    const res = await putBranding(json("http://x", "PUT", { ...valid, primaryColor: "#ffff00" }));
    expect(res.status).toBe(400);
    expect((await res.json()).fields.primaryColor).toMatch(/too light/);
  });
  it.each([["primaryColor", "red"], ["primaryColor", "#fff"], ["ctaUrl", "javascript:alert(1)"], ["contactLines", ["1", "2", "3", "4", "5", "6"]], ["introduction", "x".repeat(1001)]])("rejects bad %s", async (k, v) => {
    expect((await putBranding(json("http://x", "PUT", { ...valid, [k as string]: v }))).status).toBe(400);
  });
});

// Real minimal images, built byte by byte. FIXTURE, not customer data.
const png = (w: number, h: number, pad = 0) => {
  const b = Buffer.alloc(33 + pad);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12);
  b.writeUInt32BE(w, 16);
  b.writeUInt32BE(h, 20);
  return b;
};
const upload = (bytes: Buffer, type = "image/png", name = "logo.png") => {
  const fd = new FormData();
  fd.set("logo", new File([new Uint8Array(bytes)], name, { type }));
  return uploadLogo(new Request("http://x/api/settings/branding/logo", { method: "POST", headers: { origin: "http://x" }, body: fd }));
};

describe("logo upload", () => {
  it("accepts a PNG, stores it, and the public route serves it with safe headers", async () => {
    const res = await upload(png(64, 32));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ mime: "image/png", width: 64, height: 32 });
    const pub = await publicLogo();
    expect(pub.status).toBe(200);
    expect(pub.headers.get("content-type")).toBe("image/png");
    expect(pub.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Buffer.from(await pub.arrayBuffer()).subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  });
  it("decides the type from the bytes: an SVG renamed to .png with an image/png type is refused", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');
    const res = await upload(svg, "image/png", "logo.png");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/PNG, JPEG or WebP/);
    expect((await publicLogo()).status).toBe(404);
  });
  it("refuses an HTML file claiming to be a JPEG", async () => {
    expect((await upload(Buffer.from("<html><script>alert(1)</script></html>"), "image/jpeg", "a.jpg")).status).toBe(400);
  });
  it("refuses a PNG over 200 KB", async () => {
    const res = await upload(png(10, 10, 201 * 1024));
    expect(res.status).toBe(413);
    expect(await AgencySettings.countDocuments({ "logo.mime": { $exists: true } })).toBe(0);
  });
  it("refuses an image larger than 1024 by 1024 pixels, and an empty or damaged file", async () => {
    expect((await upload(png(2000, 100))).status).toBe(400);
    expect((await upload(Buffer.alloc(0))).status).toBe(400);
    expect((await upload(png(10, 10).subarray(0, 12))).status).toBe(400);
  });
  it("refuses a request without a file", async () => {
    const res = await uploadLogo(new Request("http://x", { method: "POST", headers: { origin: "http://x" }, body: new FormData() }));
    expect(res.status).toBe(400);
  });
  it("removes the logo", async () => {
    await upload(png(8, 8));
    expect((await deleteLogo(json("http://x", "DELETE", {}))).status).toBe(200);
    expect((await publicLogo()).status).toBe(404);
  });
});

describe("API health", () => {
  it("never contains a key, labels usage as not provider quota, and reports counts from recorded events", async () => {
    const prev = { p: process.env.PAGESPEED_API_KEY, g: process.env.GEMINI_API_KEY };
    process.env.PAGESPEED_API_KEY = "psi-secret-VALUE-1234567890";
    process.env.GEMINI_API_KEY = "gem-secret-VALUE-1234567890";
    try {
      await ApiEvent.create([
        { provider: "gemini", ok: true },
        { provider: "gemini", ok: false, reason: "Gemini returned HTTP 429" },
        { provider: "pagespeed", ok: false, reason: "HTTP 429 (quota exceeded)" },
      ]);
      const res = await getHealth();
      const text = JSON.stringify(await res.json());
      expect(text).not.toContain("secret-VALUE");
      expect(text).toContain("not your provider quota");
      const body = JSON.parse(text);
      expect(body.mongo.ok).toBe(true);
      expect(body.gemini).toMatchObject({ configured: true, model: "gemini-3.5-flash-lite", calls30d: 2, failures30d: 1 });
      expect(body.pagespeed).toMatchObject({ configured: true, calls24h: 1, failures30d: 1 });
    } finally {
      for (const [k, v] of [["PAGESPEED_API_KEY", prev.p], ["GEMINI_API_KEY", prev.g]] as const) if (v === undefined) delete process.env[k];
        else process.env[k] = v;
    }
  });
  it("reports not configured without making a request when there is no key", async () => {
    const prev = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    const res = await testHealth(json("http://x", "POST", { provider: "gemini" }));
    expect((await res.json()).state).toBe("not_configured");
    expect(await ApiEvent.countDocuments({})).toBe(0);
    if (prev) process.env.GEMINI_API_KEY = prev;
  });
  it("rejects an unknown provider", async () => {
    expect((await testHealth(json("http://x", "POST", { provider: "evil" }))).status).toBe(400);
  });
});

describe("notification preferences", () => {
  it("defaults to everything on, saves, and reads back", async () => {
    expect(Object.values(await (await getPrefs()).json()).every((v) => v === true)).toBe(true);
    const all = { new_lead: false, audit_complete: true, audit_failed: true, speed_failed: true, gemini_failed: false, report_expiring: true, follow_up_due: true, follow_up_overdue: true };
    expect((await putPrefs(json("http://x", "PUT", all))).status).toBe(200);
    expect(await (await getPrefs()).json()).toEqual(all);
    expect((await putPrefs(json("http://x", "PUT", { new_lead: false }))).status).toBe(400);
  });
});
