# Implementation progress

Last updated: 2026-12-30. Roadmap: [implementation-roadmap.md](implementation-roadmap.md).

## Baseline (before any change)

Recorded on `feature/phase-1-foundation` created from `main` at `88e16da`, working tree clean.

| Check | Result |
|---|---|
| `npm run typecheck` | clean |
| `npm run lint` | clean |
| `npm test` | 388 tests passed in 29 files |
| Lighthouse (historical, `docs/lighthouse.md`) | Report page 98 mobile and 100 desktop performance, 100 accessibility on both |

To be re-run and re-recorded at the end of each phase. Lighthouse and `npm run build` are re-run when phase 1 UI work is done.

## Spec gates

Kiro's spec gates (requirements, design, tasks) are pre-approved by the owner's "do not stop" instruction. The specs for all three phases were written before implementation starts, and implementation continues without pausing for approval at each gate. The owner can still change the specs at any time; changes are recorded in the decisions log below. Merging and deploying to production still need explicit approval.

## Status

| Phase | Specs | Implementation | Verified |
|---|---|---|---|
| 1. Foundation | written | not started | no |
| 2. Client acquisition | written | not started | no |
| 3. Advanced auditing | written | not started | no |

Task checklists are in each `tasks.md`. A task is ticked only after its tests pass.

## What already satisfies requirements (no rebuild)

Admin auth and session cookie, `requireSession()` on private routes, the SSRF-safe fetcher, the five checks with `pass/fail/unknown`, live streamed audits, PageSpeed with a separate speed state, stored screenshots and X-ray viewer, journey, fix plans, server rendered `noindex` public report with print styles, enquiry to lead, lead list and notes, Gemini drafts for existing leads, rate limiter, QA scripts. Each spec lists exactly which requirement each of these supports (section 0 of each `requirements.md`).

## Sources checked for the specs (read 2026-12-30)

- Vercel Cron Jobs usage and pricing: https://vercel.com/docs/cron-jobs/usage-and-pricing . Hobby: once per day, precision within the scheduled UTC hour, cron jobs marked legacy and moving to Schedules.
- Vercel cron security: https://vercel.com/docs/cron-jobs/manage-cron-jobs . `CRON_SECRET` sent as a bearer token.
- Vercel function duration: https://vercel.com/docs/functions/configuring-functions/duration . Hobby default and maximum 300 s.
- Gemini: https://aistudio.google.com/docs/models/gemini-3.5-flash-lite , https://aistudio.google.com/docs/rate-limits , https://aistudio.google.com/docs/pricing . The model already used by the app, `gemini-3.5-flash-lite`, is listed. Per-project free-tier RPM and daily request limits are shown only in the AI Studio dashboard (https://aistudio.google.com/rate-limit); I could not read exact numbers from the public pages, so the app uses its own conservative limits and does not claim provider quota.
- Next.js 16.5 docs installed in `node_modules/next/dist/docs/app/`: async `cookies()`, `proxy` (renamed from middleware), `after`, `maxDuration`.

## Decisions log

| Date | Decision | Reason |
|---|---|---|
| 2026-12-30 | New checks stored in `Audit.extended[]`, not `checks[]` | `checks[].id` is an enum used by leads, fix plan, journey and report. Changing it would risk existing behaviour. |
| 2026-12-30 | Archive keeps a report public unless the owner revokes | Clients may hold the link. The archive dialog offers "Also revoke". |
| 2026-12-30 | Recovery is an owner-only CLI | No email infrastructure on the free tier. No HTTP recovery endpoint. |
| 2026-12-30 | Session invalidation through `User.sessionVersion` claim `sv` | Old tokens without `sv` stay valid at version 0, so deploying logs nobody out. |
| 2026-12-30 | Branding logo stored in Mongo (max 200 KB, PNG/JPEG/WebP) | Vercel file system is read-only, no blob service on the free plan, SVG rejected for script risk. |
| 2026-12-30 | Lead status set extended (superset), no rewrite of existing values | Safe, additive migration. |
| 2026-12-30 | No outbound mail. Owner copies or opens `mailto:` | Brief: never send automatically. |
| 2026-12-30 | Scheduling: one daily authenticated cron plus manual "Run now" view | Hobby allows once per day with hour-level imprecision. |
| 2026-12-30 | PDF: "Print or save as PDF" only | Server PDF needs a headless browser, not feasible on Hobby without extra dependencies. Never labelled as a download. |
| 2026-12-30 | TLS expiry date left `unknown` | The protected fetcher does not expose the peer certificate and must not be modified. |

## Open items and risks

- Gemini structured output parameters must be re-checked against current docs when phase 2 task 2.8 starts (the `ai.google.dev` host redirects to `aistudio.google.com`).
- Real-site regression runs (phase 3 task 3.22) depend on those sites being reachable and allowing the crawler.
- `.env.local` has no `PAGESPEED_API_KEY` or `GEMINI_API_KEY`, so live PageSpeed and Gemini smoke runs need the owner to supply keys. Features degrade to `unknown` or template drafts without them. Tests use labelled local fake servers.
