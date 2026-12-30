# Security

Sections were added per phase; later sections extend or replace earlier ones where they say so.

## Review checklist and result

Phase 1 review, December 30, 2026. Method: read every route handler and page, plus the browser suite in `tests/e2e`.

| Area | Result |
|---|---|
| Every private page authenticates itself | Yes. All `src/app/dashboard/**/page.tsx` call `getSession()` (the settings index only redirects). `src/proxy.ts` is a convenience redirect, not the check. |
| Every private API authenticates itself | Yes. All handlers except the public list below call `requireSession()`. e2e test "private pages and APIs refuse a visitor without a session" asserts 401. |
| Same-origin on mutations | Fixed in this review: `POST /api/audits`, `POST /api/audits/[id]/speed`, `PATCH /api/leads/[id]` and `POST /api/leads/[id]/draft` did not call `requireSameOrigin()`. They do now. e2e test "every state-changing private API refuses another origin" posts a foreign `Origin` to 20 mutating routes and expects 403. Unit tests send `Sec-Fetch-Site: same-origin`. |
| Public routes | Login (rate limited), logout, enquiry (rate limited, share gated), report, screenshot (share gated, rate limited), branding logo. None return private data; private notes never reach the report HTML (tested). |
| Secrets in logs and responses | No `console` call prints a key, password or token. Activity and API-event text passes through `redactSecrets`. Health responses carry only "configured: yes or no". Tests check no key value appears. The e2e server starts with empty PageSpeed and Gemini keys. |
| Credentials in URLs | Login and password change use `POST`; the no-JavaScript paths redirect to clean URLs. e2e tests record every request and navigation URL and search them for the credential values. |
| Open redirect | `next` is accepted only for `/dashboard` paths (`safeNextPath`). e2e test with an external `next`. |
| Uploads | Logo type is decided from magic bytes, not name or declared type. PNG, JPEG, WebP only, 200 KB, 1024 by 1024. SVG and renamed HTML refused. Served with `nosniff`. |
| Output encoding | Branding text, notes and business names are rendered as escaped React text. No remote HTML is rendered. |
| Protected code | `src/lib/fetcher` and its tests are unchanged. |

## Sessions and passwords

HS256 JWT in an HTTP-only cookie. `User.sessionVersion` is checked on every request; a password change or "Log out other sessions" bumps it. Passwords are hashed with bcrypt (12 to 72 bytes accepted). Login: 10 attempts per 15 minutes per IP and per email. Single admin: no registration route. Recovery is the owner-only CLI described in [admin-settings.md](admin-settings.md).

## Rate limits (fixed window, MongoDB)

| Action | Limit |
|---|---|
| Login | 10 per 15 min per IP and per email |
| Create audit | 20 per hour per user |
| Speed test | 30 per hour per user |
| Gemini draft | 20 per hour per user |
| Password change | 5 per hour per user |
| Health test calls | 3 per hour per provider |
| Enquiry | 5 per hour per IP, 20 per day per report |
| Screenshot | 30 per minute per IP |
| CSV export | 10 per hour per user |
| CSV import preview / commit | 30 / 5 per hour per user |

IP addresses come from `x-forwarded-for`, which is only trustworthy behind Vercel's proxy.

## Known gaps

- No CSRF token. Protection is cookie plus `Origin` and `Sec-Fetch-Site` checks. `POST /api/auth/logout` does not check the origin (logout CSRF only ends the session).
- Rate-limit IPs are spoofable when the app is not behind a trusted proxy.
- Branding logo and notes are stored unencrypted in MongoDB.

## Report view counting and privacy (phase 2)

- Where: `src/app/r/[slug]/page.tsx` calls `trackReportView()` after the visibility check, which schedules one write with `after()` (it runs after the response, so it cannot slow or break the page). Every error is swallowed. A revoked, disabled or expired report records nothing.
- What is stored (`ReportView`): audit id, UTC day, a 16 hex character visitor token, a load count, first and last time. **No IP address, no user agent text, no cookie.** The token is `HMAC-SHA256(day, ip, user agent)` with a key derived from `AUTH_SECRET` (`HMAC(AUTH_SECRET, "report-view-v1")`, so the session key is not used directly). Because the day is in the input, the token changes daily and visits cannot be followed across days.
- Excluded: known crawlers, link previews, monitors, headless tools and a missing user agent (`src/lib/analytics/bots.ts`, best effort), and any request that carries a validly signed session cookie (the owner previewing).
- Retention: TTL index on `at`, **400 days**. Rows are one per visitor token per audit per day, so storage is bounded.
- Wording: the dashboard labels every figure an estimate and never states that a person viewed. Counts start when the feature was deployed.

