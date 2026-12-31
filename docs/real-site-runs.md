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

## Phase 3 extended checks, December 30 UTC (local code, real sites)

Run with `npx tsx scripts/extended-real-run.ts`. Each site got one home page request and one request to its `http://` form through `fetchSafe` (2 per site). The script ran twice, once while reviewing the output and once after a wording fix, so each site received 4 requests in total, plus one plain `curl` of the DeLand home page to check a result. Nothing was submitted, no form was touched, no PageSpeed call was made and no page other than the home page was fetched. The [raw JSON](clinic-live/) per site is `docs/clinic-live/extended-<host>.json` (last run). Legacy results come from the stored audit records of the production run above.

| Check | DeLand Smiles | Woodland Dental | Batten Dental |
|---|---|---|---|
| Audit Desk score (not Lighthouse), coverage | 87, 62% | 87, 65% | 86, 63% |
| `seo.h1` | **fail (high)**, no `h1` element | pass | pass |
| `seo.canonical` | pass | pass | pass |
| `seo.heading_order` | pass | pass | warning, 2 skips |
| `seo.social_tags` | pass | pass | warning, no `og:image` |
| `seo.internal_links` | pass (65 links) | warning, 1 of 51 "Read more" | warning, 3 of 36, one empty |
| `a11y.lang`, `a11y.img_alt` | pass, pass | pass, pass | pass, pass |
| `a11y.form_labels` | not applicable (no fields) | pass | pass |
| `mobile.viewport` | pass | pass | pass |
| `mobile.responsive_images` | warning, 6 of 21 with srcset | pass | pass |
| `config.https`, `http_redirect`, `tls`, `mixed_content` | pass x4 | pass x4 | pass x4 |
| `config.tls_expiry` | unknown (by design) | unknown | unknown |
| Performance (`perf.*`), Lighthouse a11y, contrast, tap targets | unknown: no PSI metrics stored | unknown | unknown |
| Business indicators found | contact page, phone, social, hours, location, policy links | contact page, phone, social, reviews, hours, location, policy links | contact page, phone, social, hours, location, policy link |
| Business not found (unknown) | email, WhatsApp, reviews, chat, AI chatbot, consent tool | email, WhatsApp, chat, AI chatbot, consent tool | email, WhatsApp, reviews, chat, AI chatbot, consent tool |
| Technology | analytics (Google tag, Tag Manager) | analytics (Tag Manager) | WordPress, analytics (Google tag, Tag Manager) |

### Cross-check of the one failure

DeLand `seo.h1` fail: `curl` of the page shows 0 `<h1>` elements. The headlines are `<h2 class="h1">`, styled to look like an h1. The result is correct about the markup. Whether it matters to ranking is a judgement; the recommendation only asks for one real h1. It is not a false positive, but the evidence does not say the heading looks like an h1 to visitors.

### False positives and gaps seen

- No false positive was found in the other results. The three `warning` results (`internal_links`, `heading_order`, `social_tags`) are low severity and verifiable in the HTML.
- `a11y.img_alt` counts `alt=""` as valid decoration. Batten has 19 of 20 images with empty alt; the check cannot tell if some are informative.
- `business.*` and `tech.*` "unknown" does not mean absent. For example the sites may load chat or consent tools by script.
- Lab and field performance, Lighthouse accessibility, contrast and tap targets are `unknown` because the stored production audits have no `psiMetrics` and the keyless PageSpeed endpoint was rate limited in earlier runs. No PSI call was made here.
- `http://` redirect check: all three redirect to https (HTTP 200 on the final page).

## Phase 3 limited crawl, December 31 UTC (local code, one real site)

Run with `npx tsx scripts/crawl-real-run.ts woodlanddentalcarefl.com`: one site only, mode crawl, 3 pages, in-memory database, requests through `fetchSafe`. The script ran twice (the second time after a display fix), so the site received 10 requests in total, 5 per run: `/robots.txt`, `/sitemap.xml`, the home page, `/offers/129-cex`, `/offers`. Nothing was submitted, no form was touched, no PageSpeed call. Raw result: [crawl-woodlanddentalcarefl.com.json](clinic-live/crawl-woodlanddentalcarefl.com.json) (last run).

