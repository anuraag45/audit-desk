# Audit checks

Phase 3 part A. Branch `feature/phase-3-advanced-auditing`. Thresholds and indicator lists were read on 2026-12-30. Where a check uses an external standard, its URL is in the code comment of the module and in the result's `thresholdSource`.

## Where results live

| What | Stored in | Notes |
|---|---|---|
| The five original checks `meta`, `crawl`, `schema`, `speed`, `contact` | `Audit.checks[]` | Unchanged. Their modules, scoring and tests are untouched. `checks[].id` is an enum used by leads, fix plan, journey and public report. |
| New checks | `Audit.extended[]` (max 80) | Decision 2026-12-30. Existing code never reads it. |
| Rich view of the original five | computed on read by `toRichChecks()` in `src/lib/audit-v2/adapter.ts` | Nothing is rewritten in the database. |
| Numbers from PageSpeed | `Audit.psiMetrics` (set by the speed route) | Lab and field kept apart. Audits without it stay valid and show performance results as `unknown`. |
| Audit Desk score | `Audit.auditScore`, `coverage`, `scoreVersion` | Separate from Lighthouse. |

Audits saved before phase 3 have none of these fields, validate unchanged, and read as "no extended results".

## Result contract (`src/lib/audit-v2/types.ts`)

`id`, `name`, `category` (seo, performance, accessibility, mobile, configuration, business, technology), `status` (`pass`, `fail`, `warning`, `unknown`, `not_applicable`), `severity` and `severityReason` (only for `fail` and `warning`, validated by Zod), `evidence`, `explanation`, `recommendation`, `service`, `source` (html, robots, sitemap, psi-mobile, psi-desktop, crux, tls, http), `measuredAt`, `limitations[]`, optional `thresholdSource` and `pageUrl`.

Limits applied before every write: 80 results, evidence 400 characters, explanation and recommendation 600, 5 limitations of 200 characters, control characters removed. Evidence is built by the app from counts and short quoted values (80 characters), never raw HTML.

Rules that hold for every check:

- `unknown` is never `pass` or `fail`, and has no severity. Nothing is `critical` unless it is the TLS handshake failing.
- Content missing from the HTML of a page that looks like a script-built shell (under 200 visible characters and scripts present) gives `unknown`, never `fail`. Business and technology indicators not found are `unknown` even on a normal page.
- A cookie or consent banner indicator is informational and never evidence of compliance.
- Lab and field values are separate checks with separate wording. A missing field block is `unknown` ("Not enough real-user data") and is never replaced by lab numbers.

## Severity table

Severity is our judgement of customer impact, with the reason stored on the result (`src/lib/audit-v2/severity.ts`).

| Check id | fail | warning |
|---|---|---|
| `config.tls` | critical: TLS handshake failed | none |
| `seo.h1` | high: no main heading | low: more than one h1 |
| `mobile.viewport` | high: no viewport tag | medium: zoom blocked or no width |
| `config.https` | high: plain HTTP | none |
| `perf.field` | high: a Core Web Vital in the poor band for real users | medium: needs-improvement band |
| `seo.canonical` | medium: conflicting canonicals | low: missing, or medium when pointing to another host |
| `a11y.lang`, `a11y.img_alt`, `a11y.form_labels`, `a11y.contrast`, `a11y.lighthouse` | medium | low |
| `config.http_redirect` | medium | none |
| `config.mixed_content` | medium: http script, style or frame | low: http image only |
| `perf.cls`, `perf.fcp`, `perf.tbt`, `perf.speed_index` (lab) | medium: poor band | low: above good |
| `seo.heading_order`, `seo.social_tags`, `seo.internal_links`, `mobile.responsive_images` | none | low |
| Legacy `meta`, `contact`, `schema` | medium | none |
| Legacy `crawl`, `speed` | high | none |

## New checks

