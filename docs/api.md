# API

Sections were added per phase; later sections extend or replace earlier ones where they say so.

All routes are Next.js route handlers under `src/app/api`. Private routes need the `session` cookie (401 otherwise). State-changing private routes also need a same-origin request (403 otherwise). Errors are JSON `{ "error": "..." }` with no stack traces or secrets. These are internal routes for the dashboard, not a public API.

## Public

| Method and path | Purpose |
|---|---|
| `POST /api/auth/login` | JSON login. 10 attempts per 15 minutes per IP and per email. |
| `POST /api/auth/login-form` | The same login for browsers without JavaScript. Form encoded, answers 303 to the `next` path or `/login?error=invalid\|input\|rate`. |
| `POST /api/auth/logout` | Ends the session. |
| `POST /api/r/[slug]/enquiry` | Visitor enquiry from a public report. 404 when the link is off, revoked or expired. Rate limited. |
| `GET /r/[slug]/screenshot` | Stored screenshot for a report. Same share gate. |
| `GET /api/branding/logo` | The agency logo, `nosniff`, 5 minute cache. |

## Audits (private)

| Method and path | Purpose |
|---|---|
| `GET /api/audits` | List with `q`, `status`, `speed`, `vertical`, `from`, `to`, `archived` (`active`, `archived`, `all`), `sort`, `order`, `page`, `pageSize` (10, 20, 50). |
| `POST /api/audits` | Create and stream an audit. 409 `duplicate` unless `allowDuplicate` is sent. 20 per hour. |
| `GET /api/audits/duplicate?url=` | Duplicate lookup for the new audit form. |
| `GET\|PATCH\|DELETE /api/audits/[id]` | Read, edit name and type, archive, restore, notes, permanent delete (archived only, typed name, refused while a lead or later audit refers to it). |
| `POST /api/audits/[id]/rerun` | New audit of the same site, linked as history. |
| `POST /api/audits/[id]/speed` | Run or retry the PageSpeed test. 30 per hour. |
| `GET\|PATCH\|POST /api/audits/[id]/share` | Read link state; turn on or off, set or clear expiry; `{action: "regenerate"\|"revoke"}`. |
| `POST /api/audits/bulk` | Bulk archive or restore. |

## Leads and notifications (private)

| Method and path | Purpose |
|---|---|
| `GET /api/leads`, `PATCH /api/leads/[id]` | List (`status`, `source`, `archived`, `hasValue`, `q`, `limit` up to 100; archived hidden by default) and update. PATCH takes status (with `statusNote`), notes, business, phone, WhatsApp, owner, deal value and currency, `archived`. The name and email of an enquiry cannot be edited. |
| `POST /api/leads/[id]/draft` | Gemini draft for an existing lead. Nothing is sent. |
| `GET /api/notifications` | Unread count, or `?list=1&page=&pageSize=&unread=1` for history. Also runs the bounded expiry sync. |
| `POST /api/notifications/read` | `{id}` or `{all: true}`. |

## Settings (private)

| Method and path | Purpose |
|---|---|
| `GET\|PATCH /api/settings/account` | Email (read only), display name. |
| `POST /api/settings/password` | Change password (JSON or form post). 5 attempts per hour. |
| `POST /api/settings/sessions` | Log out other sessions. |
| `GET\|PUT /api/settings/agency` | Agency profile. |
| `GET\|PUT /api/settings/branding` | Report branding. |
| `POST\|DELETE /api/settings/branding/logo` | Upload or remove the logo (PNG, JPEG, WebP, 200 KB). |
| `GET\|PUT /api/settings/notifications` | Per-type preferences. |
| `GET /api/settings/health`, `POST /api/settings/health/test` | API health. Test calls use free quota, 3 per hour per provider. |

## Prospects, lead pipeline and follow-ups (private, phase 2 part A)

Every route calls `requireSession()` first (401). Every non-GET also calls `requireSameOrigin()` (403). Bodies are strict Zod schemas (400, unknown fields rejected).