- robots.txt was read and allowed these pages. 3 pages read in about 0.4 s, run state `done`.
- 17 links to other sites were counted and not followed, 0 links were skipped as forbidden. 18 same-site links were found and left unread because of the 3 page limit.
- Home page: `seo.internal_links` warning. `/offers`: the same warning. `/offers/129-cex`: no problems among the measured checks.
- No duplicate titles, descriptions or h1 among the 3 pages.
- The crawler picked `/offers/...` pages first because they come first in the document, so 3 pages is not a representative sample of the site. That is a property of the page limit, not a defect.
- Not verified on real sites: comparison, competitors and the public before and after page (they need two audits of one site or a second site; fixtures only, see tests).

## Phase 3 closing run, December 30 UTC (real app pipeline, isolated database)

Run with `node scripts/regression-run.mjs http://127.0.0.1:3150` against `npx tsx scripts/e2e-server.ts 3150 27600`: the production build (`next start`) with a throwaway in-memory MongoDB and the FIXTURE login. The production database was not used. Per site the script made one `POST /api/audits` (home page, robots.txt, sitemap, through the SSRF-safe fetcher) and one `POST /api/audits/:id/extended` (home page and its `http://` form), 3 s apart. That is 5 requests per site plus redirect hops (DeLand redirects to `www.`). Nothing was submitted, no form was touched, no other page was fetched. Raw output: `docs/clinic-live/phase3-<host>.json`.

**PageSpeed was not called.** No `PAGESPEED_API_KEY` is available in this environment and the fixture server blanks it on purpose. Speed, Lighthouse accessibility, contrast, tap targets and all `perf.*` checks are therefore `unknown`, and the speed state stays `pending`. No speed figure is claimed for this run. The only real speed figures remain the single production run at the top of this page.

| Check | DeLand Smiles | Woodland Dental | Batten Dental |
|---|---|---|---|
| Legacy checks | meta, crawl, schema, contact pass; speed unknown | meta **fail** (39 chars); crawl, schema, contact pass; speed unknown | meta, crawl, schema, contact pass; speed unknown |
| Audit Desk score, coverage | 93, 59% | 92, 63% | 92, 60% |
| `seo.h1` | **fail (high)** | pass | pass |
| Warnings | `mobile.responsive_images` (6 of 21) | `seo.internal_links` (1 of 51) | `seo.heading_order`, `seo.social_tags` (no og:image), `seo.internal_links` (3 of 36) |
| Unknown | 16 checks | 15 checks | 16 checks |
| Audit time (3 fetches), extended time | 590 ms, 77 ms | 233 ms, 194 ms | 627 ms, 158 ms |

### Comparison with earlier runs

- Legacy checks: identical to the phase 1 production run (`docs/clinic-live/<host>.json`) for meta, crawl, schema and contact. Speed differs only because no PageSpeed call was made (production run: fail on all three).
- Extended checks: every one of the 38 statuses per site is identical to the December 30 extended run (`docs/clinic-live/extended-<host>.json`). No new failure, no check changed state.
- Score: 93, 92, 92 here against 87, 87, 86 before. The rise is not an improvement of the sites. The earlier run scored the stored legacy speed `fail`; here speed is `unknown` and is left out of the score, and coverage drops by 2 to 3 points to show it. Scores with different coverage are not comparable.
- Performance of the app: audit times 590, 233 and 627 ms against 375, 272 and 578 ms in the phase 1 local run of December 29. The difference is within normal network variation for one sample each; the phase 3 code adds no requests to the standard audit. The extended run adds 77 to 194 ms and 2 requests per site.

### Failures, false positives, unknowns, limits

- Failures: Woodland meta description (39 characters, confirmed by curl earlier) and DeLand `seo.h1` (headlines are `<h2 class="h1">`, confirmed by curl earlier). Neither is a false positive about the markup.
- False positives: none new. The earlier booking-link finding for DeLand and Batten (link text "request an appointment" pointing to a contact page) still applies to the legacy contact check, which was not changed.
- Unknowns: speed and all PageSpeed-based checks (no key), `config.tls_expiry` (by design), and `business.*` or `tech.*` items not seen in the server HTML. Unknown does not mean absent.
- Limits: one sample per site, home page only, no JavaScript execution, no 3-page crawl in this run (a 3-page crawl was run once on Woodland, see the limited crawl section above), no mobile or desktop PageSpeed. Task 3.22 therefore stays open for the PageSpeed part.
- `scripts/clinics.mjs` was not used: it calls `/speed` for each site and asserts `done`, which needs a PageSpeed key and extra requests.

## Keyed regression and manual verification lists

