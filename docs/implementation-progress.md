# Implementation progress

Last updated: 2027-01-01 (production cron verification). Roadmap: [implementation-roadmap.md](implementation-roadmap.md).

## Baseline (before any change)

Recorded on `feature/phase-1-foundation` created from `main` at `88e16da`, working tree clean.

| Check | Result |
|---|---|
| `npm run typecheck` | clean |
| `npm run lint` | clean |
| `npm test` | 388 tests passed in 29 files |
| Lighthouse (historical, `docs/lighthouse.md`) | Report page 98 mobile and 100 desktop performance, 100 accessibility on both |

To be re-run and re-recorded at the end of each phase. Lighthouse and `npm run build` are re-run when phase 1 UI work is done.

## Spec gates

Kiro's spec gates (requirements, design, tasks) are pre-approved by the owner's "do not stop" instruction. The specs for all three phases were written before implementation starts, and implementation continues without pausing for approval at each gate. The owner can still change the specs at any time; changes are recorded in the decisions log below. Merging and deploying to production still need explicit approval.

## Status

| Phase | Specs | Implementation | Verified |
|---|---|---|---|
| 1. Foundation | written | built (FEAT-002 to FEAT-005). Open: task 1.20 stays unticked until the suite has run on Firefox and WebKit | Chromium: yes. Firefox and WebKit: not run, not runnable in this sandbox |
| 2. Client acquisition | written | built (FEAT-006 to FEAT-009). Task 2.19 open | Chromium: yes. Firefox and WebKit: not run |
| 3. Advanced auditing | written | built (FEAT-010 to FEAT-013). Open: 3.22 (no real PageSpeed run; crawl on one site only) and 3.23 (Firefox and WebKit) | Chromium, axe and Lighthouse: yes. Firefox and WebKit: not run. Real PageSpeed: not run (no key) |

Task checklists are in each `tasks.md`. A task is ticked only after its tests pass.

## Phase 1 progress log

### FEAT-002: data layer, app shell, Overview (2026-12-30)

Done and verified (typecheck, lint, 444 tests, production build, Chromium run with axe at 360 and 1280 px against an in-memory MongoDB):
- Models: `Audit` extended (`share`, `archivedAt`, `privateNotes`, `speedScore`, check counts, `normalizedUrl`, `host`, `previousAuditId`, `rootAuditId`, `extended[]` capped at 80, `updatedAt`) with documented indexes; `User.displayName`, `sessionVersion`, `passwordChangedAt`; new `AgencySettings`, `Notification` (unique sparse `dedupeKey`, TTL), `ActivityLog` (TTL 365 days). Legacy documents read as public and not archived.
- `src/lib/url-normalise.ts`, `requireSameOrigin()` in `src/lib/api.ts`, session version claim `sv` checked in `getSession()` (old tokens without `sv` still valid at version 0).
- App shell in `src/app/dashboard/layout.tsx`: collapsible sidebar (preference kept in localStorage), mobile drawer on native `<dialog>`, skip link, breadcrumbs, account menu with log out, unread badge polled from `GET /api/notifications`, New audit button. Nav lists only Overview and Leads.
- Overview with real aggregation in `src/lib/overview.ts`: audit counts, this month (agency time zone), lead counts, conversion with numerator and denominator, date range in the URL, include-archived switch, per-metric definitions, recent audits, leads and activity, audits-per-day chart and leads-by-status bars with table alternative, empty states, per-group error with Retry. `/dashboard/audits/new` holds the moved New Audit form.
- Audit creation and enquiries now write `ActivityLog` entries.

Not done in this feature (tracked by later tasks): `ApiEvent` model (task 1.1 is therefore not ticked), share gate on public routes (1.3), login form fallback (1.5), notification creation, list and mark-read page (1.6, 1.11; the bell shows only a count and is hidden at zero), audits list, detail, settings, migration script, session-expiry dialog, Firefox and WebKit runs (only Chromium is installed in this sandbox), Lighthouse re-run. Prospects, follow-ups and overdue follow-ups are hidden, not shown as zero.

### FEAT-003: audits list, duplicates, audit detail (2026-12-30)

Done and verified (typecheck, lint, 495 tests in 39 files, production build, Chromium + axe at 360, 768 and 1280 px against an in-memory MongoDB with labelled FIXTURE data):
- API: `GET /api/audits` (server pagination 10/20/50, search with escaped regex, filters, sorts with missing values last in both directions, projection without `psi`, notes and evidence), `PATCH|DELETE /api/audits/[id]`, `POST /api/audits/[id]/rerun`, `POST /api/audits/bulk`, `GET /api/audits/duplicate`. `POST /api/audits` answers 409 `duplicate` before any fetch unless `allowDuplicate` is sent; the NDJSON stream and 201 JSON are unchanged. New mutating routes use `requireSameOrigin`.
- Effects, as implemented: archive and restore change only `archivedAt` (leads, screenshots, history and the public link are untouched; "Also revoke" sets `share.enabled=false` and `revokedAt`). Restore never re-enables a revoked link. Permanent delete is offered only for archived audits, needs the typed name, and is refused with 409 while a lead or a later audit (previous or root link) refers to it.
- Share gate (`src/lib/share.ts`) is applied to `/r/[slug]`, its screenshot route and the enquiry route (task 1.3). Missing `share` means public. Disabled, revoked and expired answer like an unknown slug. The share API and controls (task 1.8) are not built yet.
- `ApiEvent` model with 30 day TTL, `recordApiEvent` and `redact`; the speed route records PageSpeed calls, stores `speedScore` (only when PSI returned a number) and refreshes the check counts.
- UI: `/dashboard/audits` (filters in the URL, table at 768 px and up, cards below, row action menu, bulk archive and restore, skeleton, empty and error states), `/dashboard/audits/[id]` (checks with evidence, speed score or "Not recorded", screenshot through the existing route, history, linked leads, private notes with unsaved-change guard, actions), duplicate dialog and prefill on the new audit form, Dialog, toast, action menu, session-expired dialog (401 anywhere shows it; its sign-in link opens `/login?next=` in a new tab so typed text survives; `safeNextPath` allows only `/dashboard` paths).
- Chromium checks passed: 64 of 65 (overflow, axe on list, menu, detail, new audit, dialogs, keyboard menu and dialog focus, pagination, filters, archive, restore, bulk, delete rules, notes not in public HTML, revoke blocks report and screenshot, duplicate dialog, Audit anyway with a real fetch of example.com, 401 dialog, safe next). The one failure: at 360 px with a row menu open, axe `target-size` reports the next card's menu button as partly covered by the open menu. The closed state passes.
- Deviations: one existing test, "429 after 20 audits in an hour" in `tests/api/audits.test.ts`, now sends `allowDuplicate: true`, because it posts the same URL 21 times and the required 409 would otherwise end it. Audit URL cannot be edited (name and type only), which keeps history links valid. Rows saved before the migration have no `failCount` and sort last when sorting by failed checks until `migrate-phase1` runs.
- Firefox and WebKit: `npx playwright install firefox webkit` downloads the browsers, but launching fails (missing GTK, GStreamer and a newer NSS) and `dnf install` fails because the file system is read-only. Cross-browser runs are not possible in this sandbox.
- Not done here (other tasks): share panel and API (1.8), notifications list and creation (1.6, 1.11), tooltip component, settings, migration script, login without JavaScript, Lighthouse re-run.

