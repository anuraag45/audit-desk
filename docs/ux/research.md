# UX research: Audit Desk

**Status of this document.** No user interviews, surveys or usability sessions have been run. Everything below is a hypothesis derived from the product itself (its README, `docs/user-guide.md`, `docs/design/*` and the code under `src/app` and `src/components`). Personas and journeys are **assumed, not from interviews**. They contain no quotes and no numbers about real people. Human testing is planned in the usability kit (FEAT-004) and its results stay pending until sessions are run.

## What the product is

Audit Desk is a private tool for one agency owner. The owner audits a small business website (a dental clinic is the worked example), shares an unguessable public link to a report, and receives enquiries from the clinic visitor who reads it (`docs/user-guide.md`, sections "Audits", "Sharing a report", "Leads"). Two surfaces follow from that:

- **Dashboard** (`src/app/dashboard`, `src/app/login`): staff-only, dense, used on a desk and sometimes a phone.
- **Public report** (`src/app/r/[slug]`, `src/components/report`): read once or twice by a non-technical person, most likely on a phone, with no account.

## Personas (assumed, not from interviews)

### P1. Agency owner (assumed, not from interviews)

- **Role in the product:** the only dashboard user. Creates audits, shares links, follows up leads.
- **Assumed goals:** find out quickly which prospects have real problems, send a report that looks credible, know when someone enquires.
- **Assumed constraints:** works alone, switches between desktop and phone, may be interrupted mid-task, is comfortable with web terms.
- **Evidence in the product for this assumption:** single seeded admin (`scripts/seed-admin.ts`), no signup route (comment in `src/app/login/page.tsx`), session-expired dialog that returns to the same page (`src/components/shell/session-expired.tsx`).

### P2. Clinic visitor (assumed, not from interviews)

- **Role in the product:** opens the public link from a message or email from the agency. Owns or manages a small clinic.
- **Assumed goals:** understand in seconds whether the website has a problem, what it means for patients finding the clinic, and what to do about it.
- **Assumed constraints:** not technical, reading on a phone, may be sceptical of a cold message, will not create an account.
- **Evidence in the product for this assumption:** the design brief in `docs/design/critique.md` and `docs/design/final-critique.md` ("10-second understanding", no jargon in the headline), the form that asks for only a name and an email (`src/components/report/fix-plan.tsx`).

## Pain points (hypotheses)

Each is something the code or screenshots show, not something a user reported.

| # | Persona | Pain point | Where it shows |
|---|---|---|---|
| PP1 | P1 | On a bad connection the sign-in button stays on "Signing in..." with no message (found by running it, see H-02). | `src/app/login/login-form.tsx`, `docs/ux/screenshots/login-offline-before-360.png` |
| PP2 | P1 | Sign-in fields used placeholders as labels, so the label disappears while typing, and fields were 42 px tall on a phone. | `docs/ux/screenshots/login-before-360.png` |
| PP3 | P2 | A failed enquiry always said "Please check the fields", even when the connection or the link was the problem. The visitor's name and email were fine. | `docs/ux/screenshots/enquiry-offline-before-360.png` |
| PP4 | P2 | Without JavaScript the report shows only "Loading report..." | `docs/design/final-critique.md`, "Not fixed" |
| PP5 | P2 | On a fully failing site the report repeats four red "Break" rows. | `docs/design/final-critique.md`, "Not fixed" |
| PP6 | P1 | Inline text links on the dashboard are about 20 px tall. | `docs/design/final-critique.md`, "Not fixed" |
| PP7 | P2 | The report error page has an unstyled, 30 px high "Try again" button. | `src/app/r/[slug]/error.tsx` |

## Journeys (assumed, not from interviews)

### Agency owner: from prospect to enquiry

| Step | Action | Screen | Possible friction (hypothesis) |
|---|---|---|---|
| 1 | Sign in | `/login` | Connection failure, password manager needs real labels (PP1, PP2) |
| 2 | Create an audit | `/dashboard/audits/new` | Duplicate URL dialog names the earlier audit (already handled, user guide "Audits") |
| 3 | Wait for the scan | audit detail page | Speed test can take longer than the rest, shown as pending |
| 4 | Read results and notes | audit detail | Many checks, private notes kept off the public report |
| 5 | Share | share panel | Revoke is permanent, confirmed in a dialog |
| 6 | Get an enquiry | bell, Leads | Notifications poll about once a minute |

### Clinic visitor: from link to enquiry

| Step | Action | Screen | Possible friction (hypothesis) |
|---|---|---|---|
| 1 | Open link | `/r/<slug>` | Needs JavaScript (PP4) |
| 2 | Read headline and first stop | report top | Designed for a 10-second read |
| 3 | Open a stop, drag the X-ray divider | journey path, X-ray | Keyboard and touch both supported (`src/components/report/xray-viewer.tsx`) |
| 4 | Tick fixes | fix plan | Ticking is optional |
| 5 | Send one enquiry | fix plan form | Errors must say what went wrong (PP3) |

## Problem statements

1. The agency owner needs to sign in from any device and connection and know what happened when it fails, because a silent stuck button looks like a broken product.
2. The clinic visitor needs to send an enquiry and learn the true reason when it does not go through, because a wrong reason ("check the fields") makes them retype correct data or give up.
3. Both people need forms whose labels stay visible and whose controls are large enough to hit with a thumb.

## How might we

- HMW tell someone their connection failed, in the words they would use, and let them retry without losing input?
- HMW keep the form labels visible for the whole time someone types?
- HMW let the report be read without JavaScript?
- HMW show a fully failing site without four identical red rows?
- HMW make every dashboard link as easy to hit as a button?

The first two are addressed in `heuristic-evaluation.md` (H-01 to H-03). The rest are open.

## What was not done

No interviews, analytics review or usability sessions. Nothing here measures how people actually behave. The assumptions above should be checked with the kit in `docs/usability/` once it exists and sessions are run.
