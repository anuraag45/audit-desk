# Admin settings

Settings live under **Settings** in the sidebar (`/dashboard/settings`). Every settings page and API route checks the session itself, and every write also requires a same-origin request.

## Account (`/dashboard/settings/account`)

- **Email**: shown, not editable here.
- **Display name**: 0 to 60 characters, shown in the account menu.
- **Change password**: needs the current password and the new one twice. Rules: 12 to 72 UTF-8 bytes (bcrypt reads only 72), different from the current password. The strength hint is text (Too short, Fair, Good, Strong), based on length and character variety only. "Show passwords" switches the fields to plain text.
  - A wrong current password answers "Current password is incorrect" and counts as an attempt. Limit: 5 attempts per hour per user (`settings:password:user:<id>`).
  - After a change, `User.sessionVersion` goes up by one. Every other browser is signed out on its next request; this browser gets a fresh cookie.
  - The form has `method="post"` and `action="/api/settings/password"`. Without JavaScript (or before the page has loaded its scripts) the browser posts it itself and the server answers `303` to `/dashboard/settings/account?password=<result code>`. No password ever appears in a URL.
- **Log out other sessions**: bumps `sessionVersion` and re-issues this browser's cookie. Also works as a plain form post.

The login page works the same way: `method="post"` to `/api/auth/login-form`, which shares the rate limits of `/api/auth/login` (10 per 15 minutes per IP and per email) and redirects with a fixed error code (`/login?error=invalid|input|rate`).

## Recovery (lost password)

There is no "forgot password" email and no HTTP recovery endpoint, on purpose. The free plan has no mail service, and a web recovery page would be one more way into the account.

Recovery is an owner-only command run on a machine that has the project and its `.env.local` (or the same environment variables):

```bash
# 1. Put the new password in .env.local for this one run (12 to 72 bytes):
#    ADMIN_PASSWORD=your new password
# 2. Run:
npm run reset-admin-password -- --confirm
# 3. Remove ADMIN_PASSWORD from .env.local again if you do not want it stored.
```

- Without `--confirm` the command refuses and exits with code 2 before connecting to the database.
- The password is read from `ADMIN_PASSWORD` only, never from a command-line argument (arguments end up in shell history and process lists).
- It never prints the password.
- It only updates the existing account named by `ADMIN_EMAIL`; it never creates one (use `npm run seed-admin` for that).
- It bumps `sessionVersion`, so every session is signed out, and writes an activity log entry.
- It uses `MONGODB_URI` from the environment. Check which database that points at before running it.

## Agency (`/dashboard/settings/agency`)

Agency name, contact person, email, phone, WhatsApp, website (http/https only, no credentials in the URL), address, signature (up to 500 characters), currency (fixed ISO 4217 list) and time zone (any IANA zone the server knows). All plain text. Stored in the single `AgencySettings` document (`key: "agency"`). Before anything is saved, the defaults are empty text, `USD` and `UTC`. The time zone decides "this month" on the Overview and how dates are shown on private pages; storage stays UTC.

## Report branding (`/dashboard/settings/branding`)

- **Logo**: PNG, JPEG or WebP, at most 200 KB and 1024 by 1024 pixels. The type is decided from the file's first bytes, not from its name or declared type, so an SVG or HTML file renamed to `.png` is refused. SVG is never accepted (it can carry script). The logo is stored as base64 in `AgencySettings.logo` and served publicly by `GET /api/branding/logo` with `X-Content-Type-Options: nosniff` and a 5 minute cache.
- **Colours**: `#RRGGBB`. The primary colour must have at least 4.5 to 1 contrast against white (WCAG AA); a lighter colour is refused with that reason.
- **Text**: display name, up to 5 contact lines, introduction, footer, call to action label and address (http/https only).
- **Preview**: shows the header and footer with your unsaved text.
- **Public report**: when any branding is set, the report shows a small header (logo, name, introduction) above the existing content and a footer (name, contact lines, call to action, footer text) below it. The rest of the report is unchanged. With no branding set, the report renders exactly as before. Everything is rendered as escaped text.

## Notifications (`/dashboard/settings/notifications`)

One switch per type: new enquiry or lead, audit completed, audit failed, PageSpeed test failed, Gemini draft failed, public report expiring soon. A type that is off is not created at all. See `docs/implementation-progress.md` for de-duplication keys.

## API health (`/dashboard/settings/health`)

- **MongoDB**: live ping with a 3 second timeout, and storage used from `dbStats` when the tier allows it (otherwise "Unavailable").
- **PageSpeed Insights and Gemini**: whether a key is configured (never the key), the Gemini model name, calls in the last 24 hours and 30 days, failures, last success, last failure with a short redacted reason. These counts are **recorded by this app. They are not your provider quota.** Check the provider dashboards for the real quota.
- **Test connection**: one real request per click, which uses free quota. Limited to 3 per hour per provider. Disabled when no key is set.
- Events are kept for 30 days (TTL index on `ApiEvent`).

## Phase 2 close: settings

- **Settings, Outreach**: opt-out line and recently-contacted window (1 to 90 days). **Settings, Do-not-contact list**: add or remove emails and domains. **Settings, Import and export**: CSV.
- Environment: `GEMINI_API_KEY` (optional) and `GEMINI_MODEL` (optional, default `gemini-3.5-flash-lite`; change it if Google renames the model). Without a key, template drafts still work.
- **Gemini usage guard** (app side, not provider quota): 10 Gemini drafts per hour and 40 per day per user, 25 s timeout, up to 2 retries for HTTP 429 or 5xx, quota and timeout shown as a message with the template draft as the fallback. The older lead draft route has its own limit.
