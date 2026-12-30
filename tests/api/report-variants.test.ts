import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import ReportPage from "@/app/r/[slug]/page";
import { Audit } from "@/models/Audit";
import { AuditPage } from "@/models/AuditPage";
import { BeforeAfterShare } from "@/models/BeforeAfterShare";
import { Lead } from "@/models/Lead";
import { AgencySettings } from "@/models/AgencySettings";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(clearAll);

async function render(slug: string, variant?: string) {
  const stream = await renderToReadableStream(createElement(ReportPage, { params: Promise.resolve({ slug }), searchParams: Promise.resolve(variant ? { variant } : {}) }));
  await stream.allReady;
  return new Response(stream).text();
}
const ck = (id: string, status: string, evidence: string) => ({ id, status, evidence, recommendation: "Do a thing.", service: "SEO" });
const NOTE = "SENTINEL-PRIVATE-NOTE-QQ1";

describe("public report variants (FIXTURE data)", () => {
  it("full report keeps the old sections and adds the new ones; private notes and lead value never appear", async () => {
    await AgencySettings.create({ key: "agency", name: "FIXTURE Agency", email: "agency@fixture.test", branding: { ctaUrl: "https://agency.example.test/c", ctaLabel: "Book" } });
    const a = await Audit.create({ url: "http://site.test/", businessName: "Bright Smile", privateNotes: NOTE, speedState: "done", checks: [ck("meta", "fail", "Title missing"), ck("crawl", "pass", "ok"), ck("speed", "pass", "fast"), ck("contact", "unknown", "x")] });
    await Lead.create({ auditId: a._id, contactName: "Person", email: "p@fixture.test", status: "won", dealValue: 424242, currency: "USD" });
    await AuditPage.create({ auditId: a._id, url: "http://site.test/about", normalizedUrl: "http://site.test/about", state: "done", title: "About us", checks: [] });
    const html = await render(a.slug);
    for (const text of ["Executive summary", "Business information", "Key findings", "Results by category", "Page findings", "Suggested next steps", "agency@fixture.test", "Book", "Findings"]) expect(html).toContain(text);
    expect(html).toContain('data-variant="public"');
    expect(html).toContain("About us");
    expect(html).not.toContain(NOTE);
    expect(html).not.toContain("424242");
    expect(html).not.toContain("Internal only");
    expect(html).toContain("Print or save as PDF");
    expect(html).not.toMatch(/>\s*Download/);
  });

  it("summary variant is compact and still private-free", async () => {
    const a = await Audit.create({ url: "http://site.test/", businessName: "Bright Smile", privateNotes: NOTE, checks: [ck("meta", "fail", "Title missing"), ck("crawl", "pass", "ok")] });
    const html = await render(a.slug, "summary");
    expect(html).toContain('data-variant="summary"');
    expect(html).toContain("Executive summary");
    expect(html).not.toContain("Results by category");
    expect(html).not.toContain(NOTE);
  });

  it("asking for the internal variant on the public route gives the normal public report", async () => {
    const a = await Audit.create({ url: "http://site.test/", businessName: "Bright Smile", privateNotes: NOTE, checks: [ck("meta", "pass", "ok")] });
    const html = await render(a.slug, "internal");
    expect(html).toContain('data-variant="public"');
    expect(html).not.toContain(NOTE);
    expect(html).not.toContain("Internal only");
  });

  it("before/after section appears only while the link is public, and links to it", async () => {
    const early = await Audit.create({ url: "http://site.test/", businessName: "Bright Smile", checks: [ck("meta", "fail", "Title missing")], createdAt: new Date("2026-01-01") });
    const late = await Audit.create({ url: "http://site.test/", businessName: "Bright Smile", checks: [ck("meta", "pass", "ok")], previousAuditId: early._id, rootAuditId: early._id });
    const link = await BeforeAfterShare.create({ fromAuditId: early._id, toAuditId: late._id });
    expect(await render(late.slug)).toContain(`/r/compare/${link.slug}`);
    await BeforeAfterShare.updateOne({ _id: link._id }, { $set: { revokedAt: new Date() } });
    const after = await render(late.slug);
    expect(after).not.toContain("/r/compare/");
    expect(after).not.toContain("Before and after");
  });
});
