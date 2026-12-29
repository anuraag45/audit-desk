# Real-site runs (raw results, NOT hand-verified)

Status: **raw tool output plus curl cross-checks. Hand verification by the user is still pending.** Nothing here was edited to look better. Full machine-readable output: [`real-site-runs.raw.json`](real-site-runs.raw.json).

## How this was run

- Date: 2026-12-29. App built with `npm run build`, served with `next start` on `127.0.0.1:3100`, against a throwaway `mongodb-memory-server`. No deployed URL exists.
- Sites were found with a Bing web search (the query "dentist Portland Oregon" returned results for DeLand, Florida, so all three are in the same small US town). They are public clinic home pages.
- One audit per site through the real `POST /api/audits` (SSRF-safe fetcher, 3 requests per audit: home page, robots.txt, sitemap), 3 s between sites. Then one `POST /api/audits/:id/speed` per site, and one retry about 2 minutes later.
- Audit timings (including fetching the three URLs): 375 ms, 272 ms, 578 ms.

## Results as the app produced them

| Check | Deland Smiles (www.delandsmiles.com) | Woodland Dental Care (woodlanddentalcarefl.com) | Batten Dental (battendental.com) |
|---|---|---|---|
| meta | pass: title 50 chars, description 146 chars | **fail**: description 39 chars (suggested 70 to 160) | pass: title 37, description 143 |
| crawl | pass (robots.txt ok, sitemap found, no noindex) | pass | pass |
| schema | pass: LocalBusiness, MedicalBusiness, Dentist | pass: Dentist | pass: Dentist |
| speed | unknown (PSI HTTP 429) | unknown (PSI HTTP 429) | unknown (PSI HTTP 429) |
| contact | pass: booking link "request an appointment" | pass: booking link "request an appointment" | pass: contact form (1), booking links |
| AI crawlers (info) | search and training crawlers all "allowed" | same | same |

## PageSpeed Insights: no speed numbers exist

All three speed requests, and the one retry for each (about 2 minutes later), returned `HTTP 429 RESOURCE_EXHAUSTED (quota exceeded)` from the keyless PSI endpoint. The app stored speed as `unknown` with that reason, as designed. **No speed result was obtained and none is claimed.** Set `PAGESPEED_API_KEY` and re-run to get real values. Attempt timestamps are in the raw JSON.

## curl cross-check (done by the agent, independent of the app code)

Fetched each home page, `/robots.txt` and the sitemap with curl (User-Agent `AuditDeskBot/1.0 (manual cross-check)`).

| Item | Deland Smiles | Woodland Dental Care | Batten Dental |
|---|---|---|---|
| `<title>` | 50 chars, matches app | 49 chars ("Dentist in Deland, Florida \| Woodland Dental Care") | 37 chars, matches app |
| meta description | 146 chars, matches | `Home \| Woodland Dental Care \|  Deland  FL` = 39 chars, matches the fail | 143 chars, matches |
| JSON-LD `@type` | `["LocalBusiness","MedicalBusiness","Dentist"]` plus FAQPage etc. | `Dentist` plus Offer/Service | `Dentist` plus Organization etc. |
| robots.txt | 200, no `Disallow: /`, declares sitemap | 200, `User-agent: *` only, declares sitemap | 200, empty `Disallow:`, declares `sitemap_index.xml` |
| sitemap | 200 | 200 | 200 (`sitemap_index.xml`) |
| `X-Robots-Tag` header on home page | none seen | none seen | none seen |
| `<form>` on home page | 0 | 0 | 1 |
| "appointment" links | "REQUEST AN APPOINTMENT" -> `/contact-us/` | "Request an Appointment" -> `make-appointment` | "Request an Appointment" -> `/contact-us/` |

The curl output agrees with the app on every check above. Only a human can say whether the clinics' real situation matches (for example whether online booking truly exists).

## Candidate false positives (NOT confirmed, labelled candidates)

1. **Candidate, contact check (Deland Smiles, Batten Dental):** a link whose text says "request an appointment" counts as a "booking link", but it points to a plain `/contact-us/` page, not an online booking tool. The `pass` may be more generous than a human would judge. This is check logic, so it was not changed.
2. **Candidate, crawl check (all 3 sites):** evidence says "the X-Robots-Tag header was not checked". The audit runner does not pass the response header to the check, so a header-level `noindex` would be missed. curl saw no such header on these three pages, so no wrong result here, but it is a known gap (check/fetcher logic, not changed).
3. **Candidate, Woodland meta fail:** the fail matches curl (39 chars). Not a false positive as far as curl can tell. Listed so you confirm that a short description like "Home | ..." is what you would call a fail.
4. **Candidate, JS-rendered content:** none of the three pages looked JS-only (large HTML, content present in the source), but the crawler does not run JavaScript, so a chat widget loaded by script would not be found. curl found no chat vendor names (livechat, intercom, drift, tawk, podium, weave, nexhealth, zocdoc, calendly, solutionreach, ...) in the HTML.

## Repeat run, local production build, December 29 UTC

The [raw scan events and audits](clinic-local/) show 15 events per scan. All three audits moved from pending to failed on the speed request with HTTP 429. There were no clinic screenshots, so pin alignment is unverified. The earlier contact-page observation remains a candidate until the destination is checked by hand.

For each site, inspect the source title and description lengths, robots.txt, sitemap, noindex and JSON-LD types. Follow each appointment link and look for a usable booking workflow without submitting patient data. Compare a fresh mobile PSI run with the stored speed evidence. Check screenshot dimensions, scroll the entire image and match each outline and pin to the named element. Record the date, destination and any disagreement.

| Site | Check | Local app | Manual result | Notes |
|---|---|---|---|---|
| Deland Smiles | meta | pass | | |
| Deland Smiles | crawl | pass | | |
| Deland Smiles | schema | pass | | |
| Deland Smiles | contact | pass | | is it really booking? |
| Woodland Dental Care | meta | fail | | |
| Woodland Dental Care | crawl | pass | | |
| Woodland Dental Care | schema | pass | | |
| Woodland Dental Care | contact | pass | | |
| Batten Dental | meta | pass | | |
| Batten Dental | crawl | pass | | |
| Batten Dental | schema | pass | | |
| Batten Dental | contact | pass | | |
| Deland Smiles | speed | unknown (429) | | |
| Deland Smiles | X-ray | no screenshot | | |
| Deland Smiles | AI crawler directives | allowed | | |
| Woodland Dental Care | speed | unknown (429) | | |
| Woodland Dental Care | X-ray | no screenshot | | |
| Woodland Dental Care | AI crawler directives | allowed | | |
| Batten Dental | speed | unknown (429) | | |
| Batten Dental | X-ray | no screenshot | | |
| Batten Dental | AI crawler directives | allowed | | |
