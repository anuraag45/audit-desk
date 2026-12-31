// Shared helpers for the extended checks: a definition (static facts), an outcome (what we saw),
// and build() which turns them into a RichCheck with severity looked up from the severity table.
// Check modules are pure: they never fetch and never read the clock (ctx.now is passed in).
import { findAll, attr, looksJsRendered, type Doc } from "@/lib/checks/html";
import type { Service } from "@/lib/checks/types";
import { severityFor } from "./severity";
import type { Category, RichCheck, RichStatus, Severity, Source } from "./types";
import { sanitizeRichChecks } from "./types";

export type Ctx = { now: Date; pageUrl?: string };

export type Def = {
  id: string;
  name: string;
  category: Category;
  service: Service;
  source: Source;
  /** What the check looks at and why it matters, in plain words. */
  explanation: string;
};

export type Outcome = {
  status: RichStatus;
  evidence: string;
  recommendation?: string;
  /** Overrides the severity table for this one result. */
  severity?: [Severity, string];
  limitations?: string[];
  thresholdSource?: string;
};

export const JS_LIMIT = "Our crawler reads the HTML the server sends and does not run JavaScript, so content added by scripts may be missed.";
const DEFAULT_REC: Record<RichStatus, string> = {
  pass: "No change needed. Check again after site changes.",
  fail: "See the recommendation for this check.",
  warning: "Review when convenient.",
  unknown: "Check the rendered page by hand.",
  not_applicable: "Nothing to do.",
};

export function build(def: Def, o: Outcome, ctx: Ctx): RichCheck {
  const sev = o.severity ?? severityFor(def.id, o.status);
  if ((o.status === "fail" || o.status === "warning") && !sev) throw new Error(`no severity defined for ${def.id} ${o.status}`);
  const check: RichCheck = {
    id: def.id,
    name: def.name,
    category: def.category,
    status: o.status,
    ...(sev && (o.status === "fail" || o.status === "warning") ? { severity: sev[0], severityReason: sev[1] } : {}),
    evidence: o.evidence,
    explanation: def.explanation,
    recommendation: o.recommendation ?? DEFAULT_REC[o.status],
    service: def.service,
    source: def.source,
    measuredAt: ctx.now.toISOString(),
    limitations: o.limitations ?? [],
    ...(o.thresholdSource ? { thresholdSource: o.thresholdSource } : {}),
    ...(ctx.pageUrl ? { pageUrl: ctx.pageUrl } : {}),
  };
  return sanitizeRichChecks([check])[0];
}

/** Parsed homepage handed to every HTML check. */
export type HtmlPage = { doc: Doc; finalUrl: string; jsRendered: boolean };
export type PageResult = ({ ok: true } & HtmlPage) | { ok: false; reason: string };
export type HtmlCheckDef = Def & { run: (p: HtmlPage) => Outcome };

export function toHtmlPage(doc: Doc, finalUrl: string): HtmlPage {
  return { doc, finalUrl, jsRendered: looksJsRendered(doc) };
}

/** Runs HTML checks. When the page is unavailable every check is "unknown" with the reason. */
export function runHtmlChecks(defs: HtmlCheckDef[], page: PageResult, ctx: Ctx): RichCheck[] {
  return defs.map((d) =>
    build(
      d,
      page.ok ? d.run(page) : { status: "unknown", evidence: `Not measured: ${page.reason}.`, recommendation: "Re-run the extended checks later.", limitations: [JS_LIMIT] },
      ctx,
    ),
  );
}

// ---- small shared parsing helpers ----
/** Strips control characters, collapses spaces and caps length. Used for every quoted page value. */
export const quote = (s: string, n = 80) => {
  const t = s.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
};

export const noWww = (host: string) => host.toLowerCase().replace(/^www\./, "");

export function safeUrl(href: string, base: string): URL | null {
  try {
    return new URL(href, base);
  } catch {
    return null;
  }
}

/** Every URL-ish attribute value in the page (script src, link href, a href, img src, iframe src). */
export function allUrls(doc: Doc): { tag: string; url: string }[] {
  const out: { tag: string; url: string }[] = [];
  for (const tag of ["script", "link", "a", "img", "iframe", "source", "video", "audio", "form"]) {
    for (const el of findAll(doc, tag)) {
      const v = attr(el, tag === "link" || tag === "a" ? "href" : tag === "form" ? "action" : "src");
      if (v) out.push({ tag, url: v.trim() });
    }
  }
  return out;
}

/** Host or path match against a documented indicator list (host, or host/path prefix). */
export function matchIndicator(url: string, list: readonly string[]): string | null {
  const u = url.trim().toLowerCase().replace(/^(https?:)?\/\//, "");
  return list.find((h) => u.startsWith(h) || u.startsWith("www." + h) || u.includes("." + h) || (h.includes("/") && u.includes(h))) ?? null;
}

/** JSON-LD objects flattened out of @graph and arrays. Bounded so a huge blob cannot cost much. */
export function jsonLdNodes(doc: Doc): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const visit = (v: unknown, depth: number) => {
    if (out.length >= 300 || depth > 6 || v === null || typeof v !== "object") return;
    if (Array.isArray(v)) return v.forEach((x) => visit(x, depth + 1));
    const o = v as Record<string, unknown>;
    out.push(o);
    for (const val of Object.values(o)) if (typeof val === "object") visit(val, depth + 1);
  };
  for (const s of findAll(doc, "script")) {
    if ((attr(s, "type") ?? "").toLowerCase() !== "application/ld+json") continue;
    const txt = s.childNodes.map((n) => ("value" in n ? (n.value as string) : "")).join("");
    try {
      visit(JSON.parse(txt), 0);
    } catch {
      /* invalid JSON-LD is ignored, never an error */
    }
  }
  return out;
}
