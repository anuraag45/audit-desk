# Phase 2: Client acquisition. Requirements

Branch: `feature/phase-2-client-acquisition`, stacked on `feature/phase-1-foundation`. Scope: brief section 5.

Spec gate: pre-approved by the owner's "do not stop" instruction (see `docs/implementation-progress.md`).

Hard rule that shapes this phase: the app never sends outreach. It prepares drafts, the owner reviews and edits, and the owner takes the explicit action (copy, or open their own mail app through a `mailto:` link). No SMTP, no bulk send, no contact harvesting, no scraping of contact details.

## 0. Starting point (what already satisfies a requirement)

| Existing | Where | Phase 2 use |
|---|---|---|
| Gemini client, never throws, key in `x-goog-api-key` header, fixed host, `not_configured` state, 30 s timeout | `src/lib/gemini.ts` | extended, not replaced (R1) |
| Prompt defence: only failed checks, only app-owned labels and recommendation strings (never page evidence), `oneLine()` for visitor text | `buildPrompt` in `src/lib/gemini.ts` | kept as the base of the new structured payload |
| Draft route for an existing lead, text only, 20/hour/user limit | `src/app/api/leads/[id]/draft/route.ts` | stays working; new route serves audits, prospects, leads |
| Lead model, list page, PATCH route, notes | `src/models/Lead.ts`, `src/app/dashboard/leads/**` | extended with fields and statuses (R5) |
| Leads created by the public enquiry form | `src/app/api/r/[slug]/enquiry/route.ts` | unchanged behaviour; now also creates a Communication entry |
| Rate limiter, session guard, Zod schemas, same-origin guard, ActivityLog, Notification, AgencySettings (phase 1) | phase 1 | reused |
| Check results with `pass/fail/unknown` and app-owned recommendations | `src/lib/checks/*` | the only source of "verified issues" |

Gaps: no prospects, no outreach from an audit, no follow-ups, no templates, no CSV, no view analytics, no suppression list, lead statuses are five fixed values with no value or history.

## 1. Definitions

- **Verified issue**: a check with `status === "fail"`. `unknown` is never an issue. `pass` is never an issue.
- **Recipient**: the person or role the owner types in. The app never guesses or looks up contacts.
- **Suppressed**: a normalised email address or domain on the `Suppression` list, or a Prospect with status `do_not_contact`.
- **Recently contacted**: a `Communication` of direction `outbound` to the same prospect, lead or email within the last 14 days (configurable in settings, default 14).

## 2. Requirements

### R1. Outreach drafts from any completed audit

Story: as the owner, I turn a finished audit into a reviewed email in under a minute, with no enquiry needed.

