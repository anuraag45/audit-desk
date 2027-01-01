# Usability test plan

**Status: no sessions have been run.** This is a plan. Results go in `results.md`, which stays "PENDING: no sessions run" until real sessions happen. Nothing in this kit is data about real people.

Related: personas and hypotheses in `../ux/research.md`, expert findings in `../ux/heuristic-evaluation.md`, automated checks in `automated-results.md`.

## Goals

1. Can a clinic visitor (persona P2) tell, within a short first read of the public report, whether the website has a problem and where?
2. Do visitors understand the product words "Break", "stop" and "X-ray" (open finding H-08)?
3. Can a visitor choose fixes in the fix plan and send one enquiry without help?
4. Can the agency owner (persona P1) run an audit, share the public link and find the resulting enquiry?

## Method

- Moderated, one participant at a time, think-aloud, 45 minutes each.
- Remote (screen share) or in person. Record screen and audio only with consent (`consent-form.md`).
- The moderator follows `moderator-script.md`. One note taker fills `observation-notes-template.md` per participant.
- Use a local or staging build seeded with FIXTURE data (for example `scripts/e2e-server.ts`). Never show a real clinic's data to a participant who is not that clinic.
- Sessions 1 to 3 on a phone (or Chrome at 360 px), sessions 4 and 5 on a desktop at 1280 px. This matches the assumed use in `../ux/research.md`.

## Participants: 5

Five sessions find most of the serious problems in one flow and keep the study small enough for one person to run. This is a planning number, not a guarantee.

| Slot | Persona | Device | Recruit criteria |
|---|---|---|---|
| P-01 | P2 clinic visitor | Phone | Owns, manages or works front desk at a small clinic or practice (dental, physio, vet or similar). Not a web professional. |
| P-02 | P2 clinic visitor | Phone | As P-01. At least one of P-01 to P-03 aged 55 or over. |
| P-03 | P2 clinic visitor | Phone | As P-01. At least one of P-01 to P-03 uses a screen reader, screen magnifier or large text setting, if one can be recruited. |
| P-04 | P1 agency owner | Desktop | Runs or works at a small web, SEO or marketing agency, or freelances in that area. Has sent a website audit or proposal to a prospect before. |
| P-05 | P1 agency owner, or P2 | Desktop | As P-04, or a P2 participant on desktop if P1 recruiting fails. |

Exclude: anyone who has worked on Audit Desk, and friends or family of the moderator where possible. Record the actual mix in `results.md`, including any slot that could not be filled.

Incentive: to be decided (placeholder). Screener questions: role, clinic or agency size, device used for email, assistive technology used (optional).

## Task scenarios

Read each scenario aloud. Do not use the words on the screen (for example do not say "fix plan" or "X-ray").

| ID | Persona | Scenario given to the participant | Success criteria | Time guide |
|---|---|---|---|---|
| T1 | P2 | "A web agency sent you this link about your clinic's website. Take a look and tell me what you think it says about your website." | Participant states in their own words whether the site has problems and names at least one affected step (for example being found in search, or booking) without prompting. | 3 min |
| T2 | P2 | "Which problem would you want fixed first, and why?" | Points to a failing item and gives a reason that matches the report's wording. Record whether they used the X-ray picture or the list. | 3 min |
| T3 | P2 | "Move the picture comparison so you can see the problem on your page." (Phone: drag. Optional keyboard variant for a keyboard user.) | Moves the divider and describes what changed. | 2 min |
| T4 | P2 | "You would like the agency to help with two of these problems. Let them know." | Ticks exactly the two chosen fixes, fills name and email, sends, and sees the confirmation message. | 4 min |
| T5 | P2 | "Before you send anything, what happens to your details when you press send?" | Can find or state who receives the enquiry (the agency). Record uncertainty. | 2 min |
| T6 | P1 | "Sign in and check this prospect's website: [URL of a site the team owns or may audit, chosen by the moderator]." | Signs in, starts a new audit from the dashboard and reaches the audit detail page. | 4 min |
| T7 | P1 | "Send the clinic a link they can open without an account." | Creates or copies the public link from the share panel. | 3 min |
| T8 | P1 | "A clinic has replied through one of your reports. Find their message." | Finds the lead under Leads or through the notification bell. | 3 min |
| T9 | P1 | "You sent the link by mistake. Stop the clinic from opening it." | Revokes the link and confirms the dialog; can explain that it cannot be undone. | 2 min |

A task is a **success** if the criteria are met without help, a **partial** if met after one hint, and a **fail** otherwise or if the participant gives up. Record time on task from the end of reading the scenario to the participant saying they are done.

## Questionnaires

### SEQ (Single Ease Question), after every task

"Overall, how difficult or easy was this task to complete?" 1 = very difficult, 7 = very easy.

### SUS (System Usability Scale), once at the end

Rate each from 1 (strongly disagree) to 5 (strongly agree).

1. I think that I would like to use this system frequently.
2. I found the system unnecessarily complex.
3. I thought the system was easy to use.
4. I think that I would need the support of a technical person to be able to use this system.
5. I found the various functions in this system were well integrated.
6. I thought there was too much inconsistency in this system.
7. I would imagine that most people would learn to use this system very quickly.
8. I found the system very cumbersome to use.
9. I felt very confident using the system.
10. I needed to learn a lot of things before I could get going with this system.

Scoring: for odd items subtract 1 from the answer, for even items subtract the answer from 5, add the ten values and multiply by 2.5. The score is 0 to 100. For P2 participants, "the system" means the report page they saw. Note this in the results because SUS is usually given for a whole product.

### Closing questions

- "In your own words, what does 'Break' mean on this page?" (H-08)
- "What was the most confusing moment?"
- "Would you reply to an agency that sent you this? Why or why not?"

## Measures and analysis

- Per task: success, partial or fail; time on task; SEQ.
- Per participant: SUS score.
- Issues: each observed problem gets an ID (U-01, U-02, ...), the tasks and participants where it occurred, a severity from 0 to 4 on the same scale as `../ux/heuristic-evaluation.md`, and a link to the matching H- finding if one exists.
- With five people, report counts ("3 of 5"), not percentages, and no statistical claims.

## Ethics and data

- Written or recorded consent before any recording (`consent-form.md`).
- Store recordings outside the repository. Commit only anonymised notes using participant codes P-01 to P-05.
- Participants may stop at any time without giving a reason.
