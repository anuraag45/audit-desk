import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { state } from "./harness";
import { ctx, login, send } from "../phase2-helpers";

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

import { POST as revokeRoute } from "@/app/api/audits/[id]/share/route";
import BeforeAfterPage from "@/app/r/compare/[slug]/page";
import { GET as shotGet } from "@/app/r/compare/[slug]/screenshot/route";
import { createComparisonShare } from "@/lib/services/comparison-share";
import { regenerateShare, revokeShare } from "@/lib/services/share";
import { setArchived } from "@/lib/services/audits";
import { Audit } from "@/models/Audit";
import { BeforeAfterShare } from "@/models/BeforeAfterShare";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(async () => {
  await clearAll();
  await login();
});

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const ck = (id: string, status: string) => ({ id, status, evidence: `evidence ${id}`, recommendation: "r", service: "SEO" });
async function setup(url = "https://clinic.example.test/") {
  const a = await Audit.create({ url, businessName: "FIXTURE Clinic", createdAt: new Date("2026-01-01T10:00:00Z"), checks: [ck("meta", "fail")] });
  const b = await Audit.create({ url, businessName: "FIXTURE Clinic", createdAt: new Date("2026-02-01T10:00:00Z"), checks: [ck("meta", "pass")], psi: { finalScreenshot: PNG } });
  const link = await createComparisonShare(String(a._id), String(b._id));
  if (!link.ok) throw new Error("setup");
  return { a, b, link };
}
const render = async (slug: string) => {
  const stream = await renderToReadableStream(createElement(BeforeAfterPage, { params: Promise.resolve({ slug }) }));
  await stream.allReady;
  return new Response(stream).text();
};

describe("revoking an audit's report link reaches its before/after links", () => {
  it("reports a repeated comparison write failure and lets the owner retry", async () => {
    const s = await setup();
    const fail = vi.spyOn(BeforeAfterShare, "updateMany").mockRejectedValue(new Error("write unavailable"));
    try {
      const response = await revokeRoute(send("POST", { action: "revoke" }), ctx(String(s.b._id)));
      expect(response.status).toBe(503);
      expect((await response.json()).error).toContain("Retry");
      expect(fail).toHaveBeenCalledTimes(2);
    } finally {
      fail.mockRestore();
    }
    expect((await revokeShare(String(s.b._id))).ok).toBe(true);
    await expect(render(s.link.share.slug)).rejects.toThrow("NEXT_NOT_FOUND");
  });
  it("revokeShare on either audit kills the before/after page and its screenshot", async () => {
    for (const which of ["a", "b"] as const) {
      await clearAll();
      const s = await setup();
      expect(await render(s.link.share.slug)).toContain("FIXTURE Clinic"); // live before
      expect((await shotGet(new Request("http://localhost/x"), { params: Promise.resolve({ slug: s.link.share.slug }) })).status).toBe(200);
      const out = await revokeShare(String(s[which]._id));
      expect(out.ok).toBe(true);
      await expect(render(s.link.share.slug)).rejects.toThrow("NEXT_NOT_FOUND");
      expect((await shotGet(new Request("http://localhost/x"), { params: Promise.resolve({ slug: s.link.share.slug }) })).status).toBe(404);
      const row = await BeforeAfterShare.findById(s.link.id).lean<{ enabled: boolean; revokedAt?: Date } | null>();
      expect(row?.enabled).toBe(false);
      expect(row?.revokedAt).toBeInstanceOf(Date);
    }
  });
  it("the revoke route does the same, and links of other audits stay live", async () => {
    const s = await setup();
    const other = await setup("https://other.example.test/");
    const res = await revokeRoute(send("POST", { action: "revoke" }), ctx(String(s.b._id)));
    expect(res.status).toBe(200);
    expect((await BeforeAfterShare.findById(s.link.id).lean<{ revokedAt?: Date } | null>())?.revokedAt).toBeInstanceOf(Date);
    expect((await BeforeAfterShare.findById(other.link.id).lean<{ revokedAt?: Date } | null>())?.revokedAt).toBeUndefined();
  });
  it("archiving with alsoRevoke revokes them, plain archiving does not", async () => {
    const s = await setup();
    await setArchived([String(s.b._id)], true, false);
    expect((await BeforeAfterShare.findById(s.link.id).lean<{ revokedAt?: Date } | null>())?.revokedAt).toBeUndefined();
    await setArchived([String(s.b._id)], false);
    await setArchived([String(s.b._id)], true, true);
    expect((await BeforeAfterShare.findById(s.link.id).lean<{ revokedAt?: Date } | null>())?.revokedAt).toBeInstanceOf(Date);
  });
  it("regenerating the report link does not bring a revoked before/after link back", async () => {
    const s = await setup();
    await revokeShare(String(s.b._id));
    await regenerateShare(String(s.b._id));
    await expect(render(s.link.share.slug)).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
