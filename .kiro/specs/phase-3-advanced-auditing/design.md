# Phase 3: Advanced auditing. Design

Traces to `requirements.md` (R1 to R14). Builds on phases 1 and 2.

## 1. Architecture

```mermaid
flowchart LR
  Owner --> UI[/dashboard: audit detail, pages, compare, competitors, schedules, analytics/]
  UI --> Routes[Route handlers]
  Routes --> Orchestrator[src/lib/audit-v2/run.ts]
  Orchestrator --> Fetcher[fetchSafe, unchanged]
  Orchestrator --> Legacy[src/lib/checks: unchanged, reused results]
  Orchestrator --> New[src/lib/audit-v2/checks/*: pure modules]
  Orchestrator --> PSI[fetchPsi mobile or desktop]
  Orchestrator --> DB[(Audit.extended, AuditPage, AuditRun, ScheduledAudit)]
  Cron[Vercel daily cron + CRON_SECRET] --> CronRoute[/api/cron/scheduled-audits/]
  CronRoute --> Orchestrator
  Public[/r/slug, /r/slug/compare/token/] --> DB
```

Principle: `src/lib/checks/*`, `src/lib/audit-runner.ts` (existing five-check pipeline) and `src/lib/fetcher/*` are not edited. `src/lib/audit-v2/run.ts` composes them: it calls the existing runner path through its exported functions or reads stored results, then runs new modules on the HTML the existing run already fetched. To avoid a second homepage fetch, the homepage HTML is stored compactly: the existing run does not persist HTML (today it is discarded), and the protected pipeline stays as is, so phase 3 fetches the homepage again once through `fetchSafe` only when new HTML checks are requested (a 4th request, documented, on-demand from a "Run extended checks" button and automatically in re-audits created from the UI). The 4th request is counted in the audit rate limit (one unit).

## 2. Files

```
src/lib/audit-v2/types.ts            RichCheck, categories, severity
src/lib/audit-v2/adapter.ts          toRichChecks(legacy audit)
src/lib/audit-v2/score.ts            versioned weighted score + coverage
src/lib/audit-v2/severity.ts         severity table with reasons
src/lib/audit-v2/checks/{seo,accessibility,mobile,configuration,business,technology}.ts
src/lib/audit-v2/html.ts             parse5 helpers (shares src/lib/checks/html.ts exports, no edits there)
src/lib/audit-v2/run.ts              orchestrates extended checks for one page
src/lib/audit-v2/psi-metrics.ts      extracts lab and field metrics and opportunities from a PSI JSON
src/lib/audit-v2/crawl.ts            queue, robots, limits, resume
src/lib/audit-v2/compare.ts          pure comparison of two audits
src/lib/audit-v2/competitors.ts      table and rule-based strengths/opportunities
src/lib/audit-v2/schedule.ts         due selection, claim, advance, quota guard
src/lib/analytics/*                  extended (phase 2 folder)
src/models/{AuditPage,AuditRun,ScheduledAudit,ComparisonLink}.ts
src/models/Audit.ts                  adds extended[], psiMetrics, scoreVersion, scheduleId, scheduledFor, competitorOf
src/lib/psi.ts                       fetchPsi gets optional strategy, default "mobile" (existing tests unchanged)
src/app/api/audits/[id]/{extended,speed-desktop,pages,pages/run,compare,competitors}/route.ts
src/app/api/schedules/**  src/app/api/cron/scheduled-audits/route.ts  src/app/api/comparisons/**
src/app/dashboard/{analytics,schedules}/**  src/app/dashboard/audits/[id]/{pages,compare,competitors,report}/**
src/app/r/[slug]/compare/[token]/page.tsx
src/components/report/{cover,summary,findings,metrics,before-after}.tsx   server components
vercel.json                          one daily cron
scripts/migrate-phase3.ts
```

## 3. Data models and indexes