### FEAT-004: settings, sharing, notifications (2026-12-30)

Done and verified (typecheck, lint, 580 tests in 44 files, production build, Chromium + axe at 360, 768 and 1280 px against an in-memory MongoDB with labelled FIXTURE data: 116 of 116 checks passed; FEAT-003 regression run 66 of 66):
- **Login without JavaScript** (task 1.5): `/login` is a server page whose form posts `method="post"` to `POST /api/auth/login-form` (form-encoded, same `authenticate()` and the same rate-limit buckets as `/api/auth/login`). It answers `303` to the `next` path (checked by `safeNextPath`) or to `/login?error=invalid|input|rate`. With JavaScript the same form is upgraded to `fetch`. Tests: `tests/api/login-form.test.ts` and a JS-disabled Chromium run that checks every request and navigation URL for the credential values.
- **Account settings** (1.16): display name, password change (`POST /api/settings/password`, JSON or form post, current password, 12 to 72 bytes, different, repeated, 5 attempts per hour, generic "Current password is incorrect"), session version bump with a fresh cookie for this browser, "Log out other sessions" (`POST /api/settings/sessions`). Owner-only recovery CLI `npm run reset-admin-password -- --confirm` (`scripts/reset-admin-password.ts`, core in `src/lib/admin-reset.ts`): reads `ADMIN_PASSWORD`, refuses without `--confirm` before touching the database, never prints the password, never creates an account, bumps `sessionVersion`. Documented in `docs/admin-settings.md`.
- **Agency and branding** (1.17): `PUT /api/settings/agency`, `PUT /api/settings/branding` (Zod, field messages, primary colour needs 4.5 to 1 against white), logo upload `POST|DELETE /api/settings/branding/logo` validated by magic bytes (`src/lib/branding.ts`: PNG, JPEG, WebP only, 200 KB, 1024 by 1024, SVG and renamed files refused), public `GET /api/branding/logo` with `nosniff`. Live preview. The public report adds a brand header and footer only when branding exists (`src/components/report/branding.tsx`); without branding the HTML has no new blocks.
- **API health** (1.18): `src/lib/api-health.ts`, `GET /api/settings/health`, page with live MongoDB ping (3 s) and storage, PSI and Gemini configured yes/no, model, app-recorded counts labelled "Recorded by this app. This is not your provider quota.", last success and failure with redacted reason. Test buttons (`POST /api/settings/health/test`, 3 per hour per provider, disabled without a key). The Gemini draft route now records an `ApiEvent` (behaviour of the route unchanged). Tests check that no configured key value appears in the response.
- **Sharing** (1.8, 1.15): `GET|PATCH|POST /api/audits/[id]/share` (`src/lib/services/share.ts`): enable or disable, set or clear expiry (future, at most 5 years), regenerate (new 16 byte slug, old URL 404 at once, switches the link on and clears revoke), revoke (cannot be switched back on, only regenerated). Share panel on the audit detail page: copy, open, preview, native share when `navigator.share` exists, print or save as PDF (opens the report; never called a download), on/off, expiry, regenerate and revoke with confirm dialogs. Tests confirm report, screenshot and enquiry are all blocked for disabled, revoked, expired and old regenerated slugs.
- **Notifications** (1.6, 1.11): `src/lib/notifications.ts` with an atomic upsert on `dedupeKey` (concurrent calls create one), per-type preferences in `AgencySettings.notificationPrefs` (off means not created), in-app links only. Keys: `enquiry:<leadId>`, `audit_complete:<auditId>`, `audit_failed:<url>:<UTC hour>`, `speed_failed:<auditId>:<UTC day>`, `gemini_failed:<UTC hour>`, `report_expiring:<auditId>:<expiresAt ISO>`. `report_expiring` is generated lazily (at most 50 audits per call) when the shell polls or the notifications page loads. `GET /api/notifications` (count, or `?list=1` with pagination and `unread=1`), `POST /api/notifications/read` (`{id}` or `{all:true}`, sets the 90 day TTL). Page `/dashboard/notifications`. The bell is now a link with the unread count, polled every 60 s while visible and refreshed on focus, on tab visibility and after mark read. Settings is in the nav.
- **Activity log**: password change, CLI reset, log out other sessions, share update, regenerate, revoke, settings and logo changes. Summaries pass through `redactSecrets` (`key=`, `password=`, `token=`, `secret=` values and Google-style keys).
- **Migration** (1.19): `npm run migrate-phase1` (dry run, default) and `-- --apply` (`src/lib/migrate-phase1.ts`). Backfills `passCount`, `failCount`, `unknownCount`, `normalizedUrl`, `host` and `speedScore` only where missing; the update filter repeats "still missing" per field so a value is never overwritten. `speedScore` comes only from the stored speed check evidence (`mobile performance score N/100`), never from an unknown check. Idempotent (tested on legacy-shaped documents written straight to the collection). Not run against production: the owner runs it after a backup.
- **Tooltip** (`src/components/ui/tooltip.tsx`, `InfoTip`): a real button, opens on hover, focus and tap, `aria-describedby`, Escape closes it.
- **Fix: 360 px target-size issue from FEAT-003.** Below 768 px the open row menu now sits in the card's flow under the button instead of overlaying the next card. axe with a menu open passes at 360, 768 and 1280 px.
- **Found and fixed: dashboard pages without JavaScript.** The dashboard `loading.tsx` boundary makes React write larger pages as hidden streamed segments, so with JavaScript off the password form was invisible. A `<noscript>` style in the shell reveals those segments and hides the skeletons (in Tailwind's `base` layer, because Tailwind's `[hidden]` rule is `!important` there). Verified in a JS-disabled Chromium run: the password change works and redirects to a clean URL. The page is usable but its layout is rough without JavaScript (the content appears below the shell). Settings pages render their own tab bar (a shared settings layout pushed the content behind a boundary).

