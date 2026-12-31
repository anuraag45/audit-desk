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
| `npm run e2e:screenshots` | Refresh `docs/screenshots/phase-1`, `phase-2` and `phase-3` (FIXTURE data). Review before committing. |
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
| `95-prospects` | add, duplicate website, list filters, save from audit, edit, contact, follow-up, convert to lead, archive, restore, delete, do not contact |
| `96-leads` | legacy leads, summary, board move, status change with history, manual lead, merge, archive, restore, delete |
| `97-follow-ups` | views, create with zone, UTC storage, overdue on Overview, snooze, reschedule, complete, cancel, schedule next, badge |
| `98-outreach` | template drafts, entry points, suppression list, opt-out and data deletion, templates |
| `99-data` | CSV import wizard and export, outreach settings, follow-up drafts, report views |
| `99w-phase3b` | comparison, public before and after link, revoke, pages, extended checks, competitors, print view, axe |
| `99x-phase3c` | report variants, A4 PDFs, internal report, schedules and cron, analytics, axe |
| `99y`, `99zz` screenshots | phase 2 and phase 3 documentation screenshots, only with `E2E_SCREENSHOTS=1` |
| `99z-phase2-pages` | 18 phase 2 pages at 7 widths with axe, report view figures on Overview |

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

Firefox and WebKit runs, real devices, screen readers, Safari. (Written at the phase 1 close; phase 2 and 3 tests are listed in the sections below.)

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

## Phase 3 close (December 30, 2026)

Environment: Linux sandbox (Amazon Linux 2023), Node 24.24.0, Playwright 1.66.1, Chromium 1260 headless shell. Build of `feature/phase-3-advanced-auditing` including the final commits.

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | clean |
| `npm test` | 89 files, **1070 passed, 1 skipped** (the live Gemini smoke test, no key). Baseline before phase 1: 388 in 29 files, all still present and passing. |
| `npm run build` | compiled successfully |
| `E2E_BROWSERS=chromium npm run test:e2e` | 138 tests: **132 passed, 6 skipped, 0 failed**, 7.2 min. The skips are the three opt-in documentation screenshot specs (`E2E_SCREENSHOTS=1`). |
| `E2E_SCREENSHOTS=1` phase 3 screenshots | `99zz-screenshots-phase3`: 3 passed, 20 PNGs in `docs/screenshots/phase-3` |
| Firefox and WebKit | **not run, cannot launch here.** See below. |
| `npm run qa:report`, Lighthouse | see [lighthouse.md](lighthouse.md), final phase 3 section |

### Section 8 end to end list, where each item is covered

| Brief item | Spec and test |
|---|---|
| login, logout, expiry | `10-auth`: no-JS and JS login, "logout ends the session", "an expired session shows the sign-in dialog" |
| dashboard numbers | `20-dashboard`: counts checked against the fixture collections, date range, archived switch; `99z` report view figures |
| create, search, edit, re-run, retry audits | `30-audits`: new audit with duplicate dialog and audit anyway, list search and filters, edit, re-run from the row menu, retry speed |
| share, archive and restore | `40-share` (copy, expiry, off and on, regenerate, revoke), `30-audits` (archive, restore, bulk, delete rules) |
| public, revoked and expired reports | `40-share`: public without JS and noindex, revoked and expired block report, screenshot and enquiry; `99w`: revoked before and after link is a 404 |
| outreach draft | `98-outreach`: template draft generate, edit, save, copy, approve, mark contacted |
| prospect to lead | `95-prospects`: "convert to a lead (counted once)" |
| lead status | `96-leads`: board move and detail status change with history |
| follow-up create and complete | `97-follow-ups`: create with zone validation, complete with a log, schedule next |
| CSV export and import | `99-data`: import wizard with preview and confirmation, export with BOM and neutralised formulas |
| branding | `50-settings`: report branding upload checks, contrast, preview, public header and footer, no-JS |
| comparison | `99w`: comparison page, public before and after link |
| new checks | `99w`: extended checks section run and results; pages, competitors |
| print | `40-share` print layout; `99x` A4 PDFs of full, summary, internal, before and after and competitor views |
| scheduling manual run | `99x`: schedules page Run now, cron needs the bearer secret |

