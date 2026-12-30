// Pure logic for the X-ray viewer: which screenshot we have, which outlines and pins may be drawn,
// and which checks have no position on the page (the "Not found" tray) or could not be verified.
//
// Data rules (see src/lib/psi.ts for where the data comes from):
//  - A position exists ONLY if PSI/Lighthouse returned a boundingRect for a node of a whitelisted
//    audit AND the screenshot is a full-page one with known width and height.
//  - Nothing is defaulted or invented. A bad rect is skipped, never repaired (it is only clipped to
//    the image when part of it is really inside the image).
//  - Untrusted text from the audited site (nodeLabel, snippet, selector) is never copied out.
//  - unknown is not fail: unknown checks go to `unverified`, never to `notFound`.
import type { StopId } from "@/lib/report/journey";
import { STOPS } from "@/lib/report/journey";

export type Rect = { top: number; left: number; width: number; height: number };

/** The part of the stored PSI data that this module reads. The heavy base64 may be replaced by flags. */
export type XrayPsi = {
  finalScreenshot?: string;
  fullPageScreenshot?: { screenshot?: { data?: string; width?: number; height?: number }; nodes?: Record<string, Partial<Rect>> };
  auditNodes?: Record<string, { lhId?: string; boundingRect: Partial<Rect> }[]>;
  /** Set by the report page, which does not load the base64. When set it wins over inspecting `data`. */
  hasFullShot?: boolean;
  hasFinalShot?: boolean;
};

export type XrayCheck = { id: string; status: "pass" | "fail" | "unknown" | "pending" };

// Only these audits are used. Each maps to one check and a plain label chosen by us.
export const AUDIT_TO_CHECK: Record<string, { checkId: string; label: string }> = {
  "lcp-breakdown-insight": { checkId: "speed", label: "Largest element on screen" },
  "largest-contentful-paint-element": { checkId: "speed", label: "Largest element on screen" },
  "layout-shifts": { checkId: "speed", label: "Element that moved while loading" },
  "cls-culprits-insight": { checkId: "speed", label: "Element that moved while loading" },
  "unsized-images": { checkId: "speed", label: "Image without a set size" },
};

const MAX_PINS = 12;

// Never svg: it can carry script. Same pattern is used by the screenshot route.
const IMAGE_DATA_URL = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
export type ImageMime = "image/jpeg" | "image/png" | "image/webp";

/** Parses a base64 data URL of a jpeg, png or webp. Anything else (svg, gif, junk) is null. */
export function parseImageDataUrl(data: unknown): { mime: ImageMime; base64: string } | null {
  if (typeof data !== "string") return null;
  const m = IMAGE_DATA_URL.exec(data);
  return m ? { mime: `image/${m[1]}` as ImageMime, base64: m[2] } : null;
}

// Cheap prefix test for a multi-megabyte string (the full regex would scan all of it).
const hasImagePrefix = (v: unknown) => typeof v === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(v);

export type Frac = { x: number; y: number; w: number; h: number };
export type Outline = Frac & { auditId: string; checkId: string; label: string };
export type Pin = Frac & { n: number; checkId: string; label: string };

export type Xray = {
  imageKind: "full" | "final";
  /** null for the final screenshot: its size is not stored. */
  width: number | null;
  height: number | null;
  outlines: Outline[];
  pins: Pin[];
  /** Failed checks with no position on the page. */
  notFound: { checkId: string; status: "fail" }[];
  /** Checks that could not be verified (not the same as not found). */
  unverified: { checkId: string }[];
  /** Set when the screenshot has no coordinates at all. */
  note: string | null;
};

const finitePositive = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * Normalises a rect to fractions (0..1) of the image. Returns null for non-finite, zero-size or
 * fully outside rects. A rect that sticks out is cut to the image; the part inside is real.
 */
