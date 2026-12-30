// PageSpeed Insights v5 client + the part of the response we keep.
//
// Docs read 2026-12-29:
//  - https://developers.google.com/speed/docs/insights/v5/reference/pagespeedapi/runpagespeed
//    GET https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=...&strategy=mobile[&key=...]
//    The API key is optional; without one the shared quota is usually exhausted (HTTP 429).
//  - Lighthouse result types, https://github.com/GoogleChrome/lighthouse/blob/main/types/lhr/lhr.d.ts
//    and audit-details.d.ts (the PSI reference page only says audits.(key).details is "freeform"):
//      lighthouseResult.audits["final-screenshot"].details = { type:"screenshot", timing, timestamp, data }
//        data is a base64 image data URL.
//      lighthouseResult.fullPageScreenshot = { screenshot:{data,width,height}, nodes:{ [lhId]: {id?,top,left,right,bottom,width,height} } }
//        (older Lighthouse put the same object in audits["full-page-screenshot"].details; we read both)
//      Audit detail items may hold node = { type:"node", lhId, selector, snippet, nodeLabel, boundingRect:{top,left,right,bottom,width,height} }
// We only store a field when PSI really returned it. Nothing is invented or defaulted.
import type { PsiData } from "@/lib/checks";

export const PSI_ENDPOINT = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed";
// Below the speed route's maxDuration (60 s) so the route can still record a failure before the host kills it.
export const PSI_TIMEOUT_MS = 45_000;

export type PsiCategory = "performance" | "accessibility" | "best-practices" | "seo";
export type PsiOptions = {
  apiKey?: string;
  endpoint?: string;
  timeoutMs?: number;
  /** Additive (phase 3). Default "mobile", which is what every existing caller gets. */
  strategy?: "mobile" | "desktop";
  /**
   * Additive (phase 3). Lighthouse categories to request. When omitted no `category` parameter is sent,
   * so PSI answers with its default (performance only) exactly as before. Repeated `category` parameters
   * are the documented way to ask for several.
   */
  categories?: PsiCategory[];
};

/**
 * Calls PSI (mobile). Never throws: returns {ok:false, reason} for HTTP errors, timeouts and
 * bad JSON so the speed check becomes "unknown", never "fail".
 * `endpoint` exists so tests can point at a local fake server. The key goes in the query
 * string (that is how PSI takes it), so it is never put in `reason`.
 */
export async function fetchPsi(targetUrl: string, opts: PsiOptions = {}): Promise<PsiData> {
  const u = new URL(opts.endpoint ?? PSI_ENDPOINT);
  u.searchParams.set("url", targetUrl);
  u.searchParams.set("strategy", opts.strategy ?? "mobile");
  for (const c of opts.categories ?? []) u.searchParams.append("category", c);
  if (opts.apiKey) u.searchParams.set("key", opts.apiKey);
  try {
    const res = await fetch(u, { signal: AbortSignal.timeout(opts.timeoutMs ?? PSI_TIMEOUT_MS) });
    const text = await res.text();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return { ok: false, reason: `HTTP ${res.status} with a response that was not JSON` };
    }
    if (!res.ok) {
      const msg = (json as { error?: { status?: string } } | null)?.error?.status;
      return { ok: false, reason: `HTTP ${res.status}${msg ? ` ${msg}` : ""}${res.status === 429 ? " (quota exceeded)" : ""}` };
    }
    return { ok: true, json };
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    return { ok: false, reason: timedOut ? "request timed out" : "network error" };
  }
}

const rec = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

type Rect = Record<string, number>;
const isRect = (v: unknown): v is Rect => {
  const r = rec(v);
  return !!r && ["top", "left", "width", "height"].every((k) => typeof r[k] === "number");
};

export type StoredNode = { lhId?: string; selector?: string; snippet?: string; nodeLabel?: string; boundingRect: Rect };

export type StoredPsi = {
  fetchedAt: string;
  lighthouseVersion?: string;
  finalUrl?: string;
  /** audits["final-screenshot"].details.data (data URL), if returned. */
  finalScreenshot?: string;
  /** Full-page screenshot and the rectangles of nodes referenced by audits, if returned. */
  fullPageScreenshot?: {
    screenshot: { data: string; width?: number; height?: number };
    nodes: Record<string, Rect>;
  };
  /** Per audit id: the nodes (with real bounding rects) that audit pointed at. */
  auditNodes?: Record<string, StoredNode[]>;
};