No item was missing, so no new functional spec was added in this pass. The new spec is the opt-in screenshot spec.

### Real output, Chromium

<details><summary>Full list reporter output (ANSI colours removed)</summary>

```
> audit-desk@0.1.0 test:e2e
> playwright test -c tests/e2e/playwright.config.ts
Running 138 tests using 1 worker
  ✓    1 [chromium-setup] › tests/e2e/auth.setup.ts:6:1 › sign in once (1.6s)
  ✓    2 [chromium] › tests/e2e/10-auth.spec.ts:21:3 › login without JavaScript › wrong password shows an error and a clean URL, then the right one signs in (1.1s)
  ✓    3 [chromium] › tests/e2e/10-auth.spec.ts:37:1 › login with JavaScript keeps credentials out of every URL and honours a safe next (621ms)
  ✓    4 [chromium] › tests/e2e/10-auth.spec.ts:44:1 › an external next target is ignored (627ms)
  ✓    5 [chromium] › tests/e2e/10-auth.spec.ts:50:1 › private pages and APIs refuse a visitor without a session (206ms)
  ✓    6 [chromium] › tests/e2e/10-auth.spec.ts:58:1 › every state-changing private API refuses another origin (793ms)
  ✓    7 [chromium] › tests/e2e/10-auth.spec.ts:74:1 › login page has no axe violations and no overflow at 360 px (712ms)
  ✓    8 [chromium] › tests/e2e/10-auth.spec.ts:83:1 › logout ends the session (734ms)
  ✓    9 [chromium] › tests/e2e/10-auth.spec.ts:91:1 › an expired session shows the sign-in dialog on the next action (1.5s)
  ✓   10 [chromium] › tests/e2e/20-dashboard.spec.ts:10:1 › overview shows the fixture counts, with leads kept separate from audits (611ms)
  ✓   11 [chromium] › tests/e2e/20-dashboard.spec.ts:28:1 › date range narrows the counts and an empty range says so (396ms)
  ✓   12 [chromium] › tests/e2e/20-dashboard.spec.ts:37:1 › archived audits are excluded by default and included on request (248ms)
  ✓   13 [chromium] › tests/e2e/20-dashboard.spec.ts:43:1 › overview: no overflow and no axe violations at the main widths (2.1s)
  ✓   14 [chromium] › tests/e2e/20-dashboard.spec.ts:53:1 › leads page lists the fixture leads and has no axe violations (712ms)
  ✓   15 [chromium] › tests/e2e/30-audits.spec.ts:10:1 › list: search, pagination keeps filters, reset, status filter, empty state (843ms)
  ✓   16 [chromium] › tests/e2e/30-audits.spec.ts:28:1 › row menu: keyboard open, Escape returns focus, archive dialog traps focus (1.1s)
  ✓   17 [chromium] › tests/e2e/30-audits.spec.ts:49:1 › archive, view archived, restore, bulk archive (1.3s)
  ✓   18 [chromium] › tests/e2e/30-audits.spec.ts:81:1 › delete needs the typed name, and is refused while a lead refers to the audit (1.4s)
  ✓   19 [chromium] › tests/e2e/30-audits.spec.ts:110:1 › detail: history, linked leads, screenshot, private notes stay private, archive with revoke (1.4s)
  ✓   20 [chromium] › tests/e2e/30-audits.spec.ts:147:1 › edit: business name and type change and persist (632ms)
  ✓   21 [chromium] › tests/e2e/30-audits.spec.ts:162:1 › new audit: duplicate dialog, cancel, audit anyway (re-run history), then retry the speed test (1.2s)
  ✓   22 [chromium] › tests/e2e/30-audits.spec.ts:191:1 › re-run from the row menu starts a new audit of the same site (499ms)
  ✓   23 [chromium] › tests/e2e/30-audits.spec.ts:202:1 › retry speed: a failed speed test can be started again from the row menu and ends honestly (368ms)
  ✓   24 [chromium] › tests/e2e/30-audits.spec.ts:215:3 › list, detail and new-audit pages: no overflow and no axe violations at 360px (2.8s)
  ✓   25 [chromium] › tests/e2e/30-audits.spec.ts:215:3 › list, detail and new-audit pages: no overflow and no axe violations at 768px (2.8s)
  ✓   26 [chromium] › tests/e2e/30-audits.spec.ts:215:3 › list, detail and new-audit pages: no overflow and no axe violations at 1280px (2.9s)
  ✓   27 [chromium] › tests/e2e/40-share.spec.ts:6:1 › sharing: copy, open, expiry, turn off and on, regenerate, revoke (1.5s)
  ✓   28 [chromium] › tests/e2e/40-share.spec.ts:71:1 › an expired link blocks the report, screenshot and enquiry endpoints (3.6s)
  ✓   29 [chromium] › tests/e2e/40-share.spec.ts:87:3 › public report › is readable without JavaScript, noindex, without private notes (238ms)
  ✓   30 [chromium] › tests/e2e/40-share.spec.ts:103:3 › public report › an unknown slug is a 404 that leaks nothing (15ms)
  ✓   31 [chromium] › tests/e2e/40-share.spec.ts:108:3 › public report › print layout hides controls, has no overflow and prints dark on white (298ms)
  ✓   32 [chromium] › tests/e2e/40-share.spec.ts:123:3 › public report › axe and no overflow on the public report at every width (2.0s)
  ✓   33 [chromium] › tests/e2e/50-settings.spec.ts:48:3 › settings and notification pages: no overflow, no axe violations at 360px (3.3s)
  ✓   34 [chromium] › tests/e2e/50-settings.spec.ts:48:3 › settings and notification pages: no overflow, no axe violations at 768px (2.9s)
  ✓   35 [chromium] › tests/e2e/50-settings.spec.ts:48:3 › settings and notification pages: no overflow, no axe violations at 1280px (3.4s)
  ✓   36 [chromium] › tests/e2e/50-settings.spec.ts:59:1 › display name persists and shows in the account menu; unsaved changes warn (1.5s)
  ✓   37 [chromium] › tests/e2e/50-settings.spec.ts:87:1 › agency profile: validation, save and persistence (627ms)
  ✓   38 [chromium] › tests/e2e/50-settings.spec.ts:105:1 › report branding: upload checks, colour contrast, live preview, public report and no-JS (2.4s)
  ✓   39 [chromium] › tests/e2e/50-settings.spec.ts:165:1 › API health: live MongoDB status, the quota label, keys never shown (235ms)
  ✓   40 [chromium] › tests/e2e/60-notifications.spec.ts:11:1 › history, unread badge, lazy expiry notice created once, pagination (446ms)
  ✓   41 [chromium] › tests/e2e/60-notifications.spec.ts:24:1 › mark one read lowers the count by one (1.1s)
  ✓   42 [chromium] › tests/e2e/60-notifications.spec.ts:31:1 › a new enquiry reaches the bell without a reload, mark all read clears it (1.2s)
  ✓   43 [chromium] › tests/e2e/60-notifications.spec.ts:44:1 › a disabled notification type creates nothing (1.0s)
  ✓   44 [chromium] › tests/e2e/70-responsive.spec.ts:6:3 › pages fit and pass axe at 360px (12.9s)
  ✓   45 [chromium] › tests/e2e/70-responsive.spec.ts:6:3 › pages fit and pass axe at 390px (13.3s)
  ✓   46 [chromium] › tests/e2e/70-responsive.spec.ts:6:3 › pages fit and pass axe at 768px (13.0s)
  ✓   47 [chromium] › tests/e2e/70-responsive.spec.ts:6:3 › pages fit and pass axe at 1024px (13.9s)
  ✓   48 [chromium] › tests/e2e/70-responsive.spec.ts:6:3 › pages fit and pass axe at 1280px (13.9s)
  ✓   49 [chromium] › tests/e2e/70-responsive.spec.ts:6:3 › pages fit and pass axe at 1440px (13.9s)
  ✓   50 [chromium] › tests/e2e/70-responsive.spec.ts:6:3 › pages fit and pass axe at 1920px (13.9s)
  ✓   51 [chromium] › tests/e2e/70-responsive.spec.ts:24:1 › the mobile drawer opens, traps nothing it should not, and closes with Escape (683ms)
  -   52 [chromium] › tests/e2e/80-screenshots.spec.ts:12:3 › screenshots mobile
  -   53 [chromium] › tests/e2e/80-screenshots.spec.ts:12:3 › screenshots desktop
  ✓   54 [chromium] › tests/e2e/90-account-security.spec.ts:11:1 › password change without JavaScript: clean URL, other sessions signed out, restore (4.4s)
  ✓   55 [chromium] › tests/e2e/95-prospects.spec.ts:11:1 › private prospect pages and APIs refuse a visitor without a session (310ms)
  ✓   56 [chromium] › tests/e2e/95-prospects.spec.ts:29:1 › empty list, then add a prospect by hand (1.9s)
  ✓   57 [chromium] › tests/e2e/95-prospects.spec.ts:47:1 › a duplicate website is flagged with a link to the existing prospect and can be confirmed (610ms)
  ✓   58 [chromium] › tests/e2e/95-prospects.spec.ts:60:1 › list: search, filter, sort, reset and pagination controls (731ms)
  ✓   59 [chromium] › tests/e2e/95-prospects.spec.ts:76:1 › save an audit as a prospect: linked once, reused on the second click (815ms)
  ✓   60 [chromium] › tests/e2e/95-prospects.spec.ts:91:1 › edit, record a contact, schedule a follow-up, convert to a lead (counted once) (1.4s)
  ✓   61 [chromium] › tests/e2e/95-prospects.spec.ts:142:1 › archive, restore and delete need confirmation; delete asks for the name and the history choice (923ms)
  ✓   62 [chromium] › tests/e2e/95-prospects.spec.ts:168:1 › do not contact blocks follow-ups and conversion in the UI (515ms)
  ✓   63 [chromium] › tests/e2e/95-prospects.spec.ts:182:3 › prospects pages: no overflow and no axe violations at 360px (1.5s)
  ✓   64 [chromium] › tests/e2e/95-prospects.spec.ts:182:3 › prospects pages: no overflow and no axe violations at 768px (1.5s)
  ✓   65 [chromium] › tests/e2e/95-prospects.spec.ts:182:3 › prospects pages: no overflow and no axe violations at 1280px (1.6s)
  ✓   66 [chromium] › tests/e2e/96-leads.spec.ts:11:1 › legacy leads render in the list, table and board, and show their old status (408ms)
  ✓   67 [chromium] › tests/e2e/96-leads.spec.ts:26:1 › summary shows counts, per currency values and the conversion rule (210ms)
  ✓   68 [chromium] › tests/e2e/96-leads.spec.ts:34:1 › board: a lead moves with the keyboard-reachable Move to select, and it persists (437ms)
  ✓   69 [chromium] › tests/e2e/96-leads.spec.ts:49:1 › detail: change status with a note, see the history, edit deal value (678ms)
  ✓   70 [chromium] › tests/e2e/96-leads.spec.ts:70:1 › add a manual lead with validation, then merge it into another lead safely (1.2s)
  ✓   71 [chromium] › tests/e2e/96-leads.spec.ts:104:1 › archive, restore and delete a lead with confirmation (833ms)
  ✓   72 [chromium] › tests/e2e/96-leads.spec.ts:122:3 › leads pages: no overflow and no axe violations at 360px (4.4s)
  ✓   73 [chromium] › tests/e2e/96-leads.spec.ts:122:3 › leads pages: no overflow and no axe violations at 768px (4.3s)
  ✓   74 [chromium] › tests/e2e/96-leads.spec.ts:122:3 › leads pages: no overflow and no axe violations at 1280px (4.8s)
  ✓   75 [chromium] › tests/e2e/97-follow-ups.spec.ts:17:1 › empty views say so, and the four views are links (292ms)
  ✓   76 [chromium] › tests/e2e/97-follow-ups.spec.ts:25:1 › create a follow-up: invalid zone is rejected, a valid one is stored with its zone (477ms)
  ✓   77 [chromium] › tests/e2e/97-follow-ups.spec.ts:39:1 › the follow-up is stored in UTC with its zone and listed on a sensible view (280ms)
  ✓   78 [chromium] › tests/e2e/97-follow-ups.spec.ts:50:1 › an overdue follow-up shows on Overview, in the Overdue view and as one notification (555ms)
  ✓   79 [chromium] › tests/e2e/97-follow-ups.spec.ts:66:1 › snooze, reschedule, complete with a log, and cancel (1.6s)
  ✓   80 [chromium] › tests/e2e/97-follow-ups.spec.ts:118:1 › Schedule next after completing creates the next follow-up, and the nav badge counts overdue plus due today (804ms)
  ✓   81 [chromium] › tests/e2e/97-follow-ups.spec.ts:147:3 › follow-ups page: no overflow and no axe violations at 360px (2.6s)
  ✓   82 [chromium] › tests/e2e/97-follow-ups.spec.ts:147:3 › follow-ups page: no overflow and no axe violations at 768px (2.7s)
  ✓   83 [chromium] › tests/e2e/97-follow-ups.spec.ts:147:3 › follow-ups page: no overflow and no axe violations at 1280px (2.8s)
  ✓   84 [chromium] › tests/e2e/98-outreach.spec.ts:18:1 › private outreach pages and APIs refuse a visitor without a session (289ms)
  ✓   85 [chromium] › tests/e2e/98-outreach.spec.ts:34:1 › without a postal address the composer explains what is missing and cannot generate (682ms)
  ✓   86 [chromium] › tests/e2e/98-outreach.spec.ts:43:1 › template draft: generate, edit, save, copy, approve, mark contacted (1.8s)
  ✓   87 [chromium] › tests/e2e/98-outreach.spec.ts:107:1 › outreach is reachable from the audits list, the audit detail, the prospect and the lead (1.3s)
  ✓   88 [chromium] › tests/e2e/98-outreach.spec.ts:128:1 › an audit with no verified issues says so and writes a neutral introduction only on request (393ms)
  ✓   89 [chromium] › tests/e2e/98-outreach.spec.ts:141:1 › do-not-contact list: adding a domain blocks drafting, removing it allows drafting again (1.5s)
  ✓   90 [chromium] › tests/e2e/98-outreach.spec.ts:168:1 › opt-out and delete personal data from a prospect page (873ms)
  ✓   91 [chromium] › tests/e2e/98-outreach.spec.ts:196:1 › templates: starters, edit with live preview, unknown variable blocked, duplicate, default, delete (1.9s)
  ✓   92 [chromium] › tests/e2e/98-outreach.spec.ts:238:1 › a saved template is used by the composer and shows missing values visibly (463ms)
  ✓   93 [chromium] › tests/e2e/98-outreach.spec.ts:259:1 › completion screen links to the composer after a real audit (896ms)
  ✓   94 [chromium] › tests/e2e/98-outreach.spec.ts:275:3 › new pages: no overflow and no axe violations at 360px (2.6s)
  ✓   95 [chromium] › tests/e2e/98-outreach.spec.ts:275:3 › new pages: no overflow and no axe violations at 768px (2.6s)
  ✓   96 [chromium] › tests/e2e/98-outreach.spec.ts:275:3 › new pages: no overflow and no axe violations at 1280px (2.8s)
  ✓   97 [chromium] › tests/e2e/99-data.spec.ts:20:1 › private data routes refuse a visitor without a session (164ms)
  ✓   98 [chromium] › tests/e2e/99-data.spec.ts:33:1 › import wizard: preview first, nothing saved until the confirmation, invalid-row report (1.9s)
  ✓   99 [chromium] › tests/e2e/99-data.spec.ts:80:1 › import wizard refuses a file that is not CSV text and a malformed one with a clear message (1.0s)
  ✓  100 [chromium] › tests/e2e/99-data.spec.ts:92:1 › export: files are CSV with a BOM, formulas neutralised, notes only when asked (62ms)
  ✓  101 [chromium] › tests/e2e/99-data.spec.ts:111:1 › data page has working export links and passes axe at 360, 768 and 1280 (1.4s)
  ✓  102 [chromium] › tests/e2e/99-data.spec.ts:122:1 › outreach settings save the opt-out wording and window, and drafts use them (1.9s)
  ✓  103 [chromium] › tests/e2e/99-data.spec.ts:143:1 › follow-up draft needs a recorded message, then is written only from the record (980ms)
  ✓  104 [chromium] › tests/e2e/99-data.spec.ts:164:1 › report views: a browser visit counts, a bot and the signed-in owner do not, numbers are labelled estimates (2.2s)
  ✓  105 [chromium] › tests/e2e/99w-phase3b.spec.ts:28:1 › audit detail links to compare, pages and competitors (619ms)
  ✓  106 [chromium] › tests/e2e/99w-phase3b.spec.ts:37:1 › comparison page: classes, measurements, conditions, screenshots, history chart and table (369ms)
  ✓  107 [chromium] › tests/e2e/99w-phase3b.spec.ts:57:1 › private routes need a session (comparison, pages, competitors, print) (554ms)
  ✓  108 [chromium] › tests/e2e/99w-phase3b.spec.ts:72:1 › public before and after link: create, no-JS and signed-out view, noindex, revoke gives 404 (4.0s)
  ✓  109 [chromium] › tests/e2e/99w-phase3b.spec.ts:111:1 › revoked before and after link is a 404 for the page and its screenshot, and cannot be re-enabled (406ms)
  ✓  110 [chromium] › tests/e2e/99w-phase3b.spec.ts:127:1 › pages screen: fixture pages, skipped by robots, duplicate groups, start options (344ms)
  ✓  111 [chromium] › tests/e2e/99w-phase3b.spec.ts:143:1 › extended checks section: run, results, score label, axe (473ms)
  ✓  112 [chromium] › tests/e2e/99w-phase3b.spec.ts:155:1 › competitors screen and print view show measured fixture data without business claims (1.1s)
  ✓  113 [chromium] › tests/e2e/99w-phase3b.spec.ts:175:3 › new phase 3 pages fit and pass axe at 360px (5.6s)
  ✓  114 [chromium] › tests/e2e/99w-phase3b.spec.ts:175:3 › new phase 3 pages fit and pass axe at 768px (5.7s)
  ✓  115 [chromium] › tests/e2e/99w-phase3b.spec.ts:175:3 › new phase 3 pages fit and pass axe at 1280px (5.9s)
  ✓  116 [chromium] › tests/e2e/99x-phase3c.spec.ts:85:1 › public report: new sections, server rendered without JavaScript, no private data, noindex (308ms)
  ✓  117 [chromium] › tests/e2e/99x-phase3c.spec.ts:103:1 › summary variant: one page, only summary parts, no controls (1.3s)
  ✓  118 [chromium] › tests/e2e/99x-phase3c.spec.ts:117:1 › full public report prints on A4: cover page, no blank pages, no clipping, no huge images, no controls (7.6s)
  ✓  119 [chromium] › tests/e2e/99x-phase3c.spec.ts:136:1 › internal report: needs a session, shows private notes and labelled estimates, prints on A4 (7.7s)
  ✓  120 [chromium] › tests/e2e/99x-phase3c.spec.ts:164:1 › before/after public page and competitor print view print on A4 (5.8s)
  ✓  121 [chromium] › tests/e2e/99x-phase3c.spec.ts:195:1 › schedules: honest timing text, due view, cron needs the bearer secret, Run now, daily job, pause and resume (857ms)
  ✓  122 [chromium] › tests/e2e/99x-phase3c.spec.ts:238:3 › new phase 3 part C pages fit and pass axe at 360px (6.8s)
  ✓  123 [chromium] › tests/e2e/99x-phase3c.spec.ts:238:3 › new phase 3 part C pages fit and pass axe at 768px (7.1s)
  ✓  124 [chromium] › tests/e2e/99x-phase3c.spec.ts:238:3 › new phase 3 part C pages fit and pass axe at 1280px (7.3s)
  ✓  125 [chromium] › tests/e2e/99x-phase3c.spec.ts:262:1 › analytics: real fixture numbers, currencies never combined, empty state shows No data (835ms)
  ✓  126 [chromium] › tests/e2e/99x-phase3c.spec.ts:298:1 › analytics and schedules need a session (325ms)
  -  127 [chromium] › tests/e2e/99y-screenshots-phase2.spec.ts:30:3 › phase 2 screenshots mobile
  -  128 [chromium] › tests/e2e/99y-screenshots-phase2.spec.ts:30:3 › phase 2 screenshots desktop
  ✓  129 [chromium] › tests/e2e/99z-phase2-pages.spec.ts:25:3 › phase 2 pages fit and pass axe at 360px (18.4s)
  ✓  130 [chromium] › tests/e2e/99z-phase2-pages.spec.ts:25:3 › phase 2 pages fit and pass axe at 390px (18.3s)
  ✓  131 [chromium] › tests/e2e/99z-phase2-pages.spec.ts:25:3 › phase 2 pages fit and pass axe at 768px (18.8s)
  ✓  132 [chromium] › tests/e2e/99z-phase2-pages.spec.ts:25:3 › phase 2 pages fit and pass axe at 1024px (19.5s)
  ✓  133 [chromium] › tests/e2e/99z-phase2-pages.spec.ts:25:3 › phase 2 pages fit and pass axe at 1280px (19.5s)
  ✓  134 [chromium] › tests/e2e/99z-phase2-pages.spec.ts:25:3 › phase 2 pages fit and pass axe at 1440px (19.5s)
  ✓  135 [chromium] › tests/e2e/99z-phase2-pages.spec.ts:25:3 › phase 2 pages fit and pass axe at 1920px (19.4s)
  ✓  136 [chromium] › tests/e2e/99z-phase2-pages.spec.ts:58:1 › Overview shows the site-wide report view figures labelled as estimates (277ms)
  -  137 [chromium] › tests/e2e/99zz-screenshots-phase3.spec.ts:30:3 › phase 3 screenshots mobile
  -  138 [chromium] › tests/e2e/99zz-screenshots-phase3.spec.ts:30:3 › phase 3 screenshots desktop
  6 skipped
  132 passed (7.2m)
```

