# Phase 3: Advanced auditing. Requirements

Branch: `feature/phase-3-advanced-auditing`, stacked on `feature/phase-2-client-acquisition`. Scope: brief section 6 plus analytics and the testing items of section 8.

Spec gate: pre-approved by the owner's "do not stop" instruction (see `docs/implementation-progress.md`).

Ground rules from the brief that constrain every requirement here:
- The five existing checks (`meta`, `crawl`, `schema`, `speed`, `contact`), their scoring and tests do not change. New checks are new, isolated modules. Where an existing check already measures something, the new layer reuses its stored result and does not measure it again.
- `src/lib/fetcher` and its tests are protected. Every new request goes through `fetchSafe`. No new outbound path for customer URLs.
- `unknown` is never `pass` or `fail`. Missing JavaScript execution is not proof of absence. A cookie or policy banner is not proof of compliance.
- No vulnerability scanning, port scanning, exploitation or intrusive testing. Only ordinary public retrieval and trusted APIs.

## 0. Starting point (what already satisfies a requirement)

| Existing | Where | Phase 3 use |
|---|---|---|
| Five checks, pure functions of fetched data, with `status`, `evidence`, `recommendation`, `service` | `src/lib/checks/*.ts` | wrapped by an adapter into the richer result shape (R1), never modified |
| Mobile PageSpeed run, `performance` score, LCP, thresholds with cited sources | `src/lib/checks/speed.ts`, `src/lib/psi.ts` | reused for the mobile performance row; new desktop run added beside it (R3) |
| Stored PSI parts (screenshots, node rectangles) | `src/lib/psi.ts` `extractStoredPsi` | reused by reports and comparison |
| `robots.txt` parser and `isAllowed()` | `src/lib/checks/robots.ts` | reused by the crawler (R7) |
| HTML parsing with parse5 | `src/lib/checks/html.ts` | reused by new HTML checks |
| Contact, schema and meta evidence | `contact.ts`, `schema.ts`, `meta.ts` | reused by business and SEO categories (R4, R6) |
| AI crawler permissions | `src/lib/ai-crawlers.ts` | shown as informational in SEO |
| SSRF-safe fetcher with redirect, size, DNS protections | `src/lib/fetcher/*` | the only way to fetch any page |
| Public report, X-ray, journey, fix plan, print styles | `src/app/r/[slug]/**`, `src/components/report/*`, `src/lib/report/*` | kept; new sections added below existing ones (R10) |
| Rate limiter, notifications, activity log, share gate, analytics (phases 1, 2) | earlier phases | reused |
| QA scripts and real-site runs doc | `scripts/*.mjs`, `docs/real-site-runs.md` | extended for regression sites (R14) |

## 1. Requirements

### R1. Check result contract

Story: as the owner, every finding tells me what was measured, how, when and how sure we are.

1. THE SYSTEM SHALL define `RichCheck` in `src/lib/audit-v2/types.ts` with: `id` (stable string, e.g. `seo.title`), `name`, `category` (`seo|performance|accessibility|mobile|configuration|business|technology`), `status` (`pass|fail|warning|unknown|not_applicable`), `severity` (`critical|high|medium|low|info`, required and justified by `severityReason`, only for `fail` and `warning`), `evidence` (app-built text, no raw HTML), `explanation`, `recommendation`, `service` (existing `Service` type), `source` (`html|robots|sitemap|psi-mobile|psi-desktop|crux|tls|http`), `measuredAt` (ISO UTC), `limitations` (string[]), `thresholdSource` (URL, required when a threshold decided the status), `pageUrl` (optional, for multi-page).
2. Old results SHALL stay compatible: audits created before phase 3 keep `checks[]` unchanged. `toRichChecks(audit)` adapts the five legacy checks (`pass`, `fail`, `unknown` map one to one; `service`, `evidence`, `recommendation` carried; `category`, `severity` taken from a fixed table in the adapter; `measuredAt` = audit `createdAt` or `psi.fetchedAt` for speed; `source` fixed per id; `limitations` includes the existing `JS_CAVEAT` where the original check carries it).
3. New checks SHALL be stored in a separate `Audit.extended[]` array (not in `checks[]`), because `checks[].id` is an enum used by leads, the fix plan, journey and public report. The existing code paths never read `extended`.
4. A check that duplicates an existing one SHALL NOT be created. Reuse table (the adapter exposes the existing result instead): title and description length (`meta`), robots and sitemap presence and noindex (`crawl`), structured data presence (`schema`), mobile performance score and LCP (`speed`), contact path and booking link (`contact`).
5. THE SYSTEM SHALL cap `extended` at 80 results per audit and 400 chars per evidence string.
6. Thresholds SHALL cite a source in code comments and in `docs/audit-checks.md`, with a read date.

