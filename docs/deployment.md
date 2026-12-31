# Deployment

Target: Vercel Hobby plus MongoDB Atlas Free (M0). The first-time Atlas, Google API and Vercel setup is in the README section "Deploy to Vercel with Atlas". This page covers environment variables, release order, migrations, backups, rollback per phase, troubleshooting, recovery and privacy.

Nothing here is run automatically. The owner approves every merge, migration and deployment.

## Environment variables

| Name | Where | Required | Notes |
|---|---|---|---|
| `MONGODB_URI` | Vercel and local | yes | Atlas connection string with a database user limited to `readWrite` on `audit-desk`. |
| `AUTH_SECRET` | Vercel and local | yes | At least 32 random characters (`openssl rand -base64 32`). Changing it signs everyone out. |
| `PAGESPEED_API_KEY` | Vercel | optional | Google key restricted to the PageSpeed Insights API. Without it speed and Lighthouse results are often `unknown` (HTTP 429). |
| `GEMINI_API_KEY` | Vercel | optional | Without it outreach uses template drafts only. |
| `GEMINI_MODEL` | Vercel | optional | Default `gemini-3.5-flash-lite`. |
| `CRON_SECRET` | Vercel | optional | Bearer secret for the daily job `/api/cron/run-due` (phase 3). Vercel sends it as `Authorization: Bearer <CRON_SECRET>`. Without it the route answers 401 and schedules run only through Run now. The app only requires it to be non-empty; use a long random value such as `openssl rand -base64 32`. |
| `PSI_DAILY_BUDGET` | Vercel | optional | PageSpeed calls per day that scheduled runs may use before the 80 percent guard stops them. Default 100. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | local only | for seeding and recovery | Used by `seed-admin` and `reset-admin-password` on your machine. Never set them on Vercel. |
| `GEMINI_BASE_URL_OVERRIDE` | local only | no | For tests; ignored when `NODE_ENV=production`. |

An empty value counts as not set. Redeploy on Vercel after changing any variable. Keep production secrets out of preview deployments.

## Stacked branches and merge order

The three phases are stacked branches. Each was branched from the previous one:

```
main <- feature/phase-1-foundation <- feature/phase-2-client-acquisition <- feature/phase-3-advanced-auditing
```

Merge one phase at a time, and deploy and smoke test each before the next:

1. Phase 1: open the pull request `feature/phase-1-foundation` into `main`. Review, merge, then release phase 1 (steps below).
2. Phase 2: its pull request is first opened against `feature/phase-1-foundation`, so the diff shows only phase 2. After phase 1 is merged, retarget that pull request to `main` (GitHub: Edit, change base). If phase 1 was squash merged, rebase phase 2 onto `main` first so the phase 1 commits do not appear twice. Review, merge, release.
3. Phase 3: likewise. Opened against `feature/phase-2-client-acquisition`, retargeted to `main` after phase 2 is merged. Review, merge, release.

Do not merge phase 2 or 3 into `main` before the phase below it.

## Release steps (each phase)

1. **Back up Atlas** (see below). Do this before every migration.
2. **Dry run** the phase migration against the production database from your machine, with `MONGODB_URI` pointing at it. Read the counts.
3. **Apply** the migration only if the dry run looks right.
4. **Deploy** on Vercel from the merged, reviewed commit. Check that the deployment shows that commit.
5. **Smoke test** (below).

Migrations, in order. All are dry runs by default, idempotent and never delete or overwrite a value:

| Order | Phase | Command | What it writes |
|---|---|---|---|
| 1 | 1 | `npm run migrate-phase1`, then `npm run migrate-phase1 -- --apply` | Backfills check counts, `normalizedUrl`, `host` and `speedScore` on old audits. The app works without it; sorting by failed checks needs it. |
| 2 | 2 | `npm run migrate-lead-statuses`, then `npm run migrate-lead-statuses -- --apply` | Adds `source`, a first `statusHistory` entry and an "Enquiry received" note to old enquiry leads. Never rewrites a status. Optional. |
| 3 | 3 | `npm run migrate-phase3`, then `npm run migrate-phase3 -- --apply` | Creates missing indexes for schedules, competitors, crawl pages and before and after links. Does not touch documents. Mongoose would also create them on first use. |

Phase 3 also needs, on Vercel: `CRON_SECRET` set if you want the daily job, and `vercel.json` with one cron entry (`/api/cron/run-due`, `0 6 * * *`). Hobby runs it once a day, at some point in the 06:00 UTC hour. Details in [scheduling.md](scheduling.md).

Smoke test after each release: sign in, open Overview, create an audit, open its public report in a signed-out window, copy and revoke a test link, check Settings > API health. Phase 2: add a prospect, convert it to a lead, write a template draft (do not send). Phase 3: run extended checks on a test audit, open the comparison of two audits of one site, open Schedules and press Run now on a test schedule, open Analytics.

## Backups

Atlas Free (M0) has no cloud backup snapshots. Take your own before each migration:

```sh
mongodump --uri "$MONGODB_URI" --out "backup-$(date -u +%Y%m%dT%H%M%SZ)"
```

