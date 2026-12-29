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

The report shows a phone screenshot with a draggable divider (plain page on the left; on the right the same image as a greyscale negative with outlines of the elements PageSpeed Insights pointed at) only when a screenshot was really stored with the audit (`Audit.psi`, see `src/lib/psi.ts`). Otherwise there is no viewer and the Findings list is the primary list.

- Positions come only from Lighthouse `boundingRect` values of whitelisted audits (`src/lib/report/xray.ts`), divided by the full-page screenshot size. Only failed checks get a numbered pin. A failed check without a position goes to the "Not found on the page" tray. A check that could not be verified never gets a pin, even if Lighthouse returned an element rectangle for it; it is listed under "Could not verify". Nothing is invented or defaulted. The "final-screenshot" has no coordinates, so with only that image nothing is pinned.
- The image is served by `GET /r/[slug]/screenshot?kind=full|final` (jpeg, png and webp only, never svg). The report page drops the base64 inside MongoDB and keeps two flags.
- PSI field verification: field names were read from the Lighthouse result types (`lhr.d.ts` in Lighthouse 13.9.1: `lighthouseResult.fullPageScreenshot` is `{screenshot: {data, width, height}, nodes: Record<lhId, Rect>}`; older Lighthouse put the same object in `audits['full-page-screenshot'].details`, and `src/lib/psi.ts` reads both; audit node items carry `lhId` and `boundingRect`), not from the PSI reference page, which lists `audits.(key).details` as freeform. **Live PSI output could not be confirmed: there is no `PAGESPEED_API_KEY` and keyless PSI returns HTTP 429.** The shape was checked against a real local Lighthouse 13.9.1 run (`docs/lighthouse/report-mobile.json`).
- Motion: `motion/mini` `animate` (WAAPI) sweeps the divider in once, when the viewer first scrolls into view, unless `prefers-reduced-motion: reduce` is set (then it starts at rest). Keyboard or pointer input on the divider handle stops the sweep; input elsewhere on the page does not.
- **How the X-ray was exercised: only with a local dev fixture.** `npm run dev-seed-xray-demo` (guard: `scripts/dev-seed-xray-demo.ts` parses `MONGODB_URI` and refuses unless every host is `127.0.0.1`, `localhost` or `::1`; `mongodb+srv://` is always refused; the app never imports the script) inserts "DEV DEMO (local Lighthouse run of this app, not a clinic)" built from the real Lighthouse file above, with the real check functions. That run's speed check passes, so no pin appears by default. `npm run dev-seed-xray-demo -- --pretend-speed-fails` overwrites only the speed status with "fail" and labels the evidence "DEV DEMO OVERRIDE", to look at a pin. No real clinic screenshot has been seen.

## Report design decisions

The report combines the two mockups in `docs/design/` (reasons in `docs/design/critique.md`): mockup B's heavy headline, rectangular status chips and vertical path, and mockup A's mobile order (verdict, then the X-ray right away, then the path, then the fix plan). Two surfaces: a near-black viewing surface for the X-ray, a warm off-white reading surface for everything else. The report is intentionally not auto dark mode, so print and screen look the same.

