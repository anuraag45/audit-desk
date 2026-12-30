import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { extractStoredPsi } from "@/lib/psi";
import { buildXray, normaliseRect, parseImageDataUrl, stopOfCheck, type XrayPsi } from "@/lib/report/xray";

const JPEG = "data:image/jpeg;base64,/9j/4AAQ";
const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height });
const full = (nodes: XrayPsi["auditNodes"], extra: Partial<XrayPsi> = {}): XrayPsi => ({
  fullPageScreenshot: { screenshot: { data: JPEG, width: 400, height: 2000 } },
  auditNodes: nodes,
  ...extra,
});
const st = (speed: "pass" | "fail" | "unknown", others: "pass" | "fail" | "unknown" = "pass") => [
  { id: "meta", status: others as "pass" },
  { id: "crawl", status: others as "pass" },
  { id: "schema", status: others as "pass" },
  { id: "speed", status: speed },
  { id: "contact", status: others as "pass" },
];

describe("buildXray", () => {
  it("is null without any screenshot data", () => {
    expect(buildXray(null, st("fail"))).toBeNull();
    expect(buildXray({}, st("fail"))).toBeNull();
    expect(buildXray({ auditNodes: { "layout-shifts": [{ boundingRect: rect(0, 0, 10, 10) }] } }, st("fail"))).toBeNull();
    expect(buildXray({ finalScreenshot: "data:text/html;base64,AAAA" }, st("fail"))).toBeNull();
  });

  it("is null when the full screenshot has no usable size and there is no final screenshot", () => {
    const p = full({}, {});
    p.fullPageScreenshot!.screenshot!.height = undefined;
    expect(buildXray(p, st("fail"))).toBeNull();
  });

  it("final screenshot only: no outlines, no pins, every non-pass check goes to the lists with a note", () => {
    const x = buildXray(
      { finalScreenshot: JPEG, auditNodes: { "layout-shifts": [{ boundingRect: rect(0, 0, 10, 10) }] } },
      [{ id: "meta", status: "pass" }, { id: "crawl", status: "fail" }, { id: "speed", status: "unknown" }],
    )!;
    expect(x.imageKind).toBe("final");
    expect(x.width).toBeNull();
    expect(x.outlines).toEqual([]);
    expect(x.pins).toEqual([]);
    expect(x.notFound).toEqual([{ checkId: "crawl", status: "fail" }]);
    expect(x.unverified).toEqual([{ checkId: "speed" }]);
    expect(x.note).toMatch(/not available/);
  });

  it("normalises a real rect against the real image size (33,371 346x96 on 412x1761)", () => {
    const f = normaliseRect({ left: 33, top: 371, width: 346, height: 96 }, 412, 1761)!;
    expect(f.x).toBeCloseTo(33 / 412, 10);
    expect(f.y).toBeCloseTo(371 / 1761, 10);
    expect(f.w).toBeCloseTo(346 / 412, 10);
    expect(f.h).toBeCloseTo(96 / 1761, 10);
  });

  it("uses the real Lighthouse output: one LCP pin at the real rect", () => {
    const lh = JSON.parse(fs.readFileSync(path.join(process.cwd(), "docs/lighthouse/report-mobile.json"), "utf8"));
    const stored = extractStoredPsi({ lighthouseResult: lh })!;
    const x = buildXray(stored, st("fail"))!;
    expect(x.imageKind).toBe("full");
    expect([x.width, x.height]).toEqual([412, 1761]);
    const lcp = x.pins.filter((p) => p.label === "Largest element on screen");
    expect(lcp).toHaveLength(1);
    expect(lcp[0].x).toBeCloseTo(33 / 412, 6);
    expect(lcp[0].y).toBeCloseTo(371 / 1761, 6);
    expect(lcp[0].n).toBe(1);
    expect(x.notFound).toEqual([]);
  });

  it("rejects zero-size, NaN, Infinity, missing and fully out-of-bounds rects", () => {
    const bad = [rect(10, 10, 0, 50), rect(10, 10, 50, 0), rect(Number.NaN, 10, 50, 50), rect(10, 10, Number.POSITIVE_INFINITY, 5), rect(500, 10, 50, 50), rect(10, 2500, 50, 50), rect(-100, 10, 50, 50), { top: 1, left: 1 }];
    const x = buildXray(full({ "layout-shifts": bad.map((boundingRect) => ({ boundingRect })) }), st("fail"))!;
    expect(x.outlines).toEqual([]);
    expect(x.pins).toEqual([]);
    expect(x.notFound).toEqual([{ checkId: "speed", status: "fail" }]); // fail without coordinates => tray
  });

  it("cuts a rect that sticks out of the image to the part that is inside", () => {
    const f = normaliseRect({ left: 350, top: 1900, width: 100, height: 200 }, 400, 2000)!;
    expect(f).toEqual({ x: 350 / 400, y: 1900 / 2000, w: 50 / 400, h: 100 / 2000 });
  });

  it("a pass check gets no pin and appears in no list, but its outline can be drawn", () => {
    const x = buildXray(full({ "layout-shifts": [{ boundingRect: rect(10, 20, 100, 50) }] }), st("pass"))!;
    expect(x.pins).toEqual([]);
    expect(x.notFound).toEqual([]);
    expect(x.unverified).toEqual([]);
    expect(x.outlines).toHaveLength(1);
  });

  it("a failing check with a valid rect is pinned and not listed in the tray", () => {
    const x = buildXray(full({ "unsized-images": [{ boundingRect: rect(40, 100, 200, 100) }] }), st("fail"))!;
    expect(x.pins).toHaveLength(1);
    expect(x.pins[0]).toMatchObject({ n: 1, checkId: "speed", label: "Image without a set size", x: 0.1, y: 0.05, w: 0.5, h: 0.05 });
    expect(x.notFound.map((n) => n.checkId)).not.toContain("speed");
  });

  it("unknown is its own group and is never 'not found'", () => {
    const x = buildXray(full({}), [{ id: "speed", status: "unknown" }, { id: "meta", status: "fail" }, { id: "crawl", status: "pass" }])!;
    expect(x.notFound).toEqual([{ checkId: "meta", status: "fail" }]);
    expect(x.unverified).toEqual([{ checkId: "speed" }]);
  });

  it("an unknown check with a real element rect gets no pin and is listed as could-not-verify", () => {
    const x = buildXray(full({ "layout-shifts": [{ boundingRect: rect(40, 100, 200, 100) }] }), st("unknown"))!;
    expect(x.pins).toEqual([]);
    expect(x.notFound.map((n) => n.checkId)).not.toContain("speed");
    expect(x.unverified).toEqual([{ checkId: "speed" }]);
  });

  it("ignores audits that are not on the whitelist, and never copies node text", () => {
    const x = buildXray(
      full({
        "some-other-audit": [{ boundingRect: rect(10, 10, 50, 50) }],
        "layout-shifts": [{ boundingRect: rect(10, 10, 50, 50), nodeLabel: "<img onerror=x>", snippet: "<script>" } as never],
      }),
      st("fail"),
    )!;
    expect(x.outlines).toHaveLength(1);
    expect(JSON.stringify(x)).not.toMatch(/onerror|script/);
  });

  it("de-duplicates the same element reported by two audits and numbers pins in order", () => {
    const r = rect(10, 10, 100, 100);
    const x = buildXray(full({ "lcp-breakdown-insight": [{ boundingRect: r }], "largest-contentful-paint-element": [{ boundingRect: r }], "layout-shifts": [{ boundingRect: rect(20, 300, 40, 40) }] }), st("fail"))!;
    expect(x.pins.map((p) => [p.n, p.label])).toEqual([[1, "Largest element on screen"], [2, "Element that moved while loading"]]);
  });

  it("uses capture coordinates, groups identical targets and omits floating frames and page wrappers", () => {
    const source = rect(22, 7847, 169, 26);
    const img = { lhId: "2-18-IMG", boundingRect: source };
    const x = buildXray({
      fullPageScreenshot: {
        screenshot: { data: JPEG, width: 412, height: 11464 },
        nodes: { "2-18-IMG": rect(22, 8638, 169, 26) },
      },
      auditNodes: {
        "lcp-breakdown-insight": [img],
        "unsized-images": [img],
        "layout-shifts": [
          { lhId: "page-10-IFRAME", boundingRect: rect(29, 561, 361, 180) },
          { boundingRect: rect(0, 0, 412, 11361) },
        ],
      },
    }, st("fail"))!;
    expect(x.outlines).toHaveLength(1);
    expect(x.pins).toHaveLength(1);
    expect(x.pins[0].y).toBeCloseTo(8638 / 11464, 8);
    expect(x.pins[0].label).toContain("Image without a set size");
  });

  it("works from flags when the page did not load the base64", () => {
    const x = buildXray({ hasFullShot: true, fullPageScreenshot: { screenshot: { width: 400, height: 2000 } }, auditNodes: { "layout-shifts": [{ boundingRect: rect(0, 0, 40, 40) }] } }, st("fail"))!;
    expect(x.pins).toHaveLength(1);
    expect(buildXray({ hasFullShot: false, hasFinalShot: false, fullPageScreenshot: { screenshot: { data: JPEG, width: 4, height: 4 } } }, st("fail"))).toBeNull();
  });
});

describe("parseImageDataUrl / stopOfCheck", () => {
  it("accepts jpeg, png, webp and refuses svg, gif, html and junk", () => {
    expect(parseImageDataUrl(JPEG)?.mime).toBe("image/jpeg");
    expect(parseImageDataUrl("data:image/png;base64,iVBORw0KGgo=")?.mime).toBe("image/png");
    expect(parseImageDataUrl("data:image/webp;base64,UklGRg==")?.mime).toBe("image/webp");
    for (const bad of ["data:image/svg+xml;base64,PHN2Zz4=", "data:image/gif;base64,R0lG", "data:text/html;base64,AAAA", "data:image/jpeg;base64,", "data:image/jpeg;base64,@@@", "http://x/y.png", 5, null]) {
      expect(parseImageDataUrl(bad)).toBeNull();
    }
  });
  it("maps a check to its stop", () => {
    expect(stopOfCheck("speed")).toBe("land");
    expect(stopOfCheck("nope")).toBeNull();
  });
});