## CSV (phase 2)

- Export (`GET /api/export/[type]`): session required, 10 per hour per user, at most 5000 rows, UTF-8 with BOM, dates in UTC. Cells starting with `=`, `+`, `-`, `@`, tab or CR get a leading apostrophe. Never exported: password hashes, sessions, `psi` data and screenshots, erased records, the link of a report that is not publicly visible, and private notes (included only with `?notes=1`).
- Import (`/api/import/preview`, `/api/import/commit`): session and same-origin required, 2 MB and 1000 rows and 50 columns, UTF-8 only, binary and malformed files rejected with a line number. Cells that still start with a formula character after the export apostrophe is undone are rejected (a `+` phone number is allowed). Preview writes nothing. Commit needs `confirm: true` and the exact importable row count of the preview, and re-validates the file on the server, so a stale or edited preview cannot import more. Duplicates (email, website domain, phone) and do-not-contact matches are skipped. Imported rows get `source: "import"` and never trigger outreach or audits. 30 previews and 5 commits per hour per user.
- The own parser and writer are in `src/lib/csv.ts` (RFC 4180, no dependency).

## Personal data export and erase

`GET /api/prospects/[id]/data-export` and `GET /api/leads/[id]/data-export` return one JSON file with everything stored about the person (record, communications, follow-ups, drafts), and write an `ActivityLog` entry without personal data. **Delete personal data** (typed confirmation) removes names, contact details, notes, communications, follow-ups and drafts, keeps a minimal shell and a hashed do-not-contact entry, and writes an `ActivityLog` entry. Lead status, deal value and currency stay, so pipeline totals do not change.

## Phase 2 review (December 30, 2026)

| Area | Result |
|---|---|
| Private routes authenticate | Checked with a script over every `src/app/api/**/route.ts`: all call `requireSession`, `authorise` or `getSession` except login, login-form, logout, the enquiry route and the branding logo, which are public on purpose. Every handler that changes data checks same-origin (`authorise(req, true)` or `requireSameOrigin`) except login, login-form, logout and the public enquiry. All dashboard pages call `getSession()` except the settings index (a redirect). e2e (`98-outreach`, `95-prospects`, `99-data`) fetch private pages and APIs without a session and expect 401 or a login redirect. |
| Nothing auto-sends | No code path sends mail. The app builds a `mailto:` link only after approval, and your mail app sends. `mailto` builder refuses header injection (tests). |
| CSV injection | Export neutralises cells starting with `=`, `+`, `-`, `@`, tab or CR. Import rejects such cells (except a `+` phone number). `tests/csv.test.ts`, `tests/api/csv-import-export.test.ts`, e2e `99-data`. |
| Prompt injection | Gemini receives only verified structured findings and fixed fields, never HTML; business-controlled text is wrapped as untrusted data; output is scanned for guarantees, invented claims and forbidden phrases. `tests/outreach/prompt-guard.test.ts`. This lowers the risk, it cannot remove it: you review every draft. |
| Suppression bypass | `tests/suppression-bypass.test.ts` tries other case, spaces, `+tag`, subdomain addresses, a subdomain audit, a look-alike domain, a lead whose prospect is do-not-contact and an erased (hashed) address. All blocked except the look-alike domain, which is correctly allowed. **Found and fixed:** a `+tag` address was not matched by a listed plain address. **Still possible:** a different address for the same person, or a listed `+tag` address checked against the plain form; the list matches what you typed plus the plain form of the address being checked. If the list check itself fails the server refuses (fail closed). |
| Report views | No raw IP or user agent stored; 400 day TTL. |
| Gemini key | Server-side only, fixed host, never in responses or logs (redaction tested). |

## Phase 3 part C

- `/api/cron/run-due` is the only route without a session. It accepts a bearer token that is hashed and compared with `timingSafeEqual`, refuses when `CRON_SECRET` is unset, ignores query strings and cookies, and returns counts only. Tests: missing, wrong, truncated, longer, wrong scheme, query-string secret, unset secret.
- Schedule routes use `requireSession` and `requireSameOrigin`, Zod with `.strict()`, and share the audit rate limit for Run now. Scheduled audits go through `runAuditWithEvents` and therefore `fetchSafe`; `src/lib/fetcher` is unchanged.
- Report variants are built by one pure function (`src/lib/report/view-model.ts`). The public input type has no field for private notes or values; they enter only through a separate argument and only for the `internal` variant, which is served from a session-checked page. Tests plant sentinel strings and check the model, the rendered HTML of every public variant and the public route.
- Error text stored on schedules passes through the existing secret redaction and is capped at 200 characters.