- **One accent colour: teal.** `#006f86` on the off-white paper (4.91:1; the mockup's `#00778f` was only 4.41:1 and failed AA), `#4fd0ea` on the near-black X-ray surface (10.77:1). Same hue, two tones, because one tone cannot pass contrast on both surfaces. It marks the X-ray (outlines, pins, divider), the one call to action ("Send my enquiry", white on teal 5.80:1) and focus rings. Links, ticked checkboxes and "Show details" are ink, so the accent points at the X-ray. Status colours (red, green, grey, brown-amber) are not accents: they always come with an icon, a word and a border style.
- **One font pairing: Bricolage Grotesque (display, 500 and 800) + IBM Plex Sans (body, 400/500/600)**, loaded with `next/font/google` (self-hosted at build time, `display: swap`). Bricolage at 800 with tight tracking makes the headline a sentence a clinic owner reads in one go. Plex Sans is a plain, technical-looking text face that stays readable at 14 px in the evidence text.
- **One memorable moment: the X-ray.** The divider sweeps in once, the first time the viewer is on screen. Nothing else on the report animates.
- No purple, gradients, glass, glows or fade-ins. No prices, traffic or revenue estimates.
- The stop text avoids claims about visitor behaviour. A slow Land stop says "In our phone speed test your page loaded slowly, so it may feel slow to open on a phone."

## Outside code

| Code | Version (installed) | Licence | Where |
|---|---|---|---|
| shadcn/ui `button`, `checkbox` (source copied with `npx shadcn@4.24.1 add`, then restyled) | CLI 4.24.1, not a dependency | MIT | `src/components/ui/` |
| `@radix-ui/react-checkbox` | 1.4.8 | MIT | shadcn checkbox |
| `@radix-ui/react-slot` | 1.5.6 | MIT | shadcn button |
| `class-variance-authority` | 0.7.1 | **Apache-2.0** | shadcn button variants |
| `clsx` | 2.1.1 | MIT | `src/lib/utils.ts` |
| `tailwind-merge` | 3.7.3 | MIT | `src/lib/utils.ts` |
| `motion` (with `framer-motion` and `motion-dom` 15.0.3, MIT) | 15.0.3 | MIT | `animate` from `motion/mini` in `xray-viewer.tsx` only |
| frontend-design skill | as installed in `.agents/skills/frontend-design` (`SKILL.md`) | Apache-2.0 (`LICENSE.txt` in the skill folder) | design guidance only, no runtime code |

Versions and licences were read from each package's `package.json` in `node_modules`.

**Magic UI is not used.** Number Ticker would be motion on page load with no explanatory purpose (the report shows no scores to count). Border Beam (a moving glow) and Blur Fade (a fade-in entrance) are excluded by the brief. Details and the measured candidates: `docs/design/outside-code.md`.

## Bundle cost (measured)

Next.js 16.5.3 `next build` no longer prints a "First Load JS" column (the route table shows only `◐ /r/[slug]`), so the cost was measured from the real production build instead:

- **JavaScript loaded by `/r/[slug]`** (the equivalent of First Load JS): Lighthouse counted 10 scripts, **653,075 bytes uncompressed, 200,838 bytes transferred** (gzip from `next start`), the same on both report pages. The `noModule` polyfill is referenced but not loaded by modern browsers and is not included.
- **Attributable to outside code**, from a one-off build with `productionBrowserSourceMaps: true` (config change not committed; its 10 chunks were 653,505 bytes) and the source maps of those chunks, counting minified bytes per source package: Radix modules **22,072 bytes** minified (checkbox 3,850, utils 7,346, presence 3,112, slot 2,060, others smaller); motion **8,066 bytes** (motion-dom 6,895, framer-motion 1,024); tailwind-merge 29,349, class-variance-authority 737, clsx 377. Next.js and React account for 438,211 bytes.
- Report components in `src/` are 24,360 bytes minified, of which `xray-viewer.tsx` is 9,430.
- Zod was in this bundle (105,950 bytes, plus the URL validator `src/lib/fetcher/validate-url.ts` and `ip.ts`) because `src/lib/report/fix-plan.ts` imported `CHECK_IDS` from `src/lib/schemas.ts`. `CHECK_IDS` now lives in the zod-free `src/lib/report/check-ids.ts` (re-exported by `schemas.ts`). Re-measured on a fresh `next build` and `next start`: `/r/[slug]` loads 10 scripts, **542,791 bytes uncompressed** (down from 653,075, minus 110,284) and about 164,444 bytes with `gzip -c` (the earlier 200,838 was from `next start`'s own gzip, so the two are not exactly comparable). None of the 15 client chunks in `.next/static` contains a Zod marker (`ZodError`, `ZodType`, `safeParse`) or the validator's `169.254` literal; the same markers are found in `.next/server`. The attribution numbers above were taken before this change.

## Lighthouse (localhost, Lighthouse 13.9.1)

Full method and files: `docs/lighthouse.md`.

| Page | Form factor | Performance | Accessibility | Best practices | SEO |
|---|---|---|---|---|---|
| Report without screenshot (saved Deland Smiles audit) | Mobile | 100 | 100 | 100 | 60 |
| Report without screenshot | Desktop | 100 | 100 | 100 | 60 |
| Dev X-ray demo (labelled; Lighthouse run of this app as the screenshot) | Mobile | 99 | 100 | 100 | 63 |
| Dev X-ray demo | Desktop | 100 | 100 | 100 | 63 |

SEO is below 90 only because of `is-crawlable`: report pages are `noindex` on purpose. The first run of the X-ray demo on mobile scored Performance 91 with CLS 0.175; the cause was `main` shrinking around the loading text, fixed with `w-full` (CLS now 0.015).

## Screenshots

All in `docs/screenshots/` (360 px and 1280 px, production build, test data or the labelled dev demo). Review and before/after: `docs/design/final-critique.md`.

| State | 360 | 1280 |
|---|---|---|
| No-screenshot report | ![](docs/screenshots/report-noscreenshot-360.png) | ![](docs/screenshots/report-noscreenshot-1280.png) |
| X-ray demo, during the reveal | ![](docs/screenshots/xray-during-reveal-360.png) | ![](docs/screenshots/xray-during-reveal-1280.png) |
| X-ray demo, at rest | ![](docs/screenshots/xray-at-rest-360.png) | ![](docs/screenshots/xray-at-rest-1280.png) |
| X-ray demo, divider moved (Home, then 5 x ArrowRight = 25) | ![](docs/screenshots/xray-divider-moved-360.png) | ![](docs/screenshots/xray-divider-moved-1280.png) |
| Failed stop expanded (Land) | ![](docs/screenshots/stop-expanded-land-360.png) | ![](docs/screenshots/stop-expanded-land-1280.png) |
| Fix plan with 3 of 4 ticked | ![](docs/screenshots/fixplan-ticked-360.png) | ![](docs/screenshots/fixplan-ticked-1280.png) |
| Print emulation | ![](docs/screenshots/print-fail-all-360.png) | ![](docs/screenshots/print-fail-all-1280.png) |
| Dashboard scan, reachable site (final) | ![](docs/screenshots/scan-reachable-final-360.png) | ![](docs/screenshots/scan-reachable-final-1280.png) |

Also in the folder: `state-allpass-*`, `state-fail-{search,land,trust,book,all}-*`, `state-unknown-speed-*`, `state-pending-speed-*`, `fold-fail-search-*` (first screen only), `scan-{reachable,unreachable}-{early,final}-*`, `dashboard-idle-*`, `xray-demo-full-360.png`, `print-fail-all.pdf` and `print-xray-demo.pdf` (Chromium `page.pdf`, A4), `nojs-fail-all-360.png`, `aria-xray-demo-360.yml` (Playwright aria snapshot), `measure.json` (overflow and touch-target measurements), `leads-*` (from the earlier run, leads page unchanged).

## Verification

**Run** (Playwright with Chromium headless shell against `next start` and a local memory MongoDB). **These browser checks are not reproducible from this repository:** the Playwright, axe-core, Lighthouse and overflow/touch-target scripts (including the 38 divider assertions) live in `/projects/sandbox/.tools`, outside the repo, and were not committed. The repo's own `npm test` covers the pure logic, API routes, stream parsing and seed guard, but no React component (divider keys, pointer drag, stop buttons, scan form rendering) has an automated test in the repo.

- `npm run typecheck`, `npm run lint`, `npm test` (see the count in the final output below), `npm run build`, all passing.
- Keyboard: Tab order on a fail-everywhere report is the 4 stop buttons, the 4 fix-plan checkboxes, name, email, "Send my enquiry". On the X-ray demo it starts at the divider, then the pin and tray buttons, then the stops. Enter on the Land stop flipped `aria-expanded` from false to true. Divider keys (earlier QA script, re-run on the final build, all 38 assertions passed): ArrowRight/ArrowLeft by 5, Shift+Arrow by 20, PageUp/PageDown, Home 0, End 100, the clip follows the value, a key press during the intro sweep stops it.
- Touch at 360 (`hasTouch`, `isMobile`): tap to open a stop, tap 3 checkboxes, CDP touch drag of the divider (55 to about 20 to about 80). Touch targets measured by script on every report state at 360 and 1280: no control under 44 x 44 px (the check uses the control's label row when it has one). On the staff dashboard, inline text links are 20 px tall (not part of this redesign).
- Horizontal overflow: 0 px on every report and dashboard screenshot at 360 and 1280 (`docs/screenshots/measure.json`).
- Reduced motion (`reducedMotion: 'reduce'`): divider at rest (55) at once, 0 running animations.
- Print: `emulateMedia({media: 'print'})` screenshots, and real PDFs from Chromium `page.pdf` (A4, 151,730 and 461,931 bytes). The PDFs were generated but not opened in a PDF viewer.
- No JavaScript (`javaScriptEnabled: false`): the HTML contains the headline, 4 stop buttons, Findings and the form, but the visible page is only "Loading report..." (see Known limitations).
- Accessibility tree: axe-core 4.14.1 (installed outside the repo) with WCAG 2.0/2.1/2.2 A and AA plus best-practice rules on 6 report states (no screenshot, X-ray demo, fail everywhere, pending, unknown, all pass) at 360 and 1280: **0 violations**. Playwright `ariaSnapshot` of the X-ray demo saved as `docs/screenshots/aria-xray-demo-360.yml` (slider "X-ray divider", headings, expandable stop buttons, regions). Lighthouse accessibility 100 on all four runs.
- Lighthouse mobile and desktop on both report pages (table above).
- Screenshots of every state listed above, reviewed by eye; the critique and fixes are in `docs/design/final-critique.md`.

**Not run:**

- A real screen reader (NVDA, JAWS, VoiceOver, TalkBack). axe and the aria snapshot only check the markup.
- Safari and Firefox. Everything above was Chromium only. Safari is known to buffer the first 1024 bytes of a streamed response, so the live scan (NDJSON) may appear in one burst there; untested.
- A real touch device (only Chromium touch emulation). In particular, the divider handle is a full-height 44 px column with `touch-action: none` inside a scrolling container, so a vertical swipe that starts on it may not scroll. Unchecked on a real phone.
- A live PageSpeed Insights response with a real screenshot (no `PAGESPEED_API_KEY`, keyless requests return HTTP 429).
- A real clinic screenshot in the X-ray. Only the labelled dev demo was seen.
- Print to PDF from a real browser's print dialog.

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
- Without JavaScript the report page shows only "Loading report...": the report HTML is sent, but Next.js streams it into a hidden element and needs JavaScript to show it (Cache Components + Suspense).

## Remaining for the owner

1. Get a free `PAGESPEED_API_KEY`: Google Cloud console, create a project, enable "PageSpeed Insights API", create an API key (restrict it to that API).
2. Create the Vercel project and set the env vars listed in `.env.example`: `MONGODB_URI` (Atlas), `AUTH_SECRET`, `PAGESPEED_API_KEY`, `GEMINI_API_KEY`, plus `ADMIN_EMAIL` for seeding (steps in "Deploy to Vercel + Atlas" above).
3. Seed the admin once with `npm run seed-admin` against the Atlas URI.
4. Hand checks nobody has done yet:
   - Run a real clinic audit with the key set, and confirm a real PSI screenshot is stored and that the X-ray pins land on the right element of that page.
   - A pass with a real screen reader (VoiceOver on iOS and NVDA on Windows at least): stop buttons, the divider slider, the fix-plan checkboxes and the scan's live region.
   - Safari: does the dashboard scan stream row by row or arrive in one burst?
   - Print the report to PDF from a real browser and check page breaks.
   - Lighthouse against the deployed URL.
5. Older items still open: hand-verify the three real-site results (`docs/real-site-runs.md`), test the Gemini draft endpoint with a real key, and test the leads UI (clipboard, mailto) in a browser.

## Docs

- `docs/real-site-runs.md`: raw real-site audit output and curl cross-check.
- `docs/lighthouse.md`: Lighthouse scores and screenshot notes. Screenshots in `docs/screenshots/`.
- `docs/design/critique.md` (the two mockups), `docs/design/final-critique.md` (review of the built report, with before/after), `docs/design/outside-code.md` (outside code candidates and the decision).
