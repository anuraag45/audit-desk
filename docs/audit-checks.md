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

- Lighthouse accessibility, contrast and tap-target results stay `unknown` until a PageSpeed run includes those categories. The speed route still requests performance only; the extra run `POST /api/audits/[id]/lighthouse` (button "Run mobile PageSpeed with accessibility") requests performance, accessibility and best-practices, and the next extended run reads them.
- Existing audits have no `psiMetrics`; re-run the speed test to record them.
- Schedules are described in [scheduling.md](scheduling.md); report variants in [user-guide.md](user-guide.md). Desktop PageSpeed, multi-page, comparison and competitors are described below.
- Static HTML only: scripts are not run, so many business and technology indicators can be missed.

## Multi-page audits (crawler)

`src/lib/audit-v2/crawl.ts`. Modes: home page only, selected pages (up to 10 addresses of the same site, the home page is added), limited crawl (default 5 pages, maximum 10, depth 2, concurrency 2, queue 50, visited set 200).

- Every request goes through `fetchSafe` (robots.txt, one sitemap, each page). `validateUrl` runs before each page too. A test replaces `fetchSafe` with a recorder and proves the default path uses it, and another asserts the source has no other way to reach the network.
- robots.txt is read with the existing `parseRobots` and `isAllowed` and the token `AuditDeskBot`. 4xx means no rules (RFC 9309), 5xx or a network failure means only the home page is read and the reason is recorded. `Crawl-delay` is read by a small helper (the parser ignores it): up to 5 s requests run one at a time with that pause, above 5 s every page except the home page is skipped with a note. A redirect target is checked against robots after the fetch, so the redirected content is discarded but the request was made.
- Same site means same scheme and host once a leading `www` is removed. Off-site links are counted, never fetched. A redirect to another site is recorded as skipped and its content is dropped.
- Only `<a href>` is read. Forms are never submitted or followed. Skipped without a request: `mailto:`, `tel:`, `javascript:`, `#`, downloads, files (pdf, images, archives and so on), query strings with more than two parameters, and paths with a segment such as logout, signin, login, register, delete, remove, cart, checkout, wp-admin, admin, my-account, account, order, payment, unsubscribe or add-to-cart, and query keys such as `action`, `delete`, `logout`.
- Per page: the HTML checks for SEO, accessibility (lang, alt, labels), mobile (viewport, responsive images) and mixed content, at most 25 results, stored in `AuditPage`. PageSpeed is never run per crawled page. Site results list checks that fail or warn on at least one page. Duplicate titles, descriptions and first h1 are grouped (two or more pages, case and spacing ignored).
- State is saved to `AuditRun` after every batch. `POST .../pages/run` works for a 35 s budget (one in-flight fetch can add up to 15 s, the route allows 60 s) and answers `{done, processed, remaining}`; the screen keeps calling it and a Continue button resumes after a closed tab. A claimed lock (60 s) stops overlapping requests (409 `locked`); an expired lock is taken over. Starting over replaces the saved page results and needs `reset: true` plus a ticked confirmation.
- The spec asked for a 45 s budget, 35 s is used.

## Comparison of two audits

`src/lib/audit-v2/compare.ts` (pure). Only two different audits of one business (same host with `www` ignored, neither a competitor audit).

- Check classes: resolved (problem then looks fine), new (looks fine then problem), unchanged, previously not measurable (unknown, not run or absent before, measured now), no longer measurable, measured by a different method (different `source`, not compared). Deviation from R8.2: a check that is absent from the earlier audit is "previously not measurable", never "new", because absence only shows that it was not run.
- Metrics: mobile and desktop Lighthouse performance score, Lighthouse accessibility score (mobile run), lab LCP and CLS, field LCP and CLS. Each side must have the value, the same strategy and, for lab, a stored Lighthouse version with the same major number. Field is compared only with field of the same scope (page or site). Lab is never compared with field.
- Normal variation (our choice, not a Lighthouse figure): scores plus or minus 5 points, LCP 10 percent of the earlier value, CLS 0.02. Inside the band the row says "Within normal variation" and is not counted. Lighthouse describes run-to-run variability at https://developer.chrome.com/docs/lighthouse/overview#variability .
- "Conditions differ" lists: final host changed, extended checks run for one audit only, different Audit Desk score versions, a PageSpeed run on one side only, different Lighthouse versions, field data on one side only. If the final host changed no totals are given.
- The wording never mentions traffic, enquiries, rankings or revenue.
- History chart: one point per non-competitor audit of the host (latest 20), SVG plus a table with the same numbers. Gaps are not drawn as zero and no line crosses a gap or a change of score version.

## Public before and after page

`BeforeAfterShare`, page `/r/compare/[slug]`, images `/r/compare/[slug]/screenshot?side=before|after`. Its own slug, on/off, expiry, revoke (cannot be turned back on) and regenerate (old address stops). It does not depend on the audits' own report links in either direction. Every blocked case (unknown, malformed, off, revoked, expired, audits no longer of one business) is the same 404. Server rendered, no client script, `noindex, nofollow`. It shows the business name, dates, check names and statuses, metrics, the two screenshots and a two-point score table. No private notes, ids, audit slugs or check evidence are rendered. Existing screenshot route is reused on the private compare page; the public page needs its own route because the existing one is gated by the audit's report link.

## Competitors

Up to 3 active competitors per audit, typed by the owner (the app never suggests any). A competitor is an ordinary audit made by the same pipeline (`createAuditResponse`, same 20 per hour limit) with `competitorOf` set; its PageSpeed and extended checks are run with the same routes. Removing one archives it. Competitor audits are left out of the audits list, duplicate detection, Overview counts and the audits CSV export. The table covers mobile and desktop speed, accessibility score, SEO checks, contact, booking and enquiry (existing contact check), public information, structured data (existing schema check) and page quality. Strengths and opportunities are fixed sentences about a check that one side passes and the other fails, measured by the same source on both, plus score differences beyond 5 points only when both runs store the same Lighthouse major version. Anything unknown on either side produces no sentence. A race between two simultaneous adds could exceed 3; the owner is the only user.
