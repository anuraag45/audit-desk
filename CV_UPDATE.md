# CV update: Audit Desk UX work

Every claim has an evidence path (a file, or a command that reproduces it). Branch: `feature/ux-case-study`. Numbers come from `docs/usability/automated-results.md` and the FIXTURE server, not from real users. No usability sessions have been run and no Figma file exists.

## Suggested bullets

1. Reviewed my own full-stack product against Nielsen's 10 heuristics, recording 10 findings with severity and evidence (an 11th came from automated keyboard tests), and fixed 5 of the 11 with a test each (sign-in labels and touch targets, a silent network failure on sign-in, misleading enquiry errors, an unstyled error button, a keyboard bug in the X-ray viewer).
   Evidence: `docs/ux/heuristic-evaluation.md`; tests `tests/e2e/71-ux-fixes.spec.ts`, `tests/report/fix-plan.test.ts`, `tests/ux/report-error.test.ts`, `tests/e2e/99zzz-ux-a11y.spec.ts`; before/after images in `docs/ux/screenshots/`.
2. Added 12 accessibility and keyboard end-to-end tests (axe-core WCAG 2.0 to 2.2 A/AA on 5 pages at 1280 and 360 px, skip link, focus order, slider keys, reflow at 200% and 400% zoom). axe found 0 violations, and the keyboard tests found one real bug, now fixed. The full Chromium suite passed 147, skipped 6, failed 0.
   Evidence: `docs/usability/automated-results.md`; run `E2E_BROWSERS=chromium npm run test:e2e` after `npm run build`.
3. Wrote a usability test kit (plan, moderator script, consent form, note and result templates) and a design system tokens file that is checked against the stylesheet by 7 tests and a contrast script.
   Evidence: `docs/usability/`; `docs/design-system/tokens.json`; `tests/design-system/tokens.test.ts`; `node scripts/contrast-check.mjs` (exit 0).

## Skills table

| Skill | Evidenced? | Evidence |
|---|---|---|
| Heuristic evaluation | Yes, one evaluator (me), expert review only | `docs/ux/heuristic-evaluation.md` |
| UX research | Partly: assumed personas and journeys, no participants | `docs/ux/research.md` |
| Accessibility testing (automated) | Yes, axe-core and keyboard tests | `tests/e2e/99zzz-ux-a11y.spec.ts`, `docs/usability/automated-results.md` |
| Accessibility testing (screen reader, devices) | No | Listed as not done in `docs/ux/heuristic-evaluation.md` ("Not covered") |
| Usability test planning | Yes, documents only | `docs/usability/test-plan.md`, `moderator-script.md`, `consent-form.md` |
| Usability test moderation and analysis | No, no sessions run | `docs/usability/results.md` (PENDING) |
| Wireframing | Yes, hand-written SVG frames | `docs/figma-import/*.svg` |
| Figma | **Not evidenced.** No Figma file exists; frames are import-ready only | `docs/figma-import/MANUAL_STEPS.md`, `prototype-flow.md` |
| Design tokens and contrast checking | Yes | `docs/design-system/tokens.json`, `scripts/contrast-check.mjs` |
| Front-end fixes in React / Next.js / TypeScript | Yes | `src/app/login/login-form.tsx`, `src/lib/report/fix-plan.ts`, `src/components/report/xray-viewer.tsx`, `src/app/r/[slug]/error.tsx` |
| Playwright and Vitest testing | Yes | `tests/e2e/`, `tests/`; `npm test` |

## Design system

- 20 colour tokens, fonts, sizes, spacing and breakpoints documented from `src/app/globals.css`: `docs/design-system/tokens.json`, `docs/design-system/README.md`.
- 7 tests keep tokens and stylesheet in step: `npx vitest run tests/design-system`.
- Contrast of every used pair checked by script; one pair (accent on second paper tone, 4.19:1) is documented as not for text: `node scripts/contrast-check.mjs`, `docs/design-system/README.md`.
- This is documentation of an existing system, not a published Figma library.

## Usability testing results

**Pending. No sessions have been run.** No participants, task success rates, SUS scores or quotes exist. Evidence: `docs/usability/results.md`. Do not put usability outcomes on a CV until it is filled in.

## Links

| Item | Link |
|---|---|
| Live app | https://audit-desk-ecru.vercel.app (linked from `README.md`) |
| Case study page | https://anuraaag.xyz/case-studies/audit-desk/ (source: `src/CaseStudy.tsx` in the portfolio repo) |
| Figma file | not yet published |
| Clickable prototype | not yet published |
| Usability results | pending |

## Evidence index

| Claim | Path or command |
|---|---|
| 10 heuristic findings plus 1 from keyboard tests, 5 fixed, 6 open | `docs/ux/heuristic-evaluation.md` |
| Before and after screenshots | `docs/ux/screenshots/` (made by `scripts/ux-screenshots.mjs`) |
| 12 new e2e tests, 0 axe violations | `docs/usability/automated-results.md`; `tests/e2e/99zzz-ux-a11y.spec.ts` |
| Chromium e2e 147 passed, 6 skipped, 0 failed | `docs/usability/automated-results.md` (recorded run) |
| Vitest result and the one suite that cannot load (no openssl for `tests/fetcher/fetch.test.ts`) | `npm test`; final numbers recorded in `docs/usability/automated-results.md` |
| Assumed personas | `docs/ux/research.md` |
| Figma-ready frames, no Figma file | `docs/figma-import/` |
| Usability kit | `docs/usability/` |
| Public case study URL | https://anuraaag.xyz/case-studies/audit-desk/ (verified HTTP 200) |