### R2. Aggregate score (optional, separate, versioned)

1. THE SYSTEM SHALL compute an "Audit Desk coverage score" only as a documented, versioned, weighted summary: `scoreVersion: "1"`, weights per category in `docs/audit-checks.md`, formula: sum of weight x (passes + 0.5 x warnings) over measured checks, divided by sum of weight x measured checks. `unknown` and `not_applicable` are excluded from both sides and shown as "coverage": measured checks / applicable checks.
2. THE SYSTEM SHALL always show coverage next to the score and SHALL show "Score not available" when coverage is below 50%.
3. The score SHALL be labelled "Audit Desk score (not a Lighthouse score)" and never replace or sit next to Lighthouse numbers as if comparable. The Lighthouse performance and accessibility scores are shown separately and unmodified.
4. The score version is stored with the result. Old results are not recomputed silently. Comparison across different score versions is refused.

### R3. Performance (PageSpeed)

1. Mobile run: existing route and check. Desktop run: new `POST /api/audits/[id]/speed-desktop`, same pattern as the existing speed route (rate limited with the same `speed:user:*` bucket, 30 per hour combined), `fetchPsi` with `strategy=desktop` through a new optional `strategy` option that defaults to `mobile` so existing behaviour and tests do not change.
2. Metrics recorded per strategy under `Audit.psiMetrics[strategy]`: performance score, LCP, CLS, FCP, TBT, Speed Index (Lighthouse lab values), each with the unit and `source: "lab"`.
3. Field data: PSI returns `loadingExperience` (CrUX) when the page or origin has enough traffic. THE SYSTEM SHALL record it under `field` with `source: "field"` and the category (FAST/AVERAGE/SLOW) as returned. WHEN absent, the field is `unknown` with the limitation "Not enough real-user data". Lab and field are shown in separate labelled blocks and never substituted for each other.
4. Large images, render-blocking resources and other Lighthouse opportunities are read from the PSI audits already returned (`uses-optimized-images`, `render-blocking-resources` or their current insight equivalents). THE SYSTEM SHALL record only audits present in the response, with Lighthouse's own title and savings, treated as untrusted text and length-limited. Missing audit means `unknown`, not pass.
5. Threshold sources: Lighthouse scoring (https://developer.chrome.com/docs/lighthouse/performance/performance-scoring), web.dev Core Web Vitals (LCP 2.5 s and 4 s, CLS 0.1 and 0.25, INP 200 ms and 500 ms; https://web.dev/articles/vitals). Re-verified when implemented.
6. WHEN PSI is rate limited (429) or has no key, result `unknown` with the reason, never `fail`.
7. Lab values vary between runs. The UI says so wherever a lab value is shown and comparison treats small variance as noise (R8.4).

### R4. SEO, accessibility, mobile, configuration, business, technology checks

Each is one module in `src/lib/audit-v2/checks/<name>.ts`, a pure function of already-fetched data, same philosophy as the existing checks, with fixtures in `tests/audit-v2/`.

SEO (homepage and selected pages):
- Canonical link present and same-site (new). Multiple or missing `h1` (new). Heading order skips (new). Images missing `alt` (count, with decorative `alt=""` treated as valid). Open Graph and Twitter tags present (new). Internal link quality: share of internal links with empty or generic anchor text ("click here", "read more"). Broken internal links: only when explicit link checking is on (R7), HEAD or GET with the secure fetcher, capped.
- Sitemap and robots: reuse `crawl`. Duplicate titles and descriptions across pages: from multi-page results (R7), grouped.
- Title and description length: reuse `meta` (no new check).

Accessibility (what static HTML can reliably show):
- `lang` attribute on `<html>`. Form controls without an associated label (`label for`, wrapping label, `aria-label`, `aria-labelledby`, `title`). Missing alt (shared with SEO result, one check id `a11y.img_alt` referenced from both categories, counted once). Heading structure (shared). Lighthouse accessibility score from PSI (`categories.accessibility`, mobile and desktop) recorded as a lab score.
- Keyboard and contrast: reported only through Lighthouse audits already in the PSI response (`color-contrast`, `tabindex`, `focusable-controls` where present); otherwise `unknown`, never pass. Limitation text: automated tools detect a minority of accessibility issues.

Mobile:
- `meta viewport` present and not `user-scalable=no` or `maximum-scale<2` (WCAG 1.4.4 risk). Tap targets and horizontal overflow only from Lighthouse audits (`tap-targets` or its current equivalent, `viewport`). Responsive images: share of `<img>` with `srcset` or `sizes`, informational (`warning` at most, never `fail`).

Configuration:
- HTTPS: final URL scheme. HTTP to HTTPS redirect: one request to the `http://` form of the host through `fetchSafe` (it already rejects https to http downgrades and follows up to 3 redirects); record the final scheme. Certificate validity over normal TLS: derived from the successful or failed TLS handshake of the existing `fetchSafe` (certificate errors surface as `FetchError`); expiry date reading requires access to the peer certificate, which `fetchSafe` does not expose today. THE SYSTEM SHALL NOT modify the protected fetcher; instead the check reports "valid chain accepted by normal TLS" (pass) or "TLS failed" (fail with the error class) and leaves expiry `unknown` with the limitation. Mixed content: `http://` subresources (`img`, `script`, `link rel=stylesheet`, `iframe`) in an HTTPS page's HTML; JS-injected resources not visible (limitation text).

Business (static HTML evidence, JS caveat on all):
- Contact page link, phone (`tel:` links), email (`mailto:` links), WhatsApp (`wa.me`, `api.whatsapp.com`), forms (`<form>` with at least one input), booking (reuse `contact` result; no new booking check), live chat widget indicators (known script host names from a documented list), AI chatbot indicators (documented list), social profile links (host list), reviews (`aggregateRating` in JSON-LD present, or links to review hosts), business hours (`openingHours` or `openingHoursSpecification` in JSON-LD, or the word "hours" near a day name is NOT used: JSON-LD only), location (`address` in JSON-LD, map embed iframe host list), privacy and terms links (link text or path). Each reports `pass` when seen, `unknown` (not `fail`) when not seen in static HTML, because scripts may add them, except where the check is explicitly about a visible link path on a static page, which may fail with the JS caveat in `limitations`.
- Policy or cookie banner presence is informational only and states "A banner does not prove compliance."

Technology (indicators only, never a claim of absence):
- CMS (WordPress via `wp-content`, `wp-json` link; Shopify via `cdn.shopify.com`; Wix, Squarespace, Webflow generator and host markers). Analytics and pixels (Google Analytics/Tag Manager, Meta pixel, others by script host). Output statuses: `pass` = indicator found, `unknown` = not found, never `fail`. Category `technology` is excluded from the score.

### R5. Service mapping and severity

Each check maps to the existing `Service` union (`SEO`, `Web development`, `AI chatbot or voice agent`). Severity is justified in text from a table in `docs/audit-checks.md`: critical (site unreachable over HTTPS, noindex on the homepage, failed TLS), high (mobile performance poor, missing viewport, no `h1`), medium, low, info. No check may be `critical` on `unknown` evidence.

### R6. Per-check evidence rules

Evidence is built from fixed strings plus counted values and short quoted values taken from the page and limited to 80 chars and escaped when rendered. Evidence from the audited site is untrusted data everywhere, including Gemini prompts (outreach already uses only app-owned labels and recommendations, phase 2 R2).

### R7. Multi-page audits

1. Modes: `homepage` (default, unchanged), `selected` (owner lists up to 10 same-site URLs), `crawl` (discovery from the homepage links and the sitemap).
2. Limits: default 5 pages, maximum 10, depth 2, concurrency 2, total time budget per request 45 s, loop protection (visited set of normalised URLs, per-host cap), no URL with a query string beyond 2 parameters unless chosen manually, same registrable host only (scheme, host and port must match the audited origin after `www` normalisation).
3. Compliance: the crawler SHALL fetch `/robots.txt` first with `fetchSafe`, parse it with the existing `parseRobots`, and apply `isAllowed(robots, "AuditDeskBot", path)`. Disallowed URLs are listed as "Skipped by robots.txt" and not fetched. A `Crawl-delay` is honoured by serialising requests with at least that delay up to 5 s, and above that the page is skipped with a note.
4. SHALL NOT submit forms, log in, follow `logout`, `delete`, `cart`, `checkout`, `wp-admin`, `/admin` or `mailto:`, `tel:`, `javascript:`, `#` links, request non-HTML content, or bypass any access control. Every URL and every redirect target is validated by the fetcher's `validateUrl` before and by `fetchSafe` during the request.
5. State: `AuditRun` document holds the queue, the visited set (capped at 200), per-page status and the cursor. Each `POST /api/audits/[id]/pages/run` processes pages until the time budget (45 s) or the page limit is reached, saves state and returns `{ done, processed, remaining }`. The client keeps calling until `done`; if the browser closes, `GET` shows the saved state and the owner presses Resume. No paid queue, no background worker.
6. Results: per page `AuditPage` with the HTML-derived checks of R4 for that URL (not PSI; PSI stays homepage and selected pages only on explicit request, to protect the free quota), plus a site-level result that groups duplicates (same title, same description, same `h1`) with the list of pages.
7. Progress UI: per page row (queued, fetching, done, skipped with reason, failed with reason).
8. WHEN a page fails (timeout, 4xx, 5xx, non-HTML), THE SYSTEM SHALL record `unknown` for its checks and keep going.

### R8. Re-audit comparison

1. THE SYSTEM SHALL compare two audits of the same `normalizedUrl` (phase 1) or the same `rootAuditId`, chosen by the owner at `/dashboard/audits/[id]/compare?with=<id>`.
2. Output: dates; check-level changes grouped as Resolved (was `fail` or `warning`, now `pass`), New (was `pass` or absent, now `fail` or `warning`), Unchanged, Previously unavailable (was `unknown` or absent, now measured); metric deltas for mobile score, desktop score, accessibility score, LCP, CLS; screenshots side by side (reusing stored PSI screenshots, no new copies); a table; a history chart of scores over all audits in the chain (SVG with a text table).
3. Compatibility: THE SYSTEM SHALL compare only like with like: same strategy, same check id, same score version. Mismatches (different methods, one run without a PSI key, different final URL host, different Lighthouse major version) are flagged in a "Conditions differ" list and excluded from the improvement count.
4. Variance: lab metric changes smaller than a documented noise band (score +/-5 points, LCP +/-10%, CLS +/-0.02) are labelled "Within normal variation" and not counted as improvement or regression. The UI SHALL NOT state business gain, traffic or revenue effects.
5. Before/after report: a public variant with its own controlled link (R10.2).

### R9. Competitors

1. An audit may have up to 3 competitor audits linked as `competitorOf: <auditId>`; each is a normal audit created through the same pipeline and rate limits (the owner supplies the URLs; the app never suggests competitors).
2. Comparison table columns: speed (mobile score, desktop score), accessibility score, SEO checks, contact path, booking, public information (hours, location, reviews), structured data, page quality (viewport, h1, canonical). Each cell shows the status and evidence link, `unknown` clearly marked.
3. "Strengths" and "Opportunities" are generated by rules from the table (for example "Competitor has JSON-LD address, you do not (source: static HTML of both homepages)"), each with its source cells. No claims on revenue, rankings, customers, traffic or market share. Wording template is fixed in code.
4. Print view and a public share variant behind the same share gate as reports.
5. Competitors' sites are fetched with the same bot identity, robots rules and rate limits as any audit. Only the homepage is audited for competitors in phase 3.

### R10. Reports

1. Keep the current public report (identity, journey, X-ray, fix plan, enquiry form). Add, below the existing content and behind the existing share gate: branded cover (agency branding from phase 1), executive summary (counts of verified issues by severity, coverage, date), business info, key findings and prioritised findings (by severity then service), category sections, metrics block (lab and field separated), screenshots (reusing stored ones), page findings (multi-page), before/after (when a comparison link exists), next steps, contacts and call to action from agency settings.
2. Variants: `public` (default, `/r/[slug]`), `internal` (`/dashboard/audits/[id]/report`, includes private notes and internal estimated value, never reachable without a session), `summary` (`?variant=summary`, one printed page), `before-after` (`/r/[slug]/compare/[token]`, own unguessable token stored on a `ComparisonLink`, share gate and expiry like audits).
3. Public variants SHALL NOT include private notes, estimated values, other leads, contact history, competitor data unless a competitor share is enabled, or any internal route.
4. A4 print: `@page { size: A4; margin: 12mm }`, `break-inside: avoid` on findings and screenshots, images capped (`max-height: 90mm`), controls hidden, no blank trailing pages (verified in Playwright with `page.pdf()` and page count assertions).
5. PDF: THE SYSTEM SHALL NOT label the print dialog as a download. Real PDF download is feasible only through a headless browser, which the Vercel Hobby runtime does not provide without extra packages (size and cold start limits). Decision: ship "Print or save as PDF" (browser dialog, honestly labelled) and document why a server PDF is not offered. Revisit only if the owner approves a dependency.
6. Server rendered, no JavaScript required, `noindex,nofollow`, readable from 360px, no new client bundle on the public route.

### R11. Scheduled re-audits

1. Model `ScheduledAudit`: target audit (root), frequency (`weekly|monthly|custom` with `everyDays` 7 to 90), time zone, `nextRunAt`, `lastRunAt`, `lastStatus`, `state` (`active|paused|cancelled`), `retryCount`, `lastError`, history of up to 20 runs.
2. Platform fact (https://vercel.com/docs/cron-jobs/usage-and-pricing, read 2026-12-30): on Hobby a cron job may run once per day at most, and timing is "within the scheduled UTC hour". Hobby default and maximum function duration is 300 s (https://vercel.com/docs/functions/configuring-functions/duration). Cron Jobs are marked legacy and being moved to Schedules, still available on all plans.
3. Design: one `vercel.json` cron entry (`0 6 * * *`, daily) calling `GET /api/cron/scheduled-audits`. The handler requires `Authorization: Bearer ${CRON_SECRET}` (https://vercel.com/docs/cron-jobs/manage-cron-jobs), rejects with 401 otherwise, does bounded work (at most 3 due audits per invocation, within a 240 s budget), and returns a summary. Promised precision: "runs on the day it is due, within the UTC hour of the daily job, possibly a day late if the job fails". No precision beyond that is promised in UI or docs.
4. Idempotency: the run claims a schedule with `findOneAndUpdate({ _id, nextRunAt: { $lte: now }, runningUntil: { $not: { $gt: now } } }, { $set: { runningUntil: now + 5 min } })`; the created audit stores `scheduleId` and `scheduledFor`, and a unique index `{ scheduleId, scheduledFor }` prevents duplicates if the job runs twice. `nextRunAt` advances by the frequency from the scheduled time, not from the run time, and skips missed periods (no catch-up burst).
5. Quota guard: PSI runs are skipped (speed `unknown` with reason "quota guard") when the app-recorded PSI calls in the last 24 h exceed 80% of a configurable `PSI_DAILY_BUDGET` (default 100). Audits themselves (3 fetches) are still run.
6. Retries: at most 2 retries on later daily invocations, then `lastStatus = failed` and a notification `scheduled_audit_failed`.
7. Manual fallback (always present, and the only path if cron is disabled or unavailable): `/dashboard/schedules` shows Due audits (due now or overdue) with a "Run now" button that calls the same service. This is also how the owner runs a schedule without `CRON_SECRET` configured.
8. Controls: create, pause, resume, cancel, edit frequency, view history. All actions logged.
9. WHEN `CRON_SECRET` is not set, the cron route returns 401 always and the UI shows "Automatic runs are not configured; use Run now".

### R12. Analytics

1. `/dashboard/analytics` with a date range (same control as Overview) showing, from real data only: audit volume per week, most common failed checks (ids and counts, `fail` only), industries (Prospect `industry` and Audit `vertical`, "Not set" bucketed), pipeline by status (prospects and leads, counted per phase 2 R6), outreach counts (drafts saved, marked contacted), response rate (prospects or leads with an inbound reply after outbound contact / contacted, with numerator and denominator), conversion rates (prospect to lead, lead to won), won and lost counts, estimated pipeline (sum of `estimatedValue` and open `dealValue`, labelled "Estimate"), closed value (won `dealValue`, labelled "Recorded by you"), average deal value, follow-up completion rate (done / due in range), report engagement (from phase 2 ReportView, labelled approximate), audit improvements (from comparisons: count of resolved checks across chains, labelled "Detected by Audit Desk, not a business result").
2. Money is grouped by currency. No conversion unless a documented source is added. Estimates and revenue are visually and textually separate sections.
3. Every metric has a definition tooltip and a "No data" state, never zero for "not enough data" where the denominator is 0.
4. Charts are server rendered SVG with text alternatives.

### R13. Non-functional

- Security: all private routes authenticated; cron route authenticated by secret; public routes unchanged except variants behind the share gate; no remote HTML rendered; evidence escaped.
- Performance: the public report keeps 98 mobile / 100 desktop performance and 100 accessibility; new report sections are server rendered, images lazy, no new client JS on `/r/[slug]`.
- Free tier: PSI daily budget guard; crawler caps; at most 80 extended results per audit; at most 10 `AuditPage` per audit; Mongo document sizes bounded; no screenshots duplicated (comparison reads stored ones).
- Accessibility: WCAG 2.2 AA, axe clean on new pages.
- Data: additive migration, old audits work without `extended`.

### R14. Regression sites and testing

1. Real-site runs against delandsmiles.com, woodlanddentalcarefl.com and battendental.com after implementation: few requests (one audit each, multi-page limited to 3 pages each, one PSI per strategy), submit nothing, obey robots. Results, failures, false positives, unknowns and limits recorded in `docs/real-site-runs.md` and `docs/known-limitations.md`. WebKit is not Safari and emulation is not a real device; docs say so.
2. Unit tests per check module with HTML fixtures (labelled), including JS-rendered cases that must give `unknown`. Contract test: every check returns all R1 fields, `fail` without severity is rejected. Adapter test: the five legacy checks round-trip. Crawler tests with a fake `fetchFn`: robots disallow, off-site link, loop, depth, concurrency, budget exit and resume, forbidden paths. Comparison tests: resolved/new/unchanged/unavailable, mismatched conditions, noise band. Scheduling tests: duplicate protection, missed periods, quota guard, auth on cron, pause and resume. Analytics tests: definitions, currency grouping, empty denominators. Report tests: variants exclude private data (string assertions on rendered HTML), print stylesheet assertions via Playwright. Existing 388 tests remain unchanged.
3. Playwright (Chromium, Firefox, WebKit): multi-page run with progress and resume, comparison, before/after link, scheduling manual run, new checks displayed, print to PDF page counts, no-JS report. Lighthouse mobile and desktop for the public report. axe for new pages.

## 2. Out of scope

Server-generated PDF, paid queues, paid APIs, Core Web Vitals field data beyond what PSI returns, link checking of external sites, any scanning of ports or vulnerabilities, ranking or traffic estimates.
