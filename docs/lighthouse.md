# Lighthouse on the public report page

## Phase 1 closing run, December 30, 2026 (local production build)

Lighthouse 13.9.1, Chrome headless shell 1260 attached with `CHROME_DEBUG_PORT=9222` (`npm run qa:lighthouse` cannot launch Chrome itself in this sandbox). Production build of `feature/phase-1-foundation` served by `scripts/e2e-server.ts` on 127.0.0.1 with in-memory MongoDB and labelled FIXTURE audits. Mobile uses Lighthouse's default simulated throttling, desktop the desktop preset. Single runs. Thresholds: 90 for performance and accessibility. Baseline from earlier work: 98 mobile and 100 desktop performance, 100 accessibility.

Two fixture reports: **History** (has a stored 1x1 fixture screenshot, so the X-ray viewer renders) and **Clinic 08** (no screenshot). Each was measured before and after saving report branding (logo, colours, name, introduction, contact lines, footer, call to action), which adds a header and footer.

| Report | Branding | Form factor | Performance | Accessibility | FCP | LCP | CLS | TBT | Transfer |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| History | none | Mobile | 100 | 100 | 0.7 s | 0.7 s | 0 | 10 ms | 269,727 B |
| History | none | Desktop | 100 | 100 | 0.2 s | 0.2 s | 0 | 0 ms | 269,727 B |
| History | set | Mobile | 100 | 100 | 0.6 s | 0.6 s | 0 | 10 ms | 271,069 B |
| History | set | Desktop | 100 | 100 | 0.2 s | 0.2 s | 0 | 0 ms | 271,069 B |
| Clinic 08 | none | Mobile | 100 | 100 | 0.6 s | 0.6 s | 0 | 10 ms | 267,614 B |
| Clinic 08 | none | Desktop | 100 | 100 | 0.2 s | 0.2 s | 0 | 0 ms | 267,614 B |
| Clinic 08 | set | Mobile | 100 | 100 | 0.6 s | 0.6 s | 0 | 10 ms | 268,945 B |
| Clinic 08 | set | Desktop | 100 | 100 | 0.2 s | 0.2 s | 0 | 0 ms | 268,945 B |

Summaries (scores, metrics, run warnings; none had warnings): `lighthouse/phase1-*-summary.json`. Branding adds about 1.3 KB of transfer and no measurable cost. No score fell below the baseline.

What this does not show: the screenshot here is a 1x1 fixture, so it does not weigh on LCP the way a real PageSpeed full-page screenshot does. The earlier production run below (98 mobile) is the better guide for real reports. This is localhost, not Vercel.

`npm run qa:report` on the same build, Chromium only (`QA_ENGINES=chromium`): 360 and 1280 px, with and without JavaScript, all "layout OK". Firefox and WebKit could not launch here.

Reproduce:

```sh
npm run build
npx tsx scripts/e2e-server.ts 3111 27555 &        # fixture app, in-memory database
chrome-headless-shell --no-sandbox --remote-debugging-port=9222 about:blank &
CHROME_DEBUG_PORT=9222 npm run qa:lighthouse -- http://127.0.0.1:3111/r/SLUG
```

## Production • December 30, 2026