</details>

Console lines printed by `99x` in the same run:

```
PDF pages (A4, Chromium): summary = 1
PDF pages (A4, Chromium): public full report = 10
PDF pages (A4, Chromium): internal report = 7
PDF pages (A4, Chromium): /r/compare/<link> = 3
PDF pages (A4, Chromium): /print/audits/<link>be/competitors = 2
```

### Firefox and WebKit: last attempt

Both browsers are downloaded (`~/.cache/ms-playwright/firefox-1589`, `webkit-2413`). They do not start:

- `npx playwright install-deps` only supports apt-based systems; this sandbox is Amazon Linux 2023 without `apt-get`.
- `dnf install` fails: `[Errno 30] Read-only file system: '/var/log/dnf.log'`, and `/usr/lib64` is read only, so system packages cannot be added.
- Loading user-space copies of the libraries would not be enough. `ldd` on Firefox's `libxul.so` reports `version NSS_3.126 not found` and `NSS_3.131 not found`; the system has `nss-3.124` and the repository offers nothing newer. WebKit's injected bundles report `GLIBC_ABI_DT_RELR not found`; the system has glibc 2.34, and glibc cannot be replaced per process.

`E2E_BROWSERS=firefox npx playwright test ... 10-auth` gave `1 failed, 8 did not run` with "Host system is missing dependencies to run browsers" (asks for libxcursor1, libgtk-3, libcairo-gobject2, libgdk-pixbuf). `E2E_BROWSERS=webkit` gave the same error, listing libgstreamer-1.0, libgtk-4, libvulkan, libicu 74 and more. Cross-browser runs therefore remain **unverified**. They need a Debian or Ubuntu machine (or the Playwright Docker image) where `npx playwright install --with-deps` works. WebKit is not Safari and emulation is not a real device in any case.

