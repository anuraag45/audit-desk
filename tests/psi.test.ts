import { describe, expect, it } from "vitest";
import { extractStoredPsi } from "@/lib/psi";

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
