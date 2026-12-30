# Clinic audits on production

December 30, 2026 UTC · [Audit Desk](https://audit-desk-ecru.vercel.app/login)

Each scan returned HTTP 200 and 15 NDJSON events. The initial record showed pending. All three mobile speed requests returned HTTP 200 and finished with state done. Each clinic failed at least one speed threshold. The [raw JSON](clinic-live/) contains the events and audit records without the image payload. No enquiries were submitted to the clinics.

| Report | Title / description | Crawl | Schema | PSI score and LCP | Contact |
|---|---|---|---|---|---|
| [DeLand](https://audit-desk-ecru.vercel.app/r/IhmwXQpMlDEJZRykzIOrNg) | Pass, 50 / 146 | Pass | Pass | Fail, 70 and 5.9 s | Pass |
| [Woodland](https://audit-desk-ecru.vercel.app/r/KtSlsXX1vz7MuModETUPsQ) | Fail, 49 / 39 | Pass | Pass | Fail, 87 and 2.9 s | Pass |
| [Batten](https://audit-desk-ecru.vercel.app/r/79rK2wlSLO4B45vsZGSwFw) | Pass, 37 / 143 | Pass | Pass | Fail, 65 and 2.1 s | Pass |

## Cross-checks and false positives

Independent source inspection found the same title and description lengths after whitespace normalization. Woodland's 41 raw description characters collapse to 39. All three returned robots.txt and XML sitemaps with HTTP 200. None blocked the home page or included a noindex meta directive. DeLand lists LocalBusiness, MedicalBusiness and Dentist. Woodland and Batten include Dentist. All three allowed the listed AI crawlers at the home path. The mobile score must reach 90 and LCP must be at most 2.5 seconds. Batten failed on score alone. A separate Google call on Woodland scored 91 with LCP 2.85 seconds, illustrating run-to-run variation.

| Link followed in Chromium | Observed destination | Interpretation |
|---|---|---|
| [DeLand appointment](https://www.delandsmiles.com/contact-us/) | Phone and appointments section. No form or time picker detected on inspection. | False positive for online booking. Visitors can call the office. |
| [Woodland appointment](https://woodlanddentalcarefl.com/make-appointment) | Appointment selector with new and returning patient options and an exam type. | Direct scheduling not completed. |
| [Batten appointment](https://battendental.com/contact-us/) | Contact form with message and dropdown. | False positive for direct booking. The form supports the contact result. |

The two booking labels overstate the observed destinations. Both sites provide ways to contact the office. The recorded pass or fail values below are the original app results. Check and fetcher code were left untouched.

## Screenshot evidence

The [trimmed v5 response](../tests/fixtures/woodland-psi-mobile.json) retains the mobile WebP under `lighthouseResult.fullPageScreenshot.screenshot`, its `nodes` map and JPEG under `lighthouseResult.audits["final-screenshot"].details.data`. Lighthouse 13.9.0 returned `lhId` and `boundingRect` on audit items. No legacy full-page-screenshot audit was present. A final-only image gets no pins.

After visual review, the viewer uses capture coordinates when available. The Batten stars were at y=8638 in the screenshot and y=7847 in the earlier viewport data. The floating iframe was obscured by the cookie banner. The viewer omits iframe targets and oversized wrappers. Woodland’s hero carries two audit labels in one pin. Every displayed pin was compared to the captured rectangle at both widths. Maximum absolute top-left error was 0.015 CSS px. The first legend button opened Land on each report.

| Site | Image size | Verified targets in pin order |
|---|---|---|
| DeLand | 412 × 12268 | Hero photo, headline, appointment link |
| Woodland | 412 × 9252 | Hero photo, overlaid hero content, trust badge, offer link |
| Batten | 412 × 11464 | Welcome section, navigation container, review stars |

## Completed per-site review

Checked items indicate evidence reviewed, including failed checks. The review used page source, crawler rules, recorded PSI measurements and Chromium at 390 px for appointment destinations. No appointment was booked. The speed figures describe one run.

### [DeLand Smiles](https://www.delandsmiles.com/) · [raw record](clinic-live/delandsmiles.com.json)

- [x] **meta · pass** — Title is 50 characters and meta description is 146 characters, both within the suggested ranges.
- [x] **crawl · pass** — robots.txt found and does not block the whole site; sitemap found; no noindex found on the home page.
- [x] **schema · pass** — Found schema.org type(s): LocalBusiness, MedicalBusiness, Dentist.
- [x] **speed · fail** — mobile performance score 70/100 (needs improvement); Largest Contentful Paint 5.9 s (poor). This is a single simulated mobile test (lab data) and can vary between runs.
- [x] **contact · pass** — Found by our crawler: booking link (link "request an appointment").
- [x] Home path allowed for the listed AI crawlers, consistent with the AI section.
- [x] Reviewed appointment destination and compared all displayed pins at both widths. See tables above.

### [Woodland Dental Care](https://woodlanddentalcarefl.com/) · [raw record](clinic-live/woodlanddentalcarefl.com.json)

- [x] **meta · fail** — Meta description is short (39 characters, suggested 70 to 160). Our crawler reads the HTML the server sends and does not run JavaScript, so content added by scripts may be missed.
- [x] **crawl · pass** — robots.txt found and does not block the whole site; sitemap found; no noindex found on the home page.
- [x] **schema · pass** — Found schema.org type(s): Dentist.
- [x] **speed · fail** — mobile performance score 87/100 (needs improvement); Largest Contentful Paint 2.9 s (needs improvement). This is a single simulated mobile test (lab data) and can vary between runs.
- [x] **contact · pass** — Found by our crawler: booking link (link "request an appointment").
- [x] Home path allowed for the listed AI crawlers, consistent with the AI section.
- [x] Reviewed appointment destination and compared all displayed pins at both widths. See tables above.

### [Batten Dental](https://battendental.com/) · [raw record](clinic-live/battendental.com.json)

- [x] **meta · pass** — Title is 37 characters and meta description is 143 characters, both within the suggested ranges.
- [x] **crawl · pass** — robots.txt found and does not block the whole site; sitemap found; no noindex found on the home page.
- [x] **schema · pass** — Found schema.org type(s): Dentist.
- [x] **speed · fail** — mobile performance score 65/100 (needs improvement); Largest Contentful Paint 2.1 s (good). This is a single simulated mobile test (lab data) and can vary between runs.
- [x] **contact · pass** — Found by our crawler: contact form (1); booking link (link "request an appointment", link "request appointment").
- [x] Home path allowed for the listed AI crawlers, consistent with the AI section.
- [x] Reviewed appointment destination and compared all displayed pins at both widths. See tables above.

## Earlier local runs

## How this was run

- Date: 2026-12-29. App built with `npm run build`, served with `next start` on `127.0.0.1:3100`, against a throwaway `mongodb-memory-server`. This run preceded deployment.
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

## Historical keyless PageSpeed attempt

All three speed requests, and the one retry for each (about 2 minutes later), returned `HTTP 429 RESOURCE_EXHAUSTED (quota exceeded)` from the keyless PSI endpoint. The app stored speed as `unknown` with that reason, as designed. **No speed result was obtained and none is claimed.** The production rerun above used a restricted API key. Attempt timestamps are in the raw JSON.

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

### Initial candidates before production review

1. **Candidate, contact check (Deland Smiles, Batten Dental):** a link whose text says "request an appointment" counts as a "booking link", but it points to a plain `/contact-us/` page, not an online booking tool. The `pass` may be more generous than a human would judge. This is check logic, so it was not changed.
2. **Candidate, crawl check (all 3 sites):** evidence says "the X-Robots-Tag header was not checked". The audit runner does not pass the response header to the check, so a header-level `noindex` would be missed. curl saw no such header on these three pages, so no wrong result here, but it is a known gap (check/fetcher logic, not changed).
3. **Candidate, Woodland meta fail:** the fail matches curl (39 chars). Not a false positive as far as curl can tell. Listed so you confirm that a short description like "Home | ..." is what you would call a fail.
4. **Candidate, JS-rendered content:** none of the three pages looked JS-only (large HTML, content present in the source), but the crawler does not run JavaScript, so a chat widget loaded by script would not be found. curl found no chat vendor names (livechat, intercom, drift, tawk, podium, weave, nexhealth, zocdoc, calendly, solutionreach, ...) in the HTML.

## Repeat run, local production build, December 29 UTC

The [raw scan events and audits](clinic-local/) show 15 events per scan. All three audits moved from pending to failed on the speed request with HTTP 429. There were no clinic screenshots, so pin alignment is unverified. The production review above resolves the earlier contact-page question.
