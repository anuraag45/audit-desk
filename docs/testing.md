# Testing

## Commands

| Command | What it does |
|---|---|
| `npm run typecheck` | `next typegen && tsc --noEmit` (includes `tests/e2e`). |
| `npm run lint` | ESLint. |
| `npm test` | Vitest, `tests/**/*.test.ts`, with an in-memory MongoDB. Does not run the browser suite. |
| `npm run build` | Production build. Required before the e2e suite. |
| `npm run test:e2e` | Playwright suite in `tests/e2e` on Chromium, Firefox and WebKit. |
| `E2E_BROWSERS=chromium npm run test:e2e` | Limit to some browsers (comma separated). |
| `npm run qa:dashboard` | Dashboard numbers and every page at the 7 widths, Chromium only. |
| `npm run e2e:screenshots` | Refresh `docs/screenshots/phase-1` (FIXTURE data). Review before committing. |
| `npm run qa:report -- URL` | Public report checks. `QA_ENGINES=chromium` limits engines. |
| `npm run qa:lighthouse -- URL` | Lighthouse mobile and desktop on a public report. `CHROME_DEBUG_PORT=9222` attaches to a Chrome you started with `--remote-debugging-port`. |

## How the browser suite is isolated

`playwright.config.ts` starts one `scripts/e2e-server.ts` per browser (ports 3111, 3112, 3113). Each starts its own in-memory MongoDB (`mongodb-memory-server`), seeds labelled **FIXTURE** rows (`scripts/e2e-seed.ts`), then runs `next start` on the production build. The suite never reads `.env.local` secrets: the server gets its own `MONGODB_URI` and `AUTH_SECRET`, and empty PageSpeed and Gemini keys. The seed script refuses to run when `MONGODB_URI` in the environment is not a local address, or when the target is not local (unit-tested in `tests/scripts/e2e-guard.test.ts`). Unset `MONGODB_URI` before running it.

Fixture accounts: `e2e@example.test` (shared sign-in, one login per browser) and `e2e-security@example.test` (password change tests, so the shared session survives). Rate-limit buckets are kept apart with distinct `x-forwarded-for` values.

Specs run in file order with one worker; tests within a file share state and are marked serial.

| File | Covers |
|---|---|
| `10-auth` | no-JavaScript login (wrong then right), credentials never in URLs, safe `next`, 401 without session, foreign `Origin` refused on 20 mutating routes, login axe, logout, session expiry dialog |
| `20-dashboard` | Overview numbers against counts taken directly from the fixture collections, date range, archived switch, leads |
| `30-audits` | search, pagination, reset, filters, menu keyboard and focus, archive, restore, bulk, delete rules, detail, private notes, edit, duplicate dialog, audit anyway (re-run history), re-run, retry speed, 3 widths with axe |
| `40-share` | copy, open, expiry, off and on, regenerate, revoke, expired link blocks report, screenshot and enquiry, public report without JavaScript, noindex, print layout, axe |
| `50-settings` | display name, unsaved-change guard, agency, branding (upload rejections, contrast, preview, public header and footer, no-JS), health, 3 widths with axe |
| `60-notifications` | history, unread count, dedupe, mark one and all, live update, preferences |
| `70-responsive` | 12 private pages plus the public report at 360, 390, 768, 1024, 1280, 1440 and 1920 px: no horizontal overflow, no axe violations. Mobile drawer |
| `80-screenshots` | documentation screenshots, only with `E2E_SCREENSHOTS=1` |
| `90-account-security` | password change without JavaScript, other sessions signed out, restore, log out other sessions |

axe runs with the WCAG 2.0, 2.1 and 2.2 A and AA tags.

## Results, December 30, 2026 (final run of this phase)

Environment: Linux sandbox, Node 24.24.0, Playwright 1.66.1, Chromium 1260 (headless shell).

| Check | Result |
|---|---|
| `npm run typecheck` | clean |
| `npm run lint` | clean |
| `npm test` | 45 files, 584 tests passed (baseline before phase 1: 388) |
| `npm run build` | compiled successfully |
| `npm run test:e2e` on Chromium | 54 tests (including the sign-in setup): **52 passed, 2 skipped** (the documentation screenshot tests, which only run with `E2E_SCREENSHOTS=1`), 0 failed, 1.7 min |
| `npm run test:e2e` on Firefox and WebKit | **not run**. The browsers cannot start in this sandbox (missing system libraries; `npx playwright install-deps` fails because `apt-get` does not exist). They are configured, not verified. |
| `npm run qa:report` | Chromium only: 360 and 1280 px, with and without JavaScript, all "layout OK". Firefox and WebKit not runnable. |
| Lighthouse | see [lighthouse.md](lighthouse.md) |

Failures and fixes during this phase: first runs failed on a wrong manifest query (archived filter), tests that depended on state left by earlier tests (restored in the suite), an axe call on a context made with `browser.newPage`, and `.env.local` leaking empty keys into the app (fixed by treating empty variables as unset in `src/lib/env.ts`).

## Not covered

Firefox and WebKit runs, real devices, screen readers, Safari. Phase 2 and 3 features do not exist yet and have no tests.

