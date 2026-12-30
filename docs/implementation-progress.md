# Implementation progress

Last updated: 2026-12-30. Roadmap: [implementation-roadmap.md](implementation-roadmap.md).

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
| 1. Foundation | written | in progress (FEAT-002 models, shell, Overview; FEAT-003 audits list, detail, duplicates done) | partly, see log |
| 2. Client acquisition | written | not started | no |
| 3. Advanced auditing | written | not started | no |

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
