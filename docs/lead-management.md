# Lead management

A lead is a person or business that asked for help (an enquiry from a public report), that you added by hand, that you converted from a prospect, or that you imported.

## Sources

`enquiry` (also what older leads without a source mean), `manual`, `prospect`, `import`. An enquiry lead always has an audit. Other leads may have none.

## Pipeline

New, Contacted, Replied, Qualified, Proposal sent, Negotiation, Won, Lost. The original five statuses (`new`, `contacted`, `replied`, `won`, `lost`) are stored exactly as before. Every status change appends to `statusHistory` (newest last, at most 100 entries, with an optional note). The list page has a table and an accessible board with a **Move to** select on each card (drag and drop is not required).

## Fields

Business name, contact name, email, phone, WhatsApp, notes, deal value with currency, owner (free text), linked audits, linked prospect, last contacted, follow-up date (mirror of the earliest open follow-up), archived.

## Everyday work

- Detail page: edit, status with note, communications timeline, follow-ups, **Draft outreach**, **Draft a follow-up**, merge, archive, delete (typed name).
- **Merge** two leads: a preview shows which fields come from where and what moves (communications, follow-ups, audits). If both have a deal value in different currencies you choose which to keep. Nothing is combined across currencies.
- **Summary** by status and value by currency. Currencies are never added together.
- **Opt-out, data download and erase** work as for prospects ([prospect-management.md](prospect-management.md)). Erasing keeps the status, deal value and currency, so pipeline totals do not change.

## Report analytics for an enquiry

The audit page shows how many enquiries came from that report and which fixes were ticked, next to the approximate view count. See [security.md](security.md) for how views are counted.

## Where it is enforced

`src/lib/services/leads.ts`, `compliance.ts`, routes under `src/app/api/leads`. Tests: `tests/api/leads.test.ts`, `leads-phase2.test.ts`, `enquiry.test.ts`, `person-data.test.ts`, `tests/e2e/96-leads.spec.ts`.

## Phase 2 close notes

Completing a follow-up on a lead page offers "Schedule next". Overview "Recent leads" now shows the business name for a manual lead that has no contact name, and links to the lead. Old enquiry leads can get an "Enquiry received" note through the migration ([migration-guide.md](migration-guide.md)). Screenshots: `docs/screenshots/phase-2/leads-board-*.png`, `lead-detail-*.png`.
