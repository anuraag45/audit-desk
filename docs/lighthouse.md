# Lighthouse on the public report page

Real run, 2026-12-29. Lighthouse 13.9.1 (installed in a scratch folder outside the repo, so `package.json` is unchanged), Chrome Headless Shell 161.0.8219.4 from `npx playwright install chromium`. Target: `http://127.0.0.1:3100/r/<slug>` of the production build (`next start`), local memory MongoDB. Page content is the saved Deland Smiles audit (restored from the raw run, the clinic site was not fetched again).

Caveat: this is localhost, so the numbers say nothing about Vercel or real mobile networks. Mobile uses Lighthouse's default simulated throttling.

| | Performance | Accessibility | Best practices | SEO | FCP | LCP | CLS | TBT |
|---|---|---|---|---|---|---|---|---|
| Mobile | 98 | 100 | 100 | 60 | 0.8 s | 2.4 s | 0 | 30 ms |
| Desktop | 100 | 100 | 100 | 60 | 0.2 s | 0.2 s | 0 | 0 ms |

SEO 60 comes from one failed audit, `is-crawlable` ("Page is blocked from indexing"). That is intentional: report pages send `noindex, nofollow`. No other audit in the accessibility, SEO or best-practices categories scored 0.

Raw output: `lighthouse/report-mobile.json`, `lighthouse/report-desktop.json` (full), `lighthouse/summary-*.json` (extract).

The first attempt through chrome-launcher failed (no debugging port) and the full `chrome` binary crashes at start in this sandbox (crashpad handler error). The headless shell binary was started with `--remote-debugging-port` and Lighthouse attached to it.

## Screenshots

Taken with Playwright (Chromium headless shell) at 360 px and 1280 px, full page, logged in for the dashboard. In `docs/screenshots/`: `report-{360,1280}.png`, `dashboard-{360,1280}.png`, `leads-{360,1280}.png`. Measured horizontal overflow at both widths: 0 px for all six. The report screenshots show the speed check as "Could not verify" because PSI returned 429.
