// Orchestrates the extended checks for one audit. Additive: it never touches the legacy pipeline.
// Network: one homepage request, plus one request to the http:// form of the host when the page is
// https. Both go through fetchSafe (or the injected fetchFn in tests). No other outbound path.
// Failure rule: when the homepage cannot be fetched every HTML check is "unknown" with the reason.
import { FetchError, fetchSafe, type FetchResult } from "@/lib/fetcher";
import { pageProblem, parseHtml } from "@/lib/checks/html";
import { build, runHtmlChecks, toHtmlPage, type Ctx, type PageResult, type Def, type Outcome } from "./define";
import { accessibilityHtmlChecks, contrastOutcome, lighthouseA11yOutcome } from "./checks/accessibility";
import { businessChecks } from "./checks/business";
import { certificateExpiryOutcome, httpsOutcome, mixedContentCheck, redirectOutcome, tlsOutcome, type ConfigInput, type FetchProbe } from "./checks/configuration";
import { mobileHtmlChecks, tapTargetsOutcome } from "./checks/mobile";
import { fieldOutcome, labOutcomes } from "./checks/performance";
import { seoChecks } from "./checks/seo";
import { technologyChecks } from "./checks/technology";
import { withPsiDefaults, type PsiMetrics } from "./psi-metrics";
import { computeScore, type ScoreResult } from "./score";
import { sanitizeRichChecks, type RichCheck } from "./types";
import { toRichChecks, type LegacyAudit } from "./adapter";

export type FetchFn = (url: string) => Promise<FetchResult>;

async function probe(fetchFn: FetchFn, url: string): Promise<{ probe: FetchProbe; result?: FetchResult }> {
  try {
    const r = await fetchFn(url);
    return { probe: { ok: true, status: r.status, finalUrl: r.finalUrl }, result: r };
  } catch (e) {
    if (e instanceof FetchError) return { probe: { ok: false, code: e.code, reason: `${e.code}: ${e.message}` } };
    return { probe: { ok: false, code: "unexpected", reason: "unexpected error while fetching" } };
  }
}

export type ExtendedInput = {
  /** Address to audit: audit.finalUrl or audit.url. */
  url: string;
  psiMetrics?: PsiMetrics | null;
  fetchFn?: FetchFn;
  now?: Date;
};

export type ExtendedRun = { checks: RichCheck[]; fetchedOk: boolean; requests: number };

export async function runExtendedChecks(input: ExtendedInput): Promise<ExtendedRun> {
  const fetchFn = input.fetchFn ?? fetchSafe;
  const ctx: Ctx = { now: input.now ?? new Date() };
  const m = withPsiDefaults(input.psiMetrics) ?? undefined;

  const main = await probe(fetchFn, input.url);
  let requests = 1;
  let page: PageResult;
  if (main.result) {
    const problem = pageProblem({ ok: true, status: main.result.status, body: main.result.body });
    page = problem ? { ok: false, reason: problem } : { ok: true, ...toHtmlPage(parseHtml(main.result.body), main.result.finalUrl) };
  } else page = { ok: false, reason: main.probe.ok ? "the page could not be read" : `the page could not be fetched (${main.probe.reason})` };

  const pageUrl = main.probe.ok ? main.probe.finalUrl : input.url;
  let httpProbe: FetchProbe | undefined;
  try {
    const u = new URL(pageUrl);
    if (u.protocol === "https:") {
      requests++;
      httpProbe = (await probe(fetchFn, `http://${u.host}/`)).probe;
    }
  } catch {
    /* unparseable URL: the page fetch would already have failed */
  }
  const cfg: ConfigInput = { pageUrl, page: main.probe, httpProbe };

  const wrap = (x: { def: Def; outcome: Outcome }) => build(x.def, x.outcome, ctx);
  const checks: RichCheck[] = [
    ...runHtmlChecks(seoChecks, page, ctx),
    ...runHtmlChecks(accessibilityHtmlChecks, page, ctx),
    wrap(lighthouseA11yOutcome(m)),
    wrap(contrastOutcome(m)),
    ...runHtmlChecks(mobileHtmlChecks, page, ctx),
    wrap(tapTargetsOutcome(m)),
    wrap(httpsOutcome(cfg)),
    wrap(redirectOutcome(cfg)),
    wrap(tlsOutcome(cfg)),
    wrap(certificateExpiryOutcome()),
    ...runHtmlChecks([mixedContentCheck], page, ctx),
    ...labOutcomes(m).map(wrap),
    wrap(fieldOutcome(m)),
    ...runHtmlChecks(businessChecks, page, ctx),
    ...runHtmlChecks(technologyChecks, page, ctx),
  ];
  return { checks: sanitizeRichChecks(checks), fetchedOk: page.ok, requests };
}

/** Score over the wrapped legacy checks plus the extended ones. Shown separately from Lighthouse. */
export function scoreAudit(legacy: LegacyAudit, extended: RichCheck[]): ScoreResult {
  return computeScore([...toRichChecks(legacy), ...extended]);
}
