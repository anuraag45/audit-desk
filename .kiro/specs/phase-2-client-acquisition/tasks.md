# Phase 2: Client acquisition. Tasks

Prerequisite: phase 1 tasks 1.1 to 1.8, 1.10 and 1.12 done (models, guards, shell, notifications). Boxes are ticked only after the task's tests pass and typecheck, lint and the full test run are green.

- [ ] **2.1 Models and indexes** (R3, R5, R7, R8, R9, R10, R4). Prospect, Communication, FollowUp, EmailTemplate, OutreachDraft, Suppression, ReportView; extend Lead. Tests: indexes, defaults, old Lead documents validate, unique suppression.
- [ ] **2.2 Compliance core** (R4, R12). `services/suppression.ts` (normalise, hashed form, lookup), recent-contact check, footer builder. Unit tests including fail-closed.
- [ ] **2.3 Template engine** (R9). `variables.ts`, `render.ts` (no `$&` interpretation, missing value report, empty line collapse), `starters.ts`, services and routes. Tests: unknown variable rejected, injection-looking values stay text.
- [ ] **2.4 Prospects service and API** (R3, R4.5-6, R6). CRUD, duplicate detection, from-audit, convert, opt-out, erase. Tests for every duplicate kind and cascade rule.
- [ ] **2.5 Leads extension and merge** (R5, R16). Fields, statuses, `statusHistory`, manual create, summary by currency, merge preview and commit. Existing `leads.test.ts` and `enquiry.test.ts` unchanged and green; enquiry now also logs a Communication.
- [ ] **2.6 Communications and follow-ups** (R7, R8). Services, bucketing in agency zone (DST tests), snooze, `effectiveDueAt`, mirror `nextFollowUpAt`/`followUpAt`, lazy notifications.
- [ ] **2.7 Outreach payload, guard, mailto** (R1, R2, R12). `payload.ts` sends verified issues only; guard rules; `mailto.ts` (header injection tests). Injection fixture test.
- [ ] **2.8 Gemini structured generation** (R2). Extend `src/lib/gemini.ts` without changing existing exports or `tests`; `GEMINI_MODEL` env; retry; fake HTTP server tests for 200, bad JSON, 429, 500, timeout. Re-check structured output docs and record the URL.
- [ ] **2.9 Outreach API** (R1, R2, R12). `generate`, drafts CRUD, `contacted`. Tests: no verified issues 409, neutral opt-in, suppressed 403, rate limit, template fallback with no key, footer required, approve flow state changes.
- [ ] **2.10 Prospects UI** (R3). List, new, detail, linked audits, timeline, follow-ups, convert, opt-out, erase dialogs.
- [ ] **2.11 Outreach UI** (R1). Entry points from audits list, detail, completion screen, prospect, lead. Workspace, history, copy actions, review checkbox gate, mark contacted.
- [ ] **2.12 Leads UI** (R5). Table extension, accessible board with Move-to select, detail page, merge dialog, summaries.
- [ ] **2.13 Follow-ups UI** (R7). Four views, create, complete with log, snooze, reschedule, cancel, Overview integration, nav badge.
- [ ] **2.14 Templates UI and Settings** (R9, R12). List, editor, preview, starters action, outreach footer settings, suppression page.
- [ ] **2.15 CSV** (R11). `csv.ts` parser and escape tests (quotes, newlines, BOM, formula cells), export routes, import preview and commit, UI wizard, limits, rate limits.
- [ ] **2.16 Report analytics** (R10). Bot list, visitor hash, `recordView` via `after()`, queries, UI on audit detail and Overview. Tests: bots excluded, owner excluded, revoked excluded, same visitor same day counts once, report still renders with the write failing.
- [ ] **2.17 Overview and nav update** (R6, R7.4). Add prospects, overdue and upcoming follow-ups, conversion with phase 2 counting rule. Nav shows Prospects, Follow-ups, Templates.
- [ ] **2.18 Migration script** . `migrate-phase2.ts`, idempotency test on legacy-shaped data.
- [ ] **2.19 Playwright and axe** (R15). Chromium, Firefox, WebKit; all flows from R15; fake Gemini server.
- [ ] **2.20 Docs and phase close** . `docs/{outreach,prospect-management,lead-management,api,database,security,user-guide,testing,free-tier-limits,known-limitations,migration-guide}.md`, country compliance question list, screenshots with fixture data, phase report.
