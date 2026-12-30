import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { authedAs, state } from "./harness";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import { GET as getShare, PATCH as patchShare, POST as postShare } from "@/app/api/audits/[id]/share/route";
import ReportPage from "@/app/r/[slug]/page";
import { GET as screenshot } from "@/app/r/[slug]/screenshot/route";
import { POST as enquiry } from "@/app/api/r/[slug]/enquiry/route";
import { signSession } from "@/lib/auth";
import { Audit } from "@/models/Audit";
import { ActivityLog } from "@/models/ActivityLog";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(async () => {
  await clearAll();
  authedAs(await signSession("64b000000000000000000001", "admin@example.com"));
});

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const ip = () => `7.7.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
const render = async (slug: string) => {
  const stream = await renderToReadableStream(createElement(ReportPage, { params: Promise.resolve({ slug }) }));
  await stream.allReady;
  return new Response(stream).text();
};
const shot = (slug: string) => screenshot(new Request(`http://x/r/${slug}/screenshot?kind=final`, { headers: { "x-forwarded-for": ip() } }), { params: Promise.resolve({ slug }) });
const ask = (slug: string) =>
  enquiry(new Request("http://x", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip() }, body: JSON.stringify({ contactName: "Dr", email: "d@example.com", checkIds: [] }) }), { params: Promise.resolve({ slug }) });
const blocked = async (slug: string) => {
  expect(await render(slug).then(() => "rendered", (e: Error) => e.message)).toBe("NEXT_NOT_FOUND");
  expect((await shot(slug)).status).toBe(404);
  expect((await ask(slug)).status).toBe(404);
};
const open = async (slug: string) => {
  expect(await render(slug)).toContain("Gate Dental");
  expect((await shot(slug)).status).toBe(200);
  expect((await ask(slug)).status).toBe(201);
};

const call = (fn: typeof patchShare, id: string, body: unknown, headers: Record<string, string> = { origin: "http://x" }) =>
  fn(new Request("http://x/api/audits/" + id + "/share", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
const mk = () => Audit.create({ url: "http://site.test/", businessName: "Gate Dental", psi: { finalScreenshot: PNG } });
const future = (ms: number) => new Date(Date.now() + ms).toISOString();

describe("share API access", () => {
  it("401 without a session on every verb", async () => {
    const a = await mk();
    authedAs(undefined);
    expect((await getShare(new Request("http://x"), { params: Promise.resolve({ id: String(a._id) }) })).status).toBe(401);
    expect((await call(patchShare, String(a._id), { enabled: false })).status).toBe(401);
    expect((await call(postShare, String(a._id), { action: "revoke" })).status).toBe(401);
  });
  it("403 for a cross-origin write and nothing changes", async () => {
    const a = await mk();
    expect((await call(postShare, String(a._id), { action: "revoke" }, { origin: "http://evil.example" })).status).toBe(403);
    expect((await Audit.findById(a._id).lean())?.share?.revokedAt).toBeUndefined();
  });
  it("400 for junk, 404 for an unknown audit", async () => {
    const a = await mk();
    expect((await call(patchShare, String(a._id), {})).status).toBe(400);
    expect((await call(patchShare, String(a._id), { enabled: "yes" })).status).toBe(400);
    expect((await call(postShare, String(a._id), { action: "explode" })).status).toBe(400);
    expect((await call(postShare, "64b0000000000000000000ff", { action: "revoke" })).status).toBe(404);
    expect((await call(postShare, "nope", { action: "revoke" })).status).toBe(400);
  });
});

describe("share state blocks report, screenshot and enquiry together", () => {
  it("disable then enable", async () => {
    const a = await mk();
    await open(a.slug);
    expect((await call(patchShare, String(a._id), { enabled: false })).status).toBe(200);
    await blocked(a.slug);
    expect((await call(patchShare, String(a._id), { enabled: true })).status).toBe(200);
    await open(a.slug);
  });
  it("revoke blocks all three and cannot be switched back on", async () => {
    const a = await mk();
    const res = await call(postShare, String(a._id), { action: "revoke" });
    expect(res.status).toBe(200);
    expect((await res.json()).share.label).toBe("disabled");
    await blocked(a.slug);
    const on = await call(patchShare, String(a._id), { enabled: true });
    expect(on.status).toBe(409);
    await blocked(a.slug);
  });
  it("an expired link blocks all three, even though it is still enabled", async () => {
    const a = await mk();
    await Audit.updateOne({ _id: a._id }, { $set: { "share.enabled": true, "share.expiresAt": new Date(Date.now() - 1000) } });
    await blocked(a.slug);
  });
  it("expiry must be in the future, can be set and cleared", async () => {
    const a = await mk();
    expect((await call(patchShare, String(a._id), { expiresAt: future(-1000) })).status).toBe(400);
    expect((await call(patchShare, String(a._id), { expiresAt: future(10 * 365 * 86400000) })).status).toBe(400);
    const set = await call(patchShare, String(a._id), { expiresAt: future(60_000) });
    expect(set.status).toBe(200);
    expect((await set.json()).share.expiresAt).toBeTruthy();
    await open(a.slug);
    const cleared = await call(patchShare, String(a._id), { expiresAt: null });
    expect((await cleared.json()).share.expiresAt).toBeNull();
  });
  it("regenerate: the old URL stops, the new one works, and a revoked link is switched on again", async () => {
    const a = await mk();
    await call(postShare, String(a._id), { action: "revoke" });
    const res = await call(postShare, String(a._id), { action: "regenerate" });
    expect(res.status).toBe(200);
    const { share } = await res.json();
    expect(share.slug).not.toBe(a.slug);
    expect(share.slug).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(share.label).toBe("public");
    expect(share.regeneratedAt).toBeTruthy();
    await blocked(a.slug);
    await open(share.slug);
  });
});

describe("activity log for sharing", () => {
  it("records regenerate and revoke without the link itself", async () => {
    const a = await mk();
    await call(postShare, String(a._id), { action: "regenerate" });
    await call(postShare, String(a._id), { action: "revoke" });
    const logs = await ActivityLog.find({ action: /^share\./ }).lean();
    expect(logs.map((l) => l.action).sort()).toEqual(["share.regenerated", "share.revoked"]);
    const fresh = await Audit.findById(a._id).lean();
    for (const l of logs) expect(l.summary).not.toContain(fresh!.slug);
  });
});
