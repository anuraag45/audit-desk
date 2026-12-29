// Orchestrates one audit: fetch page, robots.txt and sitemap with the SSRF-safe fetcher,
// then hand the plain data to the pure checks. Speed is NOT run here (see the speed route).
import { fetchSafe, FetchError, type FetchResult } from "@/lib/fetcher";
import { analyseAiCrawlers, parseRobots, type CheckResult, type Fetched } from "@/lib/checks";
import { checkContact } from "@/lib/checks/contact";
import { checkCrawl } from "@/lib/checks/crawl";
import { checkMeta } from "@/lib/checks/meta";
import { checkSchema } from "@/lib/checks/schema";

export type FetchFn = (url: string) => Promise<FetchResult>;

// fetchSafe returns a result for ANY HTTP status; the checks decide what a 404 or 403 means.
// A thrown FetchError (blocked address, timeout, bad content type...) becomes ok:false = "could not fetch".
async function load(fetchFn: FetchFn, url: string): Promise<{ fetched: Fetched; finalUrl?: string }> {
  try {
    const r = await fetchFn(url);
    return { fetched: { ok: true, status: r.status, body: r.body, xRobotsTag: r.xRobotsTag }, finalUrl: r.finalUrl };
  } catch (e) {
    if (e instanceof FetchError) return { fetched: { ok: false, reason: `${e.code}: ${e.message}` } };
    return { fetched: { ok: false, reason: "unexpected error while fetching" } };
  }
}

// Shown for the speed check until the separate speed request has finished.
export const SPEED_PENDING_CHECK: CheckResult = {
  id: "speed",
  status: "unknown",
  evidence: "The speed test has not finished yet.",
  recommendation: "Open this report again in a minute.",
  service: "Web development",
};

// Real events only, emitted at the moment the real thing happens. No timers, no estimates.
export type ScanStep = "page" | "robots" | "sitemap";
export type ScanCheckId = "meta" | "crawl" | "schema" | "contact";
export type AuditEvent =
  | { type: "step"; step: ScanStep; state: "start" }
  | { type: "step"; step: ScanStep; state: "end"; ok: boolean }
  | { type: "check"; id: ScanCheckId; state: "start" }
  | { type: "check"; id: ScanCheckId; state: "end"; status: CheckResult["status"] };

export type Emit = (event: AuditEvent) => void;

// Which fetched inputs each check needs (see the check files):
//   meta, schema, contact: the page only.
//   crawl: page + robots.txt + sitemap (crawl.ts reads the X-Robots-Tag header and meta robots from the page).
// A check "starts" when its first required fetch starts and "ends" when its result is computed.
// The four checks are pure functions, so they end the instant their last input has arrived.
// The waiting in between is the network fetches, not the checks.
export async function runAuditWithEvents(url: string, emit: Emit = () => {}, fetchFn: FetchFn = fetchSafe) {
  const step = async (name: ScanStep, target: string) => {
    emit({ type: "step", step: name, state: "start" });
    const r = await load(fetchFn, target);
    emit({ type: "step", step: name, state: "end", ok: r.fetched.ok });
    return r;
  };
  const end = (c: CheckResult) => {
    emit({ type: "check", id: c.id as ScanCheckId, state: "end", status: c.status });
    return c;
  };

  for (const id of ["meta", "crawl", "schema", "contact"] as const) emit({ type: "check", id, state: "start" });
  const page = await step("page", url);
  const meta = end(checkMeta(page.fetched));
  const schema = end(checkSchema(page.fetched));
  const contact = end(checkContact(page.fetched));

  // robots.txt and sitemap live at the site root of the page we actually reached (after redirects).
  const origin = new URL(page.finalUrl ?? url).origin;
  const robots = await step("robots", `${origin}/robots.txt`);

  // Use a sitemap declared in robots.txt if there is one, otherwise the conventional path.
  // The declared URL is untrusted text, but it goes through the same safe fetcher.
  let sitemapUrl = `${origin}/sitemap.xml`;
  let sitemapDeclared = false;
  if (robots.fetched.ok && robots.fetched.status >= 200 && robots.fetched.status < 300) {
    const declared = parseRobots(robots.fetched.body).sitemaps[0];
    if (declared) {
      sitemapUrl = declared;
      sitemapDeclared = true;
    }
  }
  const sitemap = await step("sitemap", sitemapUrl);
  const crawl = end(checkCrawl({ page: page.fetched, robots: robots.fetched, sitemap: sitemap.fetched, sitemapDeclared }));

  // Same order as runChecks; speed is the pending placeholder until the separate speed request finishes.
  const checks = [meta, crawl, schema, SPEED_PENDING_CHECK, contact];
  return {
    finalUrl: page.finalUrl ?? url,
    checks,
    aiCrawlers: analyseAiCrawlers(robots.fetched),
  };
}

export function runAudit(url: string, fetchFn: FetchFn = fetchSafe) {
  return runAuditWithEvents(url, () => {}, fetchFn);
}
