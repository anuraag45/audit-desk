# Automated accessibility and interaction results

These are machine checks, run by an agent in a Linux sandbox against the production build and the in-memory FIXTURE server (`scripts/e2e-server.ts`). They are not usability results; those are in `results.md` and are **PENDING: no sessions run**.

Run date: 2027-01-01 (UTC, as reported by the sandbox clock; the date comes from `date -u` in the same command as the run). Browser: Playwright Chromium (headless shell). Firefox and WebKit were not run.

## What the new spec checks

Spec: `tests/e2e/99zzz-ux-a11y.spec.ts` (12 tests, plus the shared sign-in setup).

| Test | What it checks |
|---|---|
| axe, signed-in pages and public report at 1280px / 360px | axe-core with tags `wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa` (helper `expectNoAxeViolations` in `tests/e2e/helpers.ts`) on `/dashboard`, the FIXTURE History Dental audit detail page, the public report of FIXTURE Clinic 08 (no X-ray) and the public report of FIXTURE History Dental (with X-ray). Any violation fails the test. |
| axe, login page at 1280px / 360px | Same rules on `/login` in a signed-out context. |
| skip link | First Tab on `/dashboard` focuses a visible "Skip to content" link; Enter moves focus to `#content`. |
| focus order | No positive `tabindex` on `/dashboard`; the first 15 Tab stops have a box, have a focus indicator (outline or box shadow), and follow DOM order. |
| X-ray divider keys | On the X-ray report, the `role=slider` divider responds to Home (0), ArrowRight (+5), Shift+ArrowRight (+20), ArrowLeft (-5), End (100), clamps at 100, and has `aria-valuetext`. |
| key press before the intro sweep | At 360 x 640: focus the divider while it is off screen, press Home, scroll it into view, wait 1.6 s, press ArrowRight; value must be 5. Pins the bug fixed below. |
| fix plan checkboxes | Space toggles the first fix plan checkbox on and off (`aria-checked`), the focused checkbox has an outline, Tab goes from the name field to the email field and on to "Send my enquiry". |
| reflow at 200% and 400% zoom | No horizontal scrolling on the same four pages at 640 x 450 (1280 px window at 200%) and 320 x 256 (WCAG 1.4.10, 1280 x 1024 at 400%). |
| doubled font size | Public report with `html { font-size: 200% }` has no horizontal scrolling. |

## Commands and real results

All commands run from the repository root on branch `feature/ux-case-study`.

| Command | Result |
|---|---|
| `npm run lint` | exit 0, clean. Note: when a `playwright-report/` folder from an earlier e2e run is present, ESLint also scans its bundled JavaScript and reports 220 errors and 2844 warnings, all inside `playwright-report/`. The folder is gitignored; with it moved aside lint is clean. Not changed in this branch. |
| `npm run typecheck` | exit 0, clean |
| `npm test` | 95 of 96 files passed, 1058 tests passed, 1 skipped. 1 file fails to load: `tests/fetcher/fetch.test.ts` needs `tests/fetcher/fixtures/cert.pem`, generated with openssl (README), and openssl is not installed in the sandbox. Same as the baseline before this work. |
| `npm run build` | exit 0 |
| `E2E_BROWSERS=chromium npx playwright test -c tests/e2e/playwright.config.ts 99zzz` (after the fix) | 13 passed (12 spec tests plus setup), 0 failed |
| `E2E_BROWSERS=chromium npm run test:e2e` (full suite, after the fix) | **147 passed, 6 skipped, 0 failed**, 6.6 min. The 6 skipped are the screenshot specs gated by `E2E_SCREENSHOTS`. Baseline before the UX work was 132 passed, 6 skipped. |

### Run history (what failed on the way)

1. First run of the new spec alone: 11 passed, 1 failed (counts as reported then, before the last spec test was added). The X-ray divider test timed out because the FIXTURE Clinic 08 report has no stored screenshot, so no X-ray is shown. The test now uses the FIXTURE History Dental report, and `scripts/e2e-seed.ts` gives that audit a 1 x 1 PNG `fullPageScreenshot` (the same placeholder image already used for `finalScreenshot`), so its report renders the X-ray.
2. Spec alone after that: 12 passed.
3. First full suite run: 145 passed, 6 skipped, 1 failed. The X-ray divider test got 100 after Home then ArrowRight, expected 5. Cause below (a real bug).
4. The regression test "a key press before the X-ray scrolls into view is not undone by the intro sweep" was run against the **unfixed** component: failed with "Expected: 5, Received: 60" (the sweep had reset the divider to its rest position, 55, before the key press).
5. After the fix: spec alone 12 passed; full suite 147 passed, 6 skipped, 0 failed.

## axe violations found

**None** on the pages and widths listed above. axe found no WCAG 2.0, 2.1 or 2.2 A/AA violations on login, dashboard, audit detail, or the public report with and without the X-ray, at 1280 and 360 px. The existing `70-responsive.spec.ts` also passed (all private pages and the Clinic 08 report at seven widths).

## Issues found and fixed

| Issue | Found by | Fix | Test |
|---|---|---|---|
| X-ray intro sweep overrode keyboard input. If the divider received a key press (Home, arrows) before the viewer scrolled into view, the one-time sweep started afterwards and moved the divider back to its rest position. A keyboard user's choice was lost. | full e2e run, reproduced deterministically | `src/components/report/xray-viewer.tsx`: a `touched` ref is set on the first key press or drag (inside `interrupt()`), and the sweep does not start once it is set. | `99zzz-ux-a11y.spec.ts` "a key press before the X-ray scrolls into view is not undone by the intro sweep" (fails on the old code, passes now) |
| H-04: report error page retry button about 30 px high, unstyled, no `type`. | `docs/ux/heuristic-evaluation.md` | `src/app/r/[slug]/error.tsx` uses the same classes as `src/app/dashboard/error.tsx`: `min-h-11` (44 px), 2 px ink border, semibold, `type="button"`. | `tests/ux/report-error.test.ts` (renders both error components and compares the button markup). The error boundary cannot be triggered in the fixture server, so this is a markup test, not a browser test. |

## What remains and what these checks do not cover

- **Automated checks catch only part of WCAG.** axe does not judge whether text alternatives are meaningful, whether headings make sense, or whether the reading order is logical to a person.
- **Focus indicator check is weak.** It passes when the element has any non-`none` outline or box shadow. Chromium's default focus ring counts, so the test does not prove that the app's own 3 px ring is what users see, or that it has 3:1 contrast against every background.
- **Focus order was checked only on `/dashboard`** and only for the first 15 stops.
- **Zoom is simulated by viewport size** (and a root font-size override), not by browser zoom, so it does not cover zoom-specific rendering bugs.
- **Only Chromium.** No Firefox, WebKit, real phones, or screen readers (NVDA, VoiceOver, TalkBack) were used.
- **FIXTURE data only.** The X-ray image is a 1 x 1 placeholder with no outlines or pins, so pin buttons and outline overlays on a real screenshot were not checked by this spec.
- **Open findings from the heuristic evaluation remain open**: H-05 (dashboard inline links about 20 px tall), H-06 (no-JavaScript report shows only "Loading report..."), H-07, H-08, H-09, H-10. axe did not flag H-05; WCAG 2.2 target size (2.5.8) has an exception for links inside a sentence, so passing axe does not mean the 44 px goal in the design system is met.
