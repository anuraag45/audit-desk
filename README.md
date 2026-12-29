# audit-desk

Internal tool for a small web-services business. Staff enter a dental clinic's website, the app runs five checks, saves the audit and produces a public, unguessable, print-friendly report link. The clinic can send an enquiry. Staff manage leads and can generate an outreach **draft** (never sent automatically).

Stack: Next.js 16 (App Router, Cache Components), React 19, TypeScript strict, Mongoose 9 / MongoDB, Zod 4, jose (JWT), bcryptjs, parse5, Tailwind 4, Vitest.

> Next.js 16 differs from older versions. See `AGENTS.md` and `node_modules/next/dist/docs/` before changing framework code.

## Setup (local)

```bash
npm install
cp .env.example .env.local      # fill in values, never commit this file
npm run seed-admin              # creates the only admin account, writes ADMIN_PASSWORD into .env.local
npm run dev                     # http://localhost:3000/login
```

There is no signup route. The seed script is the only way to create a user.

Local database without Atlas: run a `mongodb-memory-server` instance on a fixed port and point `MONGODB_URI` at it (for example `mongodb://127.0.0.1:27555/audit-desk`). Data disappears when it stops.

Checks: `npm run typecheck && npm run lint && npm test && npm run build`.

## Environment variables

| Name | Required | Purpose |
|---|---|---|
| `MONGODB_URI` | yes | MongoDB connection string (Atlas in production). |
| `AUTH_SECRET` | yes | At least 32 random chars. Signs the HS256 session JWT. |
| `ADMIN_EMAIL` | for seeding | Email of the admin account created by `npm run seed-admin`. |
| `ADMIN_PASSWORD` | local only | Written by the seed script into `.env.local`. Not needed on Vercel. |
| `PAGESPEED_API_KEY` | optional | Without it PageSpeed Insights is rate-limited and often answers 429 (speed then shows "Could not verify"). |
| `GEMINI_API_KEY` | optional | Without it the outreach draft endpoint answers "not configured". |

Env is validated by Zod in `src/lib/env.ts`, lazily, so `next build` works without secrets.

## Architecture

```mermaid
flowchart LR
  Staff[Staff browser] -->|session cookie| Dash[/dashboard/]
  Dash -->|POST /api/audits| API[Route handlers]
  API --> Runner[audit-runner]
  Runner -->|3 requests| Fetcher[SSRF-safe fetcher]
  Fetcher --> Site[(Clinic website)]
  Runner --> Checks[Pure checks]
  API -->|POST /api/audits/id/speed| PSI[PageSpeed Insights v5]
  API --> DB[(MongoDB Atlas)]
  Client[Clinic visitor] -->|/r/slug| Report[Public report page]
  Report --> DB
  Client -->|POST /api/r/slug/enquiry| API
  Dash -->|POST /api/leads/id/draft| Gemini[Gemini API]
```

- `src/lib/fetcher`: the only code that requests customer-supplied URLs.
- `src/lib/checks`: pure functions of already-fetched data, `{id, status: pass|fail|unknown, evidence, recommendation, service}`.
- Speed is a separate request (PSI takes 10 to 30 s). The audit is saved first with speed "pending".
- Every protected handler calls `requireSession()` itself. `src/proxy.ts` only redirects `/dashboard` as a convenience.

## SSRF design (customer-supplied URLs)

1. Zod accepts only `http`/`https`, ports 80/443, no credentials in the URL.
2. DNS is resolved once per hop (`lookup all:true`). Every returned address must be public. Loopback, private, link-local (incl. 169.254.169.254), CGNAT, multicast, reserved, unspecified and IPv4-mapped IPv6 addresses are rejected. Odd host forms (octal, hex, decimal, leading zeros) are rejected. One bad address rejects the whole answer.
3. The socket connects to the validated IP through a custom `lookup`, so there is no second DNS lookup to rebind. Host header, TLS SNI and certificate verification still use the original hostname.
4. Redirects (max 3) are re-validated and re-resolved. https to http downgrades are refused.
5. Limits: 5 s connect, 15 s total, 2 MB cap on decoded bytes (gzip/deflate/br), text content types only, clear `AuditDeskBot/1.0` User-Agent. The body is parsed as text with parse5 and never executed.
6. Tests inject DNS and connect hooks via `fetchSafeWith`. Production calls `fetchSafe`, which has no bypass.

## Indexes and why they exist

| Collection | Index | Why |
|---|---|---|
| User | `email` unique | Login lookup, and no duplicate accounts. |
| Audit | `slug` unique | Public report lookup by slug, and no two audits can share a link. |
| Audit | `createdAt: -1` | Dashboard lists newest audits without an in-memory sort. |
| Lead | `auditId` | Find the leads of one audit. |
| Lead | `{status: 1, createdAt: -1}` | Pipeline view "leads in status X, newest first" from one index. The unfiltered list sorts in memory, fine at this size. |
| RateLimit | `key` unique | One counter row per key, atomic upsert. |
| RateLimit | `expiresAt` TTL (0 s) | Mongo deletes finished windows itself. The code also checks `expiresAt` because the TTL monitor runs about once a minute. |

## X-ray viewer (report page)

