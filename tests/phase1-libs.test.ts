import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { MongoMemoryServer } from "mongodb-memory-server";
import { startDb, stopDb, syncAllIndexes, clearAll } from "./db-helper";
import { authedAs, state } from "./api/harness";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import ReportPage from "@/app/r/[slug]/page";
import { POST as runSpeed } from "@/app/api/audits/[id]/speed/route";
import { contrastOnWhite, hasEnoughContrast, inspectLogo } from "@/lib/branding";
import { passwordProblems, passwordStrength } from "@/lib/password-policy";
import { migratePhase1, planAuditMigration } from "@/lib/migrate-phase1";
import { resetAdminPassword } from "@/lib/admin-reset";
import { redactSecrets } from "@/lib/api-events";
import { hashPassword, signSession, verifyPassword } from "@/lib/auth";
import { Audit } from "@/models/Audit";
import { AgencySettings } from "@/models/AgencySettings";
import { Notification } from "@/models/Notification";
import { User } from "@/models/User";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(clearAll);

describe("inspectLogo (magic bytes)", () => {
  const jpeg = (w: number, h: number) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x0b, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x01, 0x01, 0x11, 0x00]);
  const webpLossy = (w: number, h: number) => {
    const b = Buffer.alloc(30);
    b.write("RIFF", 0);
    b.writeUInt32LE(22, 4);
    b.write("WEBP", 8);
    b.write("VP8 ", 12);
    b.writeUInt32LE(10, 16);
    b[23] = 0x9d;
    b[24] = 0x01;
    b[25] = 0x2a;
    b.writeUInt16LE(w, 26);
    b.writeUInt16LE(h, 28);
    return b;
  };
  it("reads size from a JPEG and a WebP", () => {
    expect(inspectLogo(jpeg(300, 120))).toEqual({ ok: true, mime: "image/jpeg", width: 300, height: 120 });
    expect(inspectLogo(webpLossy(500, 200))).toEqual({ ok: true, mime: "image/webp", width: 500, height: 200 });
  });
  it("rejects oversize dimensions, GIF, SVG, plain text and RIFF that is not WebP", () => {
    expect(inspectLogo(jpeg(1025, 10)).ok).toBe(false);
    expect(inspectLogo(Buffer.from("GIF89a....")).ok).toBe(false);
    expect(inspectLogo(Buffer.from("<svg></svg>")).ok).toBe(false);
    expect(inspectLogo(Buffer.from("hello world, definitely text")).ok).toBe(false);
    const wav = Buffer.alloc(40);
    wav.write("RIFF", 0);
    wav.write("WAVE", 8);
    expect(inspectLogo(wav).ok).toBe(false);
  });
  it("rejects exactly over the size cap", () => {
    expect(inspectLogo(new Uint8Array(200 * 1024 + 1)).ok).toBe(false);
  });
});

describe("colour contrast", () => {
  it("white-on-white is 1, black is 21, and 4.5 is the cut-off", () => {
    expect(contrastOnWhite("#ffffff")).toBeCloseTo(1, 1);
    expect(contrastOnWhite("#000000")).toBeCloseTo(21, 0);
    expect(hasEnoughContrast("#006f86")).toBe(true);
    expect(hasEnoughContrast("#767676")).toBe(true); // 4.54
    expect(hasEnoughContrast("#777777")).toBe(false); // 4.48
    expect(hasEnoughContrast("#ffff00")).toBe(false);
  });
});

describe("password policy", () => {
  it("12 to 72 bytes, different from current", () => {
    expect(passwordProblems("short")).toHaveLength(1);
    expect(passwordProblems("twelve chars")).toEqual([]);
    expect(passwordProblems("a".repeat(72))).toEqual([]);
    expect(passwordProblems("a".repeat(73))).toHaveLength(1);
    expect(passwordProblems("same password 1", "same password 1")).toHaveLength(1);
  });
  it("strength is a text label by length and variety", () => {
    expect(passwordStrength("abc").label).toBe("Too short");
    expect(passwordStrength("abcdefghijkl").label).toBe("Fair");
    expect(passwordStrength("Abcdefghijkl1234!").label).toBe("Strong");
  });
});

describe("redactSecrets", () => {
  it("removes key, password and token query values and Google-style keys", () => {
    expect(redactSecrets("x?key=abc&password=hunter2 token=zzz")).toBe("x?key=[redacted]&password=[redacted] token=[redacted]");
    expect(redactSecrets("AIzaSyA1234567890123456789012345")).toBe("[redacted]");
  });
});