Keep the dump outside the repository (it contains personal data) and check it finished without errors. Restore into a scratch cluster first when testing a restore: `mongorestore --uri "<scratch uri>" <backup folder>`. On a paid Atlas tier you can also take an on-demand snapshot in the Atlas UI (Cluster, Backup) before migrating.

## Rollback per phase

Use Vercel's instant rollback to the previous production deployment. No migration deletes data, so the database does not need to be restored. Restore from the dump only if data itself is wrong.

| Rolling back | What to know first |
|---|---|
| Phase 1 to the pre-phase-1 code | Old code does not enforce `share`, so revoked or expired reports become public again. Regenerate or delete any link that must stay closed before rolling back. Archived audits show in the old list. New fields and collections are ignored. |
| Phase 2 to phase 1 | Leads in `qualified`, `proposal_sent` or `negotiation` fail validation if edited by phase 1 code; move them to a status phase 1 knows first. Prospects, follow-ups, templates, drafts, suppression list and report views stay in the database but have no screens. Important: the do-not-contact list is not enforced by phase 1 code. |
| Phase 3 to phase 2 | Remove the cron entry from `vercel.json` (or the phase 2 deployment simply has no cron route; Vercel then calls a missing route once a day). Competitor audits (`competitorOf` set) appear in the phase 2 audits list and Overview counts. Before and after links stop working (the route does not exist). Schedules, crawl pages and extended results stay in the database, unused. |

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| Every page redirects to login | `AUTH_SECRET` changed, or the password was changed elsewhere (session version bumped). Sign in again. |
| Speed or Lighthouse shows "Could not verify" or unknown | No `PAGESPEED_API_KEY`, or Google answered 429. Retry later from the audit menu. |
| Settings > API health says MongoDB unavailable | Atlas IP access list, a paused M0 cluster, or a wrong `MONGODB_URI`. |
| Scheduled audits never run by themselves | `CRON_SECRET` missing on Vercel, cron entry missing in `vercel.json`, or the job ran before the schedule was due (it runs once a day). The Schedules page shows whether automatic runs are configured. Use Run now. |
| Cron route answers 401 | The bearer value differs from `CRON_SECRET`, or `CRON_SECRET` is unset. Redeploy after setting it. |
| Gemini drafts say "not configured" | No `GEMINI_API_KEY`. Template drafts still work. |
| CSV import refuses a file | Not UTF-8 CSV, over the size or row limit, or malformed. The wizard shows the reason; fix the file and retry. |
| A migration prints "Migration failed. Check the database connection." | `MONGODB_URI` not reachable from your machine (Atlas IP list) or wrong. Nothing was written. |

## Recovery

There is no email service and, on purpose, no password reset over HTTP. The owner recovers access from a machine that holds `.env.local`:

```sh
ADMIN_PASSWORD='<new password, 12 to 72 bytes>' npm run reset-admin-password -- --confirm
```

The password is read from the environment, never from an argument, and never printed. Every existing session is signed out. See [admin-settings.md](admin-settings.md).

## Privacy

- Personal data held: lead and prospect names and contact details, notes, communications, follow-ups and drafts. Audits hold public website data only.
- Public reports never include private notes; internal reports need a session. Reports and before and after pages are `noindex`.
- Report views store no IP address or user agent, only a daily hashed visitor token, and expire after 400 days. Activity logs expire after 365 days, API events after 30 days.
- Per person, the owner can export everything stored (JSON) and delete personal data with a typed confirmation, which keeps a hashed do-not-contact entry. See [security.md](security.md).
- The app never sends email or messages. The owner copies a draft or opens their own mail app.
- Backups made with `mongodump` contain all of the above. Store them encrypted and delete old ones.

## Approval and preview procedure for each phase

1. Check the PR base and record the current production deployment ID. Use #4 first. After its approved merge retarget #5 to main. After #5 merges retarget #6 to main. Check the diff each time.
2. Follow Backups above for each phase. Restore into an isolated scratch database, compare collection counts, and run the matching dry run and apply commands from the migration table against that copy. Stop on errors or unexpected writes.
3. Set Preview variables on Vercel using the scratch URI and a separate AUTH_SECRET. Configure free-tier provider keys only where needed. Phase 2 can override GEMINI_MODEL. Phase 3 needs CRON_SECRET for scheduled runs and accepts PSI_DAILY_BUDGET. Scope production values separately.
4. From the checked-out branch run `npx vercel` with the existing project linked. Confirm the target says Preview and the commit matches the PR. Run the phase smoke tests above. Exercise cron manually in the isolated preview. Record the URL and results.
5. Obtain explicit approval for this merge. Check whether Git integration promotes main automatically and hold the merge until any automatic production deployment is separately approved. Obtain production write approval before applying any migration. Repeat the backup, dry run and count review against the intended Atlas database before applying.
6. With production deployment approval, verify the released commit and run the phase smoke tests. For a failed release, follow the phase rollback table and verify private links remain inaccessible before restoring traffic. Stop before the next merge.