On 2026-12-30 UTC the local services used an isolated MongoDB, the protected fetcher and three-page crawl mode. Each robots request returned HTTP 200. Reads were restricted to the listed host and permitted paths, reusing responses within each run. No forms were submitted. These are single samples. Compare reported mobile scores with the earlier clinic-live files cautiously because network conditions vary. PSI was measured separately from the crawl except for the first DeLand mobile result. An unknown speed in a stored audit means no measurement was attached to that audit.

Two separate DeLand audits at 17:36:27 and 17:36:42 UTC passed the comparison gate with zero improvements and zero regressions. Only the first had mobile PSI, so there is no paired speed delta. The competitor service returned Woodland and Batten against DeLand using the same real audit results. See [comparison](clinic-live/keyed-comparison.json) and [competitors](clinic-live/keyed-competitors.json).

Check headings, metadata and links in source and then in the rendered page. Inspect headers and certificate details in DevTools. Compare mobile and desktop PSI lab values separately. Record false positives where the rendered page differs. A short description is a length heuristic, missing server HTML can reflect client rendering, and generic anchor text may have an accessible name. No manual false positive has been confirmed in this run. Leave unavailable measurements unknown.

### [www.delandsmiles.com](clinic-live/keyed-www.delandsmiles.com.json)

2026-12-30T17:36:27.772Z · Standard audit 1863 ms including robots.

- [ ] mobile PSI 68 (-2 from 70), LCP 6.36 s, CLS 0.000, FCP 3.68 s, TBT 21 ms.
- [ ] desktop PSI 85, LCP 1.03 s, CLS 0.277, FCP 0.52 s, TBT 14 ms.

#### Audit and extended checks

- [ ] `meta` **pass** — Title is 50 characters and meta description is 146 characters, both within the suggested ranges.
- [ ] `crawl` **pass** — robots.txt found and does not block the whole site; sitemap found; no noindex found on the home page.
- [ ] `schema` **pass** — Found schema.org type(s): LocalBusiness, MedicalBusiness, Dentist.
- [ ] `speed` **fail** — mobile performance score 68/100 (needs improvement); Largest Contentful Paint 6.4 s (poor). This is a single simulated mobile test (lab data) and can vary between runs.
- [ ] `contact` **pass** — Found by our crawler: booking link (link "request an appointment").
- [ ] `seo.canonical` **pass** — One canonical link on the same site (/).
- [ ] `seo.h1` **fail** — No h1 heading with text in the HTML the server sent.
- [ ] `seo.heading_order` **pass** — 27 headings, no skipped levels.
- [ ] `seo.social_tags` **pass** — All four required Open Graph tags present. Twitter card tag: no.
- [ ] `seo.internal_links` **pass** — 65 internal links, none with empty or generic text.
- [ ] `a11y.lang` **pass** — lang="en".
- [ ] `a11y.img_alt` **pass** — 21 images, all with an alt attribute (10 empty for decoration).
- [ ] `a11y.form_labels` **not_applicable** — No form fields in the HTML.
- [ ] `a11y.lighthouse` **unknown** — No Lighthouse accessibility score is stored. The speed test requests the performance category only.
- [ ] `a11y.contrast` **unknown** — The color-contrast audit is not in the stored PageSpeed result.
- [ ] `mobile.viewport` **pass** — Viewport "initial-scale=1.0,width=device-width" allows zoom.
- [ ] `mobile.responsive_images` **warning** — Only 6 of 21 bitmap images have srcset.
- [ ] `mobile.tap_targets` **unknown** — No tap target audit is in the stored PageSpeed result.
- [ ] `config.https` **pass** — The page was reached at https://www.delandsmiles.com over HTTPS.
- [ ] `config.http_redirect` **pass** — http:// leads to https://www.delandsmiles.com/ (HTTP 200).
- [ ] `config.tls` **pass** — An https request completed with certificate verification on, so the chain was accepted. Expiry date: unknown.
- [ ] `config.tls_expiry` **unknown** — Not measurable: the protected fetcher does not expose the peer certificate.
- [ ] `config.mixed_content` **pass** — No http:// images, scripts, stylesheets or frames in the served HTML.
- [ ] `perf.cls` **pass** — 0.000 (lab, mobile). Good is 0.100 or better, poor is above 0.250.
- [ ] `perf.fcp` **fail** — 3.7 s (lab, mobile). Good is 1.8 s or better, poor is above 3.0 s.
- [ ] `perf.tbt` **pass** — 21 ms (lab, mobile). Good is 200 ms or better, poor is above 600 ms.
- [ ] `perf.speed_index` **warning** — 4.2 s (lab, mobile). Good is 3.4 s or better, poor is above 5.8 s.
- [ ] `perf.field` **unknown** — Not enough real-user data for this page or site. Lab values are not used instead.
- [ ] `business.contact_page` **pass** — Contact page link found: /contact-us/.
- [ ] `business.phone` **pass** — Tap-to-call phone link found: 3 tel: links.
- [ ] `business.email` **unknown** — Email link not found in the HTML the server sent. It may still exist if scripts add it.
- [ ] `business.whatsapp` **unknown** — WhatsApp link not found in the HTML the server sent. It may still exist if scripts add it.
- [ ] `business.social` **pass** — Social profile links found: facebook, x.
- [ ] `business.reviews` **unknown** — Reviews indicator not found in the HTML the server sent. It may still exist if scripts add it.
- [ ] `business.hours` **pass** — Opening hours in JSON-LD found: openingHours in JSON-LD.
- [ ] `business.location` **pass** — Location indicator found: address in JSON-LD, map embed (google.com/maps).
- [ ] `business.policy_links` **pass** — Policy link found: privacy, terms.
- [ ] `business.live_chat` **unknown** — Live chat widget script not found in the HTML the server sent. It may still exist if scripts add it.
- [ ] `business.ai_chatbot` **unknown** — AI chatbot script not found in the HTML the server sent. It may still exist if scripts add it.
- [ ] `business.consent_banner` **unknown** — Consent tool script not found in the HTML the server sent. It may still exist if scripts add it.
- [ ] `tech.cms` **unknown** — No platform indicator in the HTML the server sent.
- [ ] `tech.analytics` **pass** — Analytics indicator found: Google Analytics tag, Google Tag Manager.
- [ ] `tech.pixels` **unknown** — No advertising pixel indicator in the HTML the server sent.