### RichCheck (embedded in `Audit.extended[]`)
```ts
type RichCheck = {
  id: string; name: string; category: "seo"|"performance"|"accessibility"|"mobile"|"configuration"|"business"|"technology";
  status: "pass"|"fail"|"warning"|"unknown"|"not_applicable";
  severity?: "critical"|"high"|"medium"|"low"|"info"; severityReason?: string;
  evidence: string; explanation: string; recommendation: string; service: Service;
  source: "html"|"robots"|"sitemap"|"psi-mobile"|"psi-desktop"|"crux"|"tls"|"http";
  measuredAt: string; limitations: string[]; thresholdSource?: string; pageUrl?: string;
};
```
Mongoose subdocument with `_id: false`, `evidence` max 400, `limitations` max 5 x 200. Validation rule: `status` in (`fail`,`warning`) requires `severity` and `severityReason`. Array max 80 enforced in the service (Mongoose `validate`).

### Audit additions
`extended[]`, `extendedAt`, `scoreVersion`, `auditScore` (Number or null) and `coverage` (0 to 1), `psiMetrics: { mobile?, desktop? }` where each is `{ fetchedAt, lighthouseVersion, performance, accessibility, bestPractices?, seo?, lab: { lcpMs, cls, fcpMs, tbtMs, speedIndexMs }, field: { present, category, lcpMs?, cls?, inpMs? }, opportunities: [{ id, title, savingsMs?, savingsBytes? }] (max 10) }`, `competitorOf`, `scheduleId`, `scheduledFor`. Indexes: unique partial `{ scheduleId: 1, scheduledFor: 1 }` where both exist; `{ competitorOf: 1 }` sparse.

### AuditPage
`auditId, url, normalizedUrl, state (queued|fetching|done|skipped|failed), reason, httpStatus, depth, title, description, h1Count, checks: RichCheck[] (max 25), fetchedAt`. Indexes: unique `{ auditId: 1, normalizedUrl: 1 }`, `{ auditId: 1, state: 1 }`. At most 10 per audit (service-enforced; there is no TTL because it is client data and follows the audit).

### AuditRun
`auditId (unique), mode, limits{maxPages, maxDepth, concurrency, budgetMs}, queue[] (max 50 urls), visited[] (max 200 normalised urls), robots{fetchedAt, state, crawlDelaySec}, state (idle|running|done|failed), startedAt, updatedAt, lockedUntil`. `lockedUntil` stops two overlapping `run` requests from double processing (claim by `findOneAndUpdate`).

### ScheduledAudit
`auditId (root), frequency, everyDays, timeZone, state, nextRunAt, lastRunAt, lastStatus, retryCount, lastError (redacted), runningUntil, history[{ scheduledFor, auditId, status, at }] (max 20)`. Indexes: `{ state: 1, nextRunAt: 1 }`, `{ auditId: 1 }`.

### ComparisonLink
`token` (16 random bytes base64url, unique), `fromAuditId`, `toAuditId`, `enabled`, `expiresAt`, `revokedAt`, `createdAt`. Index on `token`. Public lookup gate identical to `isPubliclyVisible`; additionally both audits must belong to the same `normalizedUrl`.

## 4. Check modules

Each module exports `runSeoChecks(parsed: ParsedHtml, ctx): RichCheck[]` etc. and takes `{ now: Date }` through ctx so tests are deterministic. They never fetch. `run.ts` produces the parsed HTML once per page (parse5, same library as phase 0) and fans out. Statuses follow the R4 rules: indicator found = `pass`, not found in static HTML = `unknown` unless the rule is explicitly static-verifiable. Evidence strings contain counts and at most 80 chars of quoted page text, stripped of control characters.

Reuse mapping is implemented in `adapter.ts` and asserted in a test: for each of the five legacy ids there is exactly one rich check and no extended module re-implements its logic.

### Score (`score.ts`)
`SCORE_VERSION = "1"`. Weights: configuration 20, seo 20, performance 25, accessibility 15, mobile 10, business 10, technology 0. Only checks with status `pass`, `fail`, `warning` count; `unknown` and `not_applicable` are excluded. `value = Σ w·(pass + 0.5·warning) / Σ w·measured`, scaled to 0 to 100, rounded. `coverage = measured / (measured + unknown)`. Null when coverage < 0.5. The weights and rationale are documented in `docs/audit-checks.md` and are not derived from any ranking claim.

