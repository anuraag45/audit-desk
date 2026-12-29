// Shared shapes for the five checks. Every check is a PURE function:
// (already-fetched data) -> CheckResult. No network, no clock, no randomness,
// so the same input always gives the same result and tests need no mocks.

export type CheckId = "meta" | "crawl" | "schema" | "speed" | "contact";

// pass    = we verified it is fine.
// fail    = we verified a problem (our crawler read the data and the problem is in it).
// unknown = we could not verify (fetch failed, blocked, PSI unavailable, JS-only page).
// RULE: "unknown" must never be turned into "fail". When in doubt, return unknown.
export type CheckStatus = "pass" | "fail" | "unknown";

// The service we would offer for this area. Used in the report, never a promise of results.
export type Service = "SEO" | "Web development" | "AI chatbot or voice agent";

export type CheckResult = {
  id: CheckId;
  status: CheckStatus;
  evidence: string;
  recommendation: string;
  service: Service;
};

// What the caller got back from fetching one URL. Built from the fetcher's FetchResult
// (src/lib/fetcher) by the orchestrator; kept separate so checks never import the network code.
export type Fetched =
  | {
      ok: true;
      status: number;
      body: string;
      // Raw X-Robots-Tag header values of the response ([] = checked, none sent).
      // audit-runner always provides it (the fetcher exposes it). undefined = "not provided",
      // reported honestly instead of being treated as "no header".
      xRobotsTag?: string[];
    }
  | { ok: false; reason: string };

// PageSpeed Insights v5 response, or the reason we do not have one (429, timeout, no key...).
export type PsiData = { ok: true; json: unknown } | { ok: false; reason: string };

export type AuditInput = {
  page: Fetched;
  robots: Fetched;
  sitemap: Fetched;
  /** Did robots.txt declare a sitemap URL? Only the caller knows which address it fetched. */
  sitemapDeclared?: boolean;
  psi: PsiData;
};

// Shown whenever a result depends on the HTML we read. Our crawler does not run JavaScript.
export const JS_CAVEAT =
  "Our crawler reads the HTML the server sends and does not run JavaScript, so content added by scripts may be missed.";
