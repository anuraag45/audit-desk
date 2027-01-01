# Scheduled re-audits

A schedule audits one website again every week, every month or every N days (7 to 90) and keeps every result in the audit history. Create it on an audit page ("Scheduled re-audits"). Manage it at `/dashboard/schedules`.

## What the platform allows (re-checked 2026-12-31)

Sources, read on that date:

- [Cron Jobs usage and pricing](https://vercel.com/docs/cron-jobs/usage-and-pricing): Hobby allows cron jobs once per day. An expression that would run more often fails the deployment. Precision is "within the scheduled UTC hour": `0 1 * * *` may start anywhere between 01:00 and 01:59. Cron Jobs are marked a legacy feature that Vercel will migrate to Schedules.
- [Managing Cron Jobs](https://vercel.com/docs/cron-jobs/manage-cron-jobs): Vercel sends `CRON_SECRET` as `Authorization: Bearer <secret>`; the handler must reject the request when the variable is missing or the header does not match. The secret needs at least 16 characters and only header-safe characters.
- [Function duration](https://vercel.com/docs/functions/configuring-functions/duration): Hobby default and maximum is 300 seconds.

## What the app promises

A schedule is **due on a calendar day** in its time zone (the start of that local day, stored as a UTC instant). It runs **on or after that day, at the next daily job, not at a precise time**. If the job fails or is disabled, it runs the next day, or when you press Run now. The page and the audit page say this in plain words. Nothing promises a time of day.

## How it works

| Piece | Behaviour |
|---|---|
| `vercel.json` | One cron: `GET /api/cron/run-due` at `0 6 * * *` (once a day, accepted by Hobby). |
| `GET /api/cron/run-due` | Accepts ONLY `Authorization: Bearer <CRON_SECRET>`. Both values are hashed (SHA-256) and compared with `timingSafeEqual`. Unset or empty `CRON_SECRET` gives 401 for everyone. No session, no query-string secret. The answer is counts only. |
| Bounded work | At most 3 schedules per invocation, oldest due first, and no new schedule starts after 150 s (limit is 300 s). What is left stays due. |
| Run now | `POST /api/schedules/[id]/run` (session and same-origin required, shares the 20 audits per hour limit). Same service as the cron. Works with no `CRON_SECRET`. |
| Idempotency | Each run is for one slot (`nextRunAt`). A claim lock (`runningUntil`, 5 minutes) stops overlapping runs. The audit stores `scheduleId` and `scheduledFor`; a unique index on the pair means a slot can produce at most one audit. A slot that already has an audit creates none and just advances. |
| Duplicate protection | One live (active or paused) schedule per audit (unique sparse index on `liveFor`). Competitor and archived audits cannot be scheduled. |
| Missed periods | After a run, the next slot is the first one in the future. One outage gives one run, never a burst. Resuming a paused schedule does the same. |
| Time zones | Slots are computed from the local calendar date with `Intl`, not by adding 24 hours, so daylight saving never moves a slot to another day. Tested for New York (March) and Sydney. |
| Retries | A failed run is retried on the next daily invocation, at most 2 times (3 attempts). Then the slot is given up, `lastStatus` is `failed`, the schedule moves to its next slot and one notification ("Scheduled re-audit failed", type `audit_failed`, key per schedule and slot) is created. Errors are redacted and capped at 200 characters. |
| History | The last 20 runs are kept on the schedule (time, result, who started it, note, link to the audit). |
| PageSpeed quota guard | A scheduled run asks PageSpeed only while the app's own record of calls in the last 24 hours is below 80 percent of `PSI_DAILY_BUDGET` (default 100). Above that the audit still runs and its speed check says "Not run by the schedule" (unknown, never a failure). This counts calls made by this app, not the provider's quota. |
| Pause, resume, cancel | State machine `active -> paused -> active`, `active or paused -> cancelled` (final, history kept, audits it made kept). Editing the frequency restarts the period one step from today. |

## Setup

1. Set `CRON_SECRET` (random, 16 or more letters and digits) in the Production environment of Vercel. Redeploy: Vercel sends the value of the deployment's own copy.
2. Optionally set `PSI_DAILY_BUDGET`.
3. Check **Observability > Schedules > Cron Jobs** in Vercel after the first day.
4. Without `CRON_SECRET` the cron returns 401 and the page says "Automatic runs are not configured here". Use Run now.

## Limits and gaps

- Local coverage includes unit tests, route tests with a real database, and a browser test that calls the route with the right secret. The production check below exercised the automatic invocation.
- Schedules repeat the source audit’s selected URLs using the bounded crawler. Other modes use the homepage. Only the homepage requests PageSpeed, subject to the existing quota guard. Review incomplete pages in the new audit and resume pending work there.
- Vercel is moving Cron Jobs to Schedules. The route does not depend on the mechanism, only on the bearer token.
- Time zone applies to the due day only. There is no time-of-day setting because the platform cannot honour one.

## Production verification on January 1, 2027

The test schedule was due at 06:00 UTC. The authenticated Schedules page returned HTTP 200, and the audit history recorded a successful run with trigger `cron` at 06:25:53 UTC. The production database confirmed that the generated audit completed and PageSpeed returned 84.

Vercel Hobby runtime-log retention had expired when the logs were requested, so the cron endpoint's HTTP status is unknown. The audit history and production database provide the evidence for this run.

The test schedule was cancelled and the generated audit was archived. The original audit remained active.
