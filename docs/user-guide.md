# User guide (phase 1)

Written for the single owner of the app. Screenshots of every page are in [screenshots/phase-1](screenshots/phase-1) (FIXTURE data only).

## Sign in and out

Open `/login`. The form works without JavaScript. Your password never appears in the address bar. **Log out** is in the sidebar and the account menu. If your session ends while you work, a dialog offers **Sign in again** and returns you to the page you were on.

## Overview

Counts of audits (in range, completed, failed, pending, this month) and leads (in range, new, contacted, won, lost, conversion). Pick a date range or custom dates, and tick **Include archived audits** if you want them counted. Press the **?** next to a number for its exact definition. Leads are counted separately from audits and never added to them. Charts have a **Show data as a table** option.

## Audits

- **New audit**: URL, business name and type. If you already audited that site, a dialog names the earlier audit and offers to open it, audit anyway or cancel. Re-audits keep the history.
- **List**: search by name or URL, filter, sort, 10, 20 or 50 per page. On phones rows become cards. The **Actions** menu has view, open and copy the report, edit, re-run, retry the speed test, print, duplicate configuration, archive, restore and delete.
- **Archive** hides an audit from the default list and the Overview. Nothing else changes: leads, screenshots, history and the public link stay. Tick **Also revoke the public link** in the dialog if the client should lose access. **Restore** never turns a revoked link back on.
- **Delete permanently** exists only for archived audits, needs you to type the business name, and is refused while a lead or a later audit refers to it.
- **Detail page**: all checks with evidence, the speed score (or "Not recorded"), the stored screenshot, history, linked leads, private notes (never shown on the public report) and the share panel.

## Sharing a report

On the detail page, the share panel can copy and open the link, show the share sheet of your device when it has one, preview, print or save as PDF (a print dialog, not a download), turn the link on or off, set an expiry, regenerate or revoke. Regenerate makes a new link and the old one stops working at once. Revoke cannot be undone; regenerate to share again. Off, revoked and expired links block the report, its screenshot and its enquiry form.

## Leads

Leads come from enquiries on public reports. Change status, add notes, and generate a Gemini draft that you edit and approve. Nothing is ever sent for you.

## Notifications

The bell shows unread items. Types: new enquiry, audit completed, audit failed, speed test failed, Gemini draft failed, report expiring soon. Mark one or all as read; turn types off in **Settings, Notifications**. The bell updates about once a minute and when you return to the tab.

## Settings

See [admin-settings.md](admin-settings.md): account and password, recovery, agency profile, report branding, notification preferences, API health.

## Keyboard and accessibility

Skip link on every page. Menus open with Enter and close with Escape, returning focus to their button. Dialogs trap focus. Unsaved changes ask before you leave. The X-ray viewer on the public report respects reduced-motion settings.

## Report views (phase 2)

The audit page has **Report views (estimates)**: page loads counted, approximate unique visitors, first and latest load, enquiries, fixes ticked and enquiries per approximate visitor. Your own visits while signed in and known crawlers are not counted. The numbers cannot tell you who looked.

## Import and export (phase 2)

**Settings, Import and export.** Export audits, prospects, leads or follow-ups as CSV (notes only with the second link). To import prospects or leads: download the template, choose your file, check the column match, read the preview and the list of rows that will be skipped, tick the confirmation and press Import. Nothing is saved before that. Download the report of skipped rows to fix them and import again.

## Data of one person (phase 2)

On a prospect or lead: **Download their data (JSON)** for an access request, **Record opt-out**, and **Delete personal data** (typed confirmation).

## Follow-up drafts and outreach settings (phase 2)

**Draft a follow-up** on a prospect, a lead or an open follow-up. **Settings, Outreach** edits the footer opt-out line and the recently-contacted window. See [outreach.md](outreach.md).

## Phase 2 close

- **Follow-ups badge.** The Follow-ups item in the sidebar shows the number of open follow-ups that are overdue or due later today. No badge means none.
- **Schedule next.** After you mark a follow-up done on the Follow-ups page, a prospect page or a lead page, a second step offers to schedule the next one (date, time, type, note) or skip it. The list refreshes when you close that step.
- **Overview, Public report views (estimates).** Views, approximate unique views, enquiries and enquiries per unique view for the selected date range. They are rough: bots and your own previews are left out where they can be recognised, and one person on two days counts twice.
- **Old enquiries.** If you ran the phase 2 migration with `--apply`, each old enquiry lead also shows an "Enquiry received" note dated when it arrived.
- Screenshots (FIXTURE data, mobile and desktop): `docs/screenshots/phase-2/`.