#### https://www.delandsmiles.com/

- [ ] `seo.canonical` pass — One canonical link on the same site (/).
- [ ] `seo.h1` fail — No h1 heading with text in the HTML the server sent.
- [ ] `seo.heading_order` pass — 27 headings, no skipped levels.
- [ ] `seo.social_tags` pass — All four required Open Graph tags present. Twitter card tag: no.
- [ ] `seo.internal_links` pass — 65 internal links, none with empty or generic text.
- [ ] `a11y.lang` pass — lang="en".
- [ ] `a11y.img_alt` pass — 21 images, all with an alt attribute (10 empty for decoration).
- [ ] `a11y.form_labels` not_applicable — No form fields in the HTML.
- [ ] `mobile.viewport` pass — Viewport "initial-scale=1.0,width=device-width" allows zoom.
- [ ] `mobile.responsive_images` warning — Only 6 of 21 bitmap images have srcset.
- [ ] `config.mixed_content` pass — No http:// images, scripts, stylesheets or frames in the served HTML.

#### https://www.delandsmiles.com/2025-say-hello-to-a-healthy-mouth/

- [ ] `seo.canonical` pass — One canonical link on the same site (/2025-say-hello-to-a-healthy-mouth/).
- [ ] `seo.h1` pass — One h1: "2025: Say "Hello" To A Healthy Mouth!".
- [ ] `seo.heading_order` pass — 5 headings, no skipped levels.
- [ ] `seo.social_tags` pass — All four required Open Graph tags present. Twitter card tag: no.
- [ ] `seo.internal_links` pass — 44 internal links, none with empty or generic text.
- [ ] `a11y.lang` pass — lang="en".
- [ ] `a11y.img_alt` pass — 2 images, all with an alt attribute (0 empty for decoration).
- [ ] `a11y.form_labels` pass — 6 form fields, all with a label.
- [ ] `mobile.viewport` pass — Viewport "initial-scale=1.0,width=device-width" allows zoom.
- [ ] `mobile.responsive_images` warning — Only 0 of 2 bitmap images have srcset.
- [ ] `config.mixed_content` pass — No http:// images, scripts, stylesheets or frames in the served HTML.

#### https://www.delandsmiles.com/blog/

