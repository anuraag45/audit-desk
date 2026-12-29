// Check: crawl (can crawlers reach and index the site?). Service: SEO.
// Looks at four things: robots.txt, sitemap, a "Disallow: /" for all crawlers, and noindex.
//
// Sources, read 2026-12-29:
//   RFC 9309 https://www.rfc-editor.org/rfc/rfc9309.txt  (group matching, longest match, status codes)
//   https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag
//     <meta name="robots" content="noindex"> and the X-Robots-Tag header; "none" = noindex, nofollow;
//     names and values are case-insensitive; with conflicting rules the more restrictive wins.
//
// Status codes (RFC 9309 2.3.1.3 / 2.3.1.4 and our own rule that unknown never becomes fail):
//   200      read it.
//   404/410  "not found by our crawler". For robots.txt the RFC says crawling is then allowed,
//            but a missing file is still worth reporting, so it is a fail.
//   anything else (401/403/429/5xx, network error): we could not read it. unknown. A 403 may be
//            a firewall blocking OUR bot, not a real problem on the site.
import { parseRobots, isAllowed } from "./robots";
import { attr, findAll, parseHtml } from "./html";
import type { CheckResult, Fetched } from "./types";
import { JS_CAVEAT } from "./types";

type Part = { status: "pass" | "fail" | "unknown"; text: string };

function fileState(f: Fetched): "ok" | "missing" | "unreadable" {
  if (!f.ok) return "unreadable";
  if (f.status >= 200 && f.status < 300) return "ok";
  if (f.status === 404 || f.status === 410) return "missing";
  return "unreadable";
}

const why = (f: Fetched) => (f.ok ? `HTTP ${f.status}` : f.reason);

/** Does this robots-style directive list (from a meta tag or header) contain noindex? */
function hasNoindex(directives: string): boolean {
  return directives
    .toLowerCase()
    .split(",")
    .map((d) => d.trim())
    .some((d) => d === "noindex" || d === "none");
}

// Many sites answer a missing file with HTTP 200 and their HTML "page not found" page (soft 404).
// Parsing that as an empty robots.txt would "pass" without having read a robots.txt at all.
const looksLikeHtml = (body: string) => /^\s*(<!doctype\s+html|<html[\s>]|<head[\s>]|<body[\s>])/i.test(body);

function robotsPart(robots: Fetched): Part {
  const st = fileState(robots);
  if (st === "missing") return { status: "fail", text: "robots.txt was not found by our crawler" };
  if (st === "unreadable" || !robots.ok) return { status: "unknown", text: `robots.txt could not be read (${why(robots)})` };
  if (looksLikeHtml(robots.body)) return { status: "unknown", text: "robots.txt address answered with a web page, not a robots.txt file, so it could not be read" };
  const parsed = parseRobots(robots.body);
  // RFC 9309: the "*" group applies to crawlers with no group of their own. "/" being disallowed
  // for "*" (via "Disallow: /", "Disallow: /*" ...) blocks the whole site. A longer Allow rule
  // that re-opens "/" is honoured by isAllowed.
  if (!isAllowed(parsed, "*", "/")) return { status: "fail", text: "robots.txt blocks all crawlers from the whole site (Disallow: /)" };
  return { status: "pass", text: "robots.txt found and does not block the whole site" };
}

function sitemapPart(sitemap: Fetched, declared: boolean | undefined): Part {
  const st = fileState(sitemap);
  if (st === "missing") {
    // Nothing declared in robots.txt and nothing at /sitemap.xml: the site may use another path
    // (/sitemap_index.xml, /wp-sitemap.xml ...) we did not try, so we cannot say it has none.
    if (declared === false) return { status: "unknown", text: "no sitemap was found at the default address and robots.txt does not declare one (other addresses were not tried)" };
    return { status: "fail", text: "sitemap was not found by our crawler" };
  }
  if (st === "unreadable" || !sitemap.ok) return { status: "unknown", text: `sitemap could not be read (${why(sitemap)})` };
  // A 200 that is not XML is usually the site's "page not found" page, not a sitemap.
  if (!/<(urlset|sitemapindex)[\s>]/i.test(sitemap.body)) return { status: "fail", text: "an address was found but it is not a sitemap (no <urlset> or <sitemapindex>)" };
  return { status: "pass", text: "sitemap found" };
}

function noindexPart(page: Fetched): Part {
  if (!page.ok || page.status < 200 || page.status >= 300) {
    return { status: "unknown", text: `noindex could not be checked (page ${page.ok ? `HTTP ${page.status}` : page.reason})` };
  }
  const doc = parseHtml(page.body);
  const hits: string[] = [];
  // Google: name "robots" (all crawlers) and "googlebot" both apply to Google search.
  for (const name of ["robots", "googlebot"]) {
    for (const m of findAll(doc, "meta")) {
      if ((attr(m, "name") ?? "").toLowerCase() === name && hasNoindex(attr(m, "content") ?? "")) hits.push(`meta ${name}`);
    }
  }
  for (const h of page.xRobotsTag ?? []) {
    // "googlebot: noindex" targets one crawler. Without a prefix the rule is for all. Another
    // crawler's prefix (e.g. "otherbot: noindex") does not affect Google, so it is ignored.
    const m = /^\s*([a-z0-9_-]+)\s*:(.*)$/i.exec(h);
    const applies = !m || m[1].toLowerCase() === "googlebot";
    if (applies && hasNoindex(m ? m[2] : h)) hits.push("X-Robots-Tag header");
  }
  if (hits.length > 0) return { status: "fail", text: `noindex was found (${[...new Set(hits)].join(", ")})` };
  const headerNote = page.xRobotsTag === undefined ? " (the X-Robots-Tag header was not checked)" : "";
  return { status: "pass", text: `no noindex found on the home page${headerNote}` };
}

// sitemapDeclared: true/false = whether robots.txt declared a sitemap URL (the caller knows which
// address it fetched); undefined = not known, a missing sitemap is then reported as before.
export function checkCrawl(input: { page: Fetched; robots: Fetched; sitemap: Fetched; sitemapDeclared?: boolean }): CheckResult {
  const parts = [robotsPart(input.robots), sitemapPart(input.sitemap, input.sitemapDeclared), noindexPart(input.page)];
  const evidence = parts.map((p) => p.text).join("; ") + ".";
  // Any verified problem makes it fail, even if another part is unknown. Otherwise any part we
  // could not read makes it unknown. Only all-verified is a pass.
  const status = parts.some((p) => p.status === "fail") ? "fail" : parts.some((p) => p.status === "unknown") ? "unknown" : "pass";
  const recommendation =
    status === "pass"
      ? "Nothing to fix here."
      : status === "unknown"
        ? "Re-run the audit later, or check robots.txt and the sitemap by hand."
        : "Publish a robots.txt that does not block the site and lists a sitemap, publish an XML sitemap, and remove noindex from pages that should be found.";
  return {
    id: "crawl",
    status,
    evidence: status === "pass" ? evidence : `${evidence} ${JS_CAVEAT}`,
    recommendation,
    service: "SEO",
  };
}
