# Phase 1: Foundation. Requirements

Branch: `feature/phase-1-foundation` (from `main` at 88e16da). Scope: brief section 4 plus the shared engineering standards in sections 2, 7 and 8.

Spec gate: pre-approved by the owner's "do not stop" instruction. Recorded in `docs/implementation-progress.md`.

## 0. Starting point (what already satisfies a requirement)

Nothing below is rebuilt. Each phase 1 task extends these.

| Existing capability | Where | Used by |
|---|---|---|
| Single admin, bcrypt hash, HS256 JWT in an httpOnly, SameSite=Lax cookie, 7 day expiry | `src/lib/auth.ts`, `src/models/User.ts`, `scripts/seed-admin.ts`, `src/app/api/auth/{login,logout}/route.ts` | R7, R13 |
| `requireSession()` at the top of every private handler, `getSession()` in pages, `src/proxy.ts` cookie redirect for `/dashboard` | `src/lib/api.ts`, `src/proxy.ts` | R1, all private routes |
| Mongo fixed-window rate limiter with TTL | `src/lib/rate-limit.ts`, `src/models/RateLimit.ts` | R7, R10, R12 |
| Audit pipeline with NDJSON progress stream, 3 outbound fetches through the protected fetcher | `src/lib/audit-runner.ts`, `src/app/api/audits/route.ts`, `src/lib/fetcher/*` | R3, R4, R5 |
| Separate PageSpeed run, `speedState` pending/done/failed | `src/app/api/audits/[id]/speed/route.ts`, `src/lib/psi.ts`, `src/lib/checks/speed.ts` | R3, R5, R10 |
| Server rendered public report at `/r/[slug]` (noindex metadata plus `X-Robots-Tag` header in `next.config.ts`), screenshot route, enquiry route | `src/app/r/[slug]/**`, `src/app/api/r/[slug]/enquiry/route.ts` | R11 |
| Slug: 16 random bytes base64url (22 chars), validated by `slugSchema` | `src/models/Audit.ts`, `src/lib/schemas.ts` | R11 |
| Lead model, lead list page, PATCH route, Gemini draft route (draft text only) | `src/models/Lead.ts`, `src/app/dashboard/leads/**`, `src/app/api/leads/**`, `src/lib/gemini.ts` | R2, R10, R12 |
| Zod input validation and ObjectId regex | `src/lib/schemas.ts` | all |
| Test harness: mongodb-memory-server, route handler harness | `tests/db-helper.ts`, `tests/api/harness.ts` | all |
| QA scripts (Playwright, axe, Lighthouse) | `scripts/report-qa.mjs`, `scripts/clinics.mjs`, `scripts/lighthouse.mjs` | testing |
| Print stylesheet on the report | `src/app/r/[slug]/page.tsx`, `src/app/globals.css` | R11 |

Gaps that phase 1 fills: the dashboard is a single unstyled page (`src/app/dashboard/page.tsx`, 20 recent audits, no layout), there is no audit list, search, archive or duplicate handling, no settings, no share controls (every slug is public forever), no notifications, no `displayName`, and the login form submits through `fetch` only, so a submit before hydration falls back to a GET with the password in the query string.

## 1. Glossary and metric definitions

- **Audit**: one document in `audits`. A re-run creates a new Audit linked to the previous one (`rootAuditId`), so history is kept.
- **Archived audit**: `archivedAt` is set. Hidden from default lists, still public if its share state allows.
- **Counted audit**: not archived.
- **Completed audit**: `status = "complete"`. **Failed**: `status = "failed"`. **Pending**: `status = "pending"`.
- **Unique person in the pipeline**: a Lead and a Prospect that point at the same business domain count once in "people". Phase 1 has only Leads, so the rule is: metrics count Leads. Phase 2 introduces Prospects and adds the rule "a converted prospect counts as its lead, never both" (see phase 2 R6).
- **Conversion rate** = leads with status `won` / leads that left `new` status, over the selected date range, shown with its numerator and denominator. Undefined (shown as "No data") when the denominator is 0.
- **Overdue follow-ups**: phase 1 has no follow-up records. The metric is hidden until phase 2 ships `FollowUp`. It is not shown as 0.

