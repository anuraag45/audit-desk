# Critique of the two mockups

Screenshots: `mockup-a-360.png`, `mockup-a-1280.png`, `mockup-b-360.png`, `mockup-b-1280.png` (Playwright chromium, full page, fonts confirmed loaded via `document.fonts`; no horizontal overflow at 360 or 1280). All content is sample. I checked the divider in A by driving the slider to 80% and reading back `--pos`; B's pointer drag and arrow keys were NOT exercised by a script, only rendered.

## Mockup A, "Light table"
Dark viewing band on top (headline, verdict, X-ray, Not found tray), warm off-white sheet below (horizontal four-stop path, fix plan). Young Serif headings, Figtree body, amber accent `#f0b429`.

Works:
- The 10-second test passes on the headline plus the red "Needs attention" line: a plain sentence says one step is broken and which.
- On mobile the X-ray comes right after the verdict, so the signature element is on the first or second screen. The divider is a real range input, so keyboard and touch work.
- The path is the clearest of the two at 1280: solid line, dashed line to the unknown stop, dotted red line at the break.

Weak:
- It sits squarely in the skill's "generated look" clusters: warm off-white with a chunky serif, plus near-black with one bright accent. The brief asked for the surfaces, but the result still looks familiar.
- At 360 the four path columns are tight. "Could not verify" and "Needs attention" wrap onto two lines under 48 px discs.
- The "Break" marker is small (about 10 px) at 360 and is the weakest signal on the page; the red disc carries it.
- Amber accent on the dark band is not an accessible text colour on off-white, so on the sheet it appears only as an underline under the button. The accent is thin on the reading half.
- Pin is hidden when the divider is dragged left of it, which is correct but untested for a real screenshot.
- The sample X-ray is a drawn skeleton, not a photograph of a page. Whether the outline layer reads well on a real screenshot is unproven.

## Mockup B, "Chart rack"
Two-column at 1280: sticky dark rack on the left (X-ray and Not found tray), reading column on the right with a large headline, a horizontal path, and the fix plan with ruled rows. On mobile it is single column, reading first and the dark rack last. Bricolage Grotesque headings, IBM Plex Sans body, cyan-teal accent `#00778f` (`#4fd0ea` on dark). Failure at the first stop (Search), so the sample story differs from A.

Works:
- Most distinct headline: heavy, tight grotesque at 54 px reads in under 10 seconds.
- Status is a rectangular chip with icon and word everywhere; unknown is dashed, failed is solid red, passed is outlined green. Shapes differ, not just colours.
- Accent appears on the button and checkboxes on the reading side, so the accent is visible on both surfaces.
- Vertical path on mobile reads like a list and has more room for labels than A's four columns.

Weak:
- On mobile the X-ray is at the very bottom, after about 2,200 px of scrolling. The signature element is easy to miss, and the brief explicitly wants the mobile divider. This is the biggest flaw.
- At 1280 the dark rack is `position:sticky` with `max-height:100vh`, so the Not found tray is cut off below the fold at 800 px viewport height and needs an inner scroll. The screenshot shows it clipped. A scroll area inside a sticky panel is awkward.
- The 1280 path plus break label: "Break after Search" is far from the dotted line it describes.
- Pin 1 sits on the divider handle area in the default position and partly covers the title outline.
- Same sample caveat: the drawn page is a skeleton.
- The two-column layout has a large empty area on the right of the headline.

## Comparison
- Layout: A is stacked bands (dark then light), horizontal path. B is a side-by-side split on desktop, vertical path on mobile.
- Type and colour: A is a soft serif with amber. B is a heavy grotesque with cyan-teal.
- Both keep the brief's rules: no purple, gradient, glow or fade-in. I used no CSS gradients (a first dash-pattern gradient in A was replaced by a dashed border). The handle in A uses an inset ring, not a glow.
- Both are static and have no prices, traffic or revenue.

## My lean (a view, not a decision)
Take B's headline treatment, status chips and vertical mobile path, and A's order on mobile (X-ray immediately after the verdict). Neither mockup is final. The app already keeps PSI screenshots and element rectangles in `Audit.psi` (see `src/models/Audit.ts` and `src/lib/psi.ts`), but only when the speed run succeeds. Real PSI returned HTTP 429 in every attempt (FEAT-006), so the real response shape is still unverified and no real screenshot or coordinates exist yet. Until then the divider and pins are untested against real data, which is why the Not found tray never shows invented positions. I did not touch `src/`.
