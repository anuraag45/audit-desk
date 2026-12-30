import { readFileSync } from "node:fs";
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

describe("extractStoredPsi node collection in Lighthouse 13 shapes", () => {
  // Real mobile PSI v5 response, trimmed to the fields exercised here.
  const mobile = JSON.parse(readFileSync("tests/fixtures/woodland-psi-mobile.json", "utf8"));
  const lighthouse = mobile.lighthouseResult;
  const [table, lcpNode] = lighthouse.audits["lcp-breakdown-insight"].details.items;

  it("matches the mobile hero rectangle to the full-page image from PSI", () => {
    const saved = extractStoredPsi(mobile)!;
    expect(saved.fullPageScreenshot?.screenshot).toMatchObject({ width: 412, height: 9252 });
    expect(saved.fullPageScreenshot?.screenshot.data).toMatch(/^data:image\/webp;base64,/);
    expect(saved.finalScreenshot).toEqual(lighthouse.audits["final-screenshot"].details.data);
    expect(saved.finalScreenshot).toMatch(/^data:image\/jpeg;base64,/);
    const hero = saved.auditNodes!["lcp-breakdown-insight"][0];
    expect(hero.selector).toContain("img.hero-image");
    expect(hero.boundingRect).toEqual(saved.fullPageScreenshot!.nodes["page-0-IMG"]);
    expect(hero.boundingRect).toMatchObject({ left: 0, top: 140, width: 412, height: 560 });
  });

  const run = (audits: Record<string, unknown>) => extractStoredPsi({ lighthouseResult: { audits } })!;

  it("finds a node that is itself a list item (lcp-breakdown-insight)", () => {
    const s = run({ "lcp-breakdown-insight": { details: { type: "list", items: [table, lcpNode] } } });
    expect(s.auditNodes!["lcp-breakdown-insight"]).toEqual([
      { lhId: "page-0-IMG", selector: lcpNode.selector, snippet: lcpNode.snippet, nodeLabel: lcpNode.nodeLabel, boundingRect: lcpNode.boundingRect },
    ]);
  });

  it("recurses into tables nested in lists and into subItems of nested rows", () => {
    const nested = {
      type: "list",
      items: [
        { type: "table", items: [{ url: "a", node: { lhId: "n1", boundingRect: lcpNode.boundingRect } }] },
        { type: "list", items: [{ type: "table", items: [{ subItems: { type: "subitems", items: [{ node: { lhId: "n2", boundingRect: lcpNode.boundingRect } }] } }] }] },
      ],
    };
    const s = run({ x: { details: nested } });
    expect(s.auditNodes!.x.map((n) => n.lhId)).toEqual(["n1", "n2"]);
  });

  it("drops zero-width and zero-height nodes (e.g. head > meta)", () => {
    const zero = { type: "node", lhId: "meta", boundingRect: { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 } };
    const flat = { type: "node", lhId: "flat", boundingRect: { top: 5, bottom: 5, left: 0, right: 10, width: 10, height: 0 } };
    const s = run({ x: { details: { type: "list", items: [zero, flat, lcpNode] } }, onlyZero: { details: { type: "list", items: [zero] } } });
    expect(s.auditNodes!.x.map((n) => n.lhId)).toEqual(["page-0-IMG"]);
    expect(s.auditNodes!.onlyZero).toBeUndefined();
  });

  it("finds the LCP element in the real checked-in Lighthouse 13.9.1 report", () => {
    const lhr = JSON.parse(readFileSync("docs/lighthouse/report-mobile.json", "utf8"));
    const s = extractStoredPsi({ lighthouseResult: lhr })!;
    expect(s.auditNodes!["lcp-breakdown-insight"]).toHaveLength(1);
    expect(s.auditNodes!["lcp-breakdown-insight"][0].lhId).toBe("page-0-P");
  });

  it("still reads the legacy details.items[].node shape", () => {
    const s = run({ legacy: { details: { type: "table", items: [{ node: { type: "node", lhId: "old", boundingRect: lcpNode.boundingRect } }] } } });
    expect(s.auditNodes!.legacy.map((n) => n.lhId)).toEqual(["old"]);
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