export function normaliseRect(r: Partial<Rect> | null | undefined, width: number, height: number): Frac | null {
  if (!r || !finite(r.left) || !finite(r.top) || !finitePositive(r.width) || !finitePositive(r.height)) return null;
  if (!finitePositive(width) || !finitePositive(height)) return null;
  const x0 = Math.max(0, r.left);
  const y0 = Math.max(0, r.top);
  const x1 = Math.min(width, r.left + r.width);
  const y1 = Math.min(height, r.top + r.height);
  if (!(x1 > x0) || !(y1 > y0)) return null;
  return { x: x0 / width, y: y0 / height, w: (x1 - x0) / width, h: (y1 - y0) / height };
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
const same = (a: Frac, b: Frac) => near(a.x, b.x) && near(a.y, b.y) && near(a.w, b.w) && near(a.h, b.h);

/** null when there is no screenshot at all: the page then shows the findings list only. */
export function buildXray(psi: XrayPsi | null | undefined, checks: XrayCheck[]): Xray | null {
  if (!psi) return null;
  const shot = psi.fullPageScreenshot?.screenshot;
  const w = shot?.width;
  const h = shot?.height;
  const fullData = psi.hasFullShot ?? hasImagePrefix(shot?.data);
  const hasFull = fullData && finitePositive(w) && finitePositive(h);
  const hasFinal = psi.hasFinalShot ?? hasImagePrefix(psi.finalScreenshot);
  if (!hasFull && !hasFinal) return null;

  const outlines: Outline[] = [];
  const pins: Pin[] = [];
  const pinned = new Set<string>();
  const status = new Map(checks.map((c) => [c.id, c.status]));

  if (hasFull) {
    for (const [auditId, meta] of Object.entries(AUDIT_TO_CHECK)) {
      const nodes = psi.auditNodes?.[auditId];
      if (!Array.isArray(nodes)) continue;
      for (const node of nodes) {
        // Audit rects describe the viewport at measurement time. Layout can change before
        // capture. Match by Lighthouse id to the full-page image, including older stored runs.
        const id = node?.lhId;
        const locations = psi.fullPageScreenshot?.nodes;
        const captured = id && locations && Object.hasOwn(locations, id) ? locations[id] : undefined;
        const f = normaliseRect(captured ?? node?.boundingRect, w as number, h as number);
        // Large page wrappers and floating frames can cover unrelated or obscured content.
        if (!f || (f.h > 0.5 && f.w > 0.9) || id?.endsWith("-IFRAME")) continue;
        const existing = outlines.find((o) => o.checkId === meta.checkId && same(o, f));
        if (existing) {
          if (!existing.label.split(" · ").includes(meta.label)) {
            existing.label += " · " + meta.label;
            const pin = pins.find((p) => p.checkId === meta.checkId && same(p, f));
            if (pin) pin.label = existing.label;
          }
          continue;
        }
        outlines.push({ ...f, auditId, checkId: meta.checkId, label: meta.label });
        const st = status.get(meta.checkId);
        if (st === "fail" && pins.length < MAX_PINS) {
          pins.push({ ...f, n: pins.length + 1, checkId: meta.checkId, label: meta.label });
          pinned.add(meta.checkId);
        }
      }
    }
  }

  const notFound = checks.filter((c) => c.status === "fail" && !pinned.has(c.id)).map((c) => ({ checkId: c.id, status: "fail" as const }));
  const unverified = checks.filter((c) => c.status === "unknown" && !pinned.has(c.id)).map((c) => ({ checkId: c.id }));

  return {
    imageKind: hasFull ? "full" : "final",
    width: hasFull ? (w as number) : null,
    height: hasFull ? (h as number) : null,
    outlines,
    pins,
    notFound,
    unverified,
    note: hasFull ? null : "Positions are not available for this screenshot, so nothing is pinned on it.",
  };
}

/** The journey stop a check belongs to (for the legend buttons). */
export function stopOfCheck(checkId: string): StopId | null {
  return STOPS.find((s) => s.checks.includes(checkId))?.id ?? null;
}
