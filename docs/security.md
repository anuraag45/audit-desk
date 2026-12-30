# Security (phase 1)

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

IP addresses come from `x-forwarded-for`, which is only trustworthy behind Vercel's proxy.

## Known gaps

- No CSRF token. Protection is cookie plus `Origin` and `Sec-Fetch-Site` checks. `POST /api/auth/logout` does not check the origin (logout CSRF only ends the session).
- Rate-limit IPs are spoofable when the app is not behind a trusted proxy.
- Branding logo and notes are stored unencrypted in MongoDB.