// Pull nodes out of audit details. Lighthouse 13 nests them in several shapes (seen in
// docs/lighthouse/report-mobile.json): details.items[].node, items[].subItems.items[].node,
// tables whose own `items` hold rows, and lists (e.g. lcp-breakdown-insight) whose items are
// themselves {type:"node"} objects next to a table. So this walks items and subItems.items
// recursively and accepts either an item that is a node or an item with a .node.
// Only nodes with a real, non-empty boundingRect are kept (zero-size nodes such as head > meta
// cannot be drawn).
const MAX_DETAIL_DEPTH = 8;
function collectNodes(details: Record<string, unknown> | null): StoredNode[] {
  const out: StoredNode[] = [];
  const add = (node: Record<string, unknown> | null) => {
    if (!node || !isRect(node.boundingRect)) return;
    if (!(node.boundingRect.width > 0) || !(node.boundingRect.height > 0)) return;
    const keep = (k: string) => (typeof node[k] === "string" ? (node[k] as string) : undefined);
    out.push({
      lhId: keep("lhId"),
      selector: keep("selector"),
      snippet: keep("snippet"),
      nodeLabel: keep("nodeLabel"),
      boundingRect: node.boundingRect,
    });
  };
  const visit = (item: unknown, depth: number) => {
    const it = rec(item);
    if (!it || depth > MAX_DETAIL_DEPTH) return;
    if (it.type === "node") add(it);
    add(rec(it.node));
    if (Array.isArray(it.items)) it.items.forEach((i) => visit(i, depth + 1));
    const sub = rec(it.subItems);
    if (sub && Array.isArray(sub.items)) sub.items.forEach((i) => visit(i, depth + 1));
  };
  visit(details, 0);
  return out;
}

// One Mongo document may be at most 16 MB. A failed write would lose a finished speed result and
// leave the audit pending, so the stored blob is capped well below that, dropping the biggest
// optional parts first. The speed check itself does not depend on any of it.
export const MAX_STORED_PSI_BYTES = 6 * 1024 * 1024;
function capSize(stored: StoredPsi, max = MAX_STORED_PSI_BYTES): StoredPsi {
  const size = () => Buffer.byteLength(JSON.stringify(stored));
  for (const key of ["fullPageScreenshot", "auditNodes", "finalScreenshot"] as const) {
    if (size() <= max) break;
    delete stored[key];
  }
  return stored;
}

/** Keeps only the screenshot and rectangle data of a PSI response. Returns null if not an object. */
export function extractStoredPsi(json: unknown, now: Date = new Date()): StoredPsi | null {
  const root = rec(json);
  const lh = rec(root?.lighthouseResult);
  if (!lh) return null;
  const stored: StoredPsi = { fetchedAt: now.toISOString() };
  if (typeof lh.lighthouseVersion === "string") stored.lighthouseVersion = lh.lighthouseVersion;
  if (typeof lh.finalUrl === "string") stored.finalUrl = lh.finalUrl;

  const audits = rec(lh.audits) ?? {};

  const finalData = rec(rec(audits["final-screenshot"])?.details)?.data;
  if (typeof finalData === "string" && finalData.startsWith("data:image/")) stored.finalScreenshot = finalData;

  const fp = rec(lh.fullPageScreenshot) ?? rec(rec(audits["full-page-screenshot"])?.details);
  const shot = rec(fp?.screenshot);
  if (shot && typeof shot.data === "string" && shot.data.startsWith("data:image/")) {
    const nodes: Record<string, Rect> = {};
    for (const [k, v] of Object.entries(rec(fp?.nodes) ?? {})) if (isRect(v)) nodes[k] = v as Rect;
    stored.fullPageScreenshot = {
      screenshot: {
        data: shot.data,
        ...(typeof shot.width === "number" ? { width: shot.width } : {}),
        ...(typeof shot.height === "number" ? { height: shot.height } : {}),
      },
      nodes,
    };
  }

  const auditNodes: Record<string, StoredNode[]> = {};
  for (const [id, a] of Object.entries(audits)) {
    if (id === "full-page-screenshot" || id === "final-screenshot") continue;
    const nodes = collectNodes(rec(rec(a)?.details));
    if (nodes.length) auditNodes[id] = nodes;
  }
  if (Object.keys(auditNodes).length) stored.auditNodes = auditNodes;
  return capSize(stored);
}
