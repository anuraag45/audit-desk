# Database (phase 1)

MongoDB through Mongoose. All dates are stored in UTC. Every phase 1 change is additive: no field was renamed or removed, and legacy documents keep working without running the migration (missing `share` means public, missing `archivedAt` means active).

## Collections

| Collection | Purpose | Notable fields |
|---|---|---|
| `users` | The single admin | `email` (unique), `passwordHash`, `displayName`, `sessionVersion`, `passwordChangedAt` |
| `audits` | One row per audit | `slug` (unique), `url`, `normalizedUrl`, `host`, `businessName`, `vertical`, `status`, `speedState`, `speedScore`, `passCount`, `failCount`, `unknownCount`, `checks[]`, `psi`, `share{enabled,revokedAt,expiresAt}`, `archivedAt`, `privateNotes`, `previousAuditId`, `rootAuditId`, `extended[]` (reserved for phase 3, capped at 80) |
| `leads` | Enquiries from public reports | `auditId`, `contactName`, `email`, `checkIds`, `status` (`new`, `contacted`, `replied`, `won`, `lost`), `notes` |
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

## Retention

Read notifications are removed 90 days after they are read. Unread ones never expire. Activity log: 365 days. API events: 30 days. Rate-limit rows: when their window ends. Audits, leads and screenshots are never removed automatically; the only deletion is the owner's typed-name "Delete permanently" on an archived audit that no lead or later audit refers to.

## Compatibility

- `npm run migrate-phase1` backfills `passCount`, `failCount`, `unknownCount`, `normalizedUrl`, `host` and `speedScore` where missing. See [migration-guide.md](migration-guide.md).
- Until it is run, rows without `failCount` sort last when sorting by failed checks. Nothing else depends on it.
- `checks[].id` and statuses are unchanged (`pass`, `fail`, `unknown`).