- [ ] `seo.canonical` pass — One canonical link on the same site (/blog/).
- [ ] `seo.h1` pass — One h1: "Welcome to the DeLand Smiles Blog".
- [ ] `seo.heading_order` pass — 4 headings, no skipped levels.
- [ ] `seo.social_tags` pass — All four required Open Graph tags present. Twitter card tag: no.
- [ ] `seo.internal_links` pass — 40 internal links, none with empty or generic text.
- [ ] `a11y.lang` pass — lang="en".
- [ ] `a11y.img_alt` pass — 1 images, all with an alt attribute (0 empty for decoration).
- [ ] `a11y.form_labels` pass — 3 form fields, all with a label.
- [ ] `mobile.viewport` pass — Viewport "initial-scale=1.0,width=device-width" allows zoom.
- [ ] `mobile.responsive_images` warning — Only 0 of 1 bitmap images have srcset.
- [ ] `config.mixed_content` pass — No http:// images, scripts, stylesheets or frames in the served HTML.

### [woodlanddentalcarefl.com](clinic-live/keyed-woodlanddentalcarefl.com.json)

2026-12-30T17:36:31.990Z · Standard audit 2454 ms including robots.

- [ ] mobile PSI 91 (+4 from 87), LCP 2.85 s, CLS 0.025, FCP 1.99 s, TBT 190 ms.
- [ ] desktop PSI 98, LCP 0.70 s, CLS 0.012, FCP 0.50 s, TBT 128 ms.

#### Audit and extended checks

- [ ] `meta` **fail** — Meta description is short (39 characters, suggested 70 to 160). Our crawler reads the HTML the server sends and does not run JavaScript, so content added by scripts may be missed.
- [ ] `crawl` **pass** — robots.txt found and does not block the whole site; sitemap found; no noindex found on the home page.
- [ ] `schema` **pass** — Found schema.org type(s): Dentist.
- [ ] `speed` **unknown** — Measured separately above.
- [ ] `contact` **pass** — Found by our crawler: booking link (link "request an appointment").
- [ ] `seo.canonical` **pass** — One canonical link on the same site (/).
- [ ] `seo.h1` **pass** — One h1: "Dentist in Deland, FL: A hometown dentist. A whole new approach to care.".
- [ ] `seo.heading_order` **pass** — 16 headings, no skipped levels.
- [ ] `seo.social_tags` **pass** — All four required Open Graph tags present. Twitter card tag: yes.
- [ ] `seo.internal_links` **warning** — 1 of 51 internal links have empty or generic text, for example "Read more".
- [ ] `a11y.lang` **pass** — lang="en".
- [ ] `a11y.img_alt` **pass** — 37 images, all with an alt attribute (1 empty for decoration).
- [ ] `a11y.form_labels` **pass** — 1 form fields, all with a label.
- [ ] `a11y.lighthouse` **unknown** — No Lighthouse accessibility score is stored. The speed test requests the performance category only.
- [ ] `a11y.contrast` **unknown** — The color-contrast audit is not in the stored PageSpeed result.
- [ ] `mobile.viewport` **pass** — Viewport "width=device-width, initial-scale=1, maximum-scale=5" allows zoom.
- [ ] `mobile.responsive_images` **pass** — 37 of 37 bitmap images have srcset or sit in a picture element.
- [ ] `mobile.tap_targets` **unknown** — No tap target audit is in the stored PageSpeed result.
- [ ] `config.https` **pass** — The page was reached at https://woodlanddentalcarefl.com over HTTPS.
- [ ] `config.http_redirect` **pass** — http:// leads to https://woodlanddentalcarefl.com/ (HTTP 200).
- [ ] `config.tls` **pass** — An https request completed with certificate verification on, so the chain was accepted. Expiry date: unknown.
- [ ] `config.tls_expiry` **unknown** — Not measurable: the protected fetcher does not expose the peer certificate.
- [ ] `config.mixed_content` **pass** — No http:// images, scripts, stylesheets or frames in the served HTML.
- [ ] `perf.cls` **unknown** — No PageSpeed metrics are stored for this audit. Run the speed test again to record them.
- [ ] `perf.fcp` **unknown** — No PageSpeed metrics are stored for this audit. Run the speed test again to record them.
- [ ] `perf.tbt` **unknown** — No PageSpeed metrics are stored for this audit. Run the speed test again to record them.
- [ ] `perf.speed_index` **unknown** — No PageSpeed metrics are stored for this audit. Run the speed test again to record them.
- [ ] `perf.field` **unknown** — No PageSpeed metrics are stored for this audit. Run the speed test again to record them.
- [ ] `business.contact_page` **pass** — Contact page link found: make-appointment, make-appointment?offer=npcex.
- [ ] `business.phone` **pass** — Tap-to-call phone link found: 7 tel: links.
- [ ] `business.email` **unknown** — Email link not found in the HTML the server sent. It may still exist if scripts add it.
- [ ] `business.whatsapp` **unknown** — WhatsApp link not found in the HTML the server sent. It may still exist if scripts add it.
- [ ] `business.social` **pass** — Social profile links found: facebook, instagram.
- [ ] `business.reviews` **pass** — Reviews indicator found: links to search.google.com/local/reviews.
- [ ] `business.hours` **pass** — Opening hours in JSON-LD found: openingHours in JSON-LD.
- [ ] `business.location` **pass** — Location indicator found: address in JSON-LD.
- [ ] `business.policy_links` **pass** — Policy link found: privacy, terms.
- [ ] `business.live_chat` **unknown** — Live chat widget script not found in the HTML the server sent. It may still exist if scripts add it.
- [ ] `business.ai_chatbot` **unknown** — AI chatbot script not found in the HTML the server sent. It may still exist if scripts add it.
- [ ] `business.consent_banner` **unknown** — Consent tool script not found in the HTML the server sent. It may still exist if scripts add it.
- [ ] `tech.cms` **unknown** — No platform indicator in the HTML the server sent.
- [ ] `tech.analytics` **pass** — Analytics indicator found: Google Tag Manager.
- [ ] `tech.pixels` **unknown** — No advertising pixel indicator in the HTML the server sent.