## Phase 2 part C results (December 31, 2026, Chromium)

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | clean |
| `npm test` | 64 files, 844 passed, 1 skipped (793 passed before this part; the skip is the live Gemini smoke test, no key). No existing test was edited. |
| `npm run build` | compiled successfully |
| `E2E_BROWSERS=chromium npm run test:e2e` | 101 passed, 2 skipped, 0 failed (93 passed before this part). New spec `99-data`: auth refusal, import wizard (preview, confirm, rejected-rows download, no write before confirm), malformed and non-UTF-8 files, export (BOM, formula neutralised, notes only on request), outreach settings, follow-up draft, report views panel (bot and owner excluded), axe at 360, 768 and 1280 px. |
| Firefox, WebKit | not run (cannot start here) |
| Lighthouse | see [lighthouse.md](lighthouse.md) |

New unit and API tests: `tests/csv.test.ts` (parser, writer, formulas, limits), `tests/report-analytics.test.ts` (bots, daily hash, upsert, no raw IP, page hook, write failure), `tests/api/csv-import-export.test.ts`, `tests/api/outreach-followup.test.ts` (follow-up drafts, Gemini payload, outreach settings), `tests/api/person-data.test.ts`.

Two things the browser tests found that unit tests had not: the wizard's file input handler does not exist until hydration, so tests wait for network idle before choosing a file (a user cannot hit this in practice because the page is interactive by then), and unrecognised column headings (`Firm`, `Mail`) were not guessed. `Mail` is now an alias for email. An unrecognised name column makes the wizard ask you to choose one.

## Phase 2 close (December 30, 2026, Chromium only)

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | clean |
| `npm test` | 66 files, 855 passed, 1 skipped (the live Gemini smoke test, no key). 844 passed before this feature. No existing test was edited. |
| `npm run build` | compiled successfully |
| `E2E_BROWSERS=chromium npm run test:e2e` | 109 passed, 1 failed, 4 skipped. The failure was `70-responsive` at 1280 px: "Execution context was destroyed" while measuring overflow after a late navigation. It passed at the other six widths in the same run. A `networkidle` wait was added before measuring and `70-responsive` was then run twice alone: 9 passed both times. The full suite was not repeated after that one-line change. Skips: the two screenshot specs (`E2E_SCREENSHOTS=1` only). |
| Firefox, WebKit | **not run**: the browsers cannot launch here (missing system libraries, no `apt-get`). The suite is configured for them. The brief's "e2e on 3 browsers" is therefore **not met**. |
| axe at 360, 390, 768, 1024, 1280, 1440, 1920 px | `99z-phase2-pages.spec.ts`: 18 phase 2 pages at each width, no horizontal overflow, no violations (WCAG 2.0 A/AA, 2.1 A/AA, 2.2 AA tags). |
| `npm run qa:report` (Chromium) | all six lines "layout OK" (360 and 1280 px, with and without JavaScript). Firefox and WebKit: `browserType.launch: Host system is missing dependencies`. |
| `npm run qa:lighthouse` | mobile performance 100, accessibility 100; desktop performance 100, accessibility 100 (fixture report, local production build) |

New tests: `tests/overview-phase2-close.test.ts` (site-wide report figures, nav badge count), `tests/suppression-bypass.test.ts` (case, spaces, +tag, subdomain, look-alike domain, erased hash), two backfill cases in `tests/migrate-lead-statuses.test.ts`, e2e "Schedule next" and badge in `97-follow-ups`, `99z-phase2-pages`, `99y-screenshots-phase2` (opt-in).

Gemini in the browser suite: **skipped by design**. The e2e server is a production build, and `GEMINI_BASE_URL_OVERRIDE` is ignored when `NODE_ENV=production`, so no fake Gemini server can be attached, and no key is configured. The e2e outreach flows use template drafts (the no-key path). Gemini request, retry, quota, timeout and bad-JSON handling are covered with a local fake HTTP server in `tests/outreach/gemini-structured.test.ts`. A live Gemini call was never made.

Bugs the phase 2 review found and fixed: Overview "Recent leads" showed an empty link for a manual lead with no contact name (axe `link-name`; now falls back to the business name and links to the lead); a `+tag` address (`dana+x@clinic.test`) was not matched by a listed `dana@clinic.test` (now matched when checking).

## Phase 3 part C results (Chromium)

New automated tests: `tests/api/competitors-race.test.ts` (6 simultaneous adds give exactly 3), `tests/report/view-model.test.ts` and `tests/api/report-variants.test.ts` (variants, sentinel strings never in a public variant), `tests/audit-v2/schedule.test.ts` (slots, month end, DST, missed periods, state machine, retry limit, quota guard, constant-time bearer check), `tests/api/schedules.test.ts` (cron 401 cases, idempotency, overlapping runs, bounded work and time budget, one outage one run, quota guard, retries then one notification, history cap, API auth), `tests/analytics/dashboard.test.ts` (each metric, zero denominators, currencies kept apart, date range).

Browser spec `tests/e2e/99x-phase3c.spec.ts` (Chromium): public report sections without JavaScript, summary variant, **A4 PDFs through Playwright `page.pdf()`** with page counts and a blank page check, print media checks (no overflow, images at most 90 mm, no visible controls), internal report with session, before/after and competitor print view, schedules page with Run now and the daily job called with the right secret, analytics numbers recomputed from the leads API, axe and overflow at 360, 768 and 1280 px.

PDF page counts are read from the PDF's page objects. The blank page check prints each page alone and requires it to be clearly larger than an empty A4 PDF. That finds an empty page, not a page with a stray border.

`npm run report:pdf -- <public report address> [file.pdf]` saves a real A4 PDF locally (`scripts/report-pdf.mjs`). Checked: summary 1 page, full report 7 pages (fixture data).