| Method and path | Purpose |
|---|---|
| `GET /api/prospects` | `q`, `status`, `priority`, `source`, `tag`, `country`, `hasFollowUp`, `archived=active|archived|all`, `sort`, `order`, `page`, `pageSize` (10, 20, 50). Returns `{items,total,page,pageSize}`. |
| `POST /api/prospects` | Create. 409 `{error:"duplicate",duplicates:[{kind:"email|domain|phone",existing}]}` unless `confirmDuplicate: true`. |
| `GET, PATCH, DELETE /api/prospects/[id]` | PATCH edits fields or `archived`. Setting `do_not_contact` cancels open follow-ups. DELETE needs `{confirmName, cascade?}`, an archived prospect, and `cascade` when communications or follow-ups exist. |
| `POST /api/prospects/from-audit` | `{auditId}`. One prospect per domain: 201 when created, 200 when an existing one was linked. |
| `POST /api/prospects/[id]/convert` | 201 `{leadId}`. 409 when already converted or do not contact. |
| `POST /api/leads` | Manual lead. Needs a business or contact name and an email, phone or WhatsApp; a deal value needs a currency. |
| `GET, DELETE /api/leads/[id]` | Detail with status history, linked audits, prospect. DELETE needs `{confirmName}` and an archived lead with no communications, follow-ups or merged leads. |
| `POST /api/leads/merge[?preview=1]` | `{targetId, sourceId, keepValueFrom?}`. Preview returns `fields`, `moves`, `needsValueChoice`. Commit archives the source (`mergedIntoId`), moves communications, follow-ups and audit links, appends notes, writes the activity log. 409 for different currencies without `keepValueFrom`. |
| `GET /api/leads/summary` | Counts per status, open and won value per currency, conversion. |
| `GET, POST /api/communications` | Timeline of a prospect or lead; manual log. Outbound contact to a do-not-contact prospect is 409. |
| `GET /api/follow-ups` | `view=overdue|today|upcoming|completed`, `page`, `pageSize`. Returns items, total, counts. Also runs the bounded notification sweep. |
| `POST /api/follow-ups` | `{date, time, timeZone?, type, note, prospectId|leadId|auditId}`. The server converts the wall time in the IANA zone to UTC. Invalid zone, date or time: 400. |
| `PATCH /api/follow-ups/[id]` | `{action: complete|cancel|snooze|reschedule, ...}`. Only an open follow-up changes; otherwise 409. |

## Analytics, CSV and person data (private, phase 2 part C)

Same rules: `requireSession()` (401), `requireSameOrigin()` on non-GET (403), strict Zod bodies (400).

| Method and path | Purpose |
|---|---|
| `GET /api/export/[type]` | `type` is `audits`, `prospects`, `leads` or `follow-ups`. `?notes=1` adds private notes, `?archived=1` adds archived rows. Streams `text/csv` with a BOM and `Content-Disposition: attachment`. 404 for another type, 429 after 10 per hour. |
| `GET /api/import/template?target=prospects|leads` | Header row only. |
| `POST /api/import/preview` | `{target, csv, mapping?}`. Returns `{headers, mapping, total, counts:{valid,invalid,duplicate,suppressed}, preview[20], rejected[], importable}`. Writes nothing. 400 with a reason for malformed, oversize or unmappable files. |
| `POST /api/import/commit` | `{target, csv, mapping, confirm:true, expectedRows}`. 201 `{inserted, failed, skipped}`. 409 when the file no longer gives `expectedRows` importable rows. 429 after 5 per hour. |
| `GET /api/prospects/[id]/data-export`, `GET /api/leads/[id]/data-export` | JSON download of everything stored about the person. 409 when already erased. |
| `GET, PUT /api/settings/outreach` | `{optOutLine, recentContactDays}`. |
| `POST /api/outreach/generate` | New body field `kind: "outreach" | "follow_up"`. A follow-up needs `prospectId` or `leadId` (400 `follow_up_needs_record`) and a recorded outbound message (409 `no_history`). |

Report views have no API: they are recorded by the public report page and read by the audit detail page.

## Phase 2 close notes

