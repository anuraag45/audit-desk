# Phase 1: Foundation. Design

Traces to `requirements.md` (R1 to R14). Framework facts were checked against the installed docs in `node_modules/next/dist/docs/app/` (`api-reference/functions/cookies.md`: `cookies()` is async; `getting-started/proxy.md` and `api-reference/file-conventions/proxy.md`: `middleware` is `proxy`; `api-reference/file-conventions/route-segment-config/maxDuration.md`; `api-reference/functions/after.md`).

## 1. Architecture

```mermaid
flowchart LR
  Browser -->|cookie| Proxy[src/proxy.ts cookie redirect only]
  Proxy --> Shell[/dashboard layout: server component/]
  Shell --> Pages[Overview, Audits, Audit detail, Leads, Settings, Notifications]
  Pages --> Queries[src/lib/queries/*: server-only read functions]
  Browser -->|fetch/forms| API[Route handlers: requireSession + requireSameOrigin + Zod]
  API --> Services[src/lib/services/*: write functions + ActivityLog]
  Queries --> DB[(MongoDB)]
  Services --> DB
  Public[/r/slug/] --> Share[src/lib/share.ts: isPubliclyVisible]
  Share --> DB
```

Rules:
- Pages are server components that call `src/lib/queries/*` directly after `getSession()`. Route handlers exist for mutations and for client-side refetch (pagination without full reload is not needed: lists use URL search params and server rendering).
- `src/proxy.ts` stays a cookie presence redirect. It is not a security boundary (unchanged).
- `src/lib/services/*` hold business logic so route handlers stay thin and tests can call them without HTTP.
- No new runtime dependency. UI is Tailwind 4 plus the existing `class-variance-authority`, `clsx`, `tailwind-merge`, Radix checkbox and `motion`. Charts are hand-written SVG/CSS.

## 2. Files

New:
```
src/app/dashboard/layout.tsx                 shell (server) + <ShellClient/> for drawer/collapse
src/app/dashboard/page.tsx                   Overview (replaces current page, keeps NewAuditForm on /dashboard/audits/new)
src/app/dashboard/loading.tsx                skeleton
src/app/dashboard/audits/page.tsx            list
src/app/dashboard/audits/new/page.tsx        new audit form (moved NewAuditForm, adds duplicate dialog)
src/app/dashboard/audits/[id]/page.tsx       detail
src/app/dashboard/notifications/page.tsx
src/app/dashboard/settings/{page,account,agency,branding,health}/...
src/app/dashboard/leads/*                    unchanged, wrapped by the layout
src/app/api/audits/route.ts                  GET list added, POST extended (duplicate check)
src/app/api/audits/[id]/route.ts             PATCH (edit, archive, restore, notes), DELETE
src/app/api/audits/[id]/rerun/route.ts       POST
src/app/api/audits/[id]/share/route.ts       PATCH, POST (regenerate)
src/app/api/audits/bulk/route.ts             POST {action, ids}
src/app/api/notifications/route.ts           GET, PATCH (mark read)
src/app/api/settings/{account,password,sessions,agency,branding,health,health/test}/route.ts
src/app/api/auth/login-form/route.ts         form post fallback, 303
src/app/api/branding/logo/route.ts           public GET
src/components/shell/*  src/components/ui/{dialog,toast,table,skeleton,tooltip,menu}.tsx
src/lib/url-normalise.ts   src/lib/share.ts   src/lib/api-events.ts   src/lib/activity.ts
src/lib/notifications.ts   src/lib/queries/{overview,audits}.ts   src/lib/services/{audits,settings,account}.ts
src/models/{AgencySettings,Notification,ActivityLog,ApiEvent}.ts
scripts/migrate-phase1.ts  scripts/reset-admin-password.ts
```
Modified (additive): `src/models/{Audit,User}.ts`, `src/lib/auth.ts` (session version), `src/lib/api.ts` (`requireSameOrigin`), `src/lib/schemas.ts`, `src/app/r/[slug]/page.tsx` and `screenshot/route.ts`, `src/app/api/r/[slug]/enquiry/route.ts` (share gate and branding), `src/app/api/audits/[id]/speed/route.ts` (store `speedScore`, record `ApiEvent`, create notification), `src/app/api/leads/[id]/draft/route.ts` (record `ApiEvent`), `src/app/login/page.tsx` (post form), `package.json` scripts, `.env.example`.

## 3. Data models and indexes

All additions have defaults, so existing documents stay valid. UTC `Date` everywhere.

