# Free-tier use (phase 1)

| Resource | Free limit | What phase 1 does |
|---|---|---|
| Atlas Free storage | 512 MB | Screenshots stay inside the audit document that already held them. Branding logo is capped at 200 KB, one document. Notifications, activity log and API events expire (90 days after read, 365 days, 30 days). The health page shows storage used when the tier reports it. |
| Atlas Free connections and operations | Shared, low | Reads are indexed and paginated (see [database.md](database.md)). List queries project away `psi`, notes and evidence. Overview runs a small number of aggregations. |
| Vercel Hobby functions | 60 s `maxDuration` is set on speed and audit routes; no background workers | PageSpeed runs in its own request. No cron is used in phase 1. Expiry notifications are created lazily when the dashboard polls, at most 50 audits per call. |
| Polling | No paid real time | The bell polls once a minute while the tab is visible. |
| PageSpeed Insights | Small shared quota without a key | 30 speed runs per hour per user in the app. Counts on the health page are app-recorded and labelled as not your provider quota. |
| Gemini free tier | Provider-side limits shown only in AI Studio | 20 drafts per hour per user in the app. Nothing is sent without your action. |
| Email | None | No outbound mail. Recovery is a CLI. |
| File storage | Vercel disk is read-only | Logo stored in MongoDB. |
| PDF | Needs a headless browser | "Print or save as PDF" opens the browser print dialog. It is never labelled a download. |

Bundle cost: the report page ships little JavaScript; Lighthouse results are in [lighthouse.md](lighthouse.md).