## 2. User stories and requirements

Requirement IDs are referenced by `tasks.md`. EARS keywords: WHEN, WHILE, IF/THEN, WHERE, "THE SYSTEM SHALL".

### R1. App shell

Story: as the owner, I move between sections from one consistent layout on desktop and phone.

1. THE SYSTEM SHALL render every `/dashboard/**` page inside a shared layout with a sidebar, a top bar, breadcrumbs, a page title, an account menu and a "New audit" button.
2. WHEN the viewport is 1024px or wider, THE SYSTEM SHALL show the sidebar expanded, with a toggle that collapses it to icon width. WHEN collapsed, every item SHALL keep an accessible name and a tooltip.
3. WHEN the viewport is narrower than 1024px, THE SYSTEM SHALL hide the sidebar and open it as a drawer from a menu button. The drawer SHALL trap focus, close on Escape, on route change and on backdrop click, and return focus to the menu button.
4. THE SYSTEM SHALL mark the current section with `aria-current="page"` plus a visual indicator that does not rely on colour alone.
5. THE SYSTEM SHALL list only built sections. Phase 1 nav: Overview, Audits, Leads, Settings. Prospects, Follow-ups, Templates and Analytics appear when their phase ships (phase 2 and 3).
6. THE SYSTEM SHALL show an unread notification badge on the bell. WHEN the count is above 99 it SHALL show "99+". The badge SHALL have an `aria-label` with the exact count.
7. WHEN the owner chooses "Log out", THE SYSTEM SHALL call `POST /api/auth/logout`, clear the cookie and go to `/login`.
8. THE SYSTEM SHALL provide a "Skip to content" link as the first focusable element.
9. THE SYSTEM SHALL keep the logo, the product name and the existing teal accent. No gradients, no glass effects, no emoji icons. Icons are inline SVG with `aria-hidden`.
10. Edge: WHEN the session expires while a page is open, the next API call returns 401 and THE SYSTEM SHALL show a dialog "Your session expired" with a sign-in link that returns to the current page (R13).

### R2. Overview

Story: as the owner, I open the app and see what needs attention today from real data.

1. THE SYSTEM SHALL show, for the selected date range: total audits, completed, failed, pending, audits this calendar month (in the agency time zone), leads, new leads, contacted leads, won, lost, and conversion rate (definition in section 1).
2. THE SYSTEM SHALL offer date filters: last 7 days, last 30 days, last 90 days, this month, all time, custom from/to. Default last 30 days. The range is a URL search param so it can be shared and reloaded.
3. Each metric card SHALL have a visible label and a "?" help text with its exact definition.
4. THE SYSTEM SHALL show recent audits (5), recent leads (5), and a recent activity list (10) built from `ActivityLog`.
5. THE SYSTEM SHALL show quick actions: New audit, View leads, Open settings.
6. THE SYSTEM SHALL show two charts: audits per day (bars) and leads by status (horizontal bars). Charts are server rendered SVG or CSS, include a text table alternative (`<details>`), and are not drawn when the range has no data.
7. Archived audits SHALL be excluded from counts unless the filter "include archived" is on.
8. Lead and audit counts SHALL never be summed into one "people" number.
9. WHEN there is no data, THE SYSTEM SHALL show an empty state with the next step (for example "Run your first audit") and SHALL NOT show zero-height charts or invented numbers.
10. IF a query fails, THEN THE SYSTEM SHALL show an inline error with a Retry control for that card group and keep the rest of the page.
11. Overdue follow-ups and upcoming follow-ups appear in phase 2 (not shown, not shown as 0, in phase 1).

### R3. Audits list

Story: as the owner, I find any past audit quickly and act on it.