describe("migrate-phase1", () => {
  // Legacy-shaped documents written straight to the collection, bypassing the model's save hook.
  const legacy = (over: object = {}) =>
    Audit.collection.insertOne({
      slug: Math.random().toString(36).slice(2).padEnd(22, "x"),
      url: "https://www.Legacy.example/",
      businessName: "FIXTURE legacy",
      vertical: "dental",
      status: "complete",
      speedState: "done",
      checks: [
        { id: "meta", status: "pass", evidence: "", recommendation: "", service: "seo" },
        { id: "crawl", status: "fail", evidence: "", recommendation: "", service: "seo" },
        { id: "speed", status: "pass", evidence: "mobile performance score 87/100 (good); LCP 2.1 s.", recommendation: "", service: "speed" },
        { id: "contact", status: "unknown", evidence: "", recommendation: "", service: "x" },
      ],
      createdAt: new Date(),
      ...over,
    });
  it("dry run changes nothing and reports what it would do", async () => {
    await legacy();
    const r = await migratePhase1({ apply: false });
    expect(r).toMatchObject({ scanned: 1, changed: 1, applied: false, fields: { counts: 1, normalizedUrl: 1, speedScore: 1 } });
    const doc = await Audit.collection.findOne({});
    expect(doc).not.toHaveProperty("failCount");
    expect(doc).not.toHaveProperty("speedScore");
  });
  it("apply backfills counts, normalised URL and the speed score, and a second run changes nothing", async () => {
    await legacy();
    expect((await migratePhase1({ apply: true })).changed).toBe(1);
    const doc = await Audit.collection.findOne({});
    expect(doc).toMatchObject({ passCount: 2, failCount: 1, unknownCount: 1, speedScore: 87, normalizedUrl: "https://legacy.example/", host: "legacy.example" });
    const again = await migratePhase1({ apply: true });
    expect(again.changed).toBe(0);
    expect(await Audit.collection.findOne({})).toMatchObject({ failCount: 1, speedScore: 87 });
  });
  it("never overwrites an existing value, even a different one", async () => {
    await legacy({ failCount: 9, speedScore: 12, normalizedUrl: "https://kept.example/", host: "kept.example" });
    await migratePhase1({ apply: true });
    expect(await Audit.collection.findOne({})).toMatchObject({ failCount: 9, speedScore: 12, normalizedUrl: "https://kept.example/", host: "kept.example", passCount: 2 });
  });
  it("leaves speedScore unset when there is no real score (unknown or pending speed check)", async () => {
    await legacy({ checks: [{ id: "speed", status: "unknown", evidence: "We could not measure speed because HTTP 429.", recommendation: "", service: "speed" }] });
    await migratePhase1({ apply: true });
    expect(await Audit.collection.findOne({})).not.toHaveProperty("speedScore");
  });
  it("planAuditMigration is pure and ignores impossible scores", () => {
    expect(planAuditMigration({ _id: 1, url: "https://a.test/", checks: [{ id: "speed", status: "pass", evidence: "mobile performance score 140/100" }] })).not.toHaveProperty("speedScore");
  });
});

describe("resetAdminPassword (owner CLI core)", () => {
  beforeEach(async () => {
    await User.create({ email: "admin@example.com", passwordHash: await hashPassword("original password 1"), sessionVersion: 3 });
  });
  it("refuses without confirmation and changes nothing", async () => {
    const r = await resetAdminPassword({ email: "admin@example.com", password: "a new password 123", confirmed: false });
    expect(r.ok).toBe(false);
    expect((await User.findOne({}).lean())?.sessionVersion).toBe(3);
  });
  it("refuses a missing or weak password and an unknown account (never creates one)", async () => {
    expect((await resetAdminPassword({ email: "admin@example.com", password: undefined, confirmed: true })).ok).toBe(false);
    expect((await resetAdminPassword({ email: "admin@example.com", password: "short", confirmed: true })).ok).toBe(false);
    expect((await resetAdminPassword({ email: "other@example.com", password: "a new password 123", confirmed: true })).ok).toBe(false);
    expect(await User.countDocuments({})).toBe(1);
  });
  it("sets the password, bumps the session version and never returns the password", async () => {
    const r = await resetAdminPassword({ email: "ADMIN@example.com", password: "a new password 123", confirmed: true });
    expect(r).toEqual({ ok: true });
    const u = await User.findOne({}).lean();
    expect(u?.sessionVersion).toBe(4);
    expect(await verifyPassword("a new password 123", u!.passwordHash)).toBe(true);
  });
  it("the script refuses without --confirm and never prints the password", async () => {
    const mongo = await MongoMemoryServer.create();
    try {
      const run = (args: string[]) =>
        spawnSync("npx", ["tsx", "scripts/reset-admin-password.ts", ...args], {
          encoding: "utf8",
          env: { ...process.env, MONGODB_URI: mongo.getUri(), AUTH_SECRET: "test-secret-test-secret-test-secret-123456", ADMIN_EMAIL: "admin@example.com", ADMIN_PASSWORD: "super secret value 999" },
          timeout: 60_000,
        });
      const refused = run([]);
      expect(refused.status).toBe(2);
      expect(refused.stdout + refused.stderr).not.toContain("super secret value 999");
      expect(refused.stderr).toMatch(/--confirm/);
      const noUser = run(["--confirm"]);
      expect(noUser.status).toBe(1);
      expect(noUser.stdout + noUser.stderr).not.toContain("super secret value 999");
    } finally {
      await mongo.stop();
    }
  }, 90_000);
});

