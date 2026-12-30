# Migration guide (phase 1)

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