The report shows a phone screenshot with a draggable divider (plain page on the left, outlines of the elements PageSpeed Insights pointed at on the right) only when a screenshot was really stored with the audit (`Audit.psi`, see `src/lib/psi.ts`). Otherwise there is no viewer and the Findings list is the primary list.

- Positions come only from Lighthouse `boundingRect` values of whitelisted audits (`src/lib/report/xray.ts`), divided by the full-page screenshot size. A failed check without a position goes to the "Not found on the page" tray, a check that could not be verified goes to "Could not verify". Nothing is invented or defaulted. The "final-screenshot" has no coordinates, so with only that image nothing is pinned.
- The image is served by `GET /r/[slug]/screenshot?kind=full|final` (jpeg, png and webp only, never svg). The report page drops the base64 inside MongoDB and keeps two flags.
- Field names were read from the Lighthouse types (`lhr.d.ts`), not from the PSI reference page, which lists `audits.(key).details` as freeform. **Live PSI output could not be confirmed: there is no `PAGESPEED_API_KEY` and keyless PSI returns HTTP 429.** The shape was checked against a real local Lighthouse 13.9.1 run (`docs/lighthouse/report-mobile.json`).
- Motion: `motion/mini` `animate` (WAAPI) sweeps the divider in once, when the viewer first scrolls into view, unless `prefers-reduced-motion: reduce` is set (then it starts at rest). Any key press or touch stops the sweep.
- **How the X-ray was exercised: only with a local dev fixture.** `npm run dev-seed-xray-demo` (refuses any `MONGODB_URI` that is not 127.0.0.1/localhost) inserts "DEV DEMO (local Lighthouse run of this app, not a clinic)" built from the real Lighthouse file above, with the real check functions. That run's speed check passes, so no pin appears by default. `npm run dev-seed-xray-demo -- --pretend-speed-fails` overwrites only the speed status with "fail" and labels the evidence "DEV DEMO OVERRIDE", to look at a pin. No real clinic screenshot has been seen.

## Wording policy

- Say "not found by our crawler", never "you don't have".
- `unknown` means we could not verify (fetch failed, PSI unavailable). It is never turned into `fail`.
- Never promise rankings or that AI tools will recommend a clinic. AI crawler access is shown as information only (search crawlers and training crawlers listed separately).
- Reports state that the crawler does not run JavaScript, so script-added content may be missed.
- Outreach drafts use only failed checks, with fixed labels and recommendations (not site text), and are shown for human editing and approval. Nothing sends email.

## Deploy to Vercel + Atlas (steps for the owner, NOT done)

No deployment exists. Nothing was deployed because the build environment has no Vercel login or Atlas URI.

1. Atlas: create a cluster, a database user (readWrite on `audit-desk`), and under Network Access allow `0.0.0.0/0` (Vercel has no fixed egress IPs on the free plan). Copy the `mongodb+srv://...` URI.
2. `npm i -g vercel`, then `vercel login`, then `vercel link` in this folder.
3. Add env vars (Production and Preview) with `vercel env add NAME`: `MONGODB_URI`, `AUTH_SECRET` (for example `node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"`), `PAGESPEED_API_KEY`, `GEMINI_API_KEY`, `ADMIN_EMAIL`.
4. Create the admin once from your machine: put the Atlas URI and `ADMIN_EMAIL` in `.env.local` and run `npm run seed-admin`. Save the generated `ADMIN_PASSWORD` in a password manager, then point `MONGODB_URI` back to a local DB if you use one for development.
5. `vercel deploy --prod`, then open `/login`.
6. Route runtime is Node.js (the default, and Mongoose needs it). The speed and draft routes export `maxDuration = 60`. Hobby plans may cap this lower, so check your plan's limit. No `vercel.json` is needed.

## Known limitations

- The crawler reads server HTML only. JS-rendered content (chat widgets, booking tools) may be missed.
- The crawl check does not read the `X-Robots-Tag` response header of the audited page (the evidence text says so).
- The contact check counts a link with text like "request an appointment" as a booking link even if it only leads to a contact page (candidate false positive, see `docs/real-site-runs.md`).
- Keyless PageSpeed returned HTTP 429 on every attempt in the real-site run. Real PSI response field names are unverified until a key is set (test fixtures are hand-built from the docs).
- The Gemini request shape is from the docs and unverified against the live API (no key). The model name (`GEMINI_MODEL` in `src/lib/gemini.ts`) may need changing.
- An unknown `/r/<slug>` returns HTTP 200 with the not-found UI (a Cache Components constraint). It is still `noindex`.
- Rate limiting is a fixed window per key in Mongo. IPs come from `x-forwarded-for`, which is only trustworthy behind a proxy such as Vercel.
- Lighthouse was run on localhost only (see `docs/lighthouse.md`).

## Pending items

- Hand verification of the three real-site results (table in `docs/real-site-runs.md`).
- Set `PAGESPEED_API_KEY`, re-run speed, confirm real PSI fields.
- Set `GEMINI_API_KEY` and test the draft endpoint against the real API.
- Atlas + Vercel deployment and a Lighthouse run on the deployed URL.
- Browser test of the leads UI (clipboard and mailto behaviour).
- Design pass (FEAT-007), awaiting user choice.

## Docs

- `docs/real-site-runs.md`: raw real-site audit output and curl cross-check.
- `docs/lighthouse.md`: Lighthouse scores and screenshot notes. Screenshots in `docs/screenshots/`.