Deviations:
- No existing test was edited. Copy, open and print buttons moved from the detail page's action bar into the share panel; the audits list menu keeps them.
- `GET /api/notifications` now also runs the bounded expiry sync; its count response is unchanged.
- Firefox and WebKit still cannot launch in this sandbox (see FEAT-003). Lighthouse was not re-run (task 1.21); the report gains one indexed `AgencySettings` read and no new markup when branding is not set.
- The Chromium scripts live outside the repo in `/projects/sandbox/.tools/qa4/` (seed, run, e2e). Task 1.20 (a `qa:dashboard` script in the repo) is still open.

### FEAT-005: browser suite, Lighthouse, docs, review (2026-12-30)

Browser suite (task 1.20, partly):
- `tests/e2e` (Playwright Test, `@playwright/test` 1.66.1 added as a dev dependency), own config `tests/e2e/playwright.config.ts`, scripts `test:e2e`, `qa:dashboard`, `e2e:screenshots`. Vitest does not pick it up (`tests/**/*.test.ts` only).
- `scripts/e2e-server.ts` and `scripts/e2e-seed.ts` start an in-memory MongoDB per browser and seed FIXTURE rows, then run `next start` on the production build. Hard guard: refuses a non-local `MONGODB_URI` in the environment or a non-local target (`tests/scripts/e2e-guard.test.ts`).
- Ported the earlier harness from `/projects/sandbox/.tools/qa3` and `qa4` and extended it: dashboard numbers against counts taken straight from the fixture collections, retry speed, public/revoked/expired reports, no-JS report and login, print layout, foreign origin on 20 mutating routes, 12 private pages plus the public report at 360, 390, 768, 1024, 1280, 1440 and 1920 px with axe.
- Chromium result: 54 tests, 52 passed, 2 skipped (screenshot generators), 0 failed.
- **Firefox and WebKit: configured, not run.** Launch fails with missing system libraries. `npx playwright install-deps firefox webkit` fails with `apt-get: command not found`. Nothing was faked.

Lighthouse (task 1.21, ticked): 100 performance and 100 accessibility on mobile and desktop for two fixture reports, with and without branding. Full table and caveats in `docs/lighthouse.md`. `qa:report` ran on Chromium only (all layout OK). `scripts/lighthouse.mjs` gained `CHROME_DEBUG_PORT` and `scripts/report-qa.mjs` gained `QA_ENGINES`; defaults are unchanged.

Review pass findings and fixes:
- Security: four mutating routes lacked `requireSameOrigin()` (`POST /api/audits`, `POST /api/audits/[id]/speed`, `PATCH /api/leads/[id]`, `POST /api/leads/[id]/draft`). Fixed. Five existing unit tests that call these handlers now send `Sec-Fetch-Site: same-origin`; assertions unchanged. Logout still has no origin check (documented).
- Config: `getEnv()` rejected empty variables such as `ADMIN_PASSWORD=` (as copied from `.env.example`) and, in the e2e server, empty API keys. Empty now means not set. Covered by a unit test.
- Responsive and accessibility: no overflow and no axe violations at 7 widths on all private pages and the public report (Chromium).
- Database compatibility: legacy documents still read as public and active (existing migration tests, unchanged); no schema change in this feature.
- Free tier: no new queries, collections or env variables. See `docs/free-tier-limits.md`.
- Task 1.9: shared table component consciously dropped (one tabular page, no duplication to remove).

Docs written: README updates and `docs/{architecture,database,api,user-guide,security,deployment,testing,known-limitations,free-tier-limits,migration-guide}.md`, `docs/lighthouse.md` updated. Screenshots (mobile 390 px and desktop 1280 px, FIXTURE data, no secrets): `docs/screenshots/phase-1`.

### Phase 1 closing results (2026-12-30)

| Check | Result |
|---|---|
| `npm run typecheck` | clean |
| `npm run lint` | clean |
| `npm test` | 45 files, 584 tests passed (388 at baseline) |
| `npm run build` | compiled successfully |
| `npm run test:e2e` (Chromium) | 52 passed, 2 skipped, 0 failed (54 tests, 1.7 min) |
| Firefox, WebKit | not run (cannot launch here) |
| Lighthouse (fixture reports, local) | 100 / 100 mobile, 100 / 100 desktop, with and without branding |

Still open: task 1.20 on Firefox and WebKit.

## Phase 2 progress log

### FEAT-006: prospects, lead pipeline, follow-ups (2026-12-31, branch `feature/phase-2-client-acquisition`, stacked on phase 1 head `fb8d2e3`)

Built (spec tasks 2.5, 2.6 and 2.12 complete; 2.1, 2.4, 2.10, 2.13, 2.17 and 2.18 partly, see `tasks.md`):

