# Phase 1: Foundation. Tasks

Dependency ordered. A box is ticked only after the task's own tests pass and `npm run typecheck && npm run lint && npm test` is green. Each task ends in a small commit. "Req" lists traced requirement IDs from `requirements.md`.

- [x] **1.1 Schema additions and indexes** (Req R4, R5, R6, R11, R12, R14.7-9). Extend `Audit` and `User`; add `AgencySettings`, `Notification`, `ActivityLog`, `ApiEvent`. Test: defaults, indexes via `syncAllIndexes`, old-shape docs still validate.
- [x] **1.2 URL normaliser** (R4). `src/lib/url-normalise.ts` plus table tests.
- [x] **1.3 Share gate** (R11). `src/lib/share.ts` plus unit tests; apply to `/r/[slug]`, screenshot route, enquiry route. Test: legacy audit still public; disabled, revoked, expired give the same 404; existing `report-page`, `screenshot`, `enquiry` tests unchanged.
- [x] **1.4 Session versioning and same-origin guard** (R7, R14.2). `sv` claim, `getSession` check, `requireSameOrigin`. Test: old token without `sv` still valid; bump invalidates; existing `auth.test.ts`, `login.test.ts` unchanged.
- [x] **1.5 Login without JavaScript** (R7.7). `POST /api/auth/login-form`, login page `method="post"`. Test: form post, URL clean, rate limit shared.
- [x] **1.6 Activity log, API events, notifications libs** (R10, R12, R14.4). `activity.ts`, `api-events.ts` (with redaction), `notifications.ts` (dedupe). Tests for dedupe and redaction.
- [x] **1.7 Audit services and list API** (R3, R4, R6). `services/audits.ts`, `queries/audits.ts`, `GET /api/audits`, `PATCH|DELETE /api/audits/[id]`, `rerun`, `bulk`, duplicate 409 in POST. Speed route stores `speedScore` and counts and records `ApiEvent`. Tests: pagination, search metacharacters, filters, sorts (null scores last), duplicates, delete rules, auth, origin.
- [x] **1.8 Share API** (R11). `PATCH|POST /api/audits/[id]/share`. Tests for regenerate (old slug 404), expiry boundary, revoke blocks all three public endpoints.
- [x] **1.9 UI primitives** (Dialog, toast, action menu, unsaved-change hook, skeleton in FEAT-003; tooltip `InfoTip` in FEAT-004; the shared table component is consciously dropped: only the audits list is tabular, the leads page and notifications are lists with different columns and actions, so a shared component would add an abstraction with a single user) (R13). Dialog, toast, tooltip, menu, skeleton, table/card. Component tests where logic exists; axe in Playwright later.
- [x] **1.10 App shell** (R1). `dashboard/layout.tsx`, sidebar collapse, drawer, breadcrumbs, account menu, bell with polling, skip link. Existing `/dashboard` and `/dashboard/leads` render inside it.
- [x] **1.11 Notifications API and page** (R12). Routes, history page, preferences, lazy `report_expiring`, hooks in enquiry, audit create and speed routes. Tests: dedupe, mark read, prefs off.
- [x] **1.12 Overview** (R2). `queries/overview.ts` with unit tests for each metric, empty, archived exclusion, time zone month boundary; page, charts with text alternative.
- [x] **1.13 Audits list page** (R3). Filters, sorting, pagination, row actions, bulk, mobile cards, skeleton, empty states.
- [x] **1.14 New audit form with duplicate dialog** (R4). Move `NewAuditForm`, handle 409, open existing / audit anyway / cancel, duplicate configuration prefill.
- [x] **1.15 Audit detail page** (share panel added in FEAT-004) (R5, R6, R11). Checks, speed, screenshot, history, linked leads, notes with unsaved-change guard, share panel, archive/delete dialogs.
- [x] **1.16 Settings: account** (R7). Display name, password change, log out others, `reset-admin-password` CLI with test, `docs/admin-settings.md` recovery section.
- [x] **1.17 Settings: agency and branding** (R8, R9). Forms, validation, logo upload and public logo route, preview, branded public report header and footer (no layout regression). Tests: magic bytes, size, SVG rejected, contrast rule.
- [x] **1.18 Settings: API health** (R10). Health route, usage counts, test buttons with rate limits. Tests with the HTTP boundary faked by a local server, fixtures labelled.
- [x] **1.19 Migration script** (R14.7). `scripts/migrate-phase1.ts` dry-run and apply, idempotent test against a seeded legacy-shaped collection.
- [ ] **1.20 Playwright suite and axe** (PARTLY VERIFIED: `tests/e2e` passes on Chromium, 52 passed and 2 documentation-screenshot tests skipped by design; Firefox and WebKit are configured but cannot launch in this sandbox, so this stays unticked until they have run; no-JS login, expiry, share flows, widths 360 to 1920 and axe are covered on Chromium) (R13, R14.12-13). `qa:dashboard`; Chromium, Firefox, WebKit; widths 360 to 1440; no-JS login; expiry; share flows.
- [x] **1.21 Lighthouse and public report regression** (R11.6, R14.11). Compare with 98/100 performance, 100 accessibility. Record in `docs/lighthouse.md`.
- [x] **1.22 Docs and phase close** . Update README, `docs/{architecture,database,api,user-guide,admin-settings,security,testing,migration-guide,known-limitations,free-tier-limits}.md`, `docs/implementation-progress.md`; screenshots with fixture data only; phase report.
