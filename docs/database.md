# Database

Sections were added per phase; later sections extend or replace earlier ones where they say so.

MongoDB through Mongoose. All dates are stored in UTC. Every phase 1 change is additive: no field was renamed or removed, and legacy documents keep working without running the migration (missing `share` means public, missing `archivedAt` means active).

## Collections

| Collection | Purpose | Notable fields |
|---|---|---|
| `users` | The single admin | `email` (unique), `passwordHash`, `displayName`, `sessionVersion`, `passwordChangedAt` |
| `audits` | One row per audit | `slug` (unique), `url`, `normalizedUrl`, `host`, `businessName`, `vertical`, `status`, `speedState`, `speedScore`, `passCount`, `failCount`, `unknownCount`, `checks[]`, `psi`, `share{enabled,revokedAt,expiresAt}`, `archivedAt`, `privateNotes`, `previousAuditId`, `rootAuditId`, `extended[]` (phase 3 extended check results, capped at 80) |
| `leads` | Enquiries, manual leads and converted prospects | `auditId` (required for enquiries only), `contactName`, `email`, `checkIds`, `status` (`new`, `contacted`, `replied`, `qualified`, `proposal_sent`, `negotiation`, `won`, `lost`), `notes`; phase 2: `source`, `businessName`, `phone`, `whatsapp`, `prospectId`, `linkedAuditIds[]` (max 20), `dealValue`, `currency`, `owner`, `followUpAt`, `lastContactedAt`, `archivedAt`, `mergedIntoId`, `statusHistory[]` (max 100) |
| `prospects` | Businesses being researched | `businessName`, `website`, `domain`, contact fields typed by the owner, `status` (10 values), `priority`, `tags` (max 10), `notes`, `auditIds[]` (max 50), `lastContactedAt`, `nextFollowUpAt`, `estimatedValue`, `currency`, `archivedAt`, `leadId` |
| `communications` | Contacts and notes the owner recorded | `entityType` (`prospect` or `lead`), `entityId`, `direction`, `channel`, `subject`, `body`, `at` |
| `followups` | Reminders | `dueAt` (UTC), `timeZone` (IANA), `type`, `note`, `prospectId`/`leadId`/`auditId`, `state` (`open`, `done`, `cancelled`), `completedAt`, `snoozedUntil`, `effectiveDueAt` |
| `agencysettings` | One document, `key: "agency"` | agency profile, `branding`, `logo` (base64, 200 KB max), `notificationPrefs` |
| `notifications` | In-app notifications | `type`, `title`, `href` (in-app path), `dedupeKey` (unique, sparse), `readAt`, `expireAt` |
| `activitylogs` | Audit trail of sensitive actions | `action`, `targetType`, `summary` (secrets redacted) |
| `apievents` | PageSpeed and Gemini calls recorded by this app | `provider`, `ok`, `reason` (redacted) |
| `ratelimits` | Fixed-window counters | `key` (unique), `count`, `expiresAt` |

## Indexes

| Collection | Index | Serves |
|---|---|---|
| users | `email` unique | login |
| audits | `slug` unique | public report lookup |
| audits | `createdAt -1` | newest first |
| audits | `{archivedAt, createdAt -1}` | default list, Overview |
| audits | `{normalizedUrl, createdAt -1}` | duplicate lookup, re-audit history |
| audits | `{rootAuditId, createdAt -1}` | history chain on the detail page |
| audits | `{status, createdAt -1}` | status filter, Overview counts |
| audits | `speedScore`, `failCount` | metric sorts |
| audits | `share.expiresAt` sparse | "report expiring soon" lookup |
| leads | `auditId`, `{status, createdAt -1}` | leads of an audit, pipeline |
| notifications | `dedupeKey` unique sparse, `{readAt, createdAt -1}`, `expireAt` TTL 0 | de-duplication, unread count and list, removal of read items |
| activitylogs | `createdAt -1` TTL 365 days | recent activity |
| apievents | `{provider, createdAt -1}`, `createdAt` TTL 30 days | health page |
| ratelimits | `key` unique, `expiresAt` TTL 0 | limiter |

## Phase 2 part A indexes

- `leads`: `{archivedAt, status, createdAt:-1}`, `prospectId` (sparse), `email`, `followUpAt` (sparse), plus the originals.
- `prospects`: `{archivedAt, status, createdAt:-1}`, `domain` and `email` (partial, non-empty, not unique: duplicates are warned about, not forbidden), `nextFollowUpAt` (sparse), `auditIds`, `businessName`.
- `communications`: `{entityType, entityId, at:-1}`, `at:-1`.
- `followups`: `{state, effectiveDueAt}` serves all four views and the notification sweep; `{prospectId, state}` and `{leadId, state}` (sparse).

