# Implementation roadmap

Goal: extend Audit Desk into a daily tool for one agency owner. Workflow: find business, audit, verify problems, report, save prospect, draft outreach, contact manually, follow up, lead, win, re-audit, show improvement. Nothing is rebuilt. Everything that works today stays.

Specs live in `.kiro/specs/<phase>/{requirements,design,tasks}.md`. Progress is tracked in [implementation-progress.md](implementation-progress.md).

## Phases

| Phase | Branch | Specs | Delivers |
|---|---|---|---|
| 1. Foundation | `feature/phase-1-foundation` (from `main`) | [phase-1-foundation](../.kiro/specs/phase-1-foundation/) | App shell, Overview, audits list, duplicate handling, audit detail, archive and delete rules, sharing controls, settings (account, agency, branding, API health), notifications, usability layer |
| 2. Client acquisition | `feature/phase-2-client-acquisition` (stacked on phase 1) | [phase-2-client-acquisition](../.kiro/specs/phase-2-client-acquisition/) | Outreach drafts from any audit, prospects, leads upgrade, follow-ups, templates, report analytics, CSV, compliance (suppression, opt-out) |
| 3. Advanced auditing | `feature/phase-3-advanced-auditing` (stacked on phase 2) | [phase-3-advanced-auditing](../.kiro/specs/phase-3-advanced-auditing/) | Rich check contract and new checks, desktop and field data, multi-page audits, comparison, competitors, report variants, scheduled re-audits, analytics |

## Branch stack and merge order

```
main (88e16da)
 └─ feature/phase-1-foundation
     └─ feature/phase-2-client-acquisition
         └─ feature/phase-3-advanced-auditing
```

Each phase gets its own pull request. Open the PRs with these bases so each diff shows only that phase:

1. PR 1: `feature/phase-1-foundation` into `main`.
2. PR 2: `feature/phase-2-client-acquisition` into `feature/phase-1-foundation`.
3. PR 3: `feature/phase-3-advanced-auditing` into `feature/phase-2-client-acquisition`.

Merge strictly in order 1, 2, 3. After PR 1 merges, retarget PR 2 to `main`; after PR 2 merges, retarget PR 3 to `main`. Never merge or deploy to production without the owner's explicit approval.

## Dependencies between phases

- Phase 2 needs from phase 1: shell and nav, `requireSameOrigin`, `AgencySettings` (sender identity, postal address), `Notification`, `ActivityLog`, `ApiEvent`, `normaliseUrl`, share gate.
- Phase 3 needs from phase 2: prospects and leads (analytics, pipeline), `ReportView` (engagement), outreach counts, the currency rule.
- Phase 3 reuses from phase 1: duplicate chain (`rootAuditId`, `previousAuditId`) for comparison and schedules.

## Environment and deployment additions (all optional or free)

| Variable | Phase | Purpose |
|---|---|---|
| `GEMINI_MODEL` | 2 | Overrides the default free-tier model `gemini-3.5-flash-lite`. |
| `PSI_DAILY_BUDGET` | 3 | App-side cap on PageSpeed calls per day, default 100. |
| `CRON_SECRET` | 3 | Bearer secret for the daily cron route. Without it the cron route answers 401 and the manual "Run now" view is used. |

Vercel Hobby facts used (read 2026-12-30): cron jobs run at most once per day with precision "within the scheduled UTC hour" (https://vercel.com/docs/cron-jobs/usage-and-pricing); function duration default and maximum 300 s (https://vercel.com/docs/functions/configuring-functions/duration); cron requests carry `Authorization: Bearer $CRON_SECRET` (https://vercel.com/docs/cron-jobs/manage-cron-jobs).

## Deploy and rollback outline (per phase, owner approves each)

1. Merge in order after review. Vercel builds each merge.
2. Back up Atlas (`mongodump`), run the phase migration as a dry run (`npm run migrate-phase1`, `npm run migrate-lead-statuses`, `npm run migrate-phase3`), read the counts, then repeat with `-- --apply` against the production database only with the owner's go-ahead. Migrations are additive and idempotent. Full steps in [deployment.md](deployment.md).
3. Rollback: redeploy the previous Vercel deployment (instant rollback). New fields are ignored by older code. New collections can stay. No data is deleted by any migration.

## Verification gates before closing a phase

Typecheck, lint, full test run, production build, Playwright on Chromium, Firefox and WebKit against an isolated database, axe on new pages, Lighthouse mobile and desktop on the public report (baseline 98 mobile, 100 desktop performance, 100 accessibility), responsive review at 360, 390, 768, 1024, 1280 and 1440px, security review, database compatibility review, free-tier review, docs and tracker updated.

## Status at the phase 3 close (December 30, 2026)

All three phases are built on their branches and verified on Chromium. Open for every phase: Firefox and WebKit runs (cannot launch in the development sandbox). Open for phase 3: real PageSpeed and Lighthouse runs (no key), cron on Vercel. Details and branch head commits in [implementation-progress.md](implementation-progress.md).
