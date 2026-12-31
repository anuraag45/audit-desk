# Outreach

The app prepares outreach drafts. It never sends anything. The only exits are the clipboard and a `mailto:` link that your browser hands to your own mail app after you approve a draft. There is no SMTP, no mail provider, no bulk send and no scraping of contact details.

## Workflow

1. Open **Draft outreach** from the audits list menu, the audit detail, the completion screen of a new audit, a prospect or a lead. The composer opens at `/dashboard/outreach/new?auditId=...` (plus `prospectId` or `leadId`). Only completed audits can be drafted.
2. Review the verified issues. A verified issue is a check that failed. A check that could not be verified (`unknown`) and a check that passed are never written about.
3. Choose recipient, sender, tone, length, service focus, call to action and whether to include the report link. Optionally start from a saved template.
4. Choose the writer: **Template draft** (no AI, works with no key, labelled "Template draft") or **Gemini draft** (only when `GEMINI_API_KEY` is set on the server).
5. Edit every section. Save. Restore older drafts from the history (the last 20 are shown, nothing is deleted automatically).
6. Tick **I reviewed this message**, then **Approve and open in mail app**. If the message is too long for a mail link or has no valid recipient, copy it instead. Copy subject, body or all at any time.
7. After you send it yourself, tick **I sent this message myself** and choose **Mark contacted**. This records an outbound email in the timeline, sets the last contacted date and moves a new prospect or lead to Contacted. If the draft had no prospect or lead, the audit is saved as a prospect with the contact details you typed.

## What each draft contains

Greeting, introduction, verified issues, practical impact, improvements, optional report link, call to action, signature and a footer built from Settings, Agency: your sender name and agency name, your postal address and the opt-out line ("If you do not want to hear from us again, reply with the word STOP and we will not contact you again."). The footer cannot be edited in the composer and is always part of the saved text. A draft is refused with a clear message when the sender name, agency name or postal address is missing. The footer wording is a fixed default in this phase.

## No verified issues

The composer says: "This audit has no verified issues. Drafting is not available unless you choose a neutral introduction." Only if you tick the neutral option does it write a short introduction of your agency that claims no problem and has no link.

## Safety rules for generated text

- Gemini receives only a structured payload (`src/lib/outreach/prompt.ts`): business name, the recipient's first name, tone, length, service focus, sender and agency names, your call to action, and for each verified issue its id, fixed label and fixed recommendation. Never raw HTML, never check evidence, never the recipient's email address, your postal address, phone numbers or credentials.
- Business-controlled text is cleaned to one line, stripped of `<`, `>` and backticks, and placed as JSON string values inside a `<data>` block that the system instruction declares to be data. The reply is validated afterwards, so an instruction hidden in a business name can at worst produce a rejected draft.
- The reply must match a strict schema. It is rejected, and nothing is saved, if it invents an issue, lists a check that was not verified, promises or guarantees results, says the recipient viewed or opened the report, claims an earlier conversation or relationship, makes a medical claim, states numbers, percentages or losses, or contains a link, email address or phone number you did not provide.
- The same checks run on text you edit. They flag instead of rejecting, and approving needs you to confirm you checked the points. They are a safety net, not a replacement for reading the message.
- Template drafts are built from the same verified issues.

## Compliance features

- **Do-not-contact list** (`/dashboard/settings/suppression`): email addresses and domains. A domain also covers its subdomains. After a data deletion an address is kept only as a SHA-256 hash.
- **Enforcement on the server** at the composer page (selection), generate, save, edit, approve and mark contacted. It checks the address and its domain on the list, the audited website's domain, and any prospect marked do not contact (given directly, through the lead, linked to the audit, same website domain or same email). If the check itself fails, the answer is "blocked" (fail closed).
- **Recent contact warning**: an outbound email, call, message or meeting in the last 14 days to the same prospect, lead or address shows a warning with a "Continue anyway" choice.
- **Opt-out**: **Record opt-out** on a prospect or lead adds the email (and optionally the website domain) to the list, sets do not contact, cancels open follow-ups and adds a timeline note. There is no public unsubscribe page because the app sends no mail: when someone replies STOP, you record it.
- **Delete personal data**: removes name, email, phone, notes, communications, follow-ups and saved drafts, keeps a minimal record and a hashed suppression entry. Needs the business name typed. Logged without personal data.
- **Communication history** on every prospect and lead.

## Gemini configuration

| Setting | Detail |
|---|---|
| `GEMINI_API_KEY` | Server only. Without it the Gemini option is disabled and template drafts work. |
| `GEMINI_MODEL` | Optional model name. Default `gemini-3.5-flash-lite`, listed as "Free of charge" on the free tier at https://aistudio.google.com/docs/models/gemini-3.5-flash-lite (read 2026-12-31). The same page says free-tier content may be used to improve Google's products, which is why only the minimal payload above is sent. API health shows the model in use. |
| Rate limit | 10 Gemini drafts per hour and 40 per day for the signed-in user, enforced by the app (`src/lib/rate-limit.ts`). Template drafts are not limited. The provider's own quota is visible only in your AI Studio dashboard. |
| Timeouts and retries | 25 s per attempt, 50 s per call. One initial attempt plus up to two retries, only for HTTP 429 and 5xx, with 1 s then 2 s backoff (a `Retry-After` is honoured up to 4 s). Timeouts and other 4xx are not retried. |
| Errors | 429 after retries: "The Gemini free quota is used up for now. Try later or use a template draft." Timeout, server error, bad JSON or a rejected reply: a plain message and an offer to use a template draft. Provider error text is never shown. Every call is recorded in API health. |
| Endpoint | `models/{model}:generateContent` with `responseMimeType: "application/json"`. The structured-output page now shows the newer Interactions API in its examples. This app stays on `generateContent`, which the lead draft already uses, and validates the reply with Zod instead of relying on a response schema. Re-check this when you add a key (see the live smoke test). |
| `GEMINI_BASE_URL_OVERRIDE` | For local fake servers only. Ignored when `NODE_ENV` is `production`. |

