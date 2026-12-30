# Known limitations

Sections were added per phase; later sections extend or replace earlier ones where they say so.

## Testing
- **Firefox and WebKit were not run.** The suite is configured for Chromium, Firefox and WebKit (`tests/e2e/playwright.config.ts`), but both browsers fail to launch in the development sandbox (missing system libraries, and `npx playwright install-deps` needs `apt-get`, which does not exist there). Only Chromium results are recorded. Run `npm run test:e2e` on a machine where all three start.
- The e2e test "new audit" and "re-run" fetch `example.com` for real. They skip with a stated reason when it is not reachable.
- Lighthouse numbers are local, single runs of fixture reports, not Vercel production.
- Screen reader and real phone testing were not done.
- `npm run qa:report` was run for Chromium only (`QA_ENGINES=chromium`).

## Product
- (Phase 1 note, now superseded: navigation then showed Overview, Audits, Leads and Settings. Phases 2 and 3 added the other pages.)
- The audit URL cannot be edited, only name and type, so history links stay valid.
- Without JavaScript the dashboard works but its layout is rough (content appears below the shell). Login, password change and the public report work without JavaScript.
- Rows saved before `migrate-phase1` sort last when sorting by failed checks.
- Reduced-motion is honoured by the X-ray viewer only. Other animation is minimal.
- A shared table component was not built. Only the audits list is tabular.
- Revoked links are enforced by the new code only (see deployment rollback note).
- Logout has no origin check; there is no CSRF token beyond Origin and Fetch Metadata.
- Notification polling is once a minute, not real time.
- The speed score and PageSpeed data depend on a Google key; without one speed shows "Could not verify".
- Carried over from before phase 1: the crawler reads server HTML only, TLS expiry is `unknown`, and two booking-link false positives are documented in the README.

## Phase 2 part C
- Report views are estimates: a bot list cannot be complete, a shared address and browser counts once, a person on two days counts twice, and privacy tools can hide or change what is counted. Views before this release are not counted. The Overview page shows a site-wide estimate (added at phase 2 close) next to the per-audit panel.
- Lighthouse cannot measure the database write itself, because its user agent is on the bot list and the write is skipped. The write runs after the response, so it cannot change what Lighthouse measures. Timing with an ordinary browser agent and with a bot agent was the same within noise (see [lighthouse.md](lighthouse.md)).
- CSV: the file travels as JSON text, there is no multipart upload. Excel in some locales writes `;` as the separator, which this importer does not detect (it would show one column). Save as "CSV UTF-8 (comma delimited)". Imported leads cannot be tied to an audit. Duplicate detection reads up to 50,000 existing records.
- Import duplicate rule for leads compares email and phone only. A lead with neither is never a duplicate.
- Follow-up drafts need a completed audit linked to the record.
- Firefox and WebKit were not run (they cannot start in the development sandbox).

## Phase 2 close

- **Firefox and WebKit were not run** for any phase 2 flow, so "e2e on three browsers" is not met. Chromium only.
- **Gemini was never called live** (no key in this environment) and is skipped in the browser suite; it is tested against a local fake server.
- The sidebar follow-up badge updates when the layout re-renders (navigation that reloads the layout, `router.refresh()`), not on a timer.
- "Schedule next" is offered on the Follow-ups page, prospect pages and lead pages; a follow-up linked only to an audit has no such step.
- The suppression list matches the exact address (plus its plain form without a `+tag`) and the domain and its parent domains. It cannot know that two different addresses belong to one person.
- Saved outreach drafts and communications have no automatic expiry.
- Fonts now use `display: "optional"`: on a slow first load a page can stay in the fallback font for that view (see [lighthouse.md](lighthouse.md)).
- Bulk lead routes and an import override for suppressed rows were not built.
- (Phase 2 note, superseded: phase 3 is now built on its own branch.)
- Compliance: see the question list in [outreach.md](outreach.md). Nothing here is legal advice.

## Phase 3 part C

- **PDF:** no server-generated PDF. A headless Chromium (for example `@sparticuz/chromium`, tens of megabytes unpacked) inside a Hobby function would add a dependency, slow cold starts and risk the memory and size limits, and a PDF library would produce a different layout from the report. The report offers "Print or save as PDF" (the browser dialog, never labelled as a download) with A4 print CSS checked by real PDF page counts, and `npm run report:pdf -- <public report address> [file]` saves a real A4 PDF on your machine with the Chromium Playwright already installs. The internal variant needs your login, so print it from the browser.
- **Page counts** come from Chromium only. Firefox and WebKit print engines were not run. Blank pages are detected with a size heuristic (a one-page PDF of the page must be clearly larger than an empty A4 PDF), not by rendering.
- The public report's "screenshots" are the existing X-ray viewer; no second copy of the screenshot is added to it. The internal report shows the stored screenshot.
- The before/after variant is the separate public page `/r/compare/[slug]` built in part B, with an added link and counts on the public report. It has no cover page.
- Cron: not exercised on Vercel from here (see `docs/scheduling.md`). Schedules repeat the source audit’s selected URLs using the bounded crawler. Other modes use the homepage. Only the homepage requests PageSpeed, subject to the existing quota guard. Review incomplete pages in the new audit and resume pending work there. The "Scheduled re-audit failed" notice uses the existing "Audit failed" notification type so existing preference lists do not change.
- Analytics: the date range is applied to when each record was created ("cohort"), not to when a status changed. Response rate counts replies logged inside the range only. Records with no currency stay in their own "Not set" group. Industry for audits is the audit type (dental or other), because audits have no industry field.
- Competitor cap: competitors added before the slot index existed are counted by the pre-flight check only.

## Phase 3 close

- **Firefox and WebKit were never run** for any phase. They cannot launch in the development sandbox (Firefox needs NSS 3.126 or newer, the system has 3.124; WebKit needs a newer glibc than 2.34; system packages cannot be installed). Details in [testing.md](testing.md). Run `npm run test:e2e` on a Debian or Ubuntu machine before relying on them.
- The keyed follow-up used PSI performance only. Accessibility, contrast, tap target and unavailable field results remain unknown. Single lab samples vary, especially Batten’s 25-point mobile drop. See [results](real-site-runs.md#keyed-regression-and-manual-verification-lists).
- All three crawls completed three pages. Same-host filtering and response reuse limited requests. Two separate DeLand observations were 15 seconds apart with no paired speed measurement. The competitor table used the three live audit results.
- The daily cron has not run on Vercel. Locally it is tested with the bearer secret against the production build.
- The Audit Desk score is not comparable between audits with different coverage (for example when one has PageSpeed results and the other does not). The comparison page compares checks and metrics, not this score.
- Audit Desk score, extended checks and crawl read server HTML only; content added by scripts may be missed and is reported as unknown, not absent.
- Screen reader and real device testing were not done. WebKit is not Safari and emulation is not a real device.

Activity summaries are redacted and limited to 200 UTF-16 code units. Audit deletion records removal counts first, followed by the business name and URL, which may be shortened. The action, target ID and timestamp are separate fields.

Certificate expiry remains unknown. The protected fetcher supplies no peer certificate. A separate TLS connection would bypass its address and redirect controls. Inspect certificate validity in the browser. A server PDF download remains unverified on Hobby, so use Print or save as PDF.
