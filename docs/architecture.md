# Architecture

Sections were added per phase; later sections extend or replace earlier ones where they say so.

Audit Desk is one Next.js 16 App Router application (React 19, strict TypeScript, Tailwind 4) with MongoDB through Mongoose 9. It runs on Vercel Hobby with MongoDB Atlas Free. There is no separate backend, queue or worker.

## Layers

| Layer | Where | Notes |
|---|---|---|
| Public report | `src/app/r/[slug]` | Server rendered, `noindex, nofollow`, readable without JavaScript. Gated by `src/lib/share.ts`. |
| Public APIs | `src/app/api/r/[slug]/enquiry`, `src/app/r/[slug]/screenshot`, `src/app/api/branding/logo`, `src/app/api/auth/*` | Only these accept anonymous requests. The report, screenshot and enquiry routes all use the same share gate. |
| Private pages | `src/app/dashboard/**` | Each page calls `getSession()` itself. `src/proxy.ts` only bounces visitors with no cookie. |
| Private APIs | `src/app/api/**` (all others) | Each handler calls `requireSession()`. Mutations also call `requireSameOrigin()`. |
| Domain code | `src/lib` | `checks/` (the five audit checks), `fetcher/` (SSRF safe fetch, protected), `services/` (audit and share operations), `queries/` (list and overview reads), `notifications.ts`, `api-health.ts`, `settings-store.ts`, `branding.ts`. |
| Models | `src/models` | `User`, `Audit`, `Lead`, `AgencySettings`, `Notification`, `ActivityLog`, `ApiEvent`, `RateLimit`. See [database.md](database.md). |

## Request flow for a private action

1. Browser sends a same-origin request with the `session` cookie (HS256 JWT, claim `sv` is the user's session version).
2. `requireSession()` verifies the token and compares `sv` with `User.sessionVersion`. A mismatch is a 401.
3. `requireSameOrigin()` accepts the request when `Origin` matches the host, or when there is no `Origin` and `Sec-Fetch-Site` is `same-origin`. Anything else is a 403.
4. Zod validates the body. The handler talks to Mongo and writes an `ActivityLog` entry for sensitive actions.
5. A 401 anywhere in the UI opens the "session has ended" dialog with a sign-in link that carries a safe `next` path.

## App shell

`src/app/dashboard/layout.tsx` renders the sidebar (collapsible, preference in `localStorage`), a mobile drawer on a native `<dialog>`, breadcrumbs, the account menu, the notification bell and the New audit button. The bell polls `GET /api/notifications` every 60 seconds while the tab is visible and refreshes on focus. Navigation shows only built pages. At the phase 3 close: Overview, Audits, Prospects, Leads, Follow-ups, Templates, Schedules, Analytics, Settings.

## Public report and sharing

`/r/[slug]` is looked up by the unguessable slug. `src/lib/share.ts` decides if a link is open: a missing `share` object (legacy audit) is public; disabled, revoked, expired and old regenerated slugs answer exactly like an unknown slug (404). The same gate guards the screenshot and enquiry routes. Branding (logo, colours, text) is added only when set, as escaped text, so an unbranded report is the same HTML as before phase 1.

## Long operations

Audits stream newline-delimited JSON from `POST /api/audits` while the checks run. PageSpeed runs in a separate request (`POST /api/audits/[id]/speed`, `maxDuration` 60) so a slow speed test never blocks the saved audit. Notifications for expiring reports are generated lazily when the shell polls, in bounded batches, because Hobby cron cannot run more than once a day.

## Phase 2 additions

Models `Prospect`, `Communication`, `FollowUp`, `EmailTemplate`, `OutreachDraft`, `Suppression`, `ReportView` (see [database.md](database.md)). Private phase 2 routes use `authorise(req, mutating)` in `src/lib/route-helpers.ts` (session first, then same-origin for changes) or `requireSession()` directly. Services in `src/lib/services/` hold the rules; outreach code is in `src/lib/outreach/` (payload of verified findings only, guard, footer, `mailto` builder) and Gemini calls go through `src/lib/gemini.ts` with a fixed host. Report views are written after the response with `after()` (`src/lib/analytics/`). The shell layout reads the overdue plus due-today follow-up count for the sidebar badge on each render of the layout (and after any `router.refresh()`), not by polling.

## Phase 3 additions

Models `AuditRun` (crawl state and lock), `AuditPage` (one row per crawled page), `BeforeAfterShare` (public before and after link) and `ScheduledAudit`, plus optional Audit fields for extended results, score, PageSpeed metrics, competitors and schedules (see [database.md](database.md)). Domain code is in `src/lib/audit-v2/`: `run.ts` and `checks/` (extended checks, stored in `Audit.extended[]` so the five original checks and their enum stay unchanged), `score.ts`, `psi-metrics.ts`, `crawl.ts`, `compare.ts`, `competitors.ts`, `schedule.ts`. Reports are built from one view model per variant (`src/lib/report/view-model.ts`, `src/components/report/sections.tsx`) and stay server rendered. The crawler and extended checks use the same protected fetcher as the original audit.

Long operations stay request-sized: a crawl advances in 35 s steps through repeated `POST /api/audits/[id]/pages/run` calls with a lock, and PageSpeed and Lighthouse runs each have their own request. Scheduled re-audits run from one daily Vercel cron call to `/api/cron/run-due` (bearer `CRON_SECRET`, at most 3 schedules and 150 s per call) or from Run now; both use the same service. Analytics reads the existing collections (`src/lib/analytics/dashboard.ts`).

What is still not built is listed in [known-limitations.md](known-limitations.md) and [implementation-progress.md](implementation-progress.md).