### Audit (extend `src/models/Audit.ts`)
| Field | Type | Default | Note |
|---|---|---|---|
| `normalizedUrl` | String | undefined | Set on create. Backfilled by migration. |
| `host` | String | undefined | normalised host, for grouping later |
| `archivedAt` | Date | null | R6 |
| `privateNotes` | String max 5000 | "" | never public (R5.2) |
| `speedScore` | Number 0 to 100 | undefined | set by the speed route from `lighthouseResult.categories.performance.score * 100`, only when PSI returned a number. Legacy audits stay undefined, shown "Not recorded", never guessed from evidence text |
| `failCount`, `passCount`, `unknownCount` | Number | derived on write | denormalised for sorting and rows. Recomputed when a check is updated (speed route) |
| `previousAuditId`, `rootAuditId` | ObjectId ref Audit | undefined | R4 |
| `share.enabled` | Boolean | true | |
| `share.expiresAt`, `share.revokedAt`, `share.regeneratedAt` | Date | undefined | |
| `updatedAt` | Date | via `timestamps: { createdAt: true, updatedAt: true }` | existing schema sets `updatedAt: false`, so older docs lack it. The list shows `updatedAt ?? createdAt` |

Indexes (documented in the model comment, per repo convention):
- `{ archivedAt: 1, createdAt: -1 }`: default list (active, newest).
- `{ normalizedUrl: 1, createdAt: -1 }`: duplicate lookup and history.
- `{ rootAuditId: 1, createdAt: -1 }`: history on the detail page.
- `{ status: 1, createdAt: -1 }`: status filter plus date sort.
- `{ speedScore: 1 }` and `{ failCount: 1 }`: metric sorts.
- Search by name or URL uses an escaped case-insensitive regex. At single-owner volume (hundreds to low thousands of audits) a scan is fine on Atlas Free. A text index is rejected: it would not match substrings of URLs.

### User (extend)
`displayName` String (max 60, default ""), `sessionVersion` Number (default 0), `passwordChangedAt` Date.

### AgencySettings (new, singleton `key: "agency"`, unique)
`name, contactPerson, email, phone, whatsapp, website, address, signature, currency, timeZone`; `branding: { primaryColor, secondaryColor, displayName, contactLines[<=5], footer, introduction, ctaLabel, ctaUrl }`; `logo: { mime, dataBase64, bytes, updatedAt }`; `notificationPrefs: Map<type, boolean>`. Index: `key` unique. Size bounded: logo at most 200 KB.

### Notification (new)
`type, title, body (<=200), href, dedupeKey (unique), createdAt, readAt, expireAt`. Indexes: `dedupeKey` unique; `{ readAt: 1, createdAt: -1 }` (unread count and list); TTL on `expireAt` (set 90 days after `readAt`, absent while unread).

### ActivityLog (new)
`action, targetType, targetId, summary (<=200), createdAt`. Indexes: `{ createdAt: -1 }`, TTL 365 days on `createdAt`. No secrets, no emails of third parties beyond what the target already holds.

### ApiEvent (new)
`provider ("pagespeed"|"gemini"|"mongodb"), ok, httpStatus, reason (<=120, redacted), createdAt`. Indexes: `{ provider: 1, createdAt: -1 }`, TTL 30 days.

### Referential integrity
Mongo has no foreign keys. Services enforce: lead exists for audit blocks delete (R6.3); `previousAuditId` blocks delete (R6.4); all writes go through `services/audits.ts`. Orphan check is added to `scripts/migrate-phase1.ts --verify`.

## 4. API contracts

All private routes: `requireSession()` first, then `requireSameOrigin(req)` for non-GET, then Zod. JSON errors are `{ error: string, issues?: string[] }`. 401 unauthenticated, 400 invalid, 404 unknown id, 409 conflict, 429 rate limited with `Retry-After`.

`GET /api/audits?page=1&pageSize=20&q=&status=&speed=&type=&from=&to=&sort=createdAt|businessName|speedScore|failCount&order=asc|desc&archived=active|archived|all`
-> `200 { items: [{ id, slug, businessName, url, vertical, status, speedState, passCount, failCount, unknownCount, speedScore|null, createdAt, updatedAt, archivedAt|null, shareState: "public"|"disabled"|"expired" }], total, page, pageSize }`. Projection excludes `psi`, `checks.evidence`, `privateNotes`. Date filters are UTC bounds computed from the agency time zone.