Private phase 2 routes (all need a session; changes also need a same-origin request): `/api/prospects` (and `/[id]`, `/from-audit`, `/[id]/convert`, `/[id]/opt-out`, `/[id]/erase`, `/[id]/data-export`), `/api/leads` (and `/[id]`, `/merge`, `/summary`, `/[id]/opt-out`, `/[id]/erase`, `/[id]/data-export`, `/[id]/draft`), `/api/follow-ups` (and `/[id]` with `action` complete, snooze, reschedule or cancel), `/api/communications`, `/api/templates` (and `/[id]`, `/[id]/duplicate`, `/[id]/preview`, `/starters`), `/api/suppression`, `/api/outreach/generate`, `/api/outreach/drafts` (and `/[id]`, `/[id]/approve`, `/[id]/contacted`), `/api/settings/outreach`, `/api/export/[type]`, `/api/import/{template,preview,commit}`. Public: `/r/[slug]`, `/r/[slug]/screenshot`, `/api/r/[slug]/enquiry`, `/api/branding/logo`, login and logout.

Completing a follow-up (`PATCH /api/follow-ups/[id]` with `{"action":"complete"}`) returns the new state. The "Schedule next" step in the UI is an ordinary `POST /api/follow-ups` with the same linked record; there is no separate endpoint.

## Phase 3 part B routes

All need a session. Mutating routes also need a same-origin request. Bodies are parsed with Zod.

| Route | Purpose |
|---|---|
| `POST /api/audits/[id]/extended` | (part A) runs the extended checks on the audit's home page (at most 2 requests) and stores them in `extended[]` with the Audit Desk score. Returns `{extended, score, requests, legacy}`. 30 per hour per user |
| `POST /api/audits/[id]/lighthouse` `{strategy}` | extra PageSpeed run (performance, accessibility, best-practices). Mobile fills `psiMetrics`, desktop `psiMetricsDesktop`. 502 with the reason when PSI fails, nothing stored. Shares the speed limit (30 per hour) |
| `GET /api/audits/[id]/pages` | run state, pages, site results, duplicate groups |
| `POST /api/audits/[id]/pages` `{mode, urls?, maxPages?, reset?}` | creates the run (no network access). 409 when a run exists and `reset` is not true. Answers `rejected` addresses |
| `POST /api/audits/[id]/pages/run` | reads pages for up to 35 s. `{done, processed, remaining}`. 409 `locked` while another request holds the run. 60 per hour |
| `GET /api/audits/[id]/compare?with=` | comparison JSON and history. 409 `incompatible` with `reasons` |
| `POST /api/comparisons` `{a, b}` | creates (201) or returns (200) the before/after link for the pair |
| `GET\|PATCH\|POST /api/comparisons/[id]/share` | same contract as the audit share route: enable, expiry, regenerate, revoke |
| `GET\|POST /api/audits/[id]/competitors` | table and findings; add a competitor (409 over 3, for the audited site itself, or a duplicate) |
| `DELETE /api/audits/[id]/competitors/[cid]` | removes a competitor from the table (archives its audit) |

Public, no session: `/r/compare/[slug]` and `/r/compare/[slug]/screenshot?side=before|after` (404 when off, revoked, expired or unknown; 30 requests per minute per address).

## Phase 3 part C routes

| Route | Notes |
|---|---|
| `GET /api/cron/run-due` | Bearer `CRON_SECRET` only (constant-time compare, 401 when unset). Returns counts: `due, processed, succeeded, duplicates, retrying, failed, skippedByBudget, remainingDue`. |
| `GET /api/schedules`, `POST /api/schedules` | Private. POST `{ auditId, frequency: weekly\|monthly\|custom, everyDays? (7 to 90, custom only), timeZone? }`. 409 when the audit already has a live schedule, is a competitor, archived or unfinished. |
| `PATCH /api/schedules/[id]` | `{ action: pause\|resume\|cancel }` or `{ edit: { frequency, everyDays?, timeZone? } }`. 409 for a move the state machine refuses. |
| `POST /api/schedules/[id]/run` | Manual run, same service as the cron. 409 when paused, cancelled or already running; 502 when the run failed (retry or final). |
| `GET /api/audits/[id]/screenshot` | Private screenshot for the internal report. |
| Public report `GET /r/[slug]?variant=summary` | One-page summary. Any other `variant` value, including `internal`, gives the normal public report. |
| Internal report page `/print/audits/[id]/report` | Session checked in the page itself. Includes private notes and recorded values. |
| `POST /api/audits/[id]/competitors` | The cap of 3 is now enforced by a unique index on `{competitorOf, competitorSlot}`, so simultaneous requests cannot exceed it (409 for the extra ones). |