#### https://woodlanddentalcarefl.com/

- [ ] `seo.canonical` pass — One canonical link on the same site (/).
- [ ] `seo.h1` pass — One h1: "Dentist in Deland, FL: A hometown dentist. A whole new approach to care.".
- [ ] `seo.heading_order` pass — 16 headings, no skipped levels.
- [ ] `seo.social_tags` pass — All four required Open Graph tags present. Twitter card tag: yes.
- [ ] `seo.internal_links` warning — 1 of 51 internal links have empty or generic text, for example "Read more".
- [ ] `a11y.lang` pass — lang="en".
- [ ] `a11y.img_alt` pass — 37 images, all with an alt attribute (1 empty for decoration).
- [ ] `a11y.form_labels` pass — 1 form fields, all with a label.
- [ ] `mobile.viewport` pass — Viewport "width=device-width, initial-scale=1, maximum-scale=5" allows zoom.
- [ ] `mobile.responsive_images` pass — 37 of 37 bitmap images have srcset or sit in a picture element.
- [ ] `config.mixed_content` pass — No http:// images, scripts, stylesheets or frames in the served HTML.

#### https://woodlanddentalcarefl.com/offers

- [ ] `seo.canonical` pass — One canonical link on the same site (/offers).
- [ ] `seo.h1` pass — One h1: "Ways to save on care".
- [ ] `seo.heading_order` pass — 6 headings, no skipped levels.
- [ ] `seo.social_tags` pass — All four required Open Graph tags present. Twitter card tag: yes.
- [ ] `seo.internal_links` warning — 1 of 31 internal links have empty or generic text, for example "Read more".
- [ ] `a11y.lang` pass — lang="en".
- [ ] `a11y.img_alt` pass — 4 images, all with an alt attribute (0 empty for decoration).
- [ ] `a11y.form_labels` pass — 1 form fields, all with a label.
- [ ] `mobile.viewport` pass — Viewport "width=device-width, initial-scale=1, maximum-scale=5" allows zoom.
- [ ] `mobile.responsive_images` pass — 4 of 4 bitmap images have srcset or sit in a picture element.
- [ ] `config.mixed_content` pass — No http:// images, scripts, stylesheets or frames in the served HTML.

#### https://woodlanddentalcarefl.com/offers/129-cex

- [ ] `seo.canonical` pass — One canonical link on the same site (/offers/129-cex).
- [ ] `seo.h1` pass — One h1: "A Fresh Start for Your Smile, Just $129".
- [ ] `seo.heading_order` pass — 10 headings, no skipped levels.
- [ ] `seo.social_tags` pass — All four required Open Graph tags present. Twitter card tag: yes.
- [ ] `seo.internal_links` pass — 32 internal links, none with empty or generic text.
- [ ] `a11y.lang` pass — lang="en".
- [ ] `a11y.img_alt` pass — 6 images, all with an alt attribute (2 empty for decoration).
- [ ] `a11y.form_labels` pass — 1 form fields, all with a label.
- [ ] `mobile.viewport` pass — Viewport "width=device-width, initial-scale=1, maximum-scale=5" allows zoom.
- [ ] `mobile.responsive_images` pass — 6 of 6 bitmap images have srcset or sit in a picture element.
- [ ] `config.mixed_content` pass — No http:// images, scripts, stylesheets or frames in the served HTML.

