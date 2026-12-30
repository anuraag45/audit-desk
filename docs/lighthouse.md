# Lighthouse on the public report page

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