## 5. API contracts

All private routes: `requireSession`, `requireSameOrigin`, Zod.

| Route | Notes |
|---|---|
| `POST /api/audits/[id]/extended` | runs R4 modules on the homepage (one `fetchSafe`), saves `extended`, score, coverage. 409 if the audit is pending. Rate limited with the audit bucket |
| `POST /api/audits/[id]/speed-desktop` | like the mobile route; stores `psiMetrics.desktop`; 409 if done |
| `GET|POST /api/audits/[id]/pages` | GET: pages and run state. POST `{ mode, urls?, maxPages? }`: creates or resets the run (reset only when state is idle or done and the owner confirms) |
| `POST /api/audits/[id]/pages/run` | processes up to the 45 s budget, returns `{ done, processed, remaining, pages }`. Safe to call repeatedly |
| `GET /api/audits/[id]/compare?with=` | returns the comparison JSON; 409 `incompatible` when the normalised URLs differ |
| `POST /api/comparisons` | creates a before/after link; `PATCH /api/comparisons/[id]` enable, expire, revoke |
| `POST /api/audits/[id]/competitors` | `{ url, businessName }` creates a normal audit with `competitorOf`; at most 3, else 409 |
| `GET|POST /api/schedules`, `PATCH|DELETE /api/schedules/[id]`, `POST /api/schedules/[id]/run` | run is the manual path and uses the same service as cron |
| `GET /api/cron/scheduled-audits` | bearer `CRON_SECRET` only, constant-time comparison; no session; max 3 schedules; returns counts, never audit data |
| `GET /api/analytics?from&to` | all analytics metrics |

Errors follow phase 1 shapes.

## 6. Crawler design (`crawl.ts`)

