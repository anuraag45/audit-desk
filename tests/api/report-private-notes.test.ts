import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(clearAll);
afterEach(() => vi.restoreAllMocks());

const SENTINEL = "SENTINEL-PRIVATE-NOTE-PROJECTION";

describe("public report page and privateNotes", () => {
  it("never loads the private notes and never renders them", async () => {
    const a = await Audit.create({ url: "http://site.test/", businessName: "FIXTURE Notes Co", status: "complete", privateNotes: SENTINEL, checks: [{ id: "meta", status: "fail", evidence: "e", recommendation: "r", service: "SEO" }] });
    // The aggregate the page runs must drop the field inside the database: run exactly that pipeline.
    const real = Audit.aggregate.bind(Audit);
    const seen: unknown[][] = [];
    vi.spyOn(Audit, "aggregate").mockImplementation(((pipeline: unknown[]) => {
      seen.push(pipeline);
      return real(pipeline as never);
    }) as never);
    const stream = await renderToReadableStream(createElement(ReportPage, { params: Promise.resolve({ slug: a.slug }) }));
    await stream.allReady;
    const html = await new Response(stream).text();
    expect(html).toContain("FIXTURE Notes Co");
    expect(html).not.toContain(SENTINEL);
    expect(seen).toHaveLength(1);
    const loaded = await real(seen[0] as never);
    expect(loaded).toHaveLength(1);
    expect("privateNotes" in loaded[0]).toBe(false);
    expect(JSON.stringify(loaded[0])).not.toContain(SENTINEL);
    // The note is really stored, so the assertions above prove the projection and not an empty fixture.
    expect((await Audit.findById(a._id).select("privateNotes").lean())?.privateNotes).toBe(SENTINEL);
  });
});
