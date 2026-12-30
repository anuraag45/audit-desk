# Phase 3: Advanced auditing. Tasks

Prerequisite: phases 1 and 2 complete. Boxes are ticked only after the task's tests pass and typecheck, lint and the full test run are green. Existing check tests, fetcher tests and the 388 baseline stay unchanged.

- [x] **3.1 Types, adapter, severity, score** (R1, R2, R5). `src/lib/audit-v2/{types,adapter,severity,score}.ts`. Tests: contract (all fields, `fail` needs severity), adapter round trip for the five legacy checks, score formula with unknown excluded, coverage under 50% gives null, version stored.
- [ ] **3.2 Audit model additions and migration script** (R1.3, R13). `extended`, `psiMetrics`, score fields, schedule fields, indexes; `scripts/migrate-phase3.ts` (index creation only; old audits unchanged). Test: legacy audit validates and renders.
- [ ] **3.3 PSI metrics extraction and strategy option** (R3). Partly done in FEAT-010: `psi-metrics.ts`, stored by the speed route, tested; `fetchPsi` `strategy` option still open. `psi-metrics.ts` (lab, field, opportunities), `fetchPsi` optional `strategy`. Tests against the saved PSI fixture `tests/fixtures/woodland-psi-mobile.json` plus labelled desktop and no-field fixtures; existing `psi.test.ts` unchanged.
- [ ] **3.4 Desktop speed route and UI** (R3). Rate limit shared with mobile, ApiEvent recording, lab/field labelled blocks.
- [x] **3.5 SEO checks** (R4). Canonical, h1, heading order, alt, Open Graph, anchor quality. Fixtures include JS-only page giving `unknown`.
- [x] **3.6 Accessibility and mobile checks** (R4). lang, labels, viewport, Lighthouse-derived items, responsive images. Tests.
- [x] **3.7 Configuration checks** (R4). HTTPS, HTTP redirect through `fetchSafe`, TLS result honesty, mixed content. Tests with a fake `fetchFn`; confirm no change under `src/lib/fetcher`.
- [x] **3.8 Business and technology checks** (R4). Indicator lists documented with sources; `unknown` not `fail`; banner note. Tests.
- [x] **3.9 Extended run orchestration and API** (R1, R6). `run.ts`, `POST /api/audits/[id]/extended`, limits (80 results, 400 chars). Tests: fetch failure yields all `unknown`, rate limit, 409 for pending.
- [x] **3.10 Audit detail: extended results UI** (R1, R2, R5). Render tests only; axe and browser checks fall under 3.23. Category groups, severity, evidence, limitations, score with coverage and the "not a Lighthouse score" label.
- [ ] **3.11 Crawler core** (R7). `crawl.ts`, `AuditRun`, `AuditPage`. Tests with fake fetch: robots disallow, crawl-delay, off-site, loop, depth, forbidden paths, budget exit, resume, lock, robots 4xx and 5xx rules.
- [ ] **3.12 Multi-page API and UI** (R7). Modes, manual selection, progress, per page and site results, duplicate groups, resume button.
- [ ] **3.13 Comparison engine** (R8). `compare.ts` pure; tests for the four classes, noise bands, condition mismatches, score version mismatch.
- [ ] **3.14 Comparison UI and history chart** (R8). Table, screenshots from stored PSI, SVG history with text table.
- [ ] **3.15 Competitors** (R9). Model link, creation route (max 3), table builder, rule-based strengths and opportunities with sources, print view. Tests: no unsupported claim strings, unknown shown as unknown.
- [ ] **3.16 Report view models and variants** (R10). `view-model.ts`, new server components, internal and summary variants, sentinel-string privacy tests.
- [ ] **3.17 Before/after public link** (R8.5, R10). `ComparisonLink`, token route, share gate, expiry, revoke. Tests including cross-business token abuse.
- [ ] **3.18 A4 print and no-JS checks** (R10.4-6). Print CSS for new sections, Playwright PDF page count and clipping checks at A4, no-JS render, Lighthouse run.
- [ ] **3.19 Scheduling service** (R11). `schedule.ts`, model, claim, advance, quota guard, retries, notification. Tests: duplicate protection, missed periods, DST, pause and resume, guard.
- [ ] **3.20 Cron route and schedules UI** (R11). `vercel.json`, bearer check with constant-time compare, Due view and Run now, controls and history, "not configured" state. Tests: 401 without or with a wrong secret, bounded work.
- [ ] **3.21 Analytics** (R12). `queries.ts`, page, definitions, currency grouping, empty states. Tests for each metric and denominator zero.
- [ ] **3.22 Real-site regression runs** (R14). delandsmiles.com, woodlanddentalcarefl.com, battendental.com: one audit each, 3-page crawl, mobile and desktop PSI; record raw JSON and write results, false positives, unknowns, limits in `docs/real-site-runs.md` and `docs/known-limitations.md`. Obey robots, submit nothing.
- [ ] **3.23 Playwright, axe, Lighthouse** (R14). Chromium, Firefox, WebKit; mobile and desktop Lighthouse; record in `docs/lighthouse.md` and `docs/testing.md`.
- [ ] **3.24 Docs and phase close** . `docs/{audit-checks,scheduling,api,database,architecture,security,deployment,testing,lighthouse,real-site-runs,known-limitations,free-tier-limits,migration-guide}.md`, README, screenshots with fixture data, phase report.