Inputs: root URL, mode, limits. Steps per `run` call:
1. Claim the run (`lockedUntil`).
2. First call: `fetchSafe(origin + "/robots.txt")`; parse with `parseRobots`; state recorded (`ok`, `missing` (4xx: allow all, as the robots standard says), `unreachable` (5xx or network: treat as allow only the root, per Google's rule for 5xx being "assume disallow all"; here the crawler is conservative and crawls nothing beyond the homepage and records why).
3. Seed queue: `homepage` -> root only; `selected` -> owner URLs after validation; `crawl` -> same-site `<a href>` from the root HTML and `<loc>` entries from a sitemap, normalised, deduped, filtered by forbidden path patterns, ordered by depth then discovery.
4. Loop while time remains and pages < max: take up to `concurrency` (2) URLs, check `isAllowed(parsed, "AuditDeskBot", path)`, `validateUrl`, `fetchSafe`, accept only `text/html`, run page checks, `AuditPage` upsert, enqueue discovered links at depth + 1 up to max depth, save run state after every batch.
5. Exit when the queue is empty, the page cap is reached, or time is up (`done: false`).
Crawl-delay: sleep between batches if declared (cap 5 s).
Redirects to another host are recorded as "Skipped: leaves the site". The fetcher still validates every hop.

## 7. Comparison design (`compare.ts`)

Pure function `compare(a, b)`: both inputs are `{ audit, rich checks, psiMetrics }`. Classification per check id present in either: resolved, new, unchanged, previouslyUnavailable (a is `unknown`/absent, b measured), nowUnavailable (the reverse, flagged as a regression of measurement, not of the site). Metric deltas use the noise bands of R8.4. `conditionsDiffer` lists: different final host, different Lighthouse major version, a PSI run present in one only, different score version. `improvedCount` counts only compatible, outside-noise improvements.

## 8. Scheduling design

- `vercel.json`: `{ "crons": [{ "path": "/api/cron/scheduled-audits", "schedule": "0 6 * * *" }] }`. Hobby accepts one daily run, with precision of the scheduled UTC hour, so a schedule due at any time on a day runs in that day's cron invocation (or the next day after a failure).
- Handler pseudo-flow: verify header -> `due = ScheduledAudit.find({ state:"active", nextRunAt <= now }).sort(nextRunAt).limit(3)` -> for each claim atomically -> create the audit through the same service the dashboard uses (3 fetches, optional PSI per quota guard) -> record history, advance `nextRunAt` from `scheduledFor` by frequency, skip missed periods -> on exception increment `retryCount`, set `lastError`, notify after the final retry.
- If a day has more than 3 due schedules the remainder run on the next day or by "Run now". This bound keeps work well under the 300 s Hobby limit (3 x ~45 s worst case with PSI).
- The dashboard's `/dashboard/schedules` "Due" view and Run now are the documented manual alternative.
- Time zone semantics: `nextRunAt` is a UTC instant computed from local calendar rules (weekly = same local weekday and hour 06:00 agency zone, monthly = same local day clamped to month end). Because the daily cron has hour-level imprecision, the UI says "Runs on or after this date".

## 9. Reports

Server components under `src/components/report/` receive a view model produced by `src/lib/report/view-model.ts` (new, pure) that already filtered fields per variant, so a component cannot accidentally render private data: `buildReportModel(audit, variant)` never includes `privateNotes`, `estimatedValue`, prospects or leads; the `internal` variant is only built inside the authenticated route. Tests render each variant to HTML and assert absence of sentinel strings planted in private fields.
Print CSS is added to `globals.css` in a scoped layer for the new sections only; existing print rules are untouched. A4 verified by Playwright `page.pdf({ format: "A4" })` page counts and screenshot checks for clipping at 360px and print.

## 10. Analytics queries

Aggregations run per collection with indexes from earlier phases and `$match` on date range first; results are small arrays. `queries.ts` returns plain objects with explicit numerators and denominators so the UI can show them, and so tests assert definitions. No cross-currency sums.

## 11. Failure handling

| Failure | Behaviour |
|---|---|
| Extended homepage fetch fails | all new checks `unknown` with the fetch reason, run saved so the owner sees why |
| PSI 429/no key | `unknown`, desktop button explains |
| Crawl page fails | page `failed`, checks `unknown`, crawl continues |
| robots.txt unreachable | crawl limited to homepage, recorded |
| Browser closes mid-crawl | state saved after each batch, Resume continues |
| Two overlapping run calls | second gets 409 `locked` |
| Cron invoked twice | unique `{ scheduleId, scheduledFor }` index and claim stop duplicates |
| Cron secret missing | 401, UI shows manual path |
| Comparison of incompatible audits | 409 with reasons |
| Mongo write exceeds limits | `extended` and pages bounded so worst case is under 1 MB per audit besides PSI |

## 12. Testing

As R14. Fixtures labelled and stored in `tests/fixtures/audit-v2/`. Fake `fetchFn` pattern from `audit-runner.test.ts` used for crawler and run. The cron route test calls the handler with and without the bearer header. Real regression runs recorded with raw JSON in `docs/clinic-live/` (existing convention) and summarised in `docs/real-site-runs.md`. Before closing the phase: typecheck, lint, test, build, Playwright on three engines, Lighthouse mobile and desktop on the public report, axe on new pages.

## 13. Sources

- Vercel Cron Jobs usage and pricing, read 2026-12-30: https://vercel.com/docs/cron-jobs/usage-and-pricing
- Vercel cron security and `CRON_SECRET`, read 2026-12-30: https://vercel.com/docs/cron-jobs/manage-cron-jobs
- Vercel function duration limits, read 2026-12-30: https://vercel.com/docs/functions/configuring-functions/duration
- Lighthouse scoring: https://developer.chrome.com/docs/lighthouse/performance/performance-scoring (already cited in `src/lib/checks/speed.ts`)
- Core Web Vitals thresholds: https://web.dev/articles/vitals
- PageSpeed Insights v5 reference: https://developers.google.com/speed/docs/insights/v5/reference/pagespeedapi/runpagespeed (already cited in `src/lib/psi.ts`)
- Robots Exclusion Protocol, RFC 9309: https://www.rfc-editor.org/rfc/rfc9309 (4xx means no rules, 5xx means assume disallow)
- Thresholds for each new check are cited in the module header and in `docs/audit-checks.md` when implemented.