Counting rule: a prospect with status `converted` is represented by its lead. Overview counts prospects that are not converted and not archived, plus leads that are not archived.

## Retention

Read notifications are removed 90 days after they are read. Unread ones never expire. Activity log: 365 days. API events: 30 days. Rate-limit rows: when their window ends. Audits, leads and screenshots are never removed automatically; the only deletion is the owner's typed-name "Delete permanently" on an archived audit that no lead or later audit refers to.

## Compatibility

- Phase 2 part A is additive. A lead saved before it has no `source`, `statusHistory` or other new field and works as it is: reads treat a missing `source` as `enquiry`, and the old statuses are part of the new set. `npm run migrate-lead-statuses` only fills `source` and a first `statusHistory` entry, see [migration-guide.md](migration-guide.md).

- `npm run migrate-phase1` backfills `passCount`, `failCount`, `unknownCount`, `normalizedUrl`, `host` and `speedScore` where missing. See [migration-guide.md](migration-guide.md).
- Until it is run, rows without `failCount` sort last when sorting by failed checks. Nothing else depends on it.
- `checks[].id` and statuses are unchanged (`pass`, `fail`, `unknown`).

## Phase 2 part C

- `reportviews`: one row per `{auditId, day, visitorHash}` (unique), fields `views`, `at` (first load that day), `lastAt`. Indexes: unique `{auditId, day, visitorHash}`, `{auditId, at:-1}`, TTL on `at` of 400 days. No IP or user agent is stored. See [security.md](security.md).
- `agencysettings.outreach`: optional `{optOutLine, recentContactDays}`. Absent means the built-in wording and 14 days.
- `outreachdrafts.settings.kind`: `outreach` (default, also for older drafts) or `follow_up`.
- `leads.source` accepts `import` in addition to `enquiry`, `manual`, `prospect`. `prospects.source` already had `import`.
- Storage estimate: one `reportviews` row is about 100 bytes. 1000 visitors a day on every report for 400 days would be 40 MB at most, far above what a solo agency sees.

## Phase 2 close: growth and retention

| Data | Growth | Bound |
|---|---|---|
| `reportviews` | one row per visitor token per audit per day | TTL 400 days on `at`; no IP or user agent stored |
| `outreachdrafts` | one row each time you press Save | at most about 8 KB each (field caps); **no automatic expiry**. 1,000 saved drafts is at most about 8 MB. Delete a draft from the audit's draft history, or erase a prospect or lead, which removes its drafts. |
| `communications`, `followups`, `prospects`, `leads` | one row per action you take | small rows; no automatic expiry because they are your client records |
| `ratelimits` | one row per key and window | TTL on `expiresAt` |

The enquiry "Enquiry received" backfill (`npm run migrate-lead-statuses`) adds at most one communication row per old enquiry lead.

## Phase 3 part B collections and fields

- `Audit`: `psiMetricsDesktop`, `competitorOf` (sparse index), `scheduleId` and `scheduledFor` (unique partial index, unused until scheduling), existing `psiMetrics`.
- `AuditRun` (unique `auditId`): mode, origin, limits, `queue` (max 50), `visited` (max 200), robots state, counters, state, `lockedUntil`.
- `AuditPage` (unique `{auditId, normalizedUrl}`, index `{auditId, state}`): per page title, description, h1, checks (max 25), state and reason. At most 30 rows per audit.
- `BeforeAfterShare` (unique `slug`, unique `{fromAuditId, toAuditId}`): own public link state (`enabled`, `expiresAt`, `revokedAt`, `regeneratedAt`).
- Mongoose drops empty objects when it saves a document, so stored `psiMetrics` can lack empty `audits` or `opportunities`; readers use `withPsiDefaults`.

## Phase 3 part C

- **ScheduledAudit** (new): `auditId, frequency, everyDays, anchorDay, timeZone, state, nextRunAt, lastRunAt, lastStatus, retryCount, maxRetries, lastError, runningUntil, liveFor, history[20]`. Indexes `{state, nextRunAt}`, `{auditId}`, unique sparse `{liveFor}` (one live schedule per audit). Created by `npm run migrate-phase3`.
- **Audit**: new optional `competitorSlot` (1 to 3) with unique partial index `{competitorOf, competitorSlot}`. Competitors created before this change have no slot; they still count toward the cap in the pre-flight check, but only new ones are protected against simultaneous adds. `scheduleId` and `scheduledFor` (already present) are now written by scheduled runs.
- Existing documents are never rewritten.
