import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { startDb, stopDb, syncAllIndexes, clearAll } from "./db-helper";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import ReportPage from "@/app/r/[slug]/page";
import { GET as screenshot } from "@/app/r/[slug]/screenshot/route";
import { POST as enquiry } from "@/app/api/r/[slug]/enquiry/route";
import { redact } from "@/lib/api-events";
import { isPubliclyVisible, shareLabel } from "@/lib/share";
import { Audit } from "@/models/Audit";
import { Lead } from "@/models/Lead";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(clearAll);

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const render = async (slug: string) => {
  const stream = await renderToReadableStream(createElement(ReportPage, { params: Promise.resolve({ slug }) }));
  await stream.allReady;
  return new Response(stream).text();
};
const shot = (slug: string) => screenshot(new Request(`http://x/r/${slug}/screenshot?kind=final`, { headers: { "x-forwarded-for": `9.9.9.${Math.floor(Math.random() * 250)}` } }), { params: Promise.resolve({ slug }) });
const ask = (slug: string) =>
  enquiry(new Request("http://x", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `8.8.8.${Math.floor(Math.random() * 250)}` }, body: JSON.stringify({ contactName: "Dr", email: "d@example.com", checkIds: [] }) }), { params: Promise.resolve({ slug }) });
const mk = (share?: Record<string, unknown>) => Audit.create({ url: "http://site.test/", businessName: "Gate Dental", psi: { finalScreenshot: PNG }, ...(share ? { share } : {}) });

describe("isPubliclyVisible", () => {
  const now = new Date("2026-06-01T12:00:00Z");
  it("treats a missing share state as public (every legacy audit)", () => {
    expect(isPubliclyVisible(undefined, now)).toBe(true);
    expect(isPubliclyVisible(null, now)).toBe(true);
    expect(isPubliclyVisible({}, now)).toBe(true);
    expect(shareLabel(undefined, now)).toBe("public");
  });
  it("blocks disabled, revoked and expired, with the expiry boundary inclusive", () => {
    expect(isPubliclyVisible({ enabled: false }, now)).toBe(false);
    expect(isPubliclyVisible({ enabled: true, revokedAt: now }, now)).toBe(false);
    expect(isPubliclyVisible({ expiresAt: new Date(now.getTime() + 1) }, now)).toBe(true);
    expect(isPubliclyVisible({ expiresAt: now }, now)).toBe(false);
    expect(shareLabel({ expiresAt: new Date(0) }, now)).toBe("expired");
    expect(shareLabel({ enabled: false }, now)).toBe("disabled");
  });
});

describe("public endpoints honour the share state", () => {
  it("a legacy audit with no share field stays public on all three endpoints", async () => {
    const a = await mk();
    await Audit.updateOne({ _id: a._id }, { $unset: { share: 1 } });
    expect(await render(a.slug)).toContain("Gate Dental");
    expect((await shot(a.slug)).status).toBe(200);
    expect((await ask(a.slug)).status).toBe(201);
  });

  it.each([
    ["disabled", { enabled: false }],
    ["revoked", { enabled: true, revokedAt: new Date() }],
    ["expired", { enabled: true, expiresAt: new Date(Date.now() - 1000) }],
  ])("%s: page, screenshot and enquiry all answer as an unknown link and no lead is created", async (_n, share) => {
    const a = await mk(share);
    await expect(render(a.slug)).rejects.toThrow("NEXT_NOT_FOUND");
    expect((await shot(a.slug)).status).toBe(404);
    const res = await ask(a.slug);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found" }); // same body as an unknown slug
    expect(await Lead.countDocuments()).toBe(0);
  });

  it("an archived audit stays public until the owner revokes it", async () => {
    const a = await mk();
    await Audit.updateOne({ _id: a._id }, { archivedAt: new Date() });
    expect(await render(a.slug)).toContain("Gate Dental");
    await Audit.updateOne({ _id: a._id }, { "share.enabled": false, "share.revokedAt": new Date() });
    await expect(render(a.slug)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("a restored audit with an unrevoked link is public again", async () => {
    const a = await mk();
    await Audit.updateOne({ _id: a._id }, { archivedAt: new Date() });
    await Audit.updateOne({ _id: a._id }, { archivedAt: null });
    expect(await render(a.slug)).toContain("Gate Dental");
  });
});

describe("private notes never reach the public report", () => {
  it("does not render privateNotes in the report HTML", async () => {
    const a = await Audit.create({ url: "http://site.test/", businessName: "Notes Dental", privateNotes: "PRIVATE-NOTE-7f3a call about invoice", checks: [{ id: "meta", status: "fail", evidence: "x", recommendation: "y", service: "SEO" }] });
    const html = await render(a.slug);
    expect(html).toContain("Notes Dental");
    expect(html).not.toContain("PRIVATE-NOTE-7f3a");
    expect(html).not.toContain("privateNotes");
  });
});

describe("redact", () => {
  it("removes secrets, key= values and Google key shapes, and caps the length", () => {
    expect(redact("failed with key=abc123SECRET&x=1", [])).toBe("failed with key=[redacted]&x=1");
    expect(redact("token mysecretvalue leaked", ["mysecretvalue"])).toBe("token [redacted] leaked");
    expect(redact(`bad AIza${"x".repeat(30)} end`)).toBe("bad [redacted] end");
    expect(redact("y".repeat(500))).toHaveLength(120);
  });
});