[Woodland public report](https://audit-desk-ecru.vercel.app/r/KtSlsXX1vz7MuModETUPsQ), revision `6972ee3`, Vercel production and Atlas. Lighthouse 13.9.1 measured the full X-ray page using default mobile simulation and the desktop preset. These are single runs. Both categories cleared the 90 threshold.

| Raw output | UTC | Performance | Accessibility | FCP | LCP | CLS | Blocking |
|---|---|---:|---:|---:|---:|---:|---:|
| [Mobile](lighthouse/woodland-live-mobile.json) | 07:41:08 | 98 | 100 | 1.0 s | 2.4 s | 0 | 30 ms |
| [Desktop](lighthouse/woodland-live-desktop.json) | 07:41:20 | 100 | 100 | 0.3 s | 0.4 s | 0.004 | 0 ms |

```sh
npm run qa:lighthouse -- https://audit-desk-ecru.vercel.app/r/KtSlsXX1vz7MuModETUPsQ
```

## Server-rendered Woodland report, December 29 UTC

Local production build with Lighthouse 13.9.1, a real Woodland audit and no screenshot because PSI returned 429. Run `npm run qa:lighthouse -- https://YOUR-APP/r/SLUG` on a public deployment.

| Raw output | Performance | Accessibility | FCP | LCP | CLS | Blocking time |
|---|---:|---:|---:|---:|---:|---:|
| [Mobile](lighthouse/woodland-local-mobile.json) | 99 | 100 | 0.6 s | 0.6 s | 0 | 100 ms |
| [Desktop](lighthouse/woodland-local-desktop.json) | 100 | 100 | 0.2 s | 0.2 s | 0 | 0 ms |

## Previous run (design pass, 2026-12-29)

Lighthouse 13.9.1 (installed in `/projects/sandbox/.tools`, outside the repo), Chrome Headless Shell 161.0.8219.4, attached over `--remote-debugging-port` because the full `chrome` binary crashes in this sandbox. Target: `http://127.0.0.1:3100/r/<slug>` of a clean production build (`rm -rf .next && npm run build && next start`), local memory MongoDB. Mobile uses Lighthouse's default simulated throttling (Moto G Power, slow 4G); desktop uses the desktop preset (1350x940, 40 ms RTT, 10 Mbit/s, no CPU slowdown).

Two pages were measured:

- **No-screenshot report**: the saved Deland Smiles audit from `docs/real-site-runs.raw.json` (inserted again, the clinic site was not fetched). `psi` is null, so there is no X-ray, and the Findings list is the primary list.
- **Dev X-ray demo**: `npm run dev-seed-xray-demo` (default, no `--pretend-speed-fails`). Its screenshot and element rectangles come from a real Lighthouse run of this app (`lighthouse/report-mobile.json`), clearly labelled "Local development demo" on the page. It is not a clinic.

| Page | Form factor | Performance | Accessibility | Best practices | SEO | FCP | LCP | CLS | TBT | Transfer |
|---|---|---|---|---|---|---|---|---|---|---|
| No-screenshot report | Mobile | 100 | 100 | 100 | 60 | 0.8 s | 0.8 s | 0 | 20 ms | 302,099 B |
| No-screenshot report | Desktop | 100 | 100 | 100 | 60 | 0.2 s | 0.2 s | 0 | 0 ms | 302,098 B |
| Dev X-ray demo | Mobile | 99 | 100 | 100 | 63 | 0.9 s | 2.2 s | 0.015 | 20 ms | 360,857 B |
| Dev X-ray demo | Desktop | 100 | 100 | 100 | 63 | 0.3 s | 0.5 s | 0.004 | 0 ms | 360,856 B |

Files: `lighthouse/nosc-report-{mobile,desktop}.json`, `lighthouse/nosc-summary-{mobile,desktop}.json`, `lighthouse/demo-xray-report-{mobile,desktop}.json`, `lighthouse/demo-xray-summary-{mobile,desktop}.json`. The summaries are extracts of the full reports (scores, metrics, total byte weight, audits that scored 0 in the accessibility, SEO and best-practices categories, run warnings). The table above was read back from the summary files. No run warnings.

SEO below 90 comes from one failed audit, `is-crawlable` ("Page is blocked from indexing"). That is intentional: report pages send `noindex, nofollow`. It is the only audit in those three categories that scored 0 on all four runs.

Why the file names are not `report-mobile.json`: `lighthouse/report-mobile.json` and `report-desktop.json` are the earlier real run (below). The dev X-ray demo and `tests/psi.test.ts` read `report-mobile.json` as their source of a real Lighthouse screenshot and node rectangles. Overwriting it changed the demo image and broke 2 tests (they look for the earlier LCP element), so it was restored from git and the new runs got new names.

### What changed to get there

The first run of the design-pass build gave the X-ray demo on mobile **Performance 91, CLS 0.175** (no-screenshot report: 100, CLS 0). The `layout-shifts` audit named `body > main` (score 0.161) and the X-ray divider (about 0.014 in small steps).

Cause, confirmed with a `PerformanceObserver` in Playwright: the body is a flex column, so `<main class="mx-auto max-w-6xl">` shrank to the width of the Suspense fallback ("Loading report...", 147 px wide, centred at x=132). When the streamed report replaced it, `main` jumped to 412 px wide. Fix: `w-full` on `main` (commit "fix: full-width report main so streamed content does not shift"). After the fix the observer saw 0.0149 in total, all from the divider's one-time intro sweep (it animates `left`, which counts as a layout shift). Re-run: Performance 99, CLS 0.015.

## Earlier run (before the design pass)

Same setup, page content was the Deland Smiles audit on the pre-design report page. Files: `lighthouse/report-mobile.json`, `report-desktop.json`, `summary-*.json` (kept unchanged, see above).

| | Performance | Accessibility | Best practices | SEO | FCP | LCP | CLS | TBT |
|---|---|---|---|---|---|---|---|---|
| Mobile | 98 | 100 | 100 | 60 | 0.8 s | 2.4 s | 0 | 30 ms |
| Desktop | 100 | 100 | 100 | 60 | 0.2 s | 0.2 s | 0 | 0 ms |

## Caveats for the earlier local runs

- Localhost only. The numbers say nothing about Vercel, Atlas latency or real phones.
- The X-ray demo image is 412x1761 px (webp, served by `/r/[slug]/screenshot`). A real PSI full-page screenshot of a long clinic page may be larger; its weight on LCP is untested in those historical runs.

## Screenshots

`docs/screenshots/`, taken with Playwright (headless shell) on the final build. 360 px uses `isMobile` + `hasTouch` at device scale 1; 1280 px is desktop. Full page unless the name says otherwise. See `docs/design/final-critique.md` for the review of these images and `README.md` (Verification) for what the scripts checked.

## Phase 2 part C: after the report view hook, December 31, 2026

Same method as phase 1 (production build, `scripts/e2e-server.ts`, in-memory MongoDB, FIXTURE reports, Chrome headless shell attached with `CHROME_DEBUG_PORT=9222`, Lighthouse 13.9.1, mobile default simulation and desktop preset, `npm run qa:lighthouse`). The public page now calls `trackReportView()` (reads the request headers and the session cookie, then schedules one upsert with `after()`).

| Report | Run | Form factor | Performance | Accessibility | LCP | CLS | TBT |
|---|---|---|---:|---:|---:|---:|---:|
| History (X-ray) | 1 | Mobile | 96 | 100 | 0.6 s | 0.12 | 0 ms |
| History (X-ray) | 1 | Desktop | 100 | 100 | 0.2 s | 0 | 0 ms |
| History (X-ray) | 3 | Mobile | 100 | 100 | 0.6 s | 0 | 10 ms |
| History (X-ray) | 3 | Desktop | 100 | 100 | 0.2 s | 0 | 0 ms |
| Clinic 07 | 1 | Mobile | 100 | 100 | 0.7 s | 0 | 10 ms |
| Clinic 07 | 1 | Desktop | 100 | 100 | 0.2 s | 0 | 0 ms |

The script ran three times against a fresh server each time. The History report was measured once per run (runs 1 and 3 are summarised above, run 2 also scored 100 mobile and 100 desktop). **The first run scored 96 mobile because of a layout shift of 0.12 on that cold first load; runs 2 and 3 had CLS 0 and scored 100.** I did not find a cause. The hook adds no markup (it only reads headers and schedules work after the response), so I treat this as cold-start noise, but it is one observation and I cannot rule out a real intermittent shift. Every score is above the 90 threshold. Transfer size was 269,941 B against 269,727 B in the phase 1 run (about 0.2 KB more, within what a different slug and timestamps change).

Lighthouse's user agent is on the bot list, so these runs skipped the database write. Two plain `curl` requests with an ordinary browser agent and with `Googlebot/2.1` took 17 ms and 11 ms to the first byte on the local server (one request each, so this is an indication, not a benchmark). Summaries: `lighthouse/phase2-views-*-summary.json`. This is localhost, not Vercel.

## Phase 2 close: layout shift investigation, December 30, 2026

Setup: production build, `scripts/e2e-server.ts` with in-memory MongoDB and FIXTURE reports, Chrome headless shell on a fresh profile per run, Lighthouse 13.9.1, default mobile simulation and desktop preset. Reports: "FIXTURE History Dental" (X-ray) and "FIXTURE Clinic 07". Raw rows: `docs/lighthouse/phase2-close-*.json`.

**Before any change**, 6 runs on the History report, each with a fresh Chrome: mobile and desktop performance 100, accessibility 100 on all 12 results, CLS 0 every time, LCP 0.6 to 0.7 s. The earlier 0.12 did not reproduce in Lighthouse.

**Cause found with a controlled run.** A Playwright mobile context (412 px, 4x CPU slowdown, 1.6 Mbit/s, 150 ms latency, fresh context each time) recorded `layout-shift` entries. Eight of eight runs showed the same 0.021 shift (0.020 plus 0.001) when the web fonts arrived: the header paragraph and the X-ray block below it moved. With font requests aborted the CLS was 0 (2 runs); with fonts delayed by 300 ms, 1 s and 2.5 s it was still 0.021 (2 runs each), so the shift follows the font swap whenever it happens. The app used `display: "swap"` for both fonts. Lighthouse's 0.12 on one cold run is consistent with the same mechanism at a worse moment, but I did not reproduce 0.12, so that link is inferred, not shown. In this sandbox the metric-adjusted fallback face also reports `error` (no Arial installed), so the shift may be smaller on machines that have it.

**Fix** (`src/app/layout.tsx`): `display: "optional"` for both fonts. The fonts stay preloaded and are used when they are ready in the browser's short block period; otherwise that page view keeps the fallback font. Layout, markup and styles are unchanged. Trade-off: on a slow first visit the report can show in the fallback font once. After the change, the same throttled test gave CLS 0 in 9 of 9 runs (normal, 300 ms and 2.5 s font delay, 3 each).

**After the fix**, Lighthouse, fresh Chrome per run:

| Report | Runs | Mobile perf / a11y | Desktop perf / a11y | CLS | LCP mobile |
|---|---:|---|---|---:|---|
| History (X-ray) | 6 | 100 / 100 in all 6 | 100 / 100 in all 6 | 0 in all | 0.6 to 0.7 s |
| Clinic 07 | 3 | 100 / 100 in all 3 | 100 / 100 in all 3 | 0 in all | 0.6 to 0.7 s |

`npm run qa:lighthouse` on the History report (one run each): mobile 100 / 100, desktop 100 / 100. The visual look of a normal load is unchanged; I did not compare fallback-font screenshots. Localhost only, not Vercel.

## Phase 3 part C: report additions and the before/after page, December 31, 2026

Setup as before: production build, `scripts/e2e-server.ts` with in-memory MongoDB and FIXTURE data, Chrome headless shell attached with `CHROME_DEBUG_PORT=9222` (one Chrome for all runs of this table), Lighthouse 13.9.1, default mobile simulation and desktop preset, `npm run qa:lighthouse` (the script now also accepts `/r/compare/<slug>`). Agency details, branding and a before/after link were set first, so the report shows every new section (executive summary, categories, metrics, page findings, before/after link, contact, branded header and footer). Report: "FIXTURE History Dental" (X-ray, 4 fixture pages, extended results).

| Page | Run | Mobile perf | Mobile a11y | Desktop perf | Desktop a11y |
|---|---|---|---|---|---|
| `/r/[slug]` full report | 1, 2, 3 | 100, 100, 100 | 100, 100, 100 | 100, 100, 100 | 100, 100, 100 |
| `/r/compare/[slug]` | 1, 2, 3 | 100, 100, 100 | 100, 100, 100 | 100, 100, 100 | 100, 100, 100 |

The new sections are server rendered and add no client JavaScript; the only addition to the client bundle of `/r/[slug]` is the existing small print button. Raw JSON of run 1: `docs/lighthouse/phase3c-*.json`. The summary variant was not run through Lighthouse separately (it is a subset of the same components). These are localhost numbers on fixture data, not Vercel numbers.

## Phase 3 close: final run, December 30, 2026 (local production build)

Same setup as the part C run above: production build of `feature/phase-3-advanced-auditing` (includes the history chart label fix), `scripts/e2e-server.ts` with in-memory MongoDB and FIXTURE data, Chrome headless shell 1260 attached with `CHROME_DEBUG_PORT=9222`, Lighthouse 13.9.1, default mobile simulation and the desktop preset, `npm run qa:lighthouse`. Agency details, branding and a before and after link were set first. One run per page and form factor.

| Page | Form factor | Performance | Accessibility | FCP | LCP | CLS | TBT | Transfer |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| `/r/[slug]` full report | Mobile | 100 | 100 | 0.8 s | 0.8 s | 0 | 10 ms | 280,287 B |
| `/r/[slug]` full report | Desktop | 100 | 100 | 0.2 s | 0.2 s | 0 | 0 ms | 280,288 B |
| `/r/compare/[slug]` before and after | Mobile | 100 | 100 | 0.6 s | 0.6 s | 0 | 10 ms | 241,733 B |
| `/r/compare/[slug]` before and after | Desktop | 100 | 100 | 0.2 s | 0.2 s | 0 | 0 ms | 241,733 B |

No run warnings. Summaries: `lighthouse/phase3-final-*-summary.json`. Compared with the phase 1 closing run (History report, branded, 271,069 B), the full report is about 9 KB heavier because of the phase 3 sections, with the same scores. All four values are above the 90 threshold and at the 100 baseline. These are localhost numbers on fixture data with a 1x1 fixture screenshot, not Vercel numbers on a real report.

`QA_ENGINES=chromium npm run qa:report` on the same build and report:

```
chromium-360-nojs layout OK
chromium-360 no divider to test
chromium-360 layout OK
chromium-1280-nojs layout OK
chromium-1280 no divider to test
chromium-1280 layout OK
```

"no divider to test" means the fixture report has no X-ray divider at that state; it is a skipped sub-check, not a failure. Firefox and WebKit could not launch (see `testing.md`).

## Release gate

Production measurements for the stacked changes are pending approval and deployment. Save the mobile and desktop JSON from the same public report and record the commit, URL and timestamp. Both performance and accessibility must reach 90 on each device.

### Local fixture at 1cbd87e

Windows, Next production build, isolated MongoDB, Chromium, public fixture report on 127.0.0.1 port 3178. Output from npm run qa:lighthouse follows.

```text
mobile performance 99
mobile accessibility 100
desktop performance 100
desktop accessibility 100
```

## Production public report, 2026-12-31

Lighthouse 13.9.1 ran against the existing Woodland public report on auditdesk.vercel.app after deployment of merge 1a96739. One headless Chrome run per device, limited to performance and accessibility. The mobile run started at 16:41:12 UTC and desktop at 16:41:39 UTC.

| Device | Performance | Accessibility | FCP | LCP | TBT | CLS | Speed Index |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Mobile | 87 | 100 | 1.1 s | 2.6 s | 20 ms | 0 | 12.9 s |
| Desktop | 100 | 100 | 0.3 s | 0.5 s | 0 ms | 0.004 | 1.1 s |

Mobile performance fell below the 90 target. Both accessibility scores and desktop performance met it.
