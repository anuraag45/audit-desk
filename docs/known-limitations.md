# Known limitations (phase 1)

## Testing
- **Firefox and WebKit were not run.** The suite is configured for Chromium, Firefox and WebKit (`tests/e2e/playwright.config.ts`), but both browsers fail to launch in the development sandbox (missing system libraries, and `npx playwright install-deps` needs `apt-get`, which does not exist there). Only Chromium results are recorded. Run `npm run test:e2e` on a machine where all three start.
- The e2e test "new audit" and "re-run" fetch `example.com` for real. They skip with a stated reason when it is not reachable.
- Lighthouse numbers are local, single runs of fixture reports, not Vercel production.
- Screen reader and real phone testing were not done.
- `npm run qa:report` was run for Chromium only (`QA_ENGINES=chromium`).

## Product
- Navigation shows Overview, Audits, Leads and Settings. Prospects, follow-ups, templates, analytics, outreach for any audit, CSV and scheduling are phase 2 or 3 and do not exist yet.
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
- Per-section regenerate in the composer, bulk lead routes and an import override for suppressed rows were not built.
- Phase 3 (scheduling, comparison, new checks) does not exist.
- Compliance: see the question list in [outreach.md](outreach.md). Nothing here is legal advice.

## Phase 3 part C

- **PDF:** no server-generated PDF. A headless Chromium (for example `@sparticuz/chromium`, tens of megabytes unpacked) inside a Hobby function would add a dependency, slow cold starts and risk the memory and size limits, and a PDF library would produce a different layout from the report. The report offers "Print or save as PDF" (the browser dialog, never labelled as a download) with A4 print CSS checked by real PDF page counts, and `npm run report:pdf -- <public report address> [file]` saves a real A4 PDF on your machine with the Chromium Playwright already installs. The internal variant needs your login, so print it from the browser.
- **Page counts** come from Chromium only. Firefox and WebKit print engines were not run. Blank pages are detected with a size heuristic (a one-page PDF of the page must be clearly larger than an empty A4 PDF), not by rendering.
- The public report's "screenshots" are the existing X-ray viewer; no second copy of the screenshot is added to it. The internal report shows the stored screenshot.
- The before/after variant is the separate public page `/r/compare/[slug]` built in part B, with an added link and counts on the public report. It has no cover page.
- Cron: not exercised on Vercel from here (see `docs/scheduling.md`). Schedules re-audit the homepage only. The "Scheduled re-audit failed" notice uses the existing "Audit failed" notification type so existing preference lists do not change.
- Analytics: the date range is applied to when each record was created ("cohort"), not to when a status changed. Response rate counts replies logged inside the range only. Records with no currency stay in their own "Not set" group. Industry for audits is the audit type (dental or other), because audits have no industry field.
- Competitor cap: competitors added before the slot index existed are counted by the pre-flight check only.