describe("public report branding", () => {
  const render = async (slug: string) => {
    const stream = await renderToReadableStream(createElement(ReportPage, { params: Promise.resolve({ slug }) }));
    await stream.allReady;
    return new Response(stream).text();
  };
  const checks = [{ id: "meta", status: "pass", evidence: "ok", recommendation: "", service: "seo" }];
  it("an unbranded report has no brand header or footer (renders as before)", async () => {
    const a = await Audit.create({ url: "http://b.test/", businessName: "Plain Dental", checks });
    const html = await render(a.slug);
    expect(html).not.toContain("brand-header");
    expect(html).not.toContain("brand-footer");
  });
  it("a branded report shows name, logo, intro, contacts and CTA, escaped, and keeps the existing content", async () => {
    await AgencySettings.create({
      key: "agency",
      name: "Acme Web",
      branding: { displayName: "Acme <b>Web</b>", introduction: "Hello <script>x</script>", contactLines: ["hi@acme.example"], footer: "Footer text", ctaLabel: "Book now", ctaUrl: "https://acme.example/book", primaryColor: "#006f86" },
      logo: { mime: "image/png", dataBase64: "AAAA", bytes: 3, updatedAt: new Date() },
    });
    const a = await Audit.create({ url: "http://b.test/", businessName: "Branded Dental", checks });
    const html = await render(a.slug);
    expect(html).toContain("brand-header");
    expect(html).toContain("brand-footer");
    expect(html).toContain("Acme &lt;b&gt;Web&lt;/b&gt;");
    expect(html).toContain("Hello &lt;script&gt;x&lt;/script&gt;");
    expect(html).not.toContain("<script>x</script>");
    expect(html).toContain("/api/branding/logo?v=");
    expect(html).toContain('href="https://acme.example/book"');
    expect(html).toContain("Book now");
    expect(html).toContain("Website audit:"); // existing identity kept
    expect(html).toContain("Branded Dental");
    expect(html).not.toContain("dataBase64");
    expect(html).not.toContain("AAAA");
  });
  it("a javascript: CTA stored by hand is not rendered as a link", async () => {
    await AgencySettings.create({ key: "agency", branding: { displayName: "X", ctaUrl: "javascript:alert(1)" } });
    const a = await Audit.create({ url: "http://b.test/", businessName: "Branded Dental", checks });
    expect(await render(a.slug)).not.toContain("javascript:");
  });
});

describe("speed failure notification", () => {
  it("a failed PageSpeed run records one notification per audit and day and leaves the check unknown", async () => {
    authedAs(await signSession("64b000000000000000000001", "admin@example.com"));
    const realFetch = globalThis.fetch;
    // Fixture: PageSpeed answers 429 (labelled fake, intercepted at the HTTP boundary).
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes("pagespeedonline") ? new Response(JSON.stringify({ error: { status: "RESOURCE_EXHAUSTED" } }), { status: 429 }) : realFetch(input, init)) as typeof fetch;
    try {
      const a = await Audit.create({ url: "http://b.test/", businessName: "Speed Dental", checks: [{ id: "speed", status: "unknown", evidence: "", recommendation: "", service: "speed" }] });
      for (let i = 0; i < 2; i++) await runSpeed(new Request("http://x", { method: "POST", headers: { "sec-fetch-site": "same-origin" } }), { params: Promise.resolve({ id: String(a._id) }) });
      expect(await Notification.countDocuments({ type: "speed_failed" })).toBe(1);
      expect((await Audit.findById(a._id).lean())?.speedState).toBe("failed");
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