- Models `Prospect`, `Communication`, `FollowUp`; `Lead` extended and backward compatible; two notification types (`follow_up_due`, `follow_up_overdue`).
- Services in `src/lib/services/{prospects,leads,followups,communications}.ts`, Zod schemas in `src/lib/schemas-crm.ts`, constants shared with the browser in `src/lib/crm-constants.ts`.
- APIs: prospects (list, create, edit, archive, delete, from audit, convert), leads (manual create, detail, delete, merge with preview, summary), follow-ups (create, list by view, complete, snooze, reschedule, cancel), communications.
- Pages: `/dashboard/prospects`, `/new`, `/[id]`; `/dashboard/leads` (list, table, board views, summary, add lead), `/dashboard/leads/[id]`; `/dashboard/follow-ups`. "Save as prospect" on the audit detail page. Nav shows Prospects and Follow-ups.
- Overview: prospects, active leads, people in pipeline, leads by all eight statuses, overdue and due-today follow-ups, next five upcoming follow-ups.
- Enquiry route also writes an inbound "Enquiry received" communication. Response unchanged.
- `scripts/migrate-lead-statuses.ts` (dry run default, idempotent, never overwrites).

Decisions:

| Decision | Reason |
|---|---|
| Duplicate prospect on email, domain or phone is a 409 with a "Create anyway" option | The spec text says "blocks" and "warns" in different places; one rule that can be overridden is safe and simple. |
| The name and email of an enquiry lead cannot be edited | They are what the visitor submitted; the existing PATCH test also requires a 400 for email. |
| Snooze counts from the later of now and the current due time | A snooze must never move a follow-up earlier. |
| A wall time skipped by daylight saving resolves to just after the jump; a repeated time to its first occurrence | A reminder must never fire earlier than asked. |
| Follow-up "Today" is the rest of today in the agency zone, Overdue is anything before now | The four open views never overlap. |
| Board drag and drop is an extra over the "Move to" select | Keyboard users never need it. |
| Notification preference schema now needs eight keys | New types must be switchable like the others. One existing test line was updated for this (`tests/api/settings.test.ts`, the expected preference object). |

Results (this feature):

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | clean |
| `npm test` | 52 files, 673 tests passed (584 before this feature) |
| `npm run build` | compiled successfully |
| `npm run test:e2e` (Chromium, whole suite) | 80 passed, 2 skipped, 0 failed |
| New e2e specs | `95-prospects`, `96-leads`, `97-follow-ups`: flows plus axe and overflow at 360, 768, 1280 px on every new page |
| Firefox, WebKit | not run (cannot launch here) |

Not done in FEAT-006 (remaining phase 2 tasks): outreach drafts and Gemini (2.7 to 2.9, 2.11), templates (2.14), suppression list, opt-out and erase actions (2.2, parts of 2.4 and 2.10), CSV (2.15), report analytics (2.16), nav badge for follow-ups, `EmailTemplate`, `OutreachDraft`, `Suppression`, `ReportView` models, Lighthouse for the new pages. Do-not-contact is enforced on the prospect status only: follow-up creation, outbound communication and conversion are refused, and open follow-ups are cancelled.

### FEAT-007: outreach drafts, templates, compliance (2026-12-31, branch `feature/phase-2-client-acquisition`)

Built (spec tasks 2.2, 2.3, 2.4, 2.7, 2.8, 2.9, 2.10, 2.11 complete; 2.1, 2.14 partly, see `tasks.md`). Details for the owner are in `docs/outreach.md`.

- Models `Suppression`, `EmailTemplate`, `OutreachDraft`; `Prospect.anonymisedAt`, `Lead.erasedAt`.
- `src/lib/outreach/` (findings, prompt, guard, validate, footer, mailto, template draft), `src/lib/templates/` (variables, render, starters), services `suppression`, `compliance`, `templates`, `outreach`, `GEMINI_MODEL` and `generateStructured()` added to `src/lib/gemini.ts` (lead draft code unchanged; `LABELS` is now exported).
- APIs: `/api/outreach/generate`, `/drafts`, `/drafts/[id]`, `/approve`, `/contacted`; `/api/templates` (CRUD, duplicate, preview, starters); `/api/suppression`; opt-out and erase for prospects and leads.
- Pages: `/dashboard/outreach/new`, `/dashboard/templates`, `/dashboard/settings/suppression`. Draft outreach entry points on the audits list menu, audit detail, completion screen, prospect and lead. Templates in the nav.
- Do-not-contact is enforced on the server at the composer page, generate, save, edit, approve and mark contacted, and fails closed.

Decisions:

| Decision | Reason |
|---|---|
| Template draft is the default writer and works with no key | `.env.local` has no `GEMINI_API_KEY`; the workflow must work and be labelled. |
| Stay on `generateContent` with `responseMimeType` JSON, validate with Zod | The structured-output docs now show the Interactions API; the app's lead draft already uses `generateContent`. Zod makes the reply format safe either way. Unverified against a live key. |
| Missing template values render as `[name missing]` and are flagged | A missing value must be visible, never silently empty. Approving then needs an acknowledgement. |
| Model replies with any guard reason are rejected, owner edits are flagged | The model is untrusted; the owner is the reviewer. |
| Recent contact (14 days) is a 409 the owner overrides with "Continue anyway" | Server-side, so the warning cannot be skipped by a stale page. |
| Erase replaces the plain email suppression entry by its hash | Found by the e2e test: the opt-out entry kept the address after a deletion. |
| One existing test was changed | `tests/phase2-pages.test.ts` lists the nav items exactly; it now expects Templates (required by "nav gets Templates only when built"). |

