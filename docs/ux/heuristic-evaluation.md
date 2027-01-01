# Heuristic evaluation (Nielsen's 10)

Evaluator: one engineer, reading the code and running the production build against the fixture server (FIXTURE data only). This is an expert review, not user research. Date of the run: see the commit date of this file.

Severity scale: 0 not a problem, 1 cosmetic, 2 minor, 3 major, 4 catastrophic. Status: **fixed** (code change plus test in this branch) or **open**.

Screenshots are in `docs/ux/screenshots/`, produced by `node scripts/ux-screenshots.mjs before|after` against `scripts/e2e-server.ts`. "Before" was captured from the unchanged main code, "after" from this branch. Each name ends in `-1280.png` or `-360.png`.

## Findings that were fixed

| ID | Heuristic | Finding | Sev | Evidence | Status | Test |
|---|---|---|---|---|---|---|
| H-01 | 6 Recognition rather than recall; 7 Flexibility and efficiency (touch) | Sign-in fields used placeholders as their only visible label, and were 42 px (fields) and 40 px (button) tall. Labels vanish while typing; targets were under the 44 px the rest of the app uses (`src/components/ui/button.tsx`). | 2 | `login-before-360.png`, `login-before-1280.png` vs `login-offline-after-360.png`, `src/app/login/login-form.tsx` | fixed | `tests/e2e/71-ux-fixes.spec.ts` "fields have visible labels and 44 px touch targets" |
| H-02 | 1 Visibility of system status; 9 Help users recover from errors | When the login request failed to reach the server (fetch rejects), nothing caught it. The button stayed on "Signing in..." and disabled, with no message. | 3 | `login-offline-before-360.png` (stuck, greyed button) vs `login-offline-after-360.png` (message, enabled button) | fixed | `71-ux-fixes.spec.ts` "a lost connection shows a message and re-enables the button" |
| H-03 | 9 Help users recover from errors | Every enquiry failure showed "Could not send. Please check the fields and try again.", including offline, expired link and server errors. Only 429 was special-cased. | 2 | `enquiry-offline-before-360.png`, `enquiry-expired-before-360.png` vs the `-after-` files; `src/components/report/fix-plan.tsx` | fixed | `tests/report/fix-plan.test.ts` "enquiryErrorMessage", `71-ux-fixes.spec.ts` "enquiry errors name the cause" |
| H-04 | 4 Consistency and standards | The report error page used a bare, unstyled button (`px-3 py-1`, about 30 px high, no `type`) while the dashboard error page uses a 44 px bordered button. Now uses the same classes and `type="button"`. | 2 | `src/app/r/[slug]/error.tsx` vs `src/app/dashboard/error.tsx` | fixed | `tests/ux/report-error.test.ts` (markup test; the error boundary cannot be triggered in the fixture server, so there is no browser test) |
| H-11 | 3 User control and freedom | Found by the automated keyboard tests (`docs/usability/automated-results.md`). If a keyboard user moved the X-ray divider before the viewer scrolled into view, the one-time intro sweep then started and moved the divider back to its rest position, discarding the user's choice. The sweep now never starts after the first key press or drag. | 2 | `src/components/report/xray-viewer.tsx`; failing run "Expected: 5, Received: 60" on the old code | fixed | `tests/e2e/99zzz-ux-a11y.spec.ts` "a key press before the X-ray scrolls into view is not undone by the intro sweep" |

## Open findings

| ID | Heuristic | Finding | Sev | Evidence | Status |
|---|---|---|---|---|---|
| H-05 | 5 Error prevention; 7 Flexibility | Dashboard inline text links are about 20 px tall. | 2 | `docs/design/final-critique.md` "Not fixed" | open |
| H-06 | 1 Visibility of system status | Without JavaScript the public report shows only "Loading report...". | 3 | `docs/design/final-critique.md`, `nojs-fail-all-360.png` in `docs/screenshots/` | open (Cache Components constraint) |
| H-07 | 8 Aesthetic and minimalist design | A site failing every check shows four identical red "Break" rows. | 1 | `docs/screenshots/state-fail-all-360.png` | open |
| H-08 | 2 Match between system and real world | "Break", "stop" and "X-ray" are product metaphors. Whether non-technical readers understand them is unknown and needs testing. | unrated | `src/components/report/journey-path.tsx` | open, needs sessions |
| H-09 | 3 User control and freedom | Revoking a public link cannot be undone. It is guarded by a confirmation dialog and the guide says to regenerate instead. | 1 | `src/components/audits/share-panel.tsx` line 177, `docs/user-guide.md` | open, acceptable by design |
| H-10 | 10 Help and documentation | The guide is a repository file, not reachable from the dashboard. Not verified whether an in-app help link exists on every page. | 1 | `docs/user-guide.md` | open |

## Checked and found adequate

- Skip link on dashboard pages (`src/components/shell/shell-client.tsx` line 221).
- Status is shown by icon and word, not colour alone (`docs/design/final-critique.md`).
- Reduced motion: the pulse is `motion-safe:` (`src/components/report/scan-progress.tsx`), the X-ray sweep checks `prefers-reduced-motion` (`xray-viewer.tsx`).
- Focus ring: global 3 px `:focus-visible` in `src/app/globals.css`.
- Existing axe checks at seven widths (`tests/e2e/70-responsive.spec.ts`).
- Added axe checks on login, dashboard, audit detail and two public reports (one with the X-ray, one without) at 1280 and 360 px, plus keyboard, focus order and reflow tests (`tests/e2e/99zzz-ux-a11y.spec.ts`). No axe violations; results in `docs/usability/automated-results.md`.

## Not covered

No screen reader run, no real device test, no user sessions (the usability kit is in `docs/usability/`; `results.md` is PENDING: no sessions run). The public report was checked on the fixture audit only.