1. `/dashboard/audits` SHALL list audits with server-side pagination (default 20, allowed 10, 20, 50), total count, and previous/next controls that keep filters.
2. THE SYSTEM SHALL support search by business name or URL (case-insensitive, substring, regex-escaped, max 100 chars).
3. THE SYSTEM SHALL support filters: audit status (pending, complete, failed), speed status (pending, done, failed), business type (`vertical`), date range, and archived (active, archived, all; default active).
4. THE SYSTEM SHALL support sorting by created date, business name, mobile speed score and failed-check count, ascending or descending. Default created desc. Rows with no speed score sort last in both directions.
5. A "Reset" control SHALL clear every filter and the sort. All state lives in URL search params.
6. Each row SHALL show: business name, URL (host and path, truncated with full value in `title`), type, audit status and speed status (as text plus icon, not colour alone), counts of pass, fail and unknown checks, the PageSpeed performance score (0 to 100) or "Not recorded" when the audit has none, created date, last updated date.
7. THE SYSTEM SHALL offer per-row actions: View, Open report, Copy report link, Edit (name, type), Re-run, Retry speed (only when `speedState` is failed or pending), Print, Duplicate configuration (opens the new audit form prefilled), Archive or Restore, Delete.
8. THE SYSTEM SHALL support bulk archive and bulk restore for the selected rows on the current page. "Select all on page" SHALL announce the count.
9. Delete: see R6.
10. On widths below 768px, THE SYSTEM SHALL render rows as cards with an actions menu button (minimum 44 by 44 px target).
11. WHILE data loads, THE SYSTEM SHALL show a skeleton of the table. WHEN there are no results, THE SYSTEM SHALL say whether filters caused it and offer Reset.
12. API contract in `design.md` section 4.

### R4. Duplicate detection and re-audits

1. THE SYSTEM SHALL compute `normalizedUrl` for every audit: lowercase host, strip a single leading `www.`, drop default ports, drop the fragment, drop trailing slashes from the path (keeping `/` for the root), remove tracking parameters (`utm_*`, `gclid`, `fbclid`, `msclkid`, `mc_cid`, `mc_eid`, `_ga`, `igshid`, `yclid`), and sort the remaining parameters. Subdomains other than `www` and paths stay distinct.
2. WHEN the owner submits the new audit form and an active audit with the same `normalizedUrl` exists, THE SYSTEM SHALL respond `409` with the most recent match (name, created date, status, report link) before running any fetch, and the form SHALL offer Open existing, Audit anyway and Cancel.
3. WHEN the owner chooses "Audit anyway" (`allowDuplicate: true`), THE SYSTEM SHALL create a new Audit with `rootAuditId` set to the oldest matching audit and `previousAuditId` set to the most recent one. History is never overwritten.
4. WHEN the owner chooses Re-run on an audit, THE SYSTEM SHALL create a new Audit with the same URL, name and type, linked as in item 3.
5. Edge: `http://Example.com/`, `https://www.example.com`, `https://example.com/?utm_source=x` all match. `https://blog.example.com` and `https://example.com/shop` do not match `https://example.com`.
6. Edge: audits created before phase 1 have no `normalizedUrl`. THE SYSTEM SHALL backfill them with `scripts/migrate-phase1.ts` and, until then, compute the value on read in the duplicate check by also querying legacy rows with a regex on `url` (see design section 7).

### R5. Audit detail

1. `/dashboard/audits/[id]` SHALL show: business info (name, URL, final URL, type), audit status and speed status, every check with status, evidence and recommendation, speed metrics (score, LCP from the speed check evidence), the stored screenshot when `Audit.psi` has one (served through the existing screenshot route), the history of audits for the same `rootAuditId`, linked leads, private notes, sharing controls, and Re-audit and Retry speed actions.
2. Private notes SHALL be stored in `Audit.privateNotes`, edited with a separate PATCH, and SHALL never be selected by the public report page, the screenshot route or the enquiry route. A test SHALL assert that the public page HTML does not contain a note string.
3. WHEN a check status is `unknown`, THE SYSTEM SHALL label it "Could not verify" and SHALL NOT count it as failed anywhere.
4. Unsaved edits to notes or the edit form SHALL trigger a `beforeunload` warning and a confirm dialog on in-app navigation (R13).
5. Linked leads SHALL be listed with status and a link to the lead (phase 2 adds prospects).