Results (this feature):

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | clean |
| `npm test` | 59 files, 793 passed, 1 skipped (673 before). The skip is `tests/gemini-live.test.ts`: no `GEMINI_API_KEY` in the environment, reason printed by the test. |
| `npm run build` | compiled successfully |
| `npm run test:e2e` (Chromium, whole suite) | 93 passed, 2 skipped, 0 failed |
| New e2e spec | `98-outreach`: auth refusal, missing address, template draft flow with copy, approve and mark contacted, entry points, neutral introduction, suppression block, opt-out and erase, templates, saved template with missing values, completion screen link, axe and overflow at 360, 768, 1280 px |
| Firefox, WebKit | not run (cannot launch here) |
| Gemini | HTTP boundary tested against a labelled local fake server (200, fenced JSON, bad JSON, 429 with retry and quota, 5xx retry, 4xx, timeout, rate limit, rejected output). Live smoke test skipped: no key. |

Not done in FEAT-007: editable footer wording and recent-contact window in Settings, per-section regenerate, follow-up drafts from recorded communications, Gemini in Playwright (the e2e server runs in production mode, where the fake-server override is ignored), Lighthouse for the new pages, CSV, report analytics, `migrate-phase2.ts`.

### FEAT-008: report analytics, CSV, personal data, leftovers (2026-12-31, branch `feature/phase-2-client-acquisition`)

Built (spec tasks 2.1, 2.14, 2.15, 2.18 ticked; 2.16 done except the Overview figure, see `tasks.md`).

- **Report views:** model `ReportView`, `src/lib/analytics/{bots,visitor-hash,record-view,track,queries}.ts`, hook in `src/app/r/[slug]/page.tsx` (one `after()` upsert, errors swallowed, nothing recorded for revoked, disabled or expired reports), panel "Report views (estimates)" on the audit page. Daily-salted HMAC token, no IP or user agent stored, 400 day TTL.
- **CSV:** `src/lib/csv.ts` parser and writer, export of audits, prospects, leads and follow-ups, two-step import of prospects and leads, page Settings, Import and export.
- **Personal data:** `GET /api/{prospects,leads}/[id]/data-export` (JSON, logged) next to the existing opt-out and erase. Erase keeping aggregate counts is now tested.
- **Leftovers:** (a) follow-up drafts (template and Gemini) from recorded communications, notes and verified findings, launched from prospect, lead and the follow-ups list; (b) Settings, Outreach (opt-out line, recent-contact window); (c) `migrate-lead-statuses` documented as the phase 2 migration; (d) per-section regenerate not built, documented in `docs/outreach.md`; (e) `docs/prospect-management.md` and `docs/lead-management.md`.

Decisions:

| Decision | Reason |
|---|---|
| Visitor token includes the UTC day, so unique counts are per day and the same person on two days counts twice | Brief: no fingerprinting, no tracking across days. The UI says so. |
| An empty or missing user agent counts as a bot | Cannot tell, and real browsers always send one. |
| The signed session cookie (signature only, no database read) marks an owner preview | Cheap on the public path. |
| Import reads the file as JSON text, no multipart | One code path, the same size limit on both sides, easy to test. Documented. |
| Import skips suppressed rows with no override | R4.3 allows an owner choice; the safe default was kept and the choice was not built. |
| A cell that starts with `= + - @` is rejected on import, except a `+` phone number | Neutralising silently would store altered data. The invalid-row report says why. |
| Commit needs `confirm: true` and the previewed row count, and re-validates | A stale preview cannot import more than the owner saw. |
| Lead `source` gained `import` | Additive enum value. |
| Follow-up drafts do not apply the recent-contact block | A follow-up is meant to follow soon. Do-not-contact and footer rules still apply. |
| `LEAD_SOURCES` change, `Mail` alias and the footer check now accept the owner's wording or the built-in line | Needed by the features above. |

Results (this feature):

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | clean |
| `npm test` | 64 files, 844 passed, 1 skipped (793 before). No existing test was edited. |
| `npm run build` | compiled successfully |
| `npm run test:e2e` (Chromium, whole suite) | 101 passed, 2 skipped, 0 failed |
| Lighthouse, public report after the hook | mobile 96, 100, 100 and 100, desktop 100, accessibility 100 everywhere. The 96 was the first cold run (CLS 0.12) and did not repeat; cause not found. Details in `docs/lighthouse.md`. |
| Firefox, WebKit | not run (cannot launch here) |

Not done in FEAT-008: Overview figure for report views, per-section regenerate, enquiry communication backfill, lead bulk routes, Firefox and WebKit runs, live Gemini smoke test (no key), follow-ups nav badge and "Schedule next" shortcut (2.13), the rest of 2.17, 2.19 and 2.20 (country list and most docs exist; a final phase report and screenshots with fixture data do not).

### FEAT-009: phase 2 close (December 30, 2026)

Built: Overview "Public report views (estimates)" group; follow-ups sidebar badge; "Schedule next" step after completing a follow-up; "Enquiry received" backfill in `migrate-lead-statuses` (dry run default, idempotent); font `display: "optional"` to remove a font-swap layout shift; suppression `+tag` bypass fix; Overview recent-leads link fix; 7-viewport axe spec for 18 phase 2 pages; phase 2 screenshots (FIXTURE data); docs for phase 2.

Results: typecheck and lint clean; `npm test` 66 files, 855 passed, 1 skipped; build compiled; Chromium e2e 109 passed, 1 flaky failure (fixed, rerun of that file 9 passed twice), 4 skipped by design; Firefox and WebKit not run (cannot launch); `qa:report` Chromium OK; Lighthouse mobile and desktop 100 / 100 on 9 fresh-Chrome runs after the font change (details in `docs/lighthouse.md`).

Tasks 2.13, 2.16, 2.17 and 2.20 ticked. **2.19 stays open** (Firefox, WebKit, fake Gemini in e2e). Phase 2 content head commit: `0da99a9` (the commit before this tracker edit; the branch head is the next commit).

Remaining gaps: Firefox and WebKit runs, live Gemini call, per-section regenerate, lead bulk routes, import override for suppressed rows, real devices and screen readers, Vercel (not localhost) Lighthouse numbers.

## Phase 3 progress log

### FEAT-010: rich check results and extended checks (2026-12-30, branch `feature/phase-3-advanced-auditing`, stacked on phase 2 head `37d1791`)