## Release verification at 1cbd87e

Ubuntu 24.04 [release run](https://github.com/anuraag45/audit-desk/actions/runs/52803014230) passed typecheck, lint, npm test and build. The earlier run lacked the ignored public certificate. CI now follows the README extraction step. Windows baseline also hit the npx child-process test and a Gemini 401 before the intended key was loaded. Focused local suites passed 8 deletion, 5 revoke and 15 schedule tests.

Local cron GET handler with the .env.local bearer and isolated empty MongoDB returned HTTP 200 with zero due and processed. Anonymous GET returned HTTP 401. The live Gemini Vitest run passed one test with gemini-3.5-flash-lite. A separate prompt using only Woodland’s verified meta failure passed model-output validation, but the text invented sender experience. Manual review removed it. No message was sent. This tested prompt creation, generation and validation without saving a contact or exercising the agency settings UI.

The DeLand mobile call returned lighthouseResult.categories.performance.score, lighthouseResult.audits and loadingExperience. The app extracted LCP, CLS, FCP, TBT and Speed Index. Field metrics were unavailable. See [Google PSI v5](https://developers.google.com/speed/docs/insights/v5/reference/pagespeedapi/runpagespeed) and the [measured records](real-site-runs.md#keyed-regression-and-manual-verification-lists).

## Ubuntu browser results

On Ubuntu 24.04 and Node 24 the combined [install with dependencies](https://github.com/anuraag45/audit-desk/actions/runs/52803014230) completed. The initial HTTP WebKit login failed. The test server now exposes an HTTPS loopback endpoint for WebKit. All three engines use the existing Secure cookie, isolated MongoDB and production build. The matrix runs npm run test:e2e per engine.

| Full suite | Passed | Skipped | Failed | Duration |
|---|---:|---:|---:|---:|
| [Chromium](https://github.com/anuraag45/audit-desk/actions/runs/52814818231/job/163485425203) | 132 | 6 | 0 | 7.0 min |
| [Firefox](https://github.com/anuraag45/audit-desk/actions/runs/52814818231/job/163485424526) | 132 | 6 | 0 | 11.2 min |
| [WebKit](https://github.com/anuraag45/audit-desk/actions/runs/52816340213/job/163490595514) | 132 | 6 | 0 | 11.4 min |

These runs used the same application and tests. The second run removed the dependency-install timeout. Firefox then exposed a navigation race after scheduling a follow-up (128 passed, one failed). The test now waits for the refresh before navigating. Each engine runs axe and native print CSS assertions. A4 page counts use Chromium across all jobs. The six skips cover opt-in screenshots. Browser outreach uses the template path. The real Gemini request and model validation ran separately. Earlier sandbox restrictions and counts in this file describe historical runs.
