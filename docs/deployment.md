# Deployment (phase 1)

Target: Vercel Hobby plus MongoDB Atlas Free. The step-by-step Atlas, Google API and Vercel setup is in the README section "Deploy to Vercel with Atlas". Notes specific to phase 1:

## Environment variables

`MONGODB_URI`, `AUTH_SECRET` (32 or more characters) and, optionally, `PAGESPEED_API_KEY` and `GEMINI_API_KEY`. `ADMIN_EMAIL` and `ADMIN_PASSWORD` are only used by `seed-admin` and `reset-admin-password` on your own machine. An empty value counts as not set. Phase 1 adds no new environment variable. Phase 2 adds the optional `GEMINI_MODEL` (and the local-only `GEMINI_BASE_URL_OVERRIDE`, ignored in production). Run `npm run migrate-lead-statuses` (dry run first) after deploying if you want old enquiry leads to get a source, a first status history entry and an "Enquiry received" note; the app works without it.

## Release steps

1. Branches are stacked: merge `feature/phase-1-foundation` into `main` first. Phase 2 and 3 branches follow in order.
2. Back up the database (Atlas Free has no automatic backups: use `mongodump` against a connection string you control).
3. Run `npm run migrate-phase1` (dry run) against the target and read the counts, then `npm run migrate-phase1 -- --apply`. The app works without the migration, but sorting by failed checks needs it.
4. Deploy on Vercel from the reviewed commit. Never deploy or merge without the owner's approval.
5. Smoke test: sign in, open Overview, create an audit, open its public report signed out, copy and revoke a test link, check the health page.

## Rollback

The release is additive. Rolling back to the previous Vercel deployment is safe: new fields are ignored by old code, and old code reads the same collections. Archived audits stay in the database and simply appear in the old list. Revoked links stay revoked in the data but the old code does not enforce `share`, so a revoked report would be public again after a rollback. Regenerate or delete any link that must stay closed before rolling back.

## Backups and recovery

Export with `mongodump --uri "$MONGODB_URI"` before each migration. Lost password: `npm run reset-admin-password -- --confirm` (see admin-settings).

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| Every page redirects to login | `AUTH_SECRET` changed, or the password was changed in another browser. |
| Speed shows "Could not verify" | No PageSpeed key, or Google answered 429. Retry from the audit menu. |
| Health page says MongoDB unavailable | Atlas IP access list or a wrong `MONGODB_URI`. |

## Phase 3 part C (scheduling)

New variables: `CRON_SECRET` (needed only for the automatic daily job; without it the cron route answers 401 and you use Run now) and optional `PSI_DAILY_BUDGET`. `vercel.json` now contains one cron entry (`0 6 * * *`). Run `npm run migrate-phase3` (dry run first, then `-- --apply`) to create the new indexes. Details and sources in `docs/scheduling.md`. Rollback: remove the cron entry and redeploy; schedules stay in the database and keep working through Run now.