Built: `src/lib/audit-v2/` with `types.ts` (RichCheck, Zod contract, bounds), `severity.ts`, `adapter.ts` (wraps the five legacy checks, nothing rewritten), `score.ts` (`SCORE_VERSION` "1"), `psi-metrics.ts`, `define.ts`, `run.ts` and `checks/{seo,accessibility,mobile,configuration,performance,business,technology}.ts`; `POST /api/audits/[id]/extended`; the speed route additionally stores `psiMetrics.mobile`; Audit model fields `extendedAt`, `scoreVersion`, `auditScore`, `coverage`, `psiMetrics` (`extended` already existed); audit detail "Extended checks" section (private only); `docs/audit-checks.md`; `scripts/extended-real-run.ts`.

Decisions: new checks go in `Audit.extended[]` (not `checks[]`, and no `checksV2` or `auditVersion` field: the feature file's wording was superseded by the 2026-12-30 decision and the spec). The public report is unchanged. Unchanged by design and verified with `git diff`: `src/lib/fetcher`, `src/lib/checks`, `src/lib/audit-runner.ts`, `src/lib/psi.ts`, `src/lib/speed-score.ts` and all existing tests.

Results: `npm run typecheck` and `npm run lint` clean; `npm test` 72 files, 924 passed, 1 skipped (855 before, 69 new in `tests/audit-v2/` and `tests/api/extended.test.ts`); `npm run build` compiled. Real sites (delandsmiles.com, woodlanddentalcarefl.com, battendental.com home pages, 2 requests each per run): see `docs/real-site-runs.md`.

Tasks ticked in `.kiro/specs/phase-3-advanced-auditing/tasks.md`: 3.1, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10. Not ticked: 3.2 (schedule fields and `scripts/migrate-phase3.ts` not built), 3.3 (`psi-metrics.ts` and its fixture tests exist, but `fetchPsi` has no `strategy` option yet), 3.4 and everything after 3.10.

Gaps: Lighthouse accessibility, contrast and tap-target checks are `unknown` until a PSI run requests those categories (the speed route asks for performance only); no desktop PageSpeed run; TLS expiry unknown; the new detail section has had no browser, axe, or screen reader pass; no Playwright run for this feature; old audits have no `psiMetrics` until the speed test is re-run.

## Phase 3 part B (FEAT-011)

Built and verified: FEAT-010 leftovers (additive `fetchPsi` `strategy` and `categories`, route `POST /api/audits/[id]/lighthouse`, desktop block and run buttons in Extended checks, schedule fields on Audit, `scripts/migrate-phase3.ts`), multi-page crawler with pages screen, comparison with history chart, public before and after link, competitors (max 3) with print view.

Results: `npm run typecheck` and `npm run lint` clean; `npm test` 83 files, 1013 passed, 1 skipped (924 before: 89 new); fetcher tests 115 passed and `git diff` of `src/lib/fetcher`, `src/lib/checks`, `audit-runner.ts`, `speed-score.ts` and every existing test file is empty; `npm run build` compiled. Playwright on Chromium: 121 passed (all earlier specs plus `99w-phase3b.spec.ts`), axe with no violations at 360, 768 and 1280 px for the audit detail (Extended checks section), pages, compare, competitors, print view and the signed-out public before and after page (also without JavaScript). Firefox and WebKit cannot launch here and were not run. Real site: one limited crawl (3 pages, 5 requests, run twice) of woodlanddentalcarefl.com, see `docs/real-site-runs.md`.

Existing code touched (additive, no existing test edited): `src/lib/psi.ts` (options), `Audit` model (fields, indexes), `audit-create.ts` (type of `lineage`), `queries/audits.ts`, `services/audits.ts`, `overview.ts` and `csv-export.ts` (leave competitor audits out), `share-panel.tsx` (optional props, same defaults and wording for audit reports), `nav.ts` (breadcrumb labels), `e2e-seed.ts` (fixtures; the two History audits now have status complete).

Tasks ticked: 3.2, 3.3, 3.4, 3.11, 3.12, 3.13, 3.14, 3.15, 3.17.

Gaps: no real PageSpeed run was made (no key), so the new accessibility, desktop and comparison numbers are verified only with labelled fixtures; comparison, competitors and the public before/after page were not run against real sites; the crawl ran on one site only; no public share for competitors; no per-page PageSpeed; the competitor cap can be exceeded by two simultaneous adds; the audits list hides competitor audits, which are reached from the competitors page; the crawl budget is 35 s, not 45 s; Firefox and WebKit not run; no Lighthouse run on the new public page yet; printed A4 output of the before/after page and competitor print view not checked in a PDF run (task 3.18).

## What already satisfies requirements (no rebuild)

Admin auth and session cookie, `requireSession()` on private routes, the SSRF-safe fetcher, the five checks with `pass/fail/unknown`, live streamed audits, PageSpeed with a separate speed state, stored screenshots and X-ray viewer, journey, fix plans, server rendered `noindex` public report with print styles, enquiry to lead, lead list and notes, Gemini drafts for existing leads, rate limiter, QA scripts. Each spec lists exactly which requirement each of these supports (section 0 of each `requirements.md`).

## Sources checked for the specs (read 2026-12-30)

- Vercel Cron Jobs usage and pricing: https://vercel.com/docs/cron-jobs/usage-and-pricing . Hobby: once per day, precision within the scheduled UTC hour, cron jobs marked legacy and moving to Schedules.
- Vercel cron security: https://vercel.com/docs/cron-jobs/manage-cron-jobs . `CRON_SECRET` sent as a bearer token.
- Vercel function duration: https://vercel.com/docs/functions/configuring-functions/duration . Hobby default and maximum 300 s.
- Gemini: https://aistudio.google.com/docs/models/gemini-3.5-flash-lite , https://aistudio.google.com/docs/rate-limits , https://aistudio.google.com/docs/pricing . The model already used by the app, `gemini-3.5-flash-lite`, is listed. Per-project free-tier RPM and daily request limits are shown only in the AI Studio dashboard (https://aistudio.google.com/rate-limit); I could not read exact numbers from the public pages, so the app uses its own conservative limits and does not claim provider quota.
- Next.js 16.5 docs installed in `node_modules/next/dist/docs/app/`: async `cookies()`, `proxy` (renamed from middleware), `after`, `maxDuration`.

## Decisions log

| Date | Decision | Reason |
|---|---|---|
| 2026-12-30 | New checks stored in `Audit.extended[]`, not `checks[]` | `checks[].id` is an enum used by leads, fix plan, journey and report. Changing it would risk existing behaviour. |
| 2026-12-30 | Archive keeps a report public unless the owner revokes | Clients may hold the link. The archive dialog offers "Also revoke". |
| 2026-12-30 | Recovery is an owner-only CLI | No email infrastructure on the free tier. No HTTP recovery endpoint. |
| 2026-12-30 | Session invalidation through `User.sessionVersion` claim `sv` | Old tokens without `sv` stay valid at version 0, so deploying logs nobody out. |
| 2026-12-30 | Branding logo stored in Mongo (max 200 KB, PNG/JPEG/WebP) | Vercel file system is read-only, no blob service on the free plan, SVG rejected for script risk. |
| 2026-12-30 | Lead status set extended (superset), no rewrite of existing values | Safe, additive migration. |
| 2026-12-30 | No outbound mail. Owner copies or opens `mailto:` | Brief: never send automatically. |
| 2026-12-30 | Scheduling: one daily authenticated cron plus manual "Run now" view | Hobby allows once per day with hour-level imprecision. |
| 2026-12-30 | PDF: "Print or save as PDF" only | Server PDF needs a headless browser, not feasible on Hobby without extra dependencies. Never labelled as a download. |
| 2026-12-30 | TLS expiry date left `unknown` | The protected fetcher does not expose the peer certificate and must not be modified. |

## Open items and risks

- Gemini structured output parameters must be re-checked against current docs when phase 2 task 2.8 starts (the `ai.google.dev` host redirects to `aistudio.google.com`).
- Real-site regression runs (phase 3 task 3.22) depend on those sites being reachable and allowing the crawler.
- `.env.local` has no `PAGESPEED_API_KEY` or `GEMINI_API_KEY`, so live PageSpeed and Gemini smoke runs need the owner to supply keys. Features degrade to `unknown` or template drafts without them. Tests use labelled local fake servers.

## Phase 3 part C (FEAT-012)

Built and verified: FEAT-011 leftovers (race-safe competitor cap, A4 print checks, Lighthouse on the before/after page), report variants with A4 print CSS, scheduled re-audits with one authenticated daily cron and a manual Run view, analytics page.

- **Competitor cap:** unique partial index on `{competitorOf, competitorSlot}`; a competitor takes the first free slot of 3 at creation. Test: 6 simultaneous adds give exactly 3 (201) and 3 refusals (409).
- **Reports:** `src/lib/report/view-model.ts` builds one model per variant; `src/components/report/sections.tsx` renders it. Public report (existing content unchanged) gains a print-only cover, executive summary, "About this business", key findings, other findings by priority, results by category, speed and quality metrics (lab and field separate), page findings, before/after link with counts (only while that link is public), suggested next steps and contact with the call to action. Variants: public `/r/[slug]`, summary `/r/[slug]?variant=summary`, internal `/print/audits/[id]/report` (session; private notes and recorded values, estimates labelled), before/after `/r/compare/[slug]` (part B). Print CSS added to `globals.css` after the original rules (`@page` A4 with 12 mm margins).
- **PDF decision:** no server PDF (reasons in `docs/known-limitations.md`). The buttons say "Print or save as PDF". `npm run report:pdf` saves a real A4 PDF on the owner's machine.
- **Scheduling:** see `docs/scheduling.md`. Vercel Hobby limits re-checked from the official pages on 2026-12-31 (once a day, within the scheduled UTC hour, 300 s).
- **Analytics:** `/dashboard/analytics`, `src/lib/analytics/dashboard.ts`. Money is grouped by currency and never summed across currencies; no exchange rates are used. Estimates (open leads and prospects) and recorded values (won leads) are in separate sections.

Results:

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | clean |
| `npm test` | 89 files, 1070 passed, 1 skipped (1013 before: 57 new). `src/lib/fetcher` tests 115 passed. `git diff` of `src/lib/fetcher`, `src/lib/checks`, `audit-runner.ts` and `speed-score.ts` is empty. |
| Existing test edited | `tests/phase2-pages.test.ts`: the exact sidebar list now includes Schedules and Analytics (the brief asks for the Analytics entry). No other existing test changed. |
| `npm run build` | compiled |
| Chromium e2e, whole suite | 132 passed, 4 skipped by design, 0 failed (121 before, 11 new in `99x-phase3c`) |
| A4 PDF page counts (Chromium `page.pdf()`) | summary 1, public full report 7 to 10 (depends on how much data the audit has), internal 4 to 7, before/after 3, competitor print view 2 |
| axe, 360 / 768 / 1280 px | no violations on schedules, analytics (data and empty), internal report, public report and summary |
| Lighthouse (localhost, fixture) | public report and before/after page: 100 / 100 mobile and 100 / 100 desktop, 3 runs each |
| Firefox, WebKit | not run (cannot launch here) |

Fixed while testing: the print-only cover was an `h1` and broke an existing "one h1" test (now a paragraph); the summary variant ran onto a second page once extended results existed (now compact, one page); the analytics table overflowed at 360 px (fixed layout).

Gaps at the time of this review: the cron route had not run on Vercel; no real PageSpeed or Gemini call; real-site regression runs (3.22) not done; Firefox and WebKit not run; blank pages found by a size heuristic; no screenshots for the new pages added to `docs/screenshots`; analytics ranges are by record creation time.

## Phase 3 close (FEAT-013, December 30, 2026)

### Branch head commits

| Branch | Head | Stacked on |
|---|---|---|
| `main` | `88e16da` (unchanged) | |
| `feature/phase-1-foundation` | `fb8d2e3` | `main` |
| `feature/phase-2-client-acquisition` | `37d1791` | phase 1 head `fb8d2e3` |
| `feature/phase-3-advanced-auditing` | the commit that adds this section (last content commit before it: `d1b6879`; check with `git log -1 feature/phase-3-advanced-auditing`) | phase 2 head `37d1791` |

Merge order and retargeting: see [deployment.md](deployment.md). Nothing was pushed, merged or deployed by this work.

### Done in this pass

- Real-site regression through the app pipeline on an isolated in-memory database (`scripts/regression-run.mjs`): standard audit and extended checks on delandsmiles.com, woodlanddentalcarefl.com and battendental.com, 5 requests per site, nothing submitted. Results identical to earlier runs except speed, which is unknown (no key). See [real-site-runs.md](real-site-runs.md).
- Section 8 end to end list mapped to specs in [testing.md](testing.md); every item was already covered. New opt-in spec `99zz-screenshots-phase3` writes 20 mobile and desktop screenshots of phase 3 pages (FIXTURE data) to `docs/screenshots/phase-3`.
- Fix found while reviewing those screenshots: the last date label of the history chart was cut off at the right edge (`src/components/compare/history-chart.tsx`, first and last labels now anchored inward).
- Final Lighthouse (100 / 100 mobile and desktop on the public report and the before and after page) and `qa:report` (all "layout OK"), see [lighthouse.md](lighthouse.md).
- Docs: README (features, env vars, scripts, docs links), deployment guide rewritten (env vars, `CRON_SECRET`, merge order, migrations in order with dry run first, backup, rollback per phase, troubleshooting, recovery, privacy), phase 3 sections in architecture, user guide, API, known limitations, free-tier limits, roadmap.
- Secret check: `git diff main...HEAD` searched for Google keys, credentialed MongoDB URIs, private keys, AWS and GitHub tokens, bearer literals and JWTs, and every tracked file searched for the `.env.local` values (without printing them). Only placeholder URIs in tests (`user:...@cluster0.abcde...`, `db.example.com`) matched. The one `.env.local` value found in a tracked file is the local, credential-free database address already documented in the README on `main`.

### Final verification

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run lint` | clean |
| `npm test` | 89 files, 1070 passed, 1 skipped (live Gemini smoke test, no key). The 388 baseline tests all pass. |
| `npm run build` | compiled |
| `E2E_BROWSERS=chromium npm run test:e2e` | 132 passed, 6 skipped (opt-in screenshot specs), 0 failed, 7.2 min |
| Firefox, WebKit | cannot launch (details in [testing.md](testing.md)) |
| Lighthouse, `qa:report` | 100 / 100 on all four runs; all "layout OK" (Chromium) |

### Unfinished, precisely

1. Firefox and WebKit runs of the whole suite and of `qa:report` (tasks 1.20, 2.19, 3.23). Blocked by the sandbox: Firefox needs NSS 3.126 or newer (system 3.124), WebKit needs glibc with DT_RELR (system 2.34), and the system is read-only. Needs a Debian or Ubuntu machine with `npx playwright install --with-deps`.
2. Real PageSpeed mobile and desktop runs on the three clinics, and therefore real values for Lighthouse accessibility, contrast, tap targets and `perf.*` (task 3.22). Needs a `PAGESPEED_API_KEY`.
3. 3-page crawl of delandsmiles.com and battendental.com (only woodlanddentalcarefl.com was crawled), and comparison, competitors and the before and after page on real sites (fixtures only).
4. The daily cron had yet to run on Vercel at the time of this check.
5. Live Gemini call (no key); a fake Gemini server cannot be attached to the production build the e2e suite runs (task 2.19).
6. Screen reader and real device testing.


## Review fixes after phase 3 (2026-12-31)

Changes from the review of phases 1 to 3, one commit each:
- Revoking an audit's report link (`revokeShare`, or archiving with "also revoke") now also revokes every before/after link that shows that audit. Regenerating the report link does not bring them back; each is regenerated on its own.
- `deleteAudit` is refused while a lead holds the audit in `auditId` or `linkedAuditIds`, and while a follow-up links to nothing but this audit. Otherwise it removes the audit's competitor audits, schedule, pages, crawl run, report views, outreach drafts and before/after links, takes the id out of `Prospect.auditIds` and clears it on follow-ups that also link to a prospect or lead. The activity log lists what was removed. The audit document is deleted last.
- A schedule whose audit is already gone (left by older versions) is cancelled on its next run with the reason in its history. It no longer retries or notifies.
- The speed route and the scheduled re-audit share `src/lib/services/speed.ts`. The scheduled path now also raises the `speed_failed` notification, as the route does.
- New tests: cross-origin 403 on `leads/[id]/erase`, `prospects/[id]/erase` and `schedules/[id]/run`; the `privateNotes` projection of the public report page. Each fails when its fix is reverted (checked by mutation).

Results on this branch: typecheck clean, lint clean, `vitest run` 94 files, 1085 passed and 1 skipped before the last test-only edits (the two edited files re-run: 6 passed), `next build` succeeds. Playwright, Lighthouse and the Firefox and WebKit runs were not repeated.

## Follow-up on the stacked branches

Phase 2 adds single-section replacement in structured drafts. Phase 3 protects contacted drafts and competitor dependencies, puts removal counts first in activity summaries, retries comparison revocation before the parent write and repeats selected pages. Revocation uses separate writes and may require an owner retry. See testing.md for evidence and pending gates.

## Production cron verification (2027-01-01)

The 06:00 UTC test schedule ran successfully at 06:25:53 UTC with trigger `cron`. The authenticated Schedules page returned HTTP 200. Audit history and the production database confirmed a completed audit with PageSpeed 84. Vercel Hobby runtime-log retention had expired, so the cron endpoint's HTTP status could not be verified. The test schedule was cancelled and its generated audit archived. See [scheduling](scheduling.md#production-verification-on-january-1-2027).
