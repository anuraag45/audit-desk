# API (phase 1)

All routes are Next.js route handlers under `src/app/api`. Private routes need the `session` cookie (401 otherwise). State-changing private routes also need a same-origin request (403 otherwise). Errors are JSON `{ "error": "..." }` with no stack traces or secrets. These are internal routes for the dashboard, not a public API.

## Public

| Method and path | Purpose |
|---|---|
| `POST /api/auth/login` | JSON login. 10 attempts per 15 minutes per IP and per email. |
| `POST /api/auth/login-form` | The same login for browsers without JavaScript. Form encoded, answers 303 to the `next` path or `/login?error=invalid\|input\|rate`. |
| `POST /api/auth/logout` | Ends the session. |
| `POST /api/r/[slug]/enquiry` | Visitor enquiry from a public report. 404 when the link is off, revoked or expired. Rate limited. |
| `GET /r/[slug]/screenshot` | Stored screenshot for a report. Same share gate. |
| `GET /api/branding/logo` | The agency logo, `nosniff`, 5 minute cache. |

## Audits (private)

| Method and path | Purpose |
|---|---|
| `GET /api/audits` | List with `q`, `status`, `speed`, `vertical`, `from`, `to`, `archived` (`active`, `archived`, `all`), `sort`, `order`, `page`, `pageSize` (10, 20, 50). |
| `POST /api/audits` | Create and stream an audit. 409 `duplicate` unless `allowDuplicate` is sent. 20 per hour. |
| `GET /api/audits/duplicate?url=` | Duplicate lookup for the new audit form. |
| `GET\|PATCH\|DELETE /api/audits/[id]` | Read, edit name and type, archive, restore, notes, permanent delete (archived only, typed name, refused while a lead or later audit refers to it). |
| `POST /api/audits/[id]/rerun` | New audit of the same site, linked as history. |
| `POST /api/audits/[id]/speed` | Run or retry the PageSpeed test. 30 per hour. |
| `GET\|PATCH\|POST /api/audits/[id]/share` | Read link state; turn on or off, set or clear expiry; `{action: "regenerate"\|"revoke"}`. |
| `POST /api/audits/bulk` | Bulk archive or restore. |

## Leads and notifications (private)

| Method and path | Purpose |
|---|---|
| `GET /api/leads`, `PATCH /api/leads/[id]` | List, status and notes. |
| `POST /api/leads/[id]/draft` | Gemini draft for an existing lead. Nothing is sent. |
| `GET /api/notifications` | Unread count, or `?list=1&page=&pageSize=&unread=1` for history. Also runs the bounded expiry sync. |
| `POST /api/notifications/read` | `{id}` or `{all: true}`. |

## Settings (private)

| Method and path | Purpose |
|---|---|
| `GET\|PATCH /api/settings/account` | Email (read only), display name. |
| `POST /api/settings/password` | Change password (JSON or form post). 5 attempts per hour. |
| `POST /api/settings/sessions` | Log out other sessions. |
| `GET\|PUT /api/settings/agency` | Agency profile. |
| `GET\|PUT /api/settings/branding` | Report branding. |
| `POST\|DELETE /api/settings/branding/logo` | Upload or remove the logo (PNG, JPEG, WebP, 200 KB). |
| `GET\|PUT /api/settings/notifications` | Per-type preferences. |
| `GET /api/settings/health`, `POST /api/settings/health/test` | API health. Test calls use free quota, 3 per hour per provider. |
