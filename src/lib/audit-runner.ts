// Orchestrates one audit: fetch page, robots.txt and sitemap with the SSRF-safe fetcher,
// then hand the plain data to the pure checks. Speed is NOT run here (see the speed route).
import { fetchSafe, FetchError, type FetchResult } from "@/lib/fetcher";
import { analyseAiCrawlers, parseRobots, runChecks, type CheckResult, type Fetched } from "@/lib/checks";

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

export async function runAudit(url: string, fetchFn: FetchFn = fetchSafe) {
  const page = await load(fetchFn, url);
  // robots.txt and sitemap live at the site root of the page we actually reached (after redirects).
  const origin = new URL(page.finalUrl ?? url).origin;
  const robots = await load(fetchFn, `${origin}/robots.txt`);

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
  const sitemap = await load(fetchFn, sitemapUrl);

  // psi is "not run yet"; runChecks' speed result is replaced by the pending one below.
  const all = runChecks({
    page: page.fetched,
    robots: robots.fetched,
    sitemap: sitemap.fetched,
    sitemapDeclared,
    psi: { ok: false, reason: "not run yet" },
  });
  const checks = all.map((c) => (c.id === "speed" ? SPEED_PENDING_CHECK : c));
  return {
    finalUrl: page.finalUrl ?? url,
    checks,
    aiCrawlers: analyseAiCrawlers(robots.fetched),
  };
}
