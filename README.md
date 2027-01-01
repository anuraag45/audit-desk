# Audit Desk

**Website audits for dental practices, with a visual report clinic teams can read and act on.**

[Explore a live report](https://audit-desk-ecru.vercel.app/r/KtSlsXX1vz7MuModETUPsQ) · [Admin sign-in](https://audit-desk-ecru.vercel.app/login) · [Production results](#verification) · [Local setup](#setup-local)

Audit Desk helps a web agency show a practice where its website may be losing visitors. Run a scan, share the findings, then let the practice choose which fixes it wants help with. Each enquiry appears in the private leads dashboard with the selected fixes attached.

## Try the report

Open the [Woodland Dental Care report](https://audit-desk-ecru.vercel.app/r/KtSlsXX1vz7MuModETUPsQ) without signing in. Drag the **X-ray divider** over the mobile screenshot or use the arrow keys. Select a pin to see the finding it illustrates, then open **Land** to review the mobile speed measurement. Scroll to **Your fix plan** to try selecting a recommendation. Submitting the form creates a real enquiry.

[Desktop screenshot](docs/screenshots/woodland-live-1280.png) · [Mobile screenshot](docs/screenshots/woodland-live-360.png) · [Mobile without JavaScript](docs/screenshots/woodland-live-360-nojs.png)

## Features

### Audit management

- Sign in to a private dashboard and start a scan with the website URL, business name and business type.
- Watch results arrive as each check finishes. Track the mobile speed test separately while the saved report is available.
- Manage audits from a searchable, filterable, paginated list: edit, re-run, retry the speed test, archive and restore, delete archived audits with a typed confirmation, and keep a history of re-audits per site. Starting an audit for a site you already audited shows the earlier one first.
- Share each report from the audit page: copy, open, turn the link off or on, set an expiry, regenerate or revoke. Off, revoked and expired links also close the screenshot and enquiry form.

### Dashboard, settings and notifications (phase 1)

- Overview with defined metrics for audits and leads, a date range, charts with table alternatives and recent items. Responsive shell with collapsible sidebar, mobile drawer, breadcrumbs and an account menu.
- Settings: account (display name, password change, log out other sessions), agency profile, report branding (logo, colours, introduction, footer, call to action), notification preferences and an API health page. Recovery is an owner-only CLI ([docs/admin-settings.md](docs/admin-settings.md)).
- In-app notifications for enquiries, completed and failed audits, failed speed tests and Gemini drafts, and reports about to expire, with an unread badge, history and de-duplication.
- Login and password change work without JavaScript. Credentials never appear in a URL.

### Client acquisition (phase 2)

- **Prospects**: add by hand or from any audit, de-duplicated by website domain, email and phone; statuses from New to Converted or Do not contact; notes, linked audits, communication timeline, follow-ups, convert to lead. See [docs/prospect-management.md](docs/prospect-management.md).
- **Leads**: manual and inbound, extended statuses (New, Contacted, Replied, Qualified, Proposal sent, Negotiation, Won, Lost), list, table and keyboard-accessible board, status history, deal value per currency, safe merge. See [docs/lead-management.md](docs/lead-management.md).
- **Outreach from any completed audit**: template drafts always, Gemini drafts when a key is set, from verified findings only. Nothing is ever sent by the app: you copy, or open your own mail app after approving. Do-not-contact list, recent-contact warning and an opt-out footer are enforced on the server. See [docs/outreach.md](docs/outreach.md).
- **Follow-ups**: Overdue, Today, Upcoming and Completed views, snooze, reschedule, cancel, a "Schedule next" step after completing, and a sidebar badge with the overdue plus due-today count.
- **Templates** with variables and starters, **CSV** export and import (preview, mapping, formula protection) and **report view estimates** (per audit and site-wide on Overview, labelled as estimates).

### Advanced auditing (phase 3)

- **Extended checks** on top of the five original ones: SEO (h1, canonical, heading order, social tags, link text), accessibility, mobile, HTTPS and redirects, performance metrics from PageSpeed, business indicators and technology. Each result is pass, warning, fail, unknown or not applicable, with evidence and severity. The Audit Desk score shows its coverage and leaves unknown checks out. See [docs/audit-checks.md](docs/audit-checks.md).
- **Mobile and desktop Lighthouse runs** from the audit page when a PageSpeed key is set. Without a key these results stay unknown.
- **Multi-page audits**: a limited crawl that obeys robots.txt and shows each page, pages skipped by robots and duplicate titles, descriptions and h1.
- **Comparison** of two audits of one site (resolved, new, unchanged, not measurable) with a score history chart and table, and an optional **public before and after page** that can be revoked.
- **Competitors**: up to 3 per audit, compared on measured data only, with a print view.
- **Report variants**: public full report, one-page summary (`?variant=summary`) and an internal report with private notes, all with A4 print styles ("Print or save as PDF").
- **Scheduled re-audits**: weekly, monthly or every N days, run by one authenticated daily cron and a Run now button. See [docs/scheduling.md](docs/scheduling.md).
- **Analytics**: audits, leads, conversion and deal values per currency (never combined).

### Client enquiries and follow-up

- Let visitors select recommendations and submit an enquiry from the report.
- Review the selected fixes, contact details and linked report together. Add private notes and filter leads by New, Contacted, Replied, Won or Lost.
- Generate a Gemini draft for an existing lead using failed checks from its audit. Edit the message, then approve it for copying or opening in a mail app.

### Website analysis and reporting

- Inspect homepage metadata, robots.txt, sitemap availability, structured data and contact options. Review AI crawler permissions separately.
- Check mobile performance and Largest Contentful Paint with Google PageSpeed Insights. Unavailable measurements stay unverified.
- Explore **Search**, **Land**, **Trust** and **Book** to see how findings relate to a patient’s visit. When PageSpeed supplies a full screenshot and element coordinates, X-ray pins connect findings to the page.
- Read reports without JavaScript or use the browser’s print dialog to save a PDF with findings and recommended fixes.


## Three reports from real practices

| Practice | What to look for |
|---|---|
| [Woodland Dental Care](https://audit-desk-ecru.vercel.app/r/KtSlsXX1vz7MuModETUPsQ) | **Search** flags a 39-character description. The title was within the suggested range. |
| [DeLand Smiles](https://audit-desk-ecru.vercel.app/r/IhmwXQpMlDEJZRykzIOrNg) | **Land** shows a 5.9-second Largest Contentful Paint in the recorded mobile test. |
| [Batten Dental](https://audit-desk-ecru.vercel.app/r/79rK2wlSLO4B45vsZGSwFw) | **Book** illustrates why link destinations matter. The appointment link leads to a contact form. |

[Review all five checks for each practice](docs/real-site-runs.md) · [See the booking-label findings](#false-positive-review)

## Release verification

**Phase 3 close (`feature/phase-3-advanced-auditing`), December 30, 2026:** typecheck and lint clean, **1070 Vitest tests passed in 89 files** (1 skipped: live Gemini smoke test, no key), production build, Playwright on Chromium **132 passed, 6 skipped (opt-in screenshot specs), 0 failed**, Lighthouse 100 performance and 100 accessibility on mobile and desktop for the fixture public report and before and after page. Firefox and WebKit are configured but cannot launch in the development sandbox and are not verified. Real-site regression: [docs/real-site-runs.md](docs/real-site-runs.md) (no PageSpeed key, so speed results are unknown in that run). Screenshots: [docs/screenshots/phase-3](docs/screenshots/phase-3).

**Phase 1, December 30, 2026:** typecheck and lint clean, **584 Vitest tests in 45 files** (388 before phase 1), production build, a Playwright suite on Chromium (see the later [Ubuntu results](docs/testing.md#ubuntu-browser-results) for Firefox and WebKit), and Lighthouse 100 performance and 100 accessibility on mobile and desktop for fixture reports with and without branding. Details and raw numbers: [docs/testing.md](docs/testing.md), [docs/lighthouse.md](docs/lighthouse.md). Screenshots: [docs/screenshots/phase-1](docs/screenshots/phase-1).

**Earlier release:**

At [f1c250c](https://github.com/anuraag45/audit-desk/commit/f1c250c), typecheck, lint, **388 tests across 29 files** and the production build passed. The [Woodland report page](docs/lighthouse.md) scored **98 mobile and 100 desktop** for Lighthouse performance, with **100 accessibility** on both. These scores measure Audit Desk’s report page. The clinic speed results above measure the practices’ websites.

## Technology

Next.js 16 App Router, React 19, strict TypeScript, Tailwind CSS 4, MongoDB with Mongoose 9, Zod 4, jose, bcryptjs and parse5. Verification uses Vitest, Playwright, axe and Lighthouse.

> See [AGENTS.md](AGENTS.md) and the installed Next.js documentation before changing framework code.


## Setup (local)

```bash
npm install
cp .env.example .env.local      # fill in values, never commit this file
npm run seed-admin              # uses ADMIN_PASSWORD or generates it when blank
npm run dev                     # http://localhost:3000/login
```

There is no signup route. The seed script is the only way to create a user.

Local database without Atlas: run a `mongodb-memory-server` instance on a fixed port and point `MONGODB_URI` at it (for example `mongodb://127.0.0.1:27555/audit-desk`). Data disappears when it stops.

Before the first test run, extract the public certificate from the existing test bundle. Git ignores PEM files. Run this from the repo root with OpenSSL (Git Bash on Windows).

```sh
openssl pkcs12 -in tests/fetcher/fixtures/t.p12 -nokeys -clcerts -passin pass:testpass | openssl x509 -out tests/fetcher/fixtures/cert.pem
npm run typecheck && npm run lint && npm test && npm run build
```

## Environment variables

| Name | Required | Purpose |
|---|---|---|
| `MONGODB_URI` | yes | MongoDB connection string (Atlas in production). |
| `AUTH_SECRET` | yes | At least 32 random chars. Signs the HS256 session JWT. |
| `ADMIN_EMAIL` | for seeding | Email of the admin account created by `npm run seed-admin`. |
| `ADMIN_PASSWORD` | local only | Use 12 or more characters and at most 72 UTF-8 bytes. A blank value generates a password on first seed. Re-seeding uses the configured password. |
| `CRON_SECRET` | optional | Bearer secret for the daily job `/api/cron/run-due` (see `docs/scheduling.md`). Without it the route answers 401 and you use Run now on the Schedules page. |
| `PSI_DAILY_BUDGET` | optional | Daily PageSpeed calls scheduled runs may use before the 80 percent guard stops them. Default 100. |
| `PAGESPEED_API_KEY` | optional | Without it PageSpeed Insights is rate-limited and often answers 429 (speed then shows "Could not verify"). |
| `GEMINI_API_KEY` | optional | Without it the outreach draft endpoint answers "not configured". |
| `GEMINI_MODEL` | optional | Gemini model for outreach drafts. Default `gemini-3.5-flash-lite`. See `docs/outreach.md`. |

Env is validated by Zod in `src/lib/env.ts`, lazily, so `next build` works without secrets. An empty value counts as not set. Phase 1 added no environment variables.

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev`, `build`, `start` | Next.js. |
| `npm run typecheck`, `lint`, `test` | Static checks and Vitest (no browser). |
| `npm run test:e2e` | Playwright suite (needs `npm run build` first). Starts its own in-memory MongoDB with FIXTURE data. `E2E_BROWSERS=chromium` limits browsers. |
| `npm run qa:dashboard` | Dashboard numbers and responsive checks, Chromium. |
| `npm run qa:report`, `qa:lighthouse`, `qa:clinics` | Public report checks, Lighthouse, real-site runs with speed tests against a deployment (`qa:clinics` needs a PageSpeed key; see Verification below). |
| `npm run seed-admin`, `reset-admin-password -- --confirm` | Create the admin, owner-only recovery. |
| `npm run migrate-phase1 [-- --apply]` | Backfill new audit fields (dry run by default). |
| `npm run migrate-phase3 [-- --apply]` | Phase 3 migration: creates the indexes for schedules, competitors, crawl pages and before and after links. Never edits a document (dry run by default, idempotent). |
| `npm run migrate-lead-statuses [-- --apply]` | Phase 2 migration: lead `source`, first `statusHistory` entry, "Enquiry received" note for old enquiry leads (dry run by default, idempotent). |
| `npm run e2e:screenshots` | Refresh `docs/screenshots/phase-1`, `phase-2` and `phase-3` (FIXTURE data, Chromium). |
| `npm run report:pdf -- URL [file.pdf]` | Save a public report as an A4 PDF on your machine with Chromium. |
| `node scripts/regression-run.mjs URL` | Real-site regression (3 clinics) through a local fixture server; see `docs/real-site-runs.md`. |
| `npm run dev-seed-xray-demo` | Local visual demo audit (local database only). |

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

- Match each supported audit node by `lhId` to the full-page screenshot coordinates. Use its audit rectangle only as a fallback. Group identical targets, skip oversized page wrappers and iframe targets, and number only failures. A final-only screenshot carries no reliable geometry.
- The image is served by `GET /r/[slug]/screenshot?kind=full|final` (jpeg, png and webp only, never svg). The report page drops the base64 inside MongoDB and keeps two flags.
- The [saved PSI v5 mobile response](tests/fixtures/woodland-psi-mobile.json) includes the returned screenshot, node map and relevant audits. The [API reference](https://developers.google.com/speed/docs/insights/v5/reference/pagespeedapi/runpagespeed) leaves audit details open-ended. Compare [Lighthouse result types](https://github.com/GoogleChrome/lighthouse/blob/main/types/lhr/lhr.d.ts) and [node types](https://github.com/GoogleChrome/lighthouse/blob/main/types/lhr/audit-details.d.ts).
- Motion: `motion/mini` `animate` (WAAPI) sweeps the divider in once, when the viewer first scrolls into view, unless `prefers-reduced-motion: reduce` is set (then it starts at rest). Keyboard or pointer input on the divider handle stops the sweep; input elsewhere on the page does not.
- The three production reports supplied ten visible pins. [Coordinate checks and visual review](docs/real-site-runs.md) cover all ten. The older demo is for local QA only.

## Report design decisions

The report combines the two mockups in `docs/design/` (reasons in `docs/design/critique.md`): mockup B's heavy headline, rectangular status chips and vertical path, and mockup A's mobile order (verdict, then the X-ray right away, then the path, then the fix plan). Two surfaces: a near-black viewing surface for the X-ray, a warm off-white reading surface for everything else. Print uses a white background and a separate screenshot strip for each pin.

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

## Bundle cost (earlier local design pass)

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

## Earlier local screenshots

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

On December 30, 2026 the production app used Vercel Hobby, MongoDB Atlas Free and the PageSpeed Insights v5 mobile API. Typecheck, lint, 388 tests across 29 files and the production build passed. The deployed dashboard streamed three scans. All three finished their separate speed requests. A controlled enquiry appeared under New and disappeared under Won. Gemini generated an editable draft from the failed checks. No email was sent.

| [Live Woodland report](docs/lighthouse.md) | Performance | Accessibility |
|---|---:|---:|
| Mobile | 98 | 100 |
| Desktop | 100 | 100 |

### Production screenshots

[360 px](docs/screenshots/woodland-live-360.png) · [1280 px](docs/screenshots/woodland-live-1280.png) · [360 px without JS](docs/screenshots/woodland-live-360-nojs.png) · [1280 px without JS](docs/screenshots/woodland-live-1280-nojs.png)

The first mobile capture left a single word on the final headline line. The revised headline balances the lines and the summary names the checks to review. The desktop view keeps the screenshot next to the journey. Woodland’s hero previously hid pin 1 behind a duplicate marker. One pin now carries both labels. The printed report uses detail strips, reducing Woodland from 19 pages in the original automated PDF to four in Chrome’s print dialog.

### Reproduce the browser checks

Install Node 24, run `npm ci`, then `npx playwright install chromium firefox webkit`. Start a built app with `npm start` or use a deployment. Replace the URL arguments below with your trusted app origin and a saved report URL.

```sh
npm run qa:clinics -- https://YOUR-APP
npm run qa:report -- https://YOUR-APP/r/SLUG
npm run qa:lighthouse -- https://YOUR-APP/r/SLUG
```

- The clinic command logs in using the local admin credentials and creates three real records. Use only an origin you control. It saves raw events and audits and exits unsuccessfully if speed does not finish.
- The report command checks noindex, horizontal overflow, expanded evidence without JS, keyboard activation of all four journey stops, fix selection, form labels and axe in Chromium, Firefox and WebKit at 360 and 1280 pixels. It captures screenshots and a Chromium PDF. Divider keys and emulated touch run only with a full screenshot. Missing dividers are reported as skipped.
- Lighthouse measures both presets and fails below 90 in either category. Archive the files in ignored `qa-results/` before rerunning. Review output for private information before publishing.
- These scripts were recreated because the external sandbox tools were unavailable in this checkout.

### Manual checks

| Check | Status | What to verify |
|---|---|---|
| Firefox | Done on production using Playwright | 360 and 1280 px, JS on/off, keyboard divider, expanded stops, overflow and axe. Chromium also passed an emulated touch drag. |
| Playwright WebKit 27.2 | Done on Windows | 360 and 1280 px, JS on/off, keyboard controls, overflow and axe. |
| Safari | Not done | Watch the scan rows arrive, open all four stops, check the fix plan and zoom to 200%. |
| Windows Narrator | Partial | The slider announced a 60/40 split after Right Arrow. The journey region was spoken and Enter opened Land. Full spoken stop states and the fix plan still need review. |
| NVDA or VoiceOver | Not done | Check divider percentages with arrows and Home/End. Expand each stop, listen for status, toggle a fix and verify the count and form labels. |
| Real phone | Not done | Drag both ways, scroll beside the handle, rotate, tap a pin and verify its linked stop. |
| Chrome print dialog | Done | Saved a four-page PDF and inspected each page. All steps, pinned details, findings and fix list were present. The enquiry form was hidden. |

## Wording policy

- Say "not found by our crawler", never "you don't have".
- `unknown` means we could not verify (fetch failed, PSI unavailable). It is never turned into `fail`.
- Never promise rankings or that AI tools will recommend a clinic. AI crawler access is shown as information only (search crawlers and training crawlers listed separately).
- Reports state that the crawler does not run JavaScript, so script-added content may be missed.
- Outreach drafts use only failed checks, with fixed labels and recommendations (not site text), and are shown for human editing and approval. Nothing sends email.

## Deploy to Vercel with Atlas

Release order, migrations, backups and rollback per phase are in [docs/deployment.md](docs/deployment.md).

1. Create a dedicated [Atlas](https://cloud.mongodb.com/) project and Free cluster. Under Database Access add a unique password user with readWrite only on `audit-desk`. In Network Access → IP Access List, add the deployment egress IPs if known. The requested `0.0.0.0/0` permits connection attempts from every IPv4 address to the project. Use it only if required and keep credentials private.
2. Under Connect → Drivers choose Node.js. Set `MONGODB_URI` in ignored `.env.local` with the encoded credentials and database path `/audit-desk` before the query string. Generate a fresh secret with `openssl rand -base64 32`. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` locally. Clear conflicting shell variables, run `npm run seed-admin` against Atlas and keep the login in a password manager.
3. Enable [PageSpeed Insights API](https://console.cloud.google.com/apis/library/pagespeedonline.googleapis.com) in a free Google Cloud project. Create a key in Credentials and restrict it to this API. Use a separate free-tier [Gemini key](https://aistudio.google.com/apikey). Keep both in `.env.local`.
4. In [Vercel New Project](https://vercel.com/new) select a Hobby workspace, import `anuraag45/audit-desk`, select Next.js and keep the root directory. Set Production variables `MONGODB_URI`, `AUTH_SECRET`, `PAGESPEED_API_KEY`, `GEMINI_API_KEY` and, for the daily scheduled re-audits, `CRON_SECRET` (`openssl rand -base64 32`). Admin credentials are local to seeding. Keep production secrets out of untrusted previews.
5. Deploy the reviewed revision and verify its commit. Redeploy after any variable changes. Sign in at `/login`, create an audit, watch speed finish, open the public report in a signed-out window and submit a controlled enquiry. Verify the lead status filter and review the editable Gemini draft without sending. Run the QA commands above against that deployment.

## Known limitations

- The crawler reads server HTML only. JS-rendered content (chat widgets, booking tools) may be missed.
- The crawl check does not read the `X-Robots-Tag` response header of the audited page (the evidence text says so).
- The contact check counts a link with text like "request an appointment" as a booking link even if it only leads to a contact page (confirmed label issue, see `docs/real-site-runs.md`).
- Keyless PageSpeed returned HTTP 429. The keyed production runs succeeded. Existing protected check fixtures remain unchanged. The PSI parser test uses a trimmed real Google response.
- Gemini 3.5 Flash-Lite returned a real draft. Human review is required. A combined title and description recommendation can mention both fields when only one failed.
- Reports render without JavaScript. The interactive divider, enquiries and automatic speed refresh need JavaScript. Screenshot requests reaching the server share a 30 per minute limit per client IP.
- Rate limiting is a fixed window per key in Mongo. IPs come from `x-forwarded-for`, which is only trustworthy behind a proxy such as Vercel.
- Lighthouse scores are individual lab measurements of one report. Clinic speed scores measure the clinics themselves.

### False-positive review

| Site | Evidence | Assessment |
|---|---|---|
| DeLand Smiles | Appointment link opens a contact page with a phone number. | False positive for online booking. The phone number still provides a contact route. |
| Batten Dental | Appointment link opens a contact form. | False positive for direct booking. The form supports the contact pass. |

The detector accepts contact paths. The phrase “booking link” does not establish that a visitor can reserve a time. See the [completed per-site review](docs/real-site-runs.md) for the observed destinations.

## Docs

- Product and operations: [user guide](docs/user-guide.md), [admin settings](docs/admin-settings.md), [audit checks](docs/audit-checks.md), [outreach](docs/outreach.md), [prospect management](docs/prospect-management.md), [lead management](docs/lead-management.md), [scheduling](docs/scheduling.md).
- Engineering: [architecture](docs/architecture.md), [database](docs/database.md), [api](docs/api.md), [security](docs/security.md), [deployment](docs/deployment.md), [migration guide](docs/migration-guide.md), [testing](docs/testing.md), [lighthouse](docs/lighthouse.md), [real-site runs](docs/real-site-runs.md), [known limitations](docs/known-limitations.md), [free-tier limits](docs/free-tier-limits.md).
- Tracking: [roadmap](docs/implementation-roadmap.md), [progress](docs/implementation-progress.md). Specs in `.kiro/specs/phase-{1,2,3}-*`.
- `docs/real-site-runs.md`: raw real-site audit output and curl cross-check.
- `docs/lighthouse.md`: Lighthouse scores and screenshot notes. Screenshots in `docs/screenshots/`.
- `docs/design/critique.md` (the two mockups), `docs/design/final-critique.md` (review of the built report, with before/after), `docs/design/outside-code.md` (outside code candidates and the decision).
- **UX case study** (branch `feature/ux-case-study`): [research (assumed personas)](docs/ux/research.md), [heuristic evaluation](docs/ux/heuristic-evaluation.md) with before/after screenshots in `docs/ux/screenshots/`, [design system tokens and contrast](docs/design-system/README.md), [Figma-ready frames and manual steps](docs/figma-import/MANUAL_STEPS.md), [usability test kit](docs/usability/test-plan.md) and [automated accessibility results](docs/usability/automated-results.md). No Figma file is published and no usability sessions have run: [results.md](docs/usability/results.md) is PENDING. Claims and evidence paths for a CV are in [CV_UPDATE.md](CV_UPDATE.md).

## Manual release checks for the stacked changes

- [ ] **NVDA or VoiceOver — not done.** Check divider values, expand each journey stop and confirm the fix-plan count is announced.
- [ ] **Safari — not done.** Open the report, expand stops and check the fix plan at 200% zoom.
- [ ] **Phone — not done.** Drag both ways, rotate, scroll alongside the divider and tap a pin.
- [ ] **Browser print dialog — not done.** Preview A4, save a PDF and check page breaks, findings and the hidden enquiry form.

The earlier manual results above apply to earlier builds. See the [per-site verification lists](docs/real-site-runs.md#keyed-regression-and-manual-verification-lists).
