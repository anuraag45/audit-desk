# Manual steps: import SVGs, tokens and build the prototype in Figma

> **NO FIGMA FILE EXISTS YET.** No Figma tool was available when this was written, so nothing here was created in Figma. The files in this folder are import-ready assets plus manual steps.
>
> FIGMA_FILE_URL: NOT YET CREATED
> PROTOTYPE_URL: NOT YET CREATED

Someone with a Figma account must perform these steps. After step 1, paste the real links into the two placeholders above and into `docs/design-system/README.md`. Until then every link in the repository stays "NOT YET CREATED".

## Files in this folder

`*-lofi.svg` and `*-hifi.svg` (8 page frames), `user-flow.svg`, `*.png` (browser renders of each SVG, made by `node scripts/svg-preview.mjs` with Playwright Chromium, used to confirm the SVGs display), `prototype-flow.md`. Tokens: `../design-system/tokens.json`.

## 1. Create the file

1. In Figma, create a new Design file named "Audit Desk".
2. Create pages: `Tokens`, `Components`, `Wireframes`, `Frames`, `Prototype`.
3. Copy the file URL into `FIGMA_FILE_URL` at the top of this document.

## 2. Import the SVGs

1. Open page `Wireframes`. Drag the four `*-lofi.svg` files from Finder or Explorer onto the canvas. Each arrives as a frame-sized group.
2. Open page `Frames`. Drag the four `*-hifi.svg` files in, and `user-flow.svg` onto a separate area.
3. For each import: right-click, choose Ungroup once, then rename the outer frame to the name in the table in [prototype-flow.md](prototype-flow.md). Set "Clip content" on. The inner group ids (for example `button/default`, `xray-divider`) carry over as layer names.
4. Fonts: install Bricolage Grotesque (500, 800) and IBM Plex Sans (400, 500, 600) from Google Fonts. If a font is missing Figma shows a warning and substitutes; resolve it with "Replace missing fonts" before continuing.
5. Compare each frame with its PNG in this folder. Text on the SVG imports is live text, shapes are vector, so no tracing is needed.

## 3. Load the tokens (Tokens Studio)

1. Install the Tokens Studio for Figma plugin (Plugins, search "Tokens Studio").
2. Open it on page `Tokens`. Choose Settings, Add new sync provider or use the "JSON" tab (free tier) and paste the whole of `docs/design-system/tokens.json`. Save.
3. Check that the sets show colour (20 tokens), fontFamilies, fontWeights, fontSize, spacing, sizing, borderRadius, borderWidth and breakpoint.
4. Use "Create styles" for colour and typography if you want native Figma styles. Use "Create variables" if your plan supports variables.
5. Apply tokens to layers: select a hi-fi layer, choose the token. The imported frames use raw hex values equal to the tokens, so a quick check is that each fill matches a token swatch. To bulk-map, use the plugin's "Remap tokens" feature or the Figma "Select matching fill" action.
6. Keep `accent` off `paper-2` fills (see contrast table in [the design system README](../design-system/README.md)).

## 4. Build components

For each item, select the matching group from the `Frames` page, choose Create component (Ctrl/Cmd+Alt+K), then add variants.

1. **Button**: from `button/default` and `button/outline`. Add variant and size properties per the table in `prototype-flow.md`. Set auto layout, min height 44 (48 for lg), padding from `docs/design-system/README.md`. Add a focus variant with a 3 px `accent` outline, 2 px offset (Stroke outside, drawn as a separate rectangle inset by -2).
2. **Status chip**: build from `chip/*` and `chip-dark/*`. Properties: state, surface. Keep icon, label and border style together so colour is never the only signal.
3. **Checkbox**: from `checkbox/checked`, `unchecked`, `focused`. 28 px box; wrap with a row of height 44.
4. **X-ray divider**: from the `xray-divider` group. Two or three position variants.
5. Publish the library if you want to reuse it (Assets, Publish).

## 5. Wire the prototype

1. Open page `Prototype`. Place the hi-fi report and dashboard frames for desktop and mobile, as instances or moved copies.
2. Open the Prototype tab. Add the connections exactly as listed in `prototype-flow.md` (tables Prototype A and B). Set the device preset: Desktop for 1280 frames, a custom 360 frame for mobile.
3. Set the starting frames: Dashboard/Desktop-1280 for flow A, Report/Desktop-1280 for flow B.
4. Press Play (Present). Walk both flows. Tick them off: drag divider works, checkbox toggles, Send enquiry opens the overlay (after you draw it).
5. Share, copy the prototype link into `PROTOTYPE_URL` at the top of this document.

## 6. Afterwards

Update `docs/design-system/README.md` and the portfolio case study with the real URLs. Record that they were created by a person, and the date. Do not publish results of usability testing that was not run.

## Regenerating the previews

```
npx playwright install chromium
node scripts/svg-preview.mjs
```
