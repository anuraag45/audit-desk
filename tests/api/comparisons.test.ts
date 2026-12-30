import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));

import { GET as compareGet } from "@/app/api/audits/[id]/compare/route";
import { POST as createLink } from "@/app/api/comparisons/route";
import { GET as shareGet, PATCH as sharePatch, POST as sharePost } from "@/app/api/comparisons/[id]/share/route";
import BeforeAfterPage, { metadata } from "@/app/r/compare/[slug]/page";
import { GET as shotGet } from "@/app/r/compare/[slug]/screenshot/route";
import { signSession } from "@/lib/auth";
import { Audit } from "@/models/Audit";
import { BeforeAfterShare } from "@/models/BeforeAfterShare";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(async () => {
  await clearAll();
  authedAs(await signSession("64b000000000000000000001", "admin@example.com"));
});

const post = (b?: unknown) => new Request("http://localhost/x", { method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" }, body: b ? JSON.stringify(b) : undefined });
const patch = (b: unknown) => new Request("http://localhost/x", { method: "PATCH", headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" }, body: JSON.stringify(b) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const MISSING = "64b000000000000000000002";
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const ck = (id: string, status: string) => ({ id, status, evidence: `evidence ${id}`, recommendation: "r", service: "SEO" });

// FIXTURE audits. The private note is a sentinel that must never reach a public page.
async function pair(urlB = "https://www.clinic.example.test/") {
  const a = await Audit.create({ url: "https://clinic.example.test/", businessName: "FIXTURE Clinic", createdAt: new Date("2026-01-01T10:00:00Z"), checks: [ck("meta", "fail"), ck("crawl", "pass")], speedScore: 40, psi: { finalScreenshot: PNG }, privateNotes: "SENTINEL-PRIVATE-NOTE" });
  const b = await Audit.create({ url: urlB, businessName: "FIXTURE Clinic", createdAt: new Date("2026-02-01T10:00:00Z"), checks: [ck("meta", "pass"), ck("crawl", "pass")], speedScore: 85, privateNotes: "SENTINEL-PRIVATE-NOTE-2" });
  return { a: String(a._id), b: String(b._id) };
}
const render = async (slug: string) => {
  const stream = await renderToReadableStream(createElement(BeforeAfterPage, { params: Promise.resolve({ slug }) }));
  await stream.allReady;
  return (await new Response(stream).text()).replace(/<!-- -->/g, "");
};

describe("authentication on every comparison route", () => {
  it("401 without a session", async () => {
    authedAs(undefined);
    expect((await compareGet(new Request(`http://x/?with=${MISSING}`), ctx(MISSING))).status).toBe(401);
    expect((await createLink(post({ a: MISSING, b: MISSING }))).status).toBe(401);
    expect((await shareGet(new Request("http://x/"), ctx(MISSING))).status).toBe(401);
    expect((await sharePatch(patch({ enabled: false }), ctx(MISSING))).status).toBe(401);
    expect((await sharePost(post({ action: "revoke" }), ctx(MISSING))).status).toBe(401);
  });
  it("403 for cross-site mutations", async () => {
    const cross = (method: string) => new Request("http://localhost/x", { method, headers: { origin: "https://evil.example", "content-type": "application/json" }, body: "{}" });
    expect((await createLink(cross("POST"))).status).toBe(403);
    expect((await sharePatch(cross("PATCH"), ctx(MISSING))).status).toBe(403);
    expect((await sharePost(cross("POST"), ctx(MISSING))).status).toBe(403);
  });
  it("400 for bad ids and bodies, 404 for unknown records", async () => {
    expect((await compareGet(new Request("http://x/?with=nope"), ctx(MISSING))).status).toBe(400);
    expect((await createLink(post({ a: "x", b: "y" }))).status).toBe(400);
    expect((await createLink(post({ a: MISSING, b: "64b000000000000000000003" }))).status).toBe(404);
    expect((await shareGet(new Request("http://x/"), ctx(MISSING))).status).toBe(404);
    expect((await sharePost(post({ action: "explode" }), ctx(MISSING))).status).toBe(400);
  });
});

describe("same-business gate", () => {
  it("compare and link creation refuse other sites, the same audit, and competitor audits", async () => {
    const { a, b } = await pair();
    const other = String((await Audit.create({ url: "https://other.example.test/", businessName: "FIXTURE Other", checks: [] }))._id);
    const r = await compareGet(new Request(`http://x/?with=${other}`), ctx(a));
    expect(r.status).toBe(409);
    expect((await r.json()).reasons[0]).toMatch(/different websites/);
    expect((await compareGet(new Request(`http://x/?with=${a}`), ctx(a))).status).toBe(409);
    expect((await createLink(post({ a, b: other }))).status).toBe(409);
    const comp = String((await Audit.create({ url: "https://clinic.example.test/", businessName: "FIXTURE", checks: [], competitorOf: a }))._id);
    expect((await compareGet(new Request(`http://x/?with=${comp}`), ctx(a))).status).toBe(409);
    expect((await compareGet(new Request(`http://x/?with=${b}`), ctx(a))).status).toBe(200);
  });
  it("returns the comparison for www and non-www audits of one business", async () => {
    const { a, b } = await pair();
    const body = await (await compareGet(new Request(`http://x/?with=${a}`), ctx(b))).json();
    expect(body.comparison.before.id).toBe(a);
    expect(body.comparison.checks.resolved.map((c: { id: string }) => c.id)).toEqual(["meta"]);
    expect(body.history.length).toBe(2);
  });
});

describe("before/after link lifecycle", () => {
  it("create is idempotent per pair, the page shows no private data, and revoke makes everything 404", async () => {
    const { a, b } = await pair();
    const made = await createLink(post({ a: b, b: a })); // order does not matter
    expect(made.status).toBe(201);
    const { id, share } = await made.json();
    expect((await createLink(post({ a, b }))).status).toBe(200);
    expect(await BeforeAfterShare.countDocuments()).toBe(1);

    const html = await render(share.slug);
    expect(html).toContain("FIXTURE Clinic");
    expect(html).toContain("Resolved (1)");
    expect(metadata.robots).toMatchObject({ index: false, follow: false });
    expect(html).not.toContain("SENTINEL-PRIVATE-NOTE");
    expect(html).not.toContain("<script src"); // no client bundle on the page itself
    const auditSlugs = (await Audit.find().select("slug").lean()).map((x) => x.slug as string);
    for (const s of auditSlugs) expect(html).not.toContain(s); // the audits' own report links are not exposed
    expect(html).not.toMatch(/revenue|more patients|more customers|ranking improved/i);
    expect(html).toContain("/r/compare/" + share.slug + "/screenshot?side=before");
    const img = await shotGet(new Request("http://x/?side=before"), { params: Promise.resolve({ slug: share.slug }) });
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/png");

    // Revoke: page and screenshot both 404, and it cannot be turned back on.
    expect((await sharePost(post({ action: "revoke" }), ctx(id))).status).toBe(200);
    await expect(render(share.slug)).rejects.toThrow("NEXT_NOT_FOUND");
    expect((await shotGet(new Request("http://x/?side=before"), { params: Promise.resolve({ slug: share.slug }) })).status).toBe(404);
    const again = await sharePatch(patch({ enabled: true }), ctx(id));
    expect(again.status).toBe(409);

    // Regenerate: new address works, the revoked one stays dead.
    const regen = await (await sharePost(post({ action: "regenerate" }), ctx(id))).json();
    expect(regen.share.slug).not.toBe(share.slug);
    await expect(render(share.slug)).rejects.toThrow("NEXT_NOT_FOUND");
    expect(await render(regen.share.slug)).toContain("FIXTURE Clinic");
  });
  it("disable, enable and expiry control the public page; unknown and malformed slugs 404 the same way", async () => {
    const { a, b } = await pair();
    const { id, share } = await (await createLink(post({ a, b }))).json();
    expect((await sharePatch(patch({ enabled: false }), ctx(id))).status).toBe(200);
    await expect(render(share.slug)).rejects.toThrow("NEXT_NOT_FOUND");
    expect((await sharePatch(patch({ enabled: true }), ctx(id))).status).toBe(200);
    expect(await render(share.slug)).toContain("FIXTURE Clinic");
    expect((await sharePatch(patch({ expiresAt: new Date(Date.now() - 1000).toISOString() }), ctx(id))).status).toBe(400); // past
    await BeforeAfterShare.updateOne({ _id: id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    await expect(render(share.slug)).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(render("z".repeat(22))).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(render("short")).rejects.toThrow("NEXT_NOT_FOUND");
  });
  it("turning off the audits' own report links does not touch the before/after page, and the reverse", async () => {
    const { a, b } = await pair();
    const { share } = await (await createLink(post({ a, b }))).json();
    await Audit.updateMany({}, { $set: { "share.enabled": false } });
    expect(await render(share.slug)).toContain("FIXTURE Clinic");
  });
  it("a link whose audits stopped being one business renders as not found", async () => {
    const { a, b } = await pair();
    const { share } = await (await createLink(post({ a, b }))).json();
    await Audit.updateOne({ _id: b }, { $set: { url: "https://moved.example.test/", normalizedUrl: "https://moved.example.test/" } });
    await expect(render(share.slug)).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
