# Final critique of the built report (design pass)

Screenshots of the production build, taken with Playwright (Chromium headless shell) at 360x800 (`isMobile`, `hasTouch`) and 1280x800. The full set is in `docs/screenshots/`. The before/after pairs below are in `docs/design/final-critique/` (the "before" 360 images were taken at device scale 2, so they are twice as large in pixels; the "after" images of the same names were taken at scale 2 too, the files in `docs/screenshots/` at scale 1).

All data in the screenshots is test data (business names end in "(test data)"), the saved Deland Smiles audit, or the dev X-ray demo. The X-ray demo shows a Lighthouse run of this app, not a clinic. Its pin appears only because the demo was seeded with `--pretend-speed-fails` (the page says "DEV DEMO OVERRIDE" in the evidence).

## Checked against the brief

| Brief item | Result (from the screenshots) |
|---|---|
| 10-second understanding | Pass. The first 360 screen shows the date line, a 3-line headline naming the broken step ("Your website has a break at the Search step."), the one-line explanation of "break", and the first stop with a solid red chip. No jargon in the headline. |
| No purple, gradient, glass, glow | Pass. Colours are ink, warm off-white, near-black, red, green, a brown-amber for pending and the teal accent. No gradients, blur, shadows or glows in the UI. The only box-shadow is the knob's focus ring (solid white then black rings, no blur). |
| Status never colour-only | Pass. Every chip has an icon and a word (check + "Looks fine", cross + "Needs attention", "?" + "Could not verify" with a dashed border, clock + "Checking" with a dotted border). The stop markers repeat the icon, and the connector shape changes (solid, dashed, dotted, gap). |
| One accent | Pass after the fixes below. Teal appears on the X-ray (outlines, pins, divider, knob), on the one call to action ("Send my enquiry") and on focus rings. Nothing else on the reading surface is teal. |
| One memorable moment | The X-ray: dark rack, real screenshot, divider sweep once on first view. Nothing else animates (the scan rows pulse while running on the dashboard, not on the report). |
| Calm elsewhere | Mostly. The fail-everything state repeats a red "Break" row under every stop, which is loud (see "Not fixed"). |

## What looked generic or weak, and what I changed

### 1. The break gap did not line up with the "Break" label

Before (`final-critique/before-fold-fail-search-1280.png`): the red connector under a failed stop had a fixed 28 px gap 12 px below the marker, then continued. The "Break" row sat under "Hide details", far from the gap, and when the stop was open the line continued red all the way past the details. It read like a rendering glitch, not like a break in the path.

After (`final-critique/after-fold-fail-search-1280.png`): the red line now runs down beside the stop's own content and ends there. The "Break" row sits in the gap, with the bolt icon in the marker column exactly where the line is missing, and the next stop starts after the gap. Changed in `src/components/report/journey-path.tsx`.

### 2. The accent was spread thin, so it did not mark anything

Before: teal was on every "Show details" link, the ticked checkboxes, the submit button, the focus rings and the X-ray. On the reading surface it looked like a generic link colour (`before-fixplan-ticked-360.png`).

After: "Show details" is ink with a 2 px underline, ticked checkboxes are solid ink with a white tick (`after-fixplan-ticked-360.png`). Teal is left for the X-ray, the one call to action and focus rings. Changed in `journey-path.tsx` and `src/components/ui/checkbox.tsx`.

### 3. The X-ray side looked like a grey wash, not an X-ray

Before (`before-xray-top-1280.png`, `before-xray-divider-moved-360.png`): the right of the divider was the screenshot at 40 % opacity in greyscale on the dark surface. It read as "disabled" more than "X-ray".

After (`after-xray-top-1280.png`, `after-xray-divider-moved-360.png`): the right side is the same screenshot in greyscale, **inverted**, at 60 % opacity on the near-black surface: a negative, with the teal outlines on top. The plain page on the left and the negative on the right make the divider obvious at a glance. Changed in `src/components/report/xray-viewer.tsx` (`invert`, `opacity-60`).

### 4. Two full-height lines appeared next to the divider when it had keyboard focus

Before (`before-xray-divider-moved-360.png`): the global `:focus-visible` outline in `globals.css` (unlayered, so it beat the Tailwind `outline-none` utility) drew a 3 px teal box around the 44 px-wide, screenshot-tall handle: two extra vertical lines.

After: `.xray-handle:focus-visible { outline: none }` in `globals.css`, and the focus ring moved to the round knob: a white 3 px ring and a near-black ring outside it (visible on the white page and on the dark negative), plus a transparent outline so Windows forced-colours mode still draws one. Checked by script: computed `box-shadow` on the knob while focused is `rgb(255,255,255) 0 0 0 3px, rgb(10,12,13) 0 0 0 6px`.

### 5. The headline pushed the X-ray below the fold at 1280

Before (`before-xray-top-1280.png`): at `sm:text-6xl` and `max-w-[16ch]` the four-step headline took 4 lines (about 250 px), so the X-ray rack started at y=461.

After (`after-xray-top-1280.png`): `lg:text-[3.5rem] lg:max-w-[22ch]` and `sm:text-5xl` between. The same headline takes 3 lines and the rack starts at y=387. Still a heavy, tight Bricolage headline; the 360 size is unchanged.

### 6. Layout shift on load (found by Lighthouse, not by eye)

See `docs/lighthouse.md`: `main` shrank around the Suspense fallback text and jumped to full width when the report streamed in (CLS 0.161 on the X-ray demo). Fixed with `w-full`.

### 7. Smaller items

- "Run audit" on the dashboard was 40 px tall; now `min-h-11` (44 px).
- The stop buttons' accessible name included the visual hint "Show details" / "Hide details". That span is now `aria-hidden`; `aria-expanded` carries the state.
- The Land fail sentence said "so visitors may leave before they see it", which implies measured visitor behaviour. It now says "In our phone speed test your page loaded slowly, so it may feel slow to open on a phone."

## Not fixed (honest list)

- **1280 without a screenshot**: the reading column is capped at `max-w-3xl`, so the right 40 % of the window is empty (`state-*-1280.png`). I kept it: the line length stays readable, and the alternative (stretching text or adding a decorative column) would be worse. It still looks a little unfinished.
- **Fail everywhere**: four red "Break" rows in a row (`state-fail-all-360.png`) are repetitive. The headline already names all four steps.
- **The pin** sits on the top-left corner of the element, so on the left side it covers the first letters of the text under it (`xray-at-rest-360.png`, "robo" of "robots.txt"). Moving it outside the rect would make it point at the wrong place on small elements; not changed.
- **Findings repeat the stop panels.** When a failed stop is open, the same evidence appears again in Findings. Findings is the primary list when there is no X-ray, so it stays.
- **Dashboard** (staff-only, not part of this redesign): inline text links are 20 px tall, below 44 px.
- **Without JavaScript** the report shows only "Loading report..." (`nojs-fail-all-360.png`). The full report is in the HTML (the script found the headline, four stop buttons, Findings and the form), but Next.js streams it into a hidden element and needs JavaScript to swap it in. This comes from Cache Components (request-time data must sit inside `<Suspense>`). Not fixed.
- No real clinic screenshot has been seen, so whether pins land on the right element of a real page is unproven.
