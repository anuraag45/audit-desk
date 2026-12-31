# Migration guide

Sections were added per phase; later sections extend or replace earlier ones where they say so.

Phase 1 changes are backward compatible. You can deploy first and migrate later, or the other way round.

## What changed in the data

New fields on `audits` (`share`, `archivedAt`, `privateNotes`, `speedScore`, check counts, `normalizedUrl`, `host`, `previousAuditId`, `rootAuditId`, `extended`) and on `users` (`displayName`, `sessionVersion`, `passwordChangedAt`). New collections: `agencysettings`, `notifications`, `activitylogs`, `apievents`. See [database.md](database.md).

Defaults that keep old data working: no `share` means public, no `archivedAt` means active, no `sv` claim in an old session token means version 0.

## Backfill script

```bash
npm run migrate-phase1              # dry run (default): prints counts, writes nothing
npm run migrate-phase1 -- --apply   # writes
```

It needs `MONGODB_URI` (from `.env.local`). It fills `passCount`, `failCount`, `unknownCount`, `normalizedUrl`, `host` and `speedScore` only where they are missing, repeats that condition in each update so existing values are never overwritten, and derives `speedScore` only from a stored speed check that says `mobile performance score N/100`. Running it twice changes nothing the second time (tested on legacy-shaped documents).

## Before you run it on production

1. Take a `mongodump` backup.
2. Run the dry run and read the counts.
3. Only the owner runs `--apply`. Nothing in the app runs it.

## Rollback

Nothing is removed, so there is nothing to undo in the data. See the rollback note in [deployment.md](deployment.md) for the one behavioural difference (revoked links on old code).

# Phase 2 part A: lead statuses, prospects, follow-ups

New collections `prospects`, `communications` and `followups` are created on first write. The lead status set grows to `new, contacted, replied, qualified, proposal_sent, negotiation, won, lost`. Existing statuses stay valid and are never rewritten. The app works on old leads without running anything.

```bash
npm run migrate-lead-statuses              # dry run (default): prints counts, writes nothing
npm run migrate-lead-statuses -- --apply   # writes
```

It adds `source: "enquiry"` and a one-entry `statusHistory` (current status, the lead's `createdAt`, note "Recorded by migration") to leads that lack them. It repeats the "is missing" condition in each update, so a value written meanwhile is never overwritten, and a lead with a status outside the known set is listed and left alone. A second run changes nothing (covered by tests on legacy-shaped documents).

Before `--apply`: take a `mongodump`. Only the owner runs it.

Rollback: old code ignores the new fields. A lead moved to `qualified`, `proposal_sent` or `negotiation` would fail validation if edited by pre-phase-2 code, so move such leads back to a status the old code knows before rolling back the app.

Notification preferences gained two keys, `follow_up_due` and `follow_up_overdue`. The settings form saves all eight; an older client that sends six is rejected with 400 until it reloads.

# Phase 2 migration

`npm run migrate-lead-statuses` **is** the phase 2 migration (there is no separate `migrate-phase2` script, by decision). Everything else in phase 2 is additive and needs no data change:

- New collections (`prospects`, `communications`, `followups`, `emailtemplates`, `outreachdrafts`, `suppressions`, `reportviews`) are created and indexed by Mongoose on first use.
- New optional fields (`agencysettings.outreach`, `outreachdrafts.settings.kind`, lead fields) have defaults in code.
- The status set is a superset, so no stored status is rewritten.
- The only fill-in is `source: "enquiry"` and a first `statusHistory` entry on old leads (the script above, dry run by default, `--apply` to write, idempotent, tested).

The design also planned a backfill of an "Enquiry received" communication for leads that existed before phase 2. It was **not built**: it would write rows for every old lead, and the lead page already shows the lead's own creation date and notes. Leads created after phase 2 get the entry automatically. If you want it, say so and it can be added as a dry-run-first script.

Rollback: old code ignores the new fields and collections, which can stay in place.

## Phase 2 close: enquiry note backfill

`npm run migrate-lead-statuses` now also adds the inbound note "Enquiry received" (dated at the lead's `createdAt`, app-written text only) to enquiry leads that do not have one. It checks for an existing note with that subject for each lead, so a second run adds nothing, and a dry run only counts them (`"Enquiry received" notes: would add N`). Leads with source `manual` or `import` are not touched. Back up first, as above. Rollback: delete communications with subject "Enquiry received" if you do not want them; nothing else depends on them.

## Phase 3 part B: `npm run migrate-phase3`

Additive. New optional Audit fields (`competitorOf`, `scheduleId`, `scheduledFor`, `psiMetricsDesktop`), and new collections `auditruns`, `auditpages`, `beforeaftershares`. The script only creates missing indexes. It does not read or change any document and never drops an index. `npm run migrate-phase3` is a dry run and lists missing indexes; `npm run migrate-phase3 -- --apply` creates them. Running it twice is harmless. Mongoose also builds these indexes on first use, so the script matters mostly for checking. Rollback: old code ignores the new fields and collections; nothing needs to be undone.