1. THE SYSTEM SHALL offer "Draft outreach" on the audits list row, the audit detail, the audit completion screen, the prospect detail and the lead detail, all opening `/dashboard/outreach/new?auditId=...` (plus `prospectId` or `leadId` when present).
2. THE SYSTEM SHALL only allow drafts for audits with `status = "complete"`.
3. Inputs: business name (prefilled), recipient name, recipient email, contact person (prefilled from prospect or lead), service focus (SEO, Web development, AI chatbot or voice agent, or "Any verified issue"), sender name (prefilled from agency settings), agency name, signature (prefilled), tone (professional, friendly, conversational, consultative, direct), length (short about 80 words, medium about 140, detailed about 220), call to action text, include report link toggle (default on; disabled and explained when the report is not public).
4. Output sections: subject, greeting, introduction, verified issues, practical impact, improvements, optional report link, call to action, signature, and the compliance footer (R12). Sections are returned as structured JSON, rendered in separate editable fields, and also assembled into one body.
5. Actions: edit every field, Generate, Regenerate (keeps previous drafts in history), Save draft, draft history list with restore, Copy subject, Copy body, Copy all, "Approve and open in mail app", "Mark contacted".
6. "Approve and open in mail app" SHALL be enabled only after the owner ticks "I reviewed this message". It builds a `mailto:` URL client-side (subject and body percent-encoded, length-checked; if over 1800 characters it falls back to copy with a notice) and opens it with `window.location`. It SHALL NOT send anything itself. It SHALL NOT mark the message contacted; marking is a separate explicit action.
7. "Mark contacted" SHALL create a `Communication` (direction outbound, channel email, the final subject and body hash and text), set `lastContactedAt` on the prospect or lead, and move status `new/audited/draft_prepared` to `contacted` when applicable.
8. Without verified issues: THE SYSTEM SHALL say "This audit has no verified issues. Drafting is not available unless you choose a neutral introduction." and SHALL only generate when the owner clicks "Write a neutral introduction". The neutral prompt contains no findings and the output SHALL NOT claim any problem.
9. IF the recipient or domain is suppressed, THEN THE SYSTEM SHALL block drafting and marking contacted, and explain why (R12).
10. IF the recipient was recently contacted, THEN THE SYSTEM SHALL show a warning with the date and offer "Continue anyway".
11. WHERE `GEMINI_API_KEY` is absent, THE SYSTEM SHALL show "Drafting with Gemini is not configured" and SHALL still offer a deterministic template draft built from the template engine (R9) with the same verified issues, so the workflow works with no key. This is labelled "Template draft".

### R2. Gemini safety, configuration and limits