### [battendental.com](clinic-live/keyed-battendental.com.json)

2026-12-30T17:36:40.417Z · Standard audit 5314 ms including robots.

- [ ] mobile PSI 40 (-25 from 65), LCP 7.58 s, CLS 1.022, FCP 2.12 s, TBT 180 ms.
- [ ] desktop PSI 62, LCP 1.20 s, CLS 0.176, FCP 0.49 s, TBT 654 ms.

#### Audit and extended checks

- [ ] `meta` **pass** — Title is 37 characters and meta description is 143 characters, both within the suggested ranges.
- [ ] `crawl` **pass** — robots.txt found and does not block the whole site; sitemap found; no noindex found on the home page.
- [ ] `schema` **pass** — Found schema.org type(s): Dentist.
- [ ] `speed` **unknown** — Measured separately above.
- [ ] `contact` **pass** — Found by our crawler: contact form (1); booking link (link "request an appointment", link "request appointment").
- [ ] `seo.canonical` **pass** — One canonical link on the same site (/).
- [ ] `seo.h1` **pass** — One h1: "Comprehensive Dental Care In Deland FL".
- [ ] `seo.heading_order` **warning** — 2 places where a heading jumps down more than one level, in 28 headings.
- [ ] `seo.social_tags` **warning** — Missing Open Graph tags: og:image. Twitter card tag: yes.
- [ ] `seo.internal_links` **warning** — 3 of 36 internal links have empty or generic text, for example (empty).
- [ ] `a11y.lang` **pass** — lang="en-US".
- [ ] `a11y.img_alt` **pass** — 20 images, all with an alt attribute (19 empty for decoration).
- [ ] `a11y.form_labels` **pass** — 5 form fields, all with a label.
- [ ] `a11y.lighthouse` **unknown** — No Lighthouse accessibility score is stored. The speed test requests the performance category only.
- [ ] `a11y.contrast` **unknown** — The color-contrast audit is not in the stored PageSpeed result.
- [ ] `mobile.viewport` **pass** — Viewport "width=device-width, initial-scale=1" allows zoom.
- [ ] `mobile.responsive_images` **pass** — 18 of 19 bitmap images have srcset or sit in a picture element.
- [ ] `mobile.tap_targets` **unknown** — No tap target audit is in the stored PageSpeed result.
- [ ] `config.https` **pass** — The page was reached at https://battendental.com over HTTPS.
- [ ] `config.http_redirect` **pass** — http:// leads to https://battendental.com/ (HTTP 200).
- [ ] `config.tls` **pass** — An https request completed with certificate verification on, so the chain was accepted. Expiry date: unknown.
- [ ] `config.tls_expiry` **unknown** — Not measurable: the protected fetcher does not expose the peer certificate.
- [ ] `config.mixed_content` **pass** — No http:// images, scripts, stylesheets or frames in the served HTML.
- [ ] `perf.cls` **unknown** — No PageSpeed metrics are stored for this audit. Run the speed test again to record them.
- [ ] `perf.fcp` **unknown** — No PageSpeed metrics are stored for this audit. Run the speed test again to record them.
- [ ] `perf.tbt` **unknown** — No PageSpeed metrics are stored for this audit. Run the speed test again to record them.
- [ ] `perf.speed_index` **unknown** — No PageSpeed metrics are stored for this audit. Run the speed test again to record them.
- [ ] `perf.field` **unknown** — No PageSpeed metrics are stored for this audit. Run the speed test again to record them.
- [ ] `business.contact_page` **pass** — Contact page link found: /contact-us/, /contact-us.
- [ ] `business.phone` **pass** — Tap-to-call phone link found: 5 tel: links.
- [ ] `business.email` **unknown** — Email link not found in the HTML the server sent. It may still exist if scripts add it.
- [ ] `business.whatsapp` **unknown** — WhatsApp link not found in the HTML the server sent. It may still exist if scripts add it.
- [ ] `business.social` **pass** — Social profile links found: facebook.
- [ ] `business.reviews` **unknown** — Reviews indicator not found in the HTML the server sent. It may still exist if scripts add it.
- [ ] `business.hours` **pass** — Opening hours in JSON-LD found: openingHours in JSON-LD.
- [ ] `business.location` **pass** — Location indicator found: address in JSON-LD, map embed (google.com/maps).
- [ ] `business.policy_links` **pass** — Policy link found: privacy.
- [ ] `business.live_chat` **unknown** — Live chat widget script not found in the HTML the server sent. It may still exist if scripts add it.
- [ ] `business.ai_chatbot` **unknown** — AI chatbot script not found in the HTML the server sent. It may still exist if scripts add it.
- [ ] `business.consent_banner` **unknown** — Consent tool script not found in the HTML the server sent. It may still exist if scripts add it.
- [ ] `tech.cms` **pass** — Platform indicator found: WordPress.
- [ ] `tech.analytics` **pass** — Analytics indicator found: Google Analytics tag, Google Tag Manager.
- [ ] `tech.pixels` **unknown** — No advertising pixel indicator in the HTML the server sent.

