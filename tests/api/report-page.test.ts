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
    expect(html).toContain("Pending"); // speed
    expect(html).not.toContain("The speed test has not finished yet."); // replaced by the pending text
    expect(html).toContain("OAI-SearchBot (OpenAI): allowed");
    expect(html).toContain("GPTBot (OpenAI): blocked");
    expect(html).toContain("does not run JavaScript");
    expect(html).toContain("does not predict search");
    expect(html).toContain('name="email"');
    expect(html).not.toMatch(/you don't have/i);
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
    expect(html).not.toContain("Pending");
  });

  it("a speed test still pending after the cutoff is shown as not completed, not as running", async () => {
    const mkPending = async (ageMs: number) => {
      const a = await Audit.create({ url: "http://site.test/", businessName: "X", speedState: "pending", checks: [check("speed", "unknown", "The speed test has not finished yet.")] });
      // createdAt is managed by mongoose timestamps; age the saved document directly.
      await Audit.collection.updateOne({ _id: a._id }, { $set: { createdAt: new Date(Date.now() - ageMs) } });
      return a.slug;
    };
    const fresh = await render(await mkPending(10_000));
    expect(fresh).toContain("Pending");
    expect(fresh).toContain("running separately");
    const old = await render(await mkPending(60 * 60 * 1000));
    expect(old).toContain("Not completed");
    expect(old).toContain("did not finish");
    expect(old).not.toContain("running separately");
    expect(old).not.toContain("Pending");
    expect(old).not.toContain("Open this report again in a minute");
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
