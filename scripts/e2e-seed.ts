// Fixture data for the Playwright suite (tests/e2e). Used only by scripts/e2e-server.ts, against an
// in-memory MongoDB it starts itself. Every record is a labelled FIXTURE and is never presented as real data.
import mongoose from "mongoose";
import { hashPassword } from "../src/lib/auth";
import { Audit } from "../src/models/Audit";
import { Lead } from "../src/models/Lead";
import { Notification } from "../src/models/Notification";
import { User } from "../src/models/User";

export const E2E_EMAIL = "e2e@example.test";
export const E2E_SECURITY_EMAIL = "e2e-security@example.test";
export const E2E_PASSWORD = "e2e-fixture-password-123456";

// Refuse anything that is not a local database. Same spirit as scripts/dev-seed-xray-demo.ts.
export function isLocalMongo(uri: string): boolean {
  const m = /^mongodb:\/\/(?:[^@/]*@)?([^/?]+)/.exec(uri);
  if (!m) return false;
  const hosts = m[1].split(",").map((h) => h.replace(/:\d+$/, "").replace(/^\[|\]$/g, ""));
  return hosts.length > 0 && hosts.every((h) => h === "127.0.0.1" || h === "localhost" || h === "::1");
}

export function assertSafeToSeed(uri: string) {
  const configured = process.env.MONGODB_URI;
  if (configured && !isLocalMongo(configured)) {
    throw new Error("Refusing to run the e2e suite: MONGODB_URI in your environment is not a local database. Unset it; the suite starts its own in-memory MongoDB.");
  }
  if (!isLocalMongo(uri)) throw new Error("Refusing to seed: the target database is not local (127.0.0.1 / localhost).");
}

const ck = (id: string, status: string, evidence: string, recommendation = "") => ({ id, status, evidence, recommendation, service: "SEO" });
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

export type Manifest = { audits: { total: number; complete: number; failed: number; pending: number; thisMonth: number }; leads: { total: number; new: number; contacted: number; won: number; lost: number } };

export async function seedFixtures(): Promise<Manifest> {
  await User.create({ email: E2E_EMAIL, passwordHash: await hashPassword(E2E_PASSWORD) });
  // A second account so the password-change tests never invalidate the shared signed-in session.
  await User.create({ email: E2E_SECURITY_EMAIL, passwordHash: await hashPassword(E2E_PASSWORD) });

  for (let i = 1; i <= 27; i++) {
    await Audit.create({
      url: `https://fixture-${i}.example.test/`,
      businessName: `FIXTURE Clinic ${String(i).padStart(2, "0")}`,
      vertical: i % 4 === 0 ? "other" : "dental",
      status: i % 9 === 0 ? "failed" : "complete",
      speedState: i % 3 === 0 ? "failed" : i % 5 === 0 ? "pending" : "done",
      ...(i % 3 !== 0 && i % 5 !== 0 ? { speedScore: 30 + i } : {}),
      checks: [ck("meta", "pass", "Title ok"), ck("crawl", i % 2 ? "fail" : "pass", "robots.txt note", "Fix robots"), ck("schema", "unknown", "Could not tell"), ck("speed", "unknown", "x"), ck("contact", "pass", "ok")],
      createdAt: new Date(Date.UTC(2026, 0, 1 + i, 9)),
    });
  }
  const first = await Audit.create({ url: "https://history.example.test/", businessName: "FIXTURE History Dental", createdAt: new Date("2026-06-01T09:00:00Z"), checks: [ck("meta", "fail", "Title missing", "Add a title")], speedScore: 40, speedState: "done" });
  const second = await Audit.create({
    url: "https://history.example.test/",
    businessName: "FIXTURE History Dental",
    previousAuditId: first._id,
    rootAuditId: first._id,
    privateNotes: "PRIVATE-NOTE-QA-123 do not share",
    psi: { finalScreenshot: PNG },
    speedScore: 71,
    speedState: "done",
    checks: [ck("meta", "pass", "Title ok"), ck("crawl", "fail", "No sitemap found", "Add a sitemap"), ck("schema", "unknown", "Could not tell"), ck("speed", "pass", "mobile performance score 71/100"), ck("contact", "fail", "No phone found", "Add phone")],
  });
  for (const [i, status] of (["new", "new", "contacted", "won", "lost"] as const).entries()) {
    await Lead.create({ auditId: second._id, contactName: `FIXTURE Person ${i + 1}`, email: `p${i + 1}@fixture.test`, status });
  }
  await Audit.create({ url: "https://example.com/", businessName: "FIXTURE Example Domain", checks: [ck("meta", "pass", "ok")] });
  await Audit.create({ url: "https://deleteme.example.test/", businessName: "FIXTURE Delete Me", archivedAt: new Date(), checks: [] });
  await Audit.create({ url: "https://expiring.example.test/", businessName: "FIXTURE Expiring Dental", checks: [ck("meta", "pass", "ok")], share: { enabled: true, expiresAt: new Date(Date.now() + 20 * 3600_000) } });
  for (let i = 1; i <= 25; i++) {
    await Notification.create({ type: i % 2 ? "audit_complete" : "new_lead", title: `FIXTURE notification ${i}`, body: "Fixture body", href: "/dashboard/audits", dedupeKey: `fx:${i}`, createdAt: new Date(Date.UTC(2026, 5, 1, 9, i)) });
  }

  // Expected dashboard numbers, counted straight from the collections (not through the app's own query code).
  const live = { archivedAt: null };
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const count = (f: object) => Audit.countDocuments({ ...live, ...f });
  const leadCount = (status?: string) => Lead.countDocuments(status ? { status } : {});
  void mongoose;
  return {
    audits: { total: await count({}), complete: await count({ status: "complete" }), failed: await count({ status: "failed" }), pending: await count({ status: "pending" }), thisMonth: await count({ createdAt: { $gte: monthStart } }) },
    leads: { total: await leadCount(), new: await leadCount("new"), contacted: await leadCount("contacted"), won: await leadCount("won"), lost: await leadCount("lost") },
  };
}