### R6. Archive, restore and delete

1. Archive sets `archivedAt = now`. Restore clears it. Neither changes share state, leads, screenshots or history. This is deliberate: a report link a client already has keeps working unless the owner revokes it (R11).
2. Archived audits SHALL be excluded from Overview counts and the default audits list and SHALL stay reachable by direct URL and through the "archived" filter.
3. Permanent delete SHALL only be offered for archived audits, SHALL require typing the business name in a confirm dialog, and SHALL be refused with `409` when any Lead references the audit ("N leads are linked. Archive instead or merge/remove the leads first"). It SHALL write an `ActivityLog` entry containing the business name and URL (not the screenshot).
4. Deleting an audit that is the `previousAuditId` of another SHALL be refused with `409` (history chain stays intact).
5. Nothing in phase 1 deletes leads. No cascade deletes.
6. Bulk operations are archive and restore only.

### R7. Settings: account

1. THE SYSTEM SHALL show the account email (read only) and an editable display name (1 to 60 chars, default empty).
2. Password change SHALL require the current password, a new password of 12 to 72 UTF-8 bytes (same rule as `scripts/seed-admin.ts`), different from the current one, entered twice, with a show/hide toggle and a strength hint (length and character variety, text not colour).
3. WHEN the password changes, THE SYSTEM SHALL increment `User.sessionVersion`, set a fresh cookie for the current browser, and invalidate every other session.
4. THE SYSTEM SHALL provide "Log out other sessions" that increments `sessionVersion` and re-issues the current cookie.
5. Rate limits: 5 password change attempts per hour per user, `settings:password:user:<id>`.
6. Recovery: no email infrastructure exists on the free tier, so recovery SHALL be an owner-only CLI `npm run reset-admin-password` (reads the new password from the `ADMIN_PASSWORD` env var or a hidden prompt, requires `.env.local` access, never takes a password as an argument, increments `sessionVersion`). No HTTP recovery endpoint SHALL exist. The reason is documented in `docs/admin-settings.md`.
7. Credentials SHALL never reach a URL query string, even before hydration: login, password change and any other credential form SHALL use `method="post"` with an `action` that points at a route handler accepting form-encoded input and answering `303`. The client script upgrades the form to `fetch`. A test posts the form without JavaScript and checks the URL stays clean.
8. IF the current password is wrong, THEN THE SYSTEM SHALL answer 400 with the generic message "Current password is incorrect" and count the attempt.

### R8. Settings: agency profile

1. Fields: agency name, logo (R9), contact person, email, phone, WhatsApp, website, address, signature (plain text, max 500), currency (ISO 4217 from a fixed list), time zone (IANA, validated with `Intl.supportedValuesOf("timeZone")`).
2. Stored in a single `AgencySettings` document (`key: "agency"`). Reading when none exists returns documented defaults (empty strings, currency `USD`, time zone `UTC`), not an error.
3. All text is validated with Zod (lengths, email, URL http/https only, phone digits and `+ ( ) - .` only), stored as plain text and rendered escaped.
4. The time zone SHALL drive "this month" in Overview and date display on private pages. Storage stays UTC.

### R9. Settings: report branding

1. Fields: logo, primary colour (hex), secondary colour (hex), display name, contact lines, report footer text, introduction text, call to action label and URL.
2. Colours SHALL be validated as `#RRGGBB`. THE SYSTEM SHALL reject a primary colour whose contrast against white is below 4.5:1 and say why.
3. Logo upload: PNG, JPEG or WebP only (SVG rejected: script risk), at most 200 KB, checked by magic bytes and size, dimensions up to 1024 by 1024, stored as a base64 data string in `AgencySettings.logo` with its MIME type. Served from `GET /api/branding/logo` (public, because the public report needs it) with `Content-Type` set from the stored MIME, `X-Content-Type-Options: nosniff`, and `Cache-Control: public, max-age=300`. Rationale: Vercel's file system is read-only and a blob service would be extra infrastructure; one 200 KB document is within Atlas Free limits (R14).
4. THE SYSTEM SHALL show a live preview of the branded report header before saving.
5. WHERE branding is set, the public report SHALL show the agency name and logo in its header and footer without changing the existing report layout or removing the existing identity; WHERE not set, the report renders exactly as today.
6. Text fields are plain text. No HTML.

