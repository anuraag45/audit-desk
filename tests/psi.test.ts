import { describe, expect, it } from "vitest";
import { extractStoredPsi, MAX_STORED_PSI_BYTES, PSI_TIMEOUT_MS } from "@/lib/psi";

const rect = { top: 1, left: 2, right: 3, bottom: 4, width: 5, height: 6 };

describe("extractStoredPsi", () => {
  it("returns null when there is no lighthouseResult", () => {
    expect(extractStoredPsi({ error: { code: 429 } })).toBeNull();
    expect(extractStoredPsi("x")).toBeNull();
  });

  it("stores nothing it was not given (no invented screenshot or rects)", () => {
    const s = extractStoredPsi({ lighthouseResult: { audits: {} } }, new Date("2026-01-01T00:00:00Z"))!;
    expect(s).toEqual({ fetchedAt: "2026-01-01T00:00:00.000Z" });
  });

  it("reads the older location audits['full-page-screenshot'].details", () => {
    const s = extractStoredPsi({
      lighthouseResult: { audits: { "full-page-screenshot": { details: { type: "full-page-screenshot", screenshot: { data: "data:image/webp;base64,Q", width: 1, height: 2 }, nodes: { a: rect, bad: { top: 1 } } } } } },
    })!;
    expect(s.fullPageScreenshot!.nodes).toEqual({ a: rect });
  });

  it("collects nodes from items and subItems, skipping nodes without a rect, and ignores non-image data", () => {
    const s = extractStoredPsi({
      lighthouseResult: {
        audits: {
          "final-screenshot": { details: { data: "javascript:alert(1)" } },
          "layout-shift-elements": {
            details: { items: [{ node: { lhId: "a", boundingRect: rect } }, { node: { lhId: "b" } }, { subItems: { items: [{ node: { selector: "p", boundingRect: rect } }] } }] },
          },
        },
      },
    })!;
    expect(s.finalScreenshot).toBeUndefined();
    expect(s.auditNodes!["layout-shift-elements"]).toHaveLength(2);
  });
});

describe("extractStoredPsi size cap", () => {
  const big = (n: number) => `data:image/jpeg;base64,${"A".repeat(n)}`;
  const body = (full: number, fin: number) => ({
    lighthouseResult: {
      audits: { "final-screenshot": { details: { data: big(fin) } } },
      fullPageScreenshot: { screenshot: { data: big(full), width: 1, height: 1 }, nodes: { a: { top: 1, left: 1, right: 2, bottom: 2, width: 1, height: 1 } } },
    },
  });
  it("keeps everything when small", () => {
    const s = extractStoredPsi(body(1000, 1000))!;
    expect(s.fullPageScreenshot).toBeDefined();
    expect(s.finalScreenshot).toBeDefined();
  });
  it("drops the full-page screenshot first when the blob would exceed the cap", () => {
    const s = extractStoredPsi(body(MAX_STORED_PSI_BYTES + 10, 1000))!;
    expect(s.fullPageScreenshot).toBeUndefined();
    expect(s.finalScreenshot).toBeDefined();
    expect(Buffer.byteLength(JSON.stringify(s))).toBeLessThan(MAX_STORED_PSI_BYTES);
  });
  it("whatever PSI sends, the stored blob stays under the cap (Mongo limit is 16 MB)", () => {
    const s = extractStoredPsi(body(MAX_STORED_PSI_BYTES, MAX_STORED_PSI_BYTES))!;
    expect(Buffer.byteLength(JSON.stringify(s))).toBeLessThanOrEqual(MAX_STORED_PSI_BYTES);
    expect(s.fetchedAt).toBeDefined();
  });
});

describe("PSI client timeout", () => {
  it("is shorter than the speed route's 60 s budget so the route can record a failure", async () => {
    const { maxDuration } = await import("@/app/api/audits/[id]/speed/route");
    expect(PSI_TIMEOUT_MS).toBeLessThan(maxDuration * 1000);
  });
});
