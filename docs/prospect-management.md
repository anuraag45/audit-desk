# Prospect management

A prospect is a business you are researching or have audited. No enquiry is needed. Contact details are only what you type or import yourself. Nothing is scraped.

## Create

- **From an audit:** **Save as prospect** on an audit. One prospect per website domain: saving a second audit of the same site links it to the existing prospect.
- **By hand:** Prospects, **New prospect**. A duplicate warning (same email, same website domain, or same last nine phone digits) asks you to confirm before a second record is made.
- **By CSV:** Settings, Import and export. See [user-guide.md](user-guide.md). Imported rows start as `New` with source `import`.

## Fields

Business name, website, contact name, email, phone, WhatsApp, city, country, industry, source (manual, audit, import, enquiry), status, priority, tags (up to 10), notes (5000 characters), estimated value with currency, linked audits (up to 50), last contacted, next follow-up.

## Statuses

New, Audited, Draft prepared, Contacted, Replied, Interested, Follow-up required, Converted, Not interested, Do not contact.

- Saving an outreach draft moves `New` or `Audited` to `Draft prepared`. Marking a draft as contacted moves `New`, `Audited` or `Draft prepared` to `Contacted`. Other statuses you set yourself.
- `Do not contact` is enforced on the server: drafting, approving, marking contacted, follow-up creation and conversion are refused, open follow-ups are cancelled, and the email and domain can be added to the do-not-contact list.
- `Converted` means a lead exists. The Overview counts that person once, as the lead.

## Everyday work

List with search, filters (status, priority, source, tag, country, follow-up), sort and pages of 10, 20 or 50. Detail page: edit, linked audits, communications timeline, follow-ups, **Draft outreach**, **Draft a follow-up**, **Convert to lead**, archive, delete.

- **Delete** needs the archived state and a typed name. If communications or follow-ups exist the dialog asks you to delete them too.
- **Record opt-out**, **Download their data (JSON)** and **Delete personal data** are under "Outreach and privacy". Delete personal data keeps an anonymised shell and a hashed do-not-contact entry so the person is not added again.

## Where it is enforced

Services in `src/lib/services/prospects.ts` and `compliance.ts`, routes under `src/app/api/prospects`. Tests: `tests/api/prospects.test.ts`, `tests/api/person-data.test.ts`, `tests/api/csv-import-export.test.ts`, `tests/e2e/95-prospects.spec.ts`, `tests/e2e/99-data.spec.ts`.

## Phase 2 close notes

Completing a follow-up on a prospect page offers "Schedule next". A prospect marked Do not contact refuses the new follow-up with a message. Screenshots: `docs/screenshots/phase-2/prospects-*.png`, `prospect-detail-*.png`.