## Questions to check before you email, by country

This is a list of questions for you to check with a lawyer or the regulator. It is not legal advice. The app verifies nothing about consent, and it cannot know where a recipient is.

**United States (CAN-SPAM)**
- Is my "from" identity, subject line and routing information accurate, with no deceptive subject?
- Does every message show a valid physical postal address?
- Do I offer a clear way to opt out, and can I honour it within 10 business days? Do I keep honouring it?
- Does it matter that the message is commercial? Do state laws add rules for my targets?

**Canada (CASL)**
- Do I have express consent, or does an implied consent rule (existing business relationship, conspicuous publication of the address with no "no unsolicited messages" notice and a relevant message) apply to this recipient?
- Does the message identify me, give contact details and include a working unsubscribe mechanism?

**United Kingdom (PECR and UK GDPR)**
- Is the recipient a corporate subscriber or an individual or sole trader? Are the rules different for them?
- If I rely on legitimate interests, have I written down the balancing test and can I give the Article 13 information (who I am, why, where the address came from)?
- Do I have a suppression process and a way to answer objections quickly?

**European Union (ePrivacy and GDPR)**
- Which member state's ePrivacy rules apply to B2B cold email? They differ: some allow it with an opt-out, some need consent.
- What is my lawful basis under Article 6, and can I meet the information duties under Articles 13 and 14 and the right to object under Article 21 (including for direct marketing)?
- Do I need a representative or a record of processing? Where is the data stored?

**Australia (Spam Act 2003)**
- Do I have consent (express, or inferred from a relevant existing relationship or a conspicuously published business address with no objection)?
- Does each message identify the sender accurately and include a functional unsubscribe that I act on within 5 business days?

**India (DPDP Act and TRAI rules)**
- Does the DPDP Act apply to the personal data I hold about this recipient, and what notice and consent are needed?
- Do telecom-regulator rules apply to the channel I use, if I also use SMS or calls?

**Any other country you target**
- Which law governs commercial email there, and does it need prior consent?
- Is the recipient a company or a person, and does that change the rules?
- What must the message contain (identity, address, opt-out, registration)?
- How long do I have to honour an opt-out, and how long may I keep contact data?
- Do I need to register as a data controller or appoint a local representative?

## Known limits

- Select a section and choose Regenerate section to replace just that field. This uses a full generation request and its normal quota. Other edits and the fixed footer stay in place. Review the result again before approving. Free-form templates support whole-message generation only.
- A follow-up draft needs a completed audit linked to the prospect or lead (the draft stores the audit it refers to). A prospect with no audit cannot get one.
- A live Gemini smoke test exists but has not been run with a real key here (`GEMINI_API_KEY` is not set locally).
- The Playwright suite runs the template mode only. The Gemini paths are tested at the HTTP boundary with a labelled local fake server.

## Follow-up drafts

Choose **Draft a follow-up** on a prospect or lead, or **Draft a follow-up message** on an open follow-up (Follow-ups page). The composer opens with `kind=follow_up` and uses the newest completed audit linked to the record.

- Built only from what you recorded: the last six communications of the record (and of the prospect behind a lead), the record's notes, and the audit's verified findings. Nothing else.
- It refuses with "There is no recorded message to follow up on" until an outbound message (not a private note) exists. Mark the first email as contacted, or log it, first.
- Template mode writes "I am following up on my message of <date> about \"<subject>\"", or "Thank you for your reply of <date>" when a reply is newer than your last message. It never says what a reply contained and never says the report was read or viewed.
- Gemini mode adds the same history and a 400 character excerpt of the notes to the request, cleaned to one line and sent as data. Recipient emails, check evidence and the postal address are still never sent. The system instruction tells the model not to invent earlier conversations, and the reply is validated as before.
- The recent-contact warning does not block a follow-up (that is the point of one). Do-not-contact and the footer rules still apply.

## Settings

**Settings, Outreach** (`/dashboard/settings/outreach`) edits the opt-out line shown in every draft footer (10 to 300 characters, one line) and the recently-contacted window (1 to 90 days, default 14). The postal address and sender names still come from **Settings, Agency**. These are defaults, not legal advice. A draft saved before you changed the wording stays valid, and a draft is also accepted when its footer holds the built-in wording.

## Phase 2 close notes

- The Gemini usage guard and model setting are described in [admin-settings.md](admin-settings.md) and [free-tier-limits.md](free-tier-limits.md).
- In the browser suite only template drafts are exercised. Gemini is covered by unit tests with a local fake server; no live call was made.
- Sending is always yours: copy, or approve and open your mail app.
