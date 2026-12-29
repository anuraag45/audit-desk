import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";

// Outside a running Next.js app there is no router; the page only needs these two functions.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import ReportPage, { metadata } from "@/app/r/[slug]/page";
import { Audit } from "@/models/Audit";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(clearAll);

async function render(slug: string) {
  const stream = await renderToReadableStream(createElement(ReportPage, { params: Promise.resolve({ slug }) }));
  await stream.allReady;
  return new Response(stream).text();
}

const check = (id: string, status: string, evidence: string) => ({ id, status, evidence, recommendation: "Do a thing.", service: "SEO" });

describe("/r/[slug] report page", () => {
  it("is marked noindex in metadata", () => {
    expect(metadata.robots).toMatchObject({ index: false, follow: false });
  });

  it("renders a saved audit: checks, pending speed, AI crawler info, JS caveat, enquiry form", async () => {
    const a = await Audit.create({
      url: "http://site.test/",
      businessName: "Bright <Smile>",
      speedState: "pending",
      checks: [check("meta", "pass", "Title ok."), check("crawl", "fail", "robots.txt was not found by our crawler"), check("speed", "unknown", "The speed test has not finished yet."), check("contact", "unknown", "Could not tell.")],
      aiCrawlers: { search: [{ token: "OAI-SearchBot", vendor: "OpenAI", access: "allowed" }], training: [{ token: "GPTBot", vendor: "OpenAI", access: "blocked" }], note: "Info only." },
    });
    const html = await render(a.slug);
    expect(html).toContain("Bright &lt;Smile&gt;"); // escaped, not raw HTML
    expect(html).not.toContain("Bright <Smile>");
    expect(html).toContain("not found by our crawler");
    expect(html).toContain("Checking"); // speed chip while the speed test runs
    expect(html).not.toContain("The speed test has not finished yet."); // replaced by the pending text
    expect(html).toContain("OAI-SearchBot (OpenAI): allowed");
    expect(html).toContain("GPTBot (OpenAI): blocked");
    expect(html).toContain("does not run JavaScript");
    expect(html).toContain("does not predict search");
    expect(html).toContain('name="email"');
    expect(html).not.toMatch(/you don't have/i);
  });

  it("fix plan lists exactly the non-pass checks as labelled checkboxes, with no money or traffic wording", async () => {
    const a = await Audit.create({
      url: "http://site.test/",
      businessName: "Plan Dental",
      speedState: "failed",
      checks: [check("meta", "pass", "Title ok."), check("crawl", "fail", "robots.txt blocks everything"), check("schema", "pass", "ok"), check("speed", "pass", "fast"), check("contact", "unknown", "Could not tell.")],
    });
    const html = await render(a.slug);
    const boxes = [...html.matchAll(/<button[^>]*role="checkbox"[^>]*>/g)].map((m) => m[0]);
    expect(boxes).toHaveLength(2);
    const ids = boxes.map((b) => /id="([^"]+)"/.exec(b)![1]);
    for (const id of ids) expect(html).toContain(`for="${id}"`);
    expect(html).toContain("Your fix plan");
    expect(html).toContain("We could not verify this; ask us to look by hand.");
    expect(html).toContain("Send my enquiry");
    expect(html).toContain("Nothing selected");
    const plan = html.slice(html.indexOf("Your fix plan"), html.indexOf("</article>"));
    expect(plan).not.toMatch(/[$€£]|per month|visitors|revenue|traffic/i);
  });

  it("with nothing to fix shows only the contact form", async () => {
    const a = await Audit.create({ url: "http://site.test/", businessName: "Fine Dental", speedState: "failed", checks: ["meta", "crawl", "schema", "speed", "contact"].map((id) => check(id, "pass", "ok")) });
    const html = await render(a.slug);
    expect(html).toContain("Questions about this report?");
    expect(html).not.toContain('role="checkbox"');
  });

  it("shows the real speed result once done, and the unknown label for a failed speed run", async () => {
    const a = await Audit.create({
      url: "http://site.test/",
      businessName: "X",
      speedState: "failed",
      checks: [check("speed", "unknown", "We could not measure speed because PageSpeed Insights was unavailable (HTTP 429).")],
    });
    const html = await render(a.slug);
    expect(html).toContain("Could not verify");
    expect(html).toContain("HTTP 429");
    expect(html).not.toContain("Checking");
  });

  it("a speed test still pending after the cutoff is shown as not completed, not as running", async () => {
    const mkPending = async (ageMs: number) => {
      const a = await Audit.create({ url: "http://site.test/", businessName: "X", speedState: "pending", checks: [check("speed", "unknown", "The speed test has not finished yet.")] });
      // createdAt is managed by mongoose timestamps; age the saved document directly.
      await Audit.collection.updateOne({ _id: a._id }, { $set: { createdAt: new Date(Date.now() - ageMs) } });
      return a.slug;
    };
    const fresh = await render(await mkPending(10_000));
    expect(fresh).toContain("Checking");
    expect(fresh).toContain("running separately");
    const old = await render(await mkPending(60 * 60 * 1000));
    expect(old).toContain("Could not verify"); // stalled is unknown, never a fail
    expect(old).toContain("did not finish");
    expect(old).not.toContain("running separately");
    expect(old).not.toContain("Checking");
    expect(old).not.toContain("Needs attention");
    expect(old).not.toContain("Open this report again in a minute");
  });

  it("each stop shows its check evidence; a failed check gets the Break marker, an unknown one does not", async () => {
    const a = await Audit.create({
      url: "http://site.test/",
      businessName: "X",
      speedState: "failed",
      checks: [
        check("meta", "pass", "Title is fine."),
        check("crawl", "fail", "robots.txt blocks every crawler."),
        check("schema", "pass", "Structured data found."),
        check("speed", "unknown", "PageSpeed Insights was unavailable."),
        check("contact", "pass", "Phone link found."),
      ],
    });
    const html = await render(a.slug);
    for (const t of ["Title is fine.", "robots.txt blocks every crawler.", "Structured data found.", "PageSpeed Insights was unavailable.", "Phone link found."]) expect(html).toContain(t);
    expect(html).toContain("Needs attention");
    expect(html.match(/data-break/g)).toHaveLength(1); // only Search is broken
    expect(html).toContain("Your website has a break at the Search step.");
    expect(html).toContain("This path is an illustration of the checks we ran, not measured visitor behaviour.");
    expect(html).toMatch(/data-chip="unknown"/);
    // Only unknown (no fail): no break marker and no "Needs attention" anywhere.
    const b = await Audit.create({ url: "http://site.test/", businessName: "Y", speedState: "failed", checks: [check("speed", "unknown", "PSI unavailable."), check("meta", "pass", "ok"), check("crawl", "pass", "ok"), check("schema", "pass", "ok"), check("contact", "pass", "ok")] });
    const htmlB = await render(b.slug);
    expect(htmlB).not.toContain("data-break");
    expect(htmlB).not.toContain("Needs attention");
    expect(htmlB).toContain("Could not verify");
    expect(htmlB).not.toMatch(/prices?|revenue|traffic/i);
  });

  it("shows an empty state when no checks were saved", async () => {
    const a = await Audit.create({ url: "http://site.test/", businessName: "X" });
    expect(await render(a.slug)).toContain("No results were saved");
  });

  it("notFound for a malformed slug and for an unknown slug", async () => {
    // Inside Suspense the thrown notFound shows up as the "server rendering errored" marker, and no report content.
    for (const slug of ["bad", "A".repeat(22)]) {
      const html = await render(slug);
      expect(html).toContain("NEXT_NOT_FOUND");
      expect(html).not.toContain("Website audit:");
    }
  });
});