#### https://battendental.com/

- [ ] `seo.canonical` pass — One canonical link on the same site (/).
- [ ] `seo.h1` pass — One h1: "Comprehensive Dental Care In Deland FL".
- [ ] `seo.heading_order` warning — 2 places where a heading jumps down more than one level, in 28 headings.
- [ ] `seo.social_tags` warning — Missing Open Graph tags: og:image. Twitter card tag: yes.
- [ ] `seo.internal_links` warning — 3 of 36 internal links have empty or generic text, for example (empty).
- [ ] `a11y.lang` pass — lang="en-US".
- [ ] `a11y.img_alt` pass — 20 images, all with an alt attribute (19 empty for decoration).
- [ ] `a11y.form_labels` pass — 5 form fields, all with a label.
- [ ] `mobile.viewport` pass — Viewport "width=device-width, initial-scale=1" allows zoom.
- [ ] `mobile.responsive_images` pass — 18 of 19 bitmap images have srcset or sit in a picture element.
- [ ] `config.mixed_content` pass — No http:// images, scripts, stylesheets or frames in the served HTML.

#### https://battendental.com/contact-us/

- [ ] `seo.canonical` pass — One canonical link on the same site (/contact-us/).
- [ ] `seo.h1` pass — One h1: "Contact Us".
- [ ] `seo.heading_order` pass — 10 headings, no skipped levels.
- [ ] `seo.social_tags` warning — Missing Open Graph tags: og:image. Twitter card tag: yes.
- [ ] `seo.internal_links` pass — 23 internal links, none with empty or generic text.
- [ ] `a11y.lang` pass — lang="en-US".
- [ ] `a11y.img_alt` pass — 5 images, all with an alt attribute (4 empty for decoration).
- [ ] `a11y.form_labels` pass — 5 form fields, all with a label.
- [ ] `mobile.viewport` pass — Viewport "width=device-width, initial-scale=1" allows zoom.
- [ ] `mobile.responsive_images` pass — 4 of 5 bitmap images have srcset or sit in a picture element.
- [ ] `config.mixed_content` pass — No http:// images, scripts, stylesheets or frames in the served HTML.

#### https://battendental.com/our-doctors/

- [ ] `seo.canonical` pass — One canonical link on the same site (/our-doctors/).
- [ ] `seo.h1` pass — One h1: "Meet Our Doctors".
- [ ] `seo.heading_order` warning — 1 place where a heading jumps down more than one level, in 11 headings.
- [ ] `seo.social_tags` warning — Missing Open Graph tags: og:image. Twitter card tag: yes.
- [ ] `seo.internal_links` pass — 24 internal links, none with empty or generic text.
- [ ] `a11y.lang` pass — lang="en-US".
- [ ] `a11y.img_alt` pass — 5 images, all with an alt attribute (4 empty for decoration).
- [ ] `a11y.form_labels` pass — 5 form fields, all with a label.
- [ ] `mobile.viewport` pass — Viewport "width=device-width, initial-scale=1" allows zoom.
- [ ] `mobile.responsive_images` pass — 4 of 5 bitmap images have srcset or sit in a picture element.
- [ ] `config.mixed_content` pass — No http:// images, scripts, stylesheets or frames in the served HTML.
