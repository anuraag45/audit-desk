import { readFileSync } from "node:fs";
import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAll, startDb, stopDb, syncAllIndexes } from "../db-helper";
import { ORIGIN, html } from "./crawl-helpers";

// The crawler must reach the network only through fetchSafe. Here the module is replaced by a recorder, and
// processRun is called WITHOUT a fetchFn, so the default is what gets exercised.
const { fetchSafe } = vi.hoisted(() => ({ fetchSafe: vi.fn() }));
vi.mock("@/lib/fetcher", async (orig) => ({ ...(await orig<typeof import("@/lib/fetcher")>()), fetchSafe }));
import { createRun, processRun } from "@/lib/audit-v2/crawl";

const auditId = new mongoose.Types.ObjectId();
beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(clearAll);

describe("crawl never bypasses fetchSafe", () => {
  it("robots.txt, sitemap and every page go through fetchSafe by default", async () => {
    fetchSafe.mockReset();
    fetchSafe.mockImplementation(async (url: string) => ({
      finalUrl: url,
      status: url.endsWith("robots.txt") ? 404 : url.endsWith("sitemap.xml") ? 404 : 200,
      contentType: "text/html",
      body: url === `${ORIGIN}/` ? html("Home", ["/a"]) : html("A"),
      redirects: [],
      xRobotsTag: [],
    }));
    await createRun({ auditId, rootUrl: `${ORIGIN}/`, mode: "crawl" });
    await processRun(auditId);
    const urls = fetchSafe.mock.calls.map((c) => c[0]);
    expect(urls).toEqual(expect.arrayContaining([`${ORIGIN}/robots.txt`, `${ORIGIN}/`, `${ORIGIN}/a`]));
  });
  it("an address the fetcher refuses is recorded as failed, not retried another way", async () => {
    const { FetchError } = await import("@/lib/fetcher");
    fetchSafe.mockReset();
    fetchSafe.mockImplementation(async (url: string) => {
      if (url.endsWith("robots.txt")) return { finalUrl: url, status: 404, contentType: "text/plain", body: "", redirects: [], xRobotsTag: [] };
      throw new FetchError("blocked_address", "private address");
    });
    await createRun({ auditId, rootUrl: `${ORIGIN}/`, mode: "homepage" });
    await processRun(auditId);
    expect(fetchSafe).toHaveBeenCalledTimes(2);
  });
  it("the source has no other way to reach the network", () => {
    const src = readFileSync("src/lib/audit-v2/crawl.ts", "utf8");
    expect(src).not.toMatch(/from "node:(http|https|net|dns)"|from "undici"|axios|\bfetch\(|XMLHttpRequest|got\(/);
    expect(src).toMatch(/fetchFn \?\? fetchSafe/);
  });
});