describe("/r/[slug] X-ray", () => {
  const BIG = "A".repeat(200_000); // stands in for megabytes of base64; must never reach the page HTML
  const psiWith = (nodes: Record<string, unknown>) => ({
    fetchedAt: "2026-01-01T00:00:00.000Z",
    finalScreenshot: `data:image/jpeg;base64,${BIG}`,
    // Real rect and size from docs/lighthouse/report-mobile.json (the LCP <p>).
    fullPageScreenshot: { screenshot: { data: `data:image/webp;base64,${BIG}`, width: 412, height: 1761 }, nodes: {} },
    auditNodes: nodes,
  });
  const lcp = { "lcp-breakdown-insight": [{ boundingRect: { top: 371, left: 33, width: 346, height: 96, right: 379, bottom: 467 } }] };
  const checks = [check("meta", "pass", "Title ok."), check("crawl", "fail", "robots.txt blocks everything."), check("schema", "unknown", "Could not tell."), check("speed", "fail", "Slow LCP."), check("contact", "pass", "Phone found.")];

  it("renders the viewer with one pin at the normalised real rect, and does not inline the screenshot", async () => {
    const a = await Audit.create({ url: "http://site.test/", businessName: "Demo", speedState: "done", checks, psi: psiWith(lcp) });
    const html = await render(a.slug);
    expect(html).toContain('data-xray="full"');
    expect(html).toContain(`src="/r/${a.slug}/screenshot"`);
    expect(html).toContain('width="412"');
    expect(html).toContain("Mobile screenshot of your website as loaded by PageSpeed Insights");
    expect(html).toContain('role="slider"');
    expect(html.match(/data-pin=/g)).toHaveLength(1);
    expect(html).toContain(`left:${(33 / 412) * 100}%;top:${(371 / 1761) * 100}%`);
    expect(html).not.toContain(BIG.slice(0, 1000)); // no base64 in the HTML
    // crawl failed with no position: tray, not pinned. schema unknown: its own group.
    expect(html).toContain("Not found on the page");
    expect(html).toMatch(/notfound-tray[\s\S]*Crawling and indexing[\s\S]*unverified-group/);
    expect(html).toMatch(/unverified-group[\s\S]*Business structured data/);
    expect(html).not.toMatch(/notfound-tray[\s\S]*Business structured data[\s\S]*unverified-group/);
    expect(html).toContain("Findings"); // the list stays as the readable fix plan
  });

  it("final screenshot only: plain picture, no slider, no pins, checks listed without positions", async () => {
    const a = await Audit.create({ url: "http://site.test/", businessName: "Demo", speedState: "done", checks, psi: { fetchedAt: "x", finalScreenshot: `data:image/jpeg;base64,${BIG}`, auditNodes: lcp } });
    const html = await render(a.slug);
    expect(html).toContain('data-xray="final"');
    expect(html).toContain(`src="/r/${a.slug}/screenshot?kind=final"`);
    expect(html).not.toContain('role="slider"');
    expect(html).not.toContain("data-pin=");
    expect(html).toContain("Positions are not available");
  });

  it("no psi: no viewer, the findings list is shown", async () => {
    const a = await Audit.create({ url: "http://site.test/", businessName: "Demo", speedState: "failed", checks, psi: null });
    const html = await render(a.slug);
    expect(html).not.toContain("data-xray");
    expect(html).not.toContain('role="slider"');
    expect(html).toContain("Findings");
    expect(html).toContain("robots.txt blocks everything.");
  });

  it("psi without any screenshot (nodes only): no viewer", async () => {
    const a = await Audit.create({ url: "http://site.test/", businessName: "Demo", speedState: "done", checks, psi: { fetchedAt: "x", auditNodes: lcp } });
    expect(await render(a.slug)).not.toContain("data-xray");
  });

  it("an svg data URL is not treated as a screenshot", async () => {
    const a = await Audit.create({ url: "http://site.test/", businessName: "Demo", speedState: "done", checks, psi: { fetchedAt: "x", finalScreenshot: "data:image/svg+xml;base64,PHN2Zz4=" } });
    expect(await render(a.slug)).not.toContain("data-xray");
  });
});