| Id | What it reads | pass | fail or warning | unknown | Source |
|---|---|---|---|---|---|
| `seo.canonical` | `link rel=canonical` | one, same site | none: warning (optional per Google). Two different: fail. Other host: warning | script shell | [Google canonical](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls) |
| `seo.h1` | h1 with text | exactly one | none: fail. More than one: warning | script shell | HTML outline, our rule |
| `seo.heading_order` | h1 to h6 | no level skipped | any skip: warning | script shell | [axe heading-order](https://dequeuniversity.com/rules/axe/4.11/heading-order) |
| `seo.social_tags` | og:title, og:type, og:image, og:url | all four | any missing: warning | script shell | [ogp.me](https://ogp.me/) |
| `seo.internal_links` | same-host links | no empty or generic text ("click here", "read more", ...) | any: warning | script shell | [Google links](https://developers.google.com/search/docs/crawling-indexing/links-crawlable) |
| `a11y.lang` | `html lang` | valid tag | missing: fail | script shell | [WCAG 3.1.1](https://www.w3.org/WAI/WCAG22/Understanding/language-of-page.html) |
| `a11y.img_alt` | `img alt` (empty alt is valid decoration) | all have alt | any without: fail | script shell | [WCAG 1.1.1](https://www.w3.org/WAI/WCAG22/Understanding/non-text-content.html) |
| `a11y.form_labels` | label for, wrapping label, aria-label, aria-labelledby, title | all labelled | any not: fail | script shell | [WCAG 3.3.2](https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html) |
| `a11y.lighthouse` | stored Lighthouse accessibility score | 90 or more | 50 to 89 warning, below 50 fail | not stored (the speed test requests performance only) | [Lighthouse scoring](https://developer.chrome.com/docs/lighthouse/accessibility/scoring) |
| `a11y.contrast` | stored Lighthouse `color-contrast` audit | audit passed | audit failed | not stored | same, plus [WCAG 1.4.3](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) |
| `mobile.viewport` | meta viewport | has width, zoom allowed | none: fail. `user-scalable=no` or `maximum-scale` below 2: warning | script shell | [Lighthouse viewport](https://developer.chrome.com/docs/lighthouse/pwa/viewport), [WCAG 1.4.4](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html) |
| `mobile.tap_targets` | stored Lighthouse `target-size` or `tap-targets` | passed | failed: warning | not stored | Lighthouse |
| `mobile.responsive_images` | `srcset` or `picture` on bitmap images | half or more | fewer than half: warning (never fail) | script shell | [MDN](https://developer.mozilla.org/en-US/docs/Web/HTML/Guides/Responsive_images). The one-half cut-off is our own, informational |
| `config.https` | final URL scheme | https | http: fail | fetch failed | [web.dev](https://web.dev/articles/why-https-matters) |
| `config.http_redirect` | one request to `http://host/` | ends on https | ends on http: fail | request failed | same |
| `config.tls` | success or failure of the TLS handshake in `fetchSafe` | chain accepted by normal TLS | handshake error naming a certificate or TLS problem: fail | any other failure | same |
| `config.tls_expiry` | nothing | | | always unknown: `fetchSafe` does not expose the certificate and was not modified | |
| `config.mixed_content` | `http://` in img, script, iframe, stylesheet | none | script, frame or style: fail. Image only: warning | | [MDN](https://developer.mozilla.org/en-US/docs/Web/Security/Mixed_content) |
| `perf.cls` | stored lab CLS | at most 0.1 | above 0.1 warning, above 0.25 fail | not stored | [web.dev](https://web.dev/articles/defining-core-web-vitals-thresholds) |
| `perf.fcp` | stored lab FCP | at most 1.8 s | above 1.8 s warning, above 3.0 s fail | not stored | [web.dev FCP](https://web.dev/articles/fcp) |
| `perf.tbt` | stored lab TBT | at most 200 ms | above warning, above 600 ms fail | not stored | [web.dev TBT](https://web.dev/articles/tbt), [Lighthouse](https://developer.chrome.com/docs/lighthouse/performance/lighthouse-total-blocking-time) |
| `perf.speed_index` | stored lab Speed Index (mobile) | at most 3.4 s | above warning, above 5.8 s fail | not stored | [Lighthouse](https://developer.chrome.com/docs/lighthouse/performance/speed-index) |
| `perf.field` | PSI `loadingExperience`: LCP, CLS, INP categories | all three FAST | any AVERAGE: warning. Any SLOW: fail | no real-user data, or fewer than three metrics and none SLOW | [web.dev vitals](https://web.dev/articles/vitals) (LCP 2.5 s, INP 200 ms, CLS 0.1 at the 75th percentile), [PSI reference](https://developers.google.com/speed/docs/insights/v5/reference/pagespeedapi/runpagespeed) |
| `business.*` | see below | indicator found | never | not found | indicator lists in `checks/business.ts` |
| `tech.*` | see below | indicator found | never | not found | indicator lists in `checks/technology.ts` |

Lab means one simulated Lighthouse run on emulated mobile hardware. It varies between runs. The performance score and LCP are NOT repeated: the legacy `speed` check already reports them. Only the mobile run is stored today, so every lab threshold above is the mobile one. A desktop run is not implemented in this feature.

### Business indicators (found = pass, not found = unknown, never fail)

`business.contact_page` (link path or text), `phone` (`tel:`), `email` (`mailto:`), `whatsapp` (wa.me, api.whatsapp.com), `social` (facebook, instagram, x, twitter, linkedin, youtube, tiktok, pinterest; share links excluded), `reviews` (JSON-LD `aggregateRating` or `review`, or links to Google reviews, Yelp, Healthgrades, RateMDs, Birdeye, Trustpilot, Zocdoc), `hours` (JSON-LD `openingHours` or `openingHoursSpecification` only), `location` (JSON-LD `address` or a map iframe), `policy_links` (privacy and terms links, content not read), `live_chat` and `ai_chatbot` (script hosts, lists in the code), `consent_banner` (consent tool script hosts, informational: a banner does not prove compliance). Contact forms and booking links are not repeated: the legacy `contact` check reports them. `live_chat` and `ai_chatbot` only name the vendor type.

### Technology indicators (never fail, excluded from the score)

`tech.cms` (WordPress, Shopify, Wix, Squarespace, Webflow, Duda), `tech.analytics` (Google tag, Tag Manager, Plausible, Matomo, Hotjar, Clarity), `tech.pixels` (Meta, LinkedIn, TikTok, Google Ads, Microsoft Ads, X). Not found is `unknown`: the tool may be loaded by a script we do not run.

## Audit Desk score

Version `1` (`SCORE_VERSION` in `src/lib/audit-v2/score.ts`). It summarises our own checks and is **not a Lighthouse score**. It is shown as "Audit Desk score (not a Lighthouse score)" with its coverage, and the Lighthouse numbers are shown separately and unchanged.

```
value    = round(100 x sum(w x (pass + 0.5 x warning)) / sum(w x measured))   over measured checks
measured = status pass, fail or warning
coverage = measured / (measured + unknown)          not_applicable counts on neither side
```

`w` is the weight of the check's category, applied to the legacy five (through the adapter) and the new checks together:

| Category | Weight |
|---|---|
| performance | 25 |
| configuration | 20 |
| seo | 20 |
| accessibility | 15 |
| mobile | 10 |
| business | 10 |
| technology | 0 (left out entirely) |

The weights are our own judgement of what matters to a local practice website. They are not derived from any search engine ranking claim and are written here so they can be argued with. Because the weight applies per check, a category with more checks counts for more of the total. The score is `null` ("Score not available") when coverage is below 50 percent or nothing was measured. Changing a weight or the formula requires a new `SCORE_VERSION`. The version is stored with each result, old results are never recomputed, and `scoresComparable()` refuses to compare different versions.

## TLS and what we do not do

`fetchSafe` verifies the certificate chain with Node's normal TLS and never disables it. A successful https response is therefore reported as "chain accepted by normal TLS" and nothing more. The expiry date and issuer are `unknown` because the protected fetcher does not expose the peer certificate, and it was not modified. There is no port scan, no vulnerability probing and no extra socket. All requests go through `fetchSafe`.

## Requests and limits

An extended run makes at most two requests: the home page and the `http://` form of its host (only when the page is https). It is rate limited at 30 runs per hour per user (`extended:user:<id>`). The page is fetched again because the original run does not keep HTML. If the fetch fails, every HTML check is saved as `unknown` with the reason.

## Known gaps (this feature)

- Lighthouse accessibility, contrast and tap-target results stay `unknown` until a PageSpeed run includes those categories. The speed route requests the performance category only and `fetchPsi` was not changed.
- Existing audits have no `psiMetrics`; re-run the speed test to record them.
- No desktop PageSpeed run, multi-page crawl, comparison, schedules or report variants (later phase 3 tasks).
- Static HTML only: scripts are not run, so many business and technology indicators can be missed.