`POST /api/audits` body `{ url, businessName, vertical, allowDuplicate?: boolean }`
-> `409 { error: "duplicate", existing: { id, businessName, createdAt, status, slug } }` before any fetch; otherwise as today (201 JSON or NDJSON stream; the stream's `done` event is unchanged). Rate limit unchanged (20/h per user).

`PATCH /api/audits/[id]` body (strict, at least one): `{ businessName?, vertical?, privateNotes?, archived?: boolean, alsoRevoke?: boolean }` -> 200 `{ audit }`.
`DELETE /api/audits/[id]` body `{ confirmName }` -> 204, or 409 with reason (R6).
`POST /api/audits/[id]/rerun` -> 201 `{ id, slug }` (streams like create; reuses `runAuditWithEvents`).
`POST /api/audits/bulk` `{ action: "archive"|"restore", ids: [<=50] }` -> 200 `{ updated: n }`.
`PATCH /api/audits/[id]/share` `{ enabled?, expiresAt?: ISO|null }` -> 200 `{ share, url }`. `POST /api/audits/[id]/share` `{ action: "regenerate" }` -> 200 `{ slug }` (old slug 404s). Revoke is `{ enabled: false }` plus `revokedAt`.

`GET /api/notifications?unread=1&page=` -> `{ unreadCount, items, total }`. `PATCH /api/notifications` `{ id }` or `{ all: true }`.

`GET|PATCH /api/settings/account` (`displayName`); `POST /api/settings/password` `{ currentPassword, newPassword }`; `POST /api/settings/sessions` `{ action: "logout_others" }`; `GET|PATCH /api/settings/agency`; `PUT|DELETE /api/settings/branding/logo` (multipart, one file); `PATCH /api/settings/branding`; `GET /api/settings/health`; `POST /api/settings/health/test` `{ provider }`.

`POST /api/auth/login-form` (form-encoded `email`, `password`): on success `303 /dashboard` plus cookie; on failure `303 /login?error=1` (a fixed flag, never the email or password). Shares the existing login rate limit and generic failure behaviour by calling the same `authenticate()`.

`GET /api/branding/logo` public: 200 image or 404. Exposes only the logo the owner chose to brand reports with.

## 5. Session versioning (R7)

JWT gains claim `sv` (number). `signSession(userId, email, sv = 0)`. `getSession()` after `verifySession()` loads `User.sessionVersion` (`select("sessionVersion").lean()`, one indexed `_id` lookup) and returns null when `(payload.sv ?? 0) !== user.sessionVersion`. Tokens issued before the change have no `sv`, read as 0, and match users with version 0, so no one is logged out by deploying. `verifySession` keeps its signature and tests; the DB comparison lives in `getSession`, which pages and `requireSession` already use. Cost: one extra query per private request (acceptable for a single admin).

## 6. Duplicate normalisation (R4)

`src/lib/url-normalise.ts` exports `normaliseUrl(input: string): string | null` using `new URL()`. Pure and unit tested with the table in R4.5 plus IDN host, uppercase scheme, trailing dot host, default port, repeated slashes (kept as is, not collapsed), encoded characters (kept), empty query and tracking-only query. It does not do DNS and never fetches.

## 7. Migration and compatibility

`scripts/migrate-phase1.ts` (`npm run migrate:phase1 -- --dry-run` default, `--apply` to write):
1. For each Audit lacking `normalizedUrl`: set `normalizedUrl`, `host`, derive `passCount/failCount/unknownCount` from `checks`. Uses `updateOne` with a filter on the missing field so a second run is a no-op and a concurrent change is never overwritten.
2. Never sets `share` (absence means public), never changes `slug`, never touches `checks`, `psi`, `url`.
3. Creates indexes with `syncIndexes` only for the new collections and `createIndexes` for the new Audit indexes (additive, no drop).
4. Prints counts. Refuses to run against a URI that is not given by `MONGODB_URI` and prints only the database name, never the URI.
Until the migration runs, every reader tolerates missing fields: list rows compute counts from `checks` when `failCount` is undefined, the duplicate check falls back to a host regex on legacy rows. Rollback: the new fields are ignored by the previous app version (Mongoose strict mode drops unknown fields on read), so redeploying the old build is safe; nothing needs reverting in the database.

## 8. Components and layout

- `ShellClient` (client): collapse state in `localStorage` (key `ad.nav.collapsed`, read after mount, default expanded, no flash on server render because the width class is set by CSS variable on mount only for the collapsed case), drawer state, notification poll, account menu (a `<details>`-based or button+popover menu with arrow key support), toasts provider.
- Layout at 1280px: 240px sidebar (64px collapsed), top bar 56px with breadcrumbs left and bell, "New audit", account right. Content max width 72rem, 24px padding. At 360px: top bar with menu button, title, bell and account; "New audit" is a floating-free inline button on the page header.
- Audits table: columns Business, Type, Audit status, Speed, Checks (pass/fail/unknown with text), Score, Created, Updated, Actions. Below 768px each row is a card with a "More actions" menu button.
- Status chips reuse the existing `status-chip` visual language (icon plus word plus border style).
- Charts: `src/components/charts/{bars,hbars}.tsx`, server components that emit SVG with `role="img"`, `aria-label`, and a `<details>` data table.
- Dialogs: one `Dialog` component on native `<dialog>` with `showModal()` (focus trap and Escape come from the platform; tested in Chromium, Firefox, WebKit).

## 9. Security design

- `requireSameOrigin(req)`: compares `new URL(origin).host` with the `host` header; falls back to `sec-fetch-site === "same-origin"`; otherwise 403. Applied to all new mutating private routes. The existing login/logout/lead routes are not changed beyond adding it to new routes (existing behaviour is protected by SameSite=Lax and tests).
- Public gate `isPubliclyVisible(audit, now)` in `src/lib/share.ts`: `share?.enabled !== false && !share?.revokedAt && !(share?.expiresAt && share.expiresAt <= now)`. All three public handlers call it and return the same 404 as for an unknown slug, so a revoked link does not reveal that it once existed.
- Branding colours and text are validated and rendered as text or as CSS custom properties set from a validated hex (never string-concatenated into a `style` attribute with free text).
- Logo is served with the stored, allow-listed MIME and `nosniff`. Magic byte check: PNG `89 50 4E 47`, JPEG `FF D8 FF`, WebP `RIFF....WEBP`.
- CSV, outreach and import concerns arrive in phase 2.
- Health errors redacted by `redact(text, secrets[])`.
- Audit log never stores request bodies.

## 10. Failure handling

| Failure | Behaviour |
|---|---|
| Mongo down on a dashboard page | `error.tsx` boundary with Retry; shell still renders (shell makes one count query inside try/catch, badge hidden on failure) |
| One Overview query fails | that card group shows an inline error and Retry (React Suspense plus error boundary per group) |
| Notification poll fails | badge keeps last value, no toast, exponential backoff to 5 min |
| Notification insert fails | logged, never fails the parent request |
| `ApiEvent` insert fails | swallowed, logged |
| Duplicate check query fails | audit creation fails closed with 500 and a retry message (never silently creates duplicates) |
| Logo upload invalid | 400 with a specific message (type, size, dimensions) |
| Session expired | API 401; client shows the expiry dialog and keeps unsaved form text in memory |
| Migration partially run | safe to re-run (filters on missing fields) |

## 11. Testing strategy

Vitest (isolated mongodb-memory-server, labelled fixtures):
- Unit: `normaliseUrl` table, `isPubliclyVisible`, redaction, colour contrast helper, Overview metric functions (including empty and archived cases), query-param parsing for list filters.
- Model: new indexes exist (`syncAllIndexes`), defaults, old-shape documents still validate.
- API (harness): every new route returns 401 without a session and 403 for cross-origin mutations; list pagination, search (incl. regex metacharacters), filters, sorts, bulk; duplicate 409 and allowDuplicate; archive/restore/delete rules; share enable/expire/regenerate/revoke and the three public endpoints; notifications dedupe and read; password change, `sessionVersion` invalidation; logo validation; health redaction.
- Regression: all 388 existing tests unchanged and green.
Playwright (Chromium, Firefox, WebKit; local `next start` against an in-memory Mongo; no production URI): login/logout/expiry, form post without JavaScript keeps the URL clean, overview numbers equal seeded fixture counts, create/search/edit/re-run/retry/share/archive/restore, public/revoked/expired report, drawer and collapse, widths 360/390/768/1024/1280/1440.
axe on each new page. Lighthouse for the public report (mobile and desktop) after share and branding changes. `scripts/` gets `qa:dashboard` (new) that seeds a labelled fixture DB and runs the flows. Fixtures used by tests are marked `FIXTURE` in the business name and never appear in product code.

## 12. Sources

- Vercel Cron Jobs usage and pricing (read 2026-12-30): https://vercel.com/docs/cron-jobs/usage-and-pricing (Hobby: once per day, "within the scheduled UTC hour"; legacy feature, migrating to Schedules). Used in phase 3 design.
- Vercel function duration (read 2026-12-30): https://vercel.com/docs/functions/configuring-functions/duration (Hobby default and maximum 300 s).
- Vercel cron security: https://vercel.com/docs/cron-jobs/manage-cron-jobs (`CRON_SECRET` sent as `Authorization: Bearer`).
- Gemini models and pricing (read 2026-12-30): https://aistudio.google.com/docs/models/gemini-3.5-flash-lite and https://aistudio.google.com/docs/rate-limits . `gemini-3.5-flash-lite` is the model already used by `src/lib/gemini.ts`. Exact free-tier RPM/RPD for a project are shown only in the AI Studio dashboard (https://aistudio.google.com/rate-limit), so the app does not hard-code provider quota; it applies its own conservative limits and records usage.
- Next.js 16 docs shipped in `node_modules/next/dist/docs/app/` (cookies async, proxy, route handlers, `maxDuration`).