### R10. Settings: API health

1. THE SYSTEM SHALL show MongoDB, PageSpeed Insights and Gemini sections.
2. MongoDB: status from a live `db.admin().ping()` on page load (with a 3 s timeout), database storage used from `dbStats` when the Atlas tier allows it, otherwise "Unavailable".
3. PageSpeed and Gemini: configured yes/no (key present, never the key), the configured model (Gemini: `GEMINI_MODEL` constant), app-recorded call counts for the last 24 hours and 30 days, last success time, last failure time and a short, redacted failure reason. Labelled "Recorded by this app. This is not your provider quota."
4. Recording: `ApiEvent` documents written by `src/lib/api-events.ts`, called from the speed route (PSI) and the draft route (Gemini). A failure to record SHALL NOT fail the calling request.
5. THE SYSTEM SHALL provide a "Test connection" button per provider. Gemini and PSI tests are explicit owner actions, rate limited to 3 per hour each, and count against free quota; the button text says so.
6. Error messages are redacted: any substring that equals a configured secret value or matches `key=...` is removed before storage.
7. Retention: `ApiEvent` rows expire after 30 days through a TTL index.

### R11. Sharing

1. Each audit SHALL have share state: `enabled` (default true for all existing audits), optional `expiresAt`, `revokedAt`, `regeneratedAt`.
2. THE SYSTEM SHALL provide: copy link, open, native share (Web Share API when available), print/PDF (opens `/r/[slug]` and calls print), preview (opens the public page in a new tab labelled preview, which does not count as a view in phase 2 analytics), enable/disable, set or clear expiry, regenerate link, revoke.
3. Regenerate SHALL replace `slug` with a new 16 byte base64url value, so the old URL stops resolving. Revoke SHALL set `enabled = false` and `revokedAt`.
4. WHEN a report is disabled, revoked or expired, THE SYSTEM SHALL answer 404 (same body as an unknown slug) on `/r/[slug]`, `/r/[slug]/screenshot` and `POST /api/r/[slug]/enquiry`. Private routes keep working for the owner.
5. WHEN no share state is stored (every pre-existing audit), the report SHALL behave exactly as today (public).
6. THE SYSTEM SHALL keep reports readable without JavaScript, `noindex,nofollow` (already in place), printable and usable from 360px, and SHALL NOT regress the Lighthouse baseline (98 mobile / 100 desktop performance, 100 accessibility).
7. Expiry SHALL be compared in UTC at request time, never by a background job.
8. An archived audit stays public unless revoked or expired (R6.1), and the archive confirm dialog SHALL say so and offer "Also revoke the public link".

### R12. Notifications

1. Types in phase 1: `enquiry` (a new Lead from the public form), `audit_completed`, `audit_failed`, `speed_failed`, `gemini_failed`, `report_expiring` (within 48 hours). Phase 2 adds follow-up types, phase 3 adds scheduled audit failure.
2. THE SYSTEM SHALL store notifications in `Notification` with `readAt`, `dedupeKey` (unique) and a link to the target.
3. De-duplication: creating a notification with an existing `dedupeKey` is a no-op. Keys: `enquiry:<leadId>`, `audit_completed:<auditId>`, `speed_failed:<auditId>:<yyyy-mm-dd>`, `report_expiring:<auditId>:<expiresAt ISO>`.
4. `GET /api/notifications` returns the unread count and a page of items. The shell polls the count every 60 seconds while the tab is visible (`document.visibilityState`) and on focus. No websockets, no paid real-time.
5. Mark one read, mark all read, view history (page `/dashboard/notifications`, newest first, paginated).
6. Preferences: per-type on/off stored in `AgencySettings.notificationPrefs`. A disabled type is not created.
7. `report_expiring` SHALL be generated lazily when the owner loads the shell (no cron needed in phase 1). Documented limitation: no notification while the owner is away.
8. Retention: read notifications older than 90 days expire through a TTL index on `expireAt` set when marked read.