1. Only a structured payload is sent: business name, recipient first name, tone, length, service focus, sender and agency names, report URL (if toggled), and for each verified issue: check id, app-owned label, app-owned recommendation. Never raw HTML, never `evidence` text, never page titles, never the contact email address of the recipient (the model does not need it), never credentials.
2. Business-controlled text (business name, contact name typed by the owner but copied from a website) goes through `oneLine()` and is placed inside a delimited data block. The system instruction says the block is data. The response is validated against a Zod schema (`subject`, `greeting`, `introduction`, `issues[]`, `impact`, `improvements`, `cta`). Anything else is a failed generation, not a partial draft.
3. Output guard (`src/lib/outreach/guard.ts`), run on every generated and every template draft before display, flags (shows a warning and blocks "Approve" until acknowledged) text that: contains a URL other than the report link, mentions revenue, rankings, traffic or customers numerically, makes a guarantee ("guarantee", "will increase"), claims they viewed the report ("you viewed", "since you looked"), makes medical claims, mentions an issue id that is not in the verified list, or contains an email address or phone number not provided by the owner. The guard is a safety net, not a replacement for review, and the UI says so.
4. Model: configurable through `GEMINI_MODEL` (env, optional). Default stays `gemini-3.5-flash-lite`, which `src/lib/gemini.ts` already uses and which the Gemini docs list as a free-tier model (https://aistudio.google.com/docs/models/gemini-3.5-flash-lite, read 2026-12-30). Provider RPM and daily quota are shown only in the owner's AI Studio dashboard, so the app enforces its own limit: 10 generations per hour per user and 40 per day, by `rateLimit`.
5. Timeout 30 s (existing), at most 1 retry on network error or 5xx with 1 s backoff, no retry on 4xx. HTTP 429 shows "The Gemini free quota is used up for now. Try later or use a template draft." Provider error text is never shown.
6. Every call records an `ApiEvent` (phase 1).
7. Follow-up drafts (R7.8) send only recorded communication summaries (the owner's own text, truncated to 500 chars each, last 3), notes (truncated), and verified issues.

### R3. Prospects

Story: as the owner, I keep a list of businesses I am researching or have audited, with no enquiry required.

1. THE SYSTEM SHALL provide `/dashboard/prospects` (list), `/dashboard/prospects/new`, `/dashboard/prospects/[id]`.
2. Fields: business name, website, contact name, email, phone, WhatsApp, city, country, industry, source (manual, audit, import, enquiry), status, priority (low, normal, high), tags (up to 10, 30 chars each), notes (5000), linked audits, outreach history (Communications), created, last contacted, next follow-up, estimated value and currency.
3. Statuses: New, Audited, Draft prepared, Contacted, Replied, Interested, Follow-up required, Converted, Not interested, Do not contact. Stored as `new, audited, draft_prepared, contacted, replied, interested, follow_up_required, converted, not_interested, do_not_contact`.
4. Create manually, or from an audit ("Save as prospect": prefills business name and website from the audit, status `audited`, links the audit).
5. Edit, archive, restore, delete (permanent delete only for archived prospects, with typed confirmation; refused while linked Communications or FollowUps exist unless the owner chooses "Delete prospect and its history", which writes an `ActivityLog` entry with counts).
6. List: server pagination, search (name, website, contact, email, city, tags), filters (status, priority, tag, source, country, has follow-up), sorts (created, name, last contacted, next follow-up, value, priority), reset, URL state.
7. De-duplication: normalise the website with `normaliseUrl` (phase 1) to a `domain` and the email to lower case. On create or import, THE SYSTEM SHALL block an exact domain match with a pointer to the existing prospect and offer Open or Create anyway (domain match only warns; email match blocks unless confirmed). Phone matches (digits only, last 9 digits) warn.
8. Convert to lead: creates a `Lead` (with `prospectId`), sets prospect status `converted`, keeps both records linked, copies contact fields, never duplicates communications (they stay on the prospect and show on the lead through the link).
9. No scraping: THE SYSTEM SHALL NOT fetch contact details from websites into prospects. Contact fields are typed by the owner or imported from the owner's CSV. The existing contact check result may be shown as a hint ("The audit found a contact path") but its data is not copied automatically.

### R4. Do-not-contact and suppression

1. `Suppression` entries: type (`email` or `domain`), value (normalised), reason (opted_out, bounced, requested_deletion, manual), source, note, created date.
2. Adding a prospect to do not contact status SHALL create or confirm a suppression entry for its email and domain if present, after owner confirmation.
3. Enforcement points: draft creation, "Approve and open", "Mark contacted", template preview with a recipient, CSV import (rows flagged suppressed are imported with status `do_not_contact` only if the owner chooses; default skip), prospect to lead conversion (warning).
4. The owner can add and remove entries on `/dashboard/settings/suppression`. Removal requires confirmation and writes an `ActivityLog`.
5. Opt-out handling: THE SYSTEM SHALL provide a "Record opt-out" action on a prospect or lead (one click plus confirm) that sets do not contact, adds the suppression entry, cancels open follow-ups and writes a Communication of direction `inbound`, channel `note`, text "Opt-out recorded by owner". There is no public unsubscribe endpoint in phase 2 because no mail is sent from the app (documented in `docs/outreach.md`).
6. Data deletion: "Delete personal data" on a prospect or lead removes contact name, email, phone, WhatsApp, notes and communications text, keeps a minimal anonymised shell (id, business domain, status `do_not_contact`, suppression entry for the email hash and domain) so the person is not re-added. Requires typed confirmation. Logged.

### R5. Leads

1. Preserve existing statuses `new, contacted, replied, won, lost` (existing documents are valid as is). Add `qualified, proposal_sent, negotiation`. Display order: New, Contacted, Replied, Qualified, Proposal sent, Negotiation, Won, Lost. Migration is additive: no existing value is rewritten (see design section 7).
2. Leads can be created from the public enquiry (existing), manually, or by prospect conversion. `auditId` becomes optional for manual leads (enquiry leads always have one).
3. New fields: `businessName`, `phone`, `whatsapp`, `source` (enquiry, manual, prospect), `prospectId`, `dealValue`, `currency`, `followUpAt` (mirror of the next open FollowUp), `owner` (free text, default agency contact), `lastContactedAt`, `archivedAt`, `statusHistory[]` (status, at, note; capped at 100 entries).
4. Existing `contactName` and `email` stay required for enquiry leads; for manual leads at least one of email, phone or WhatsApp is required.
5. Views: table (`/dashboard/leads`, existing page extended) and board (`/dashboard/leads?view=board`). The board is accessible: each column is a labelled list, each card has a "Move to" select (keyboard path), drag and drop is progressive enhancement on top, status changes are announced through an `aria-live` region.
6. Detail page `/dashboard/leads/[id]`: contacts, source, linked audit(s), prospect link, deal value and currency, notes, communications timeline, follow-ups, status history.
7. Add, edit, search, filter (status, source, archived, has value), archive, restore, delete (permanent only when archived, typed confirmation), and safe merge.
8. Safe merge: the owner picks a target and a source. THE SYSTEM SHALL show a field-by-field preview, move Communications, FollowUps and audit links to the target, append the source notes under a dated heading, keep the source as archived with `mergedIntoId` (never hard delete), and write an `ActivityLog`. Merge is refused across different `currency` deal values unless the owner picks which value to keep.
9. Summaries: counts per status, total open pipeline value per currency, won value per currency, and conversion rate (phase 1 definition). Values in different currencies are never added together (R16).

### R6. Counting rules

THE SYSTEM SHALL count a business once in "people in pipeline": a prospect with status `converted` is represented by its lead, not by both. Overview and Analytics use `Prospect.status != converted` plus all non-archived Leads.

### R7. Follow-ups

1. `FollowUp` fields: due date and time stored in UTC, time zone (IANA, default agency zone), type (email, call, message, meeting, other), note (500), link to exactly one of prospect, lead or audit (at least one), state (`open`, `done`, `cancelled`), `completedAt`, `snoozedUntil`.
2. Actions: create, complete, snooze (1 day, 3 days, 1 week, custom), reschedule, cancel.
3. Views `/dashboard/follow-ups`: Overdue (open and due before now), Today (in the agency zone), Upcoming (next 30 days), Completed (last 90 days). Each shows linked entity, type, due, and actions. Empty states per view.
4. Overview shows overdue count and the next 5 upcoming. The "overdue follow-ups" metric now exists and is defined as open follow-ups whose effective due time (the later of `dueAt` and `snoozedUntil`) is before now.
5. Completing a follow-up SHALL offer "Log what happened" which creates a Communication note, and "Schedule next".
6. Notifications (phase 1 system): `follow_up_due` when a follow-up becomes due within 24 hours, `follow_up_overdue` once per day per follow-up while overdue. Generated lazily when the owner loads the shell or the follow-ups page (no cron in phase 2). The nav badge counts overdue plus due today.
7. Prospect and lead `nextFollowUpAt` is recomputed from the earliest open follow-up in the same service function that changes a follow-up.
8. Follow-up drafts: "Draft follow-up" uses R2.7, tone default consultative, and refuses when there is no recorded outbound communication ("Nothing to follow up on yet").
9. Edge: daylight saving changes. Stored UTC instants are not shifted; the UI shows local time in the stored zone, and "Today" is computed from the zone's calendar day with `Intl.DateTimeFormat`.

### R8. Communications

`Communication`: `entityType` (prospect or lead), `entityId`, `direction` (outbound, inbound), `channel` (email, phone, whatsapp, meeting, note), `subject`, `body` (<= 5000), `at`, `draftId` (optional), `createdAt`. A timeline on prospect and lead detail. Created by "Mark contacted", by the owner (manual log), by the enquiry route (inbound, channel note, text "Enquiry received", fix selections listed by app-owned labels), by opt-out, and by follow-up completion.

### R9. Templates

1. `EmailTemplate`: name, category (audit_outreach, seo, redesign, speed, ai_chatbot, booking, first_follow_up, second_follow_up, final_follow_up, proposal_intro, custom), subject, body, `isDefault` (one per category), `isStarter` flag, timestamps.
2. Actions: create, edit, duplicate, delete (starters can be deleted; "Restore starters" re-adds missing ones), preview with sample values clearly labelled "Sample", set default, filter by category.
3. Variables, exactly: `{{business_name}} {{contact_name}} {{website_url}} {{report_url}} {{verified_issues}} {{agency_name}} {{sender_name}} {{agency_email}} {{agency_phone}} {{signature}}`. Unknown variables are rejected at save with a message listing the allowed ones.
4. Rendering is a plain substitution function (no `eval`, no template engine, no HTML). Missing values: the variable is replaced by an empty string and the preview lists "Missing: contact_name". A line that becomes empty because of a missing variable collapses. Output is plain text.
5. Starters (editable, seeded on first visit by an explicit "Add starter templates" action so nothing is created silently): audit outreach, SEO, redesign, speed, AI chatbot, booking, first follow-up, second follow-up, final follow-up, proposal introduction. Starter text makes no guarantees and states findings only through `{{verified_issues}}`.
6. `{{verified_issues}}` renders a bullet list from verified issues only. With none, the variable renders empty and the preview warns.

### R10. Report analytics

1. THE SYSTEM SHALL record a `ReportView` when `/r/[slug]` is rendered for a non-bot, non-owner request: `auditId`, `at`, `visitorHash`, `isBot: false`. Admin previews (valid session cookie present, or `?preview=1` from the dashboard link) are not recorded.
2. `visitorHash` = HMAC-SHA256 of (UTC day + IP + user agent) with a key derived from `AUTH_SECRET`, truncated to 16 hex chars. It changes daily, so it supports "approximate unique viewers per day", never tracking across days, and the raw IP is never stored. The UI labels counts as approximate and never says a specific person viewed.
3. Bot exclusion: known crawler and link-preview user agents (a documented list in `src/lib/analytics/bots.ts`: Googlebot, bingbot, facebookexternalhit, Slackbot, WhatsApp, Twitterbot, LinkedInBot, Applebot, headless markers) are dropped. This is best effort and labelled as such.
4. Metrics per audit and overall: total views, approximate unique views (distinct `visitorHash` per day summed), first view, last view, enquiries (Leads with that `auditId`), selected fixes (sum of `checkIds`), conversion (enquiries / approximate unique views, "No data" when 0 views).
5. Recording SHALL NOT slow the report: it runs in `after()` (Next.js `after`, see `node_modules/next/dist/docs/app/api-reference/functions/after.md`) and its failure is ignored. The report stays server rendered and requires no client JavaScript.
6. Retention: `ReportView` has a TTL of 400 days. Documented in `docs/privacy`-section of `docs/security.md`.
7. Revoked or expired reports record nothing.

### R11. CSV

1. Export: audits, prospects, leads, follow-ups (`GET /api/export/[kind]?...filters`), UTF-8 with BOM, header row, ISO 8601 UTC dates. Never exports secrets, slugs of revoked reports, private audit notes (audits export includes a `report_url` only for publicly visible audits), `passwordHash`, session data or `psi` blobs. Lead and prospect exports include contact details because the owner owns them; the export screen says so.
2. Formula injection: every cell beginning with `=`, `+`, `-`, `@`, tab or carriage return is prefixed with `'` on export. Import strips a leading `'` it finds only if the original starts with one of those characters after it, otherwise keeps text unchanged, and flags cells beginning with formula characters for review.
3. Import (prospects and leads): download template, upload (max 2 MB, max 1000 rows, `.csv`, UTF-8), column mapping step (auto-guess by header, owner confirms), preview of the first 20 rows with per-row validation (Zod), duplicate detection (R3.7), suppression check (R4.3), invalid-row report (downloadable CSV with a reason column), summary counts, an explicit "Import N rows" confirmation. Nothing is written before confirmation. Import runs as one request with `insertMany({ ordered: false })` in batches of 200 and reports partial failures.
4. Rate limit: 10 exports and 5 imports per hour per user.
5. Imported rows get `source: "import"`, never trigger outreach, and never create audits.

### R12. Outreach compliance

1. Every draft SHALL include a footer block built from agency settings: true sender identity (sender name, agency name), a postal address, and an opt-out line ("If you do not want to hear from us again, reply with the word STOP and we will not contact you again."). If the agency postal address is empty, "Approve" and "Copy all" are blocked with a link to Settings, because the footer cannot be complete.
2. The footer wording and fields are editable in Settings, with a visible note that these are defaults and not legal advice.
3. Duplicate warnings (R1.10), suppression blocks (R4), communication history on every prospect and lead, and data deletion (R4.6) are the compliance features.
4. `docs/outreach.md` SHALL list, per target country, the questions the owner should check with a lawyer or the regulator before sending: United States (CAN-SPAM: sender identity, physical address, opt-out honoured within 10 business days, no deceptive subjects), Canada (CASL: consent rules for commercial electronic messages), United Kingdom (PECR and UK GDPR: corporate versus sole trader subscribers, legitimate interest), European Union (ePrivacy national rules, GDPR Articles 6, 13 and 21, B2B rules differ by member state), Australia (Spam Act 2003: consent and unsubscribe), India (DPDP Act and TRAI for telecom messages), plus "any other country you target". It states plainly that the app gives no legal advice and verifies nothing about consent.
5. No claim in generated text that the recipient asked for contact, that a relationship exists, or that the report was viewed (R2.3).

### R13. Cross-cutting

- Security: every new route uses `requireSession()`, `requireSameOrigin`, Zod and rate limits where it calls a provider or exports. Public pages and APIs expose none of this data (prospects, communications, drafts, notes, suppressions are never selected by public code).
- Accessibility: WCAG 2.2 AA. Board has a non-drag path. All dialogs and menus reuse phase 1 primitives.
- Performance: lists paginated and projected. Overview adds at most 3 queries.
- Free tier: Gemini free model with app limits, no mail service, no cron. Storage estimate documented in `docs/free-tier-limits.md` (each Communication at most 5 KB, each draft at most 8 KB).
- Compatibility: additive migration, enquiry flow unchanged for the visitor, existing lead tests unchanged and green.
- Honesty: no demo data in the product. Empty states instead.

### R14. Edge cases

- Audit completed but all checks unknown: treated as "no verified issues" (R1.8).
- Audit linked to a prospect that is archived: drafting is allowed with a notice.
- Prospect with several audits: the draft picker defaults to the newest complete audit and lists others.
- Recipient email invalid: Zod error next to the field; "Approve" disabled.
- Gemini returns a partial or non-JSON answer: failed generation with Retry; no partial draft saved.
- Lead status moved backward: allowed, history records it.
- Follow-up linked to a deleted entity: deletions cascade the follow-ups only through the explicit "Delete and its history" path.
- CSV with 1001 rows or a 2.1 MB file: rejected before parsing with a clear message.
- CSV cell containing a newline inside quotes: parsed correctly (own small RFC 4180 parser in `src/lib/csv.ts`, no new dependency).

### R15. Testing

Unit: template rendering, variable validation, output guard, CSV parser, export escaping, import validation, duplicate detection, follow-up bucketing across time zones and DST, bot filter, visitor hash. Model and index tests. API tests for every route (401, 403 cross-origin, validation, 404, rate limit). Gemini calls are tested against a local fake HTTP server (labelled fixture, same pattern as `fetchPsi`'s `endpoint`), never a mock of the product code; a real call is only made in a manual smoke run when the owner provides `GEMINI_API_KEY`. Playwright: audit to draft to approve to mark contacted; prospect to lead; lead board keyboard move; follow-up create and complete; CSV export and import with a formula cell; template preview; suppression block. axe on every new page.

### R16. Currency

Deal values are stored with their currency. Totals are grouped by currency. No conversion is performed unless a documented rate source is added later; the UI never shows a mixed total.