### R13. Usability and quality

1. Skeletons for list and overview loading (`loading.tsx` plus Suspense).
2. Toasts in an `aria-live="polite"` region, dismissible, 5 s default, errors do not auto-dismiss.
3. Dialogs use the native `<dialog>` or an equivalent that traps focus, labels itself, closes on Escape and returns focus.
4. Empty states for every list, each with a next action.
5. Field validation shows messages next to the field, linked with `aria-describedby`, and a summary at the top of long forms.
6. Errors have a plain message and a Retry where retrying helps. Raw error text from providers is never shown.
7. Session expiry: see R1.10.
8. Unsaved-change warnings: forms with edits track a dirty flag.
9. Keyboard: every control reachable, visible focus ring (existing teal), no keyboard traps, tooltips open on focus and hover and close on Escape.
10. Tables become cards below 768px. Target size at least 24 by 24 CSS px, 44 by 44 for primary mobile actions (WCAG 2.2 AA 2.5.8).
11. `prefers-reduced-motion` disables non-essential motion.
12. Dark mode is out of scope for phase 1 (brief: last).

### R14. Non-functional requirements

**Security**
1. Every new private route handler and page SHALL authenticate independently with `requireSession()` / `getSession()`.
2. Mutations from the browser SHALL be same-origin only: THE SYSTEM SHALL check the `Origin` header against the request host for non-GET private routes (CSRF defence in depth on top of SameSite=Lax) in `src/lib/api.ts` as `requireSameOrigin(req)`. Missing `Origin` on a form post falls back to `Sec-Fetch-Site: same-origin`. Requests with neither are refused.
3. All inputs parsed with Zod, ObjectId regex, string length caps. Output is escaped by React. No `dangerouslySetInnerHTML` with stored text.
4. Sensitive actions (password change, log out others, revoke, regenerate, permanent delete, settings change) SHALL write `ActivityLog` entries (actor, action, target, UTC time, no secrets).
5. `src/lib/fetcher`, its tests, existing auth behaviour and rate limits SHALL NOT be weakened. No check module and no check test changes.
6. Secrets stay in `.env.local` and Vercel env; `.env.example` is the only committed template.

**Compatibility and data**
7. Every schema change is additive with defaults. Old documents validate and render. `scripts/migrate-phase1.ts` is idempotent, dry-run by default, never deletes or overwrites a non-empty field.
8. No document grows without bound: notes capped at 5000 chars, `ActivityLog` and `ApiEvent` have TTL, logo capped at 200 KB, no screenshot is copied.
9. Indexes for every list query (design section 3).

**Free tier**
10. No paid service. Polling at 60 s with a single indexed count query. All pages work on Vercel Hobby function limits (Fluid compute default and maximum 300 s on Hobby; existing routes keep `maxDuration = 60`). Atlas Free (512 MB) usage is displayed in Settings.

**Performance**
11. Public report performance and accessibility stay at or above the baseline. The public report SHALL NOT import any dashboard client code. Dashboard pages use server components and keep client components to the shell, forms and menus.

**Accessibility**
12. WCAG 2.2 AA. axe finds no violations on every new page at 360, 768 and 1280px. Status never by colour alone.

**Testing** (see `design.md` section 9)
13. New unit, model, API, auth, validation and pagination tests. Playwright flows on Chromium, Firefox and WebKit against an isolated database. Existing 388 tests stay green and unchanged.

## 3. Out of scope for phase 1

Prospects, outreach, templates, follow-ups, analytics page, CSV, scheduling, new checks, comparison, dark mode. Their nav entries are hidden.

## 4. Open questions for the owner

None blocking. Assumptions made (revisit on request): single time zone for the agency, archive keeps the public link alive, permanent delete only after archive and never with linked leads.
