# Audit Desk design system

> **NO FIGMA FILE EXISTS YET.** No Figma tool was available when this was written, so nothing here was created in Figma. The files are import-ready assets plus manual steps.
>
> FIGMA_FILE_URL: NOT YET CREATED
> PROTOTYPE_URL: NOT YET CREATED

Every value below is read from the code: `src/app/globals.css`, `src/app/layout.tsx`, `src/components/ui/*` and `src/components/report/*`. Nothing is invented. `tokens.json` is in Tokens Studio format (`value` and `type` keys). `tests/design-system/tokens.test.ts` fails if a colour in `tokens.json` drifts from `globals.css`. Related: [research](../ux/research.md), [heuristic evaluation](../ux/heuristic-evaluation.md), [design critique](../design/critique.md), [Figma import kit](../figma-import/MANUAL_STEPS.md).

## Foundations

**Surfaces.** Two: warm off-white `paper` (`#eeece6`) for reading and near-black `dark` (`#0a0c0d`) for the X-ray. There is deliberately no `prefers-color-scheme` override.

**Colour.** One accent hue (teal) in two tones: `accent` `#006f86` on paper, `accent-d` `#4fd0ea` on dark. Four status colours per surface (pass, fail, unknown, pending; the dark set has a `-d` suffix). Full list in `tokens.json` under `color`. Tailwind exposes each as `bg-*`, `text-*`, `border-*` through the `@theme inline` block.

**Typography.** Display: Bricolage Grotesque (weights 500, 800), used for h1 to h3, fallback Arial Narrow. Body: IBM Plex Sans (400, 500, 600), fallback system-ui. Both load with `display: "optional"`. Sizes used are Tailwind's: 14, 16, 18, 20, 24, 30 px, and the report h1 at 36 (base), 48 (`sm`), 56 (`lg`).

**Spacing.** Tailwind 4 unit of 4 px (`0.25rem`). Report sections are separated by `mt-10` (40 px). Touch targets are at least 44 px (`min-h-11`).

**Radius.** Square (0) everywhere. `rounded-full` only on the X-ray knob and pins.

**Borders and focus.** 2 px borders on buttons, chips and checkboxes. Focus is a global `:focus-visible` outline of 3 px `accent` with 2 px offset.

**Breakpoints.** No override in the project, so Tailwind 4 defaults apply: `sm` 640, `md` 768, `lg` 1024. Widths exercised by e2e (`tests/e2e/helpers.ts` `VIEWPORTS`): 360, 390, 768, 1024, 1280, 1440, 1920. The Figma frames use 360 and 1280.

## Contrast

Computed by `node scripts/contrast-check.mjs` (WCAG 2.x relative luminance; 4.5 for text, 3 for non-text UI). Ratios are truncated, not rounded, to two decimals, so a shown value never overstates compliance. That is why a few values are 0.01 below the rounded numbers in the `globals.css` header comment. The script exits 1 if a used pair fails.

| Foreground | Background | Ratio | Required | Result | Use |
|---|---|---|---|---|---|
| ink `#14171a` | paper `#eeece6` | 15.22 | 4.5 | pass | body text on paper |
| ink-soft `#454c52` | paper `#eeece6` | 7.38 | 4.5 | pass | secondary text on paper |
| accent `#006f86` | paper `#eeece6` | 4.91 | 4.5 | pass | links, focus ring, accent text on paper |
| pass `#17663e` | paper `#eeece6` | 5.91 | 4.5 | pass | pass chip text on paper |
| fail `#a8281c` | paper `#eeece6` | 5.95 | 4.5 | pass | fail text on paper |
| unknown `#4d5560` | paper `#eeece6` | 6.38 | 4.5 | pass | unknown chip text on paper |
| pending `#7a4f00` | paper `#eeece6` | 6.03 | 4.5 | pass | pending chip text on paper |
| ink `#14171a` | paper-2 `#dedbd2` | 12.99 | 4.5 | pass | text on panels |
| ink-soft `#454c52` | paper-2 `#dedbd2` | 6.29 | 4.5 | pass | secondary text on panels |
| pass `#17663e` | paper-2 `#dedbd2` | 5.04 | 4.5 | pass | pass on panels |
| fail `#a8281c` | paper-2 `#dedbd2` | 5.08 | 4.5 | pass | fail on panels |
| unknown `#4d5560` | paper-2 `#dedbd2` | 5.44 | 4.5 | pass | unknown on panels |
| pending `#7a4f00` | paper-2 `#dedbd2` | 5.14 | 4.5 | pass | pending on panels |
| accent `#006f86` | paper-2 `#dedbd2` | 4.19 | 4.5 | not used | accent is never placed on paper-2 (documented in globals.css) |
| white `#ffffff` | accent `#006f86` | 5.80 | 4.5 | pass | default button text |
| white `#ffffff` | accent-strong `#005a6e` | 7.81 | 4.5 | pass | default button hover text |
| white `#ffffff` | fail `#a8281c` | 7.03 | 4.5 | pass | fail chip text on solid fail fill |
| paper `#eeece6` | ink `#14171a` | 15.22 | 4.5 | pass | outline button hover text |
| white `#ffffff` | ink `#14171a` | 17.99 | 4.5 | pass | checked checkbox mark on ink fill |
| accent `#006f86` | paper `#eeece6` | 4.91 | 3 | pass | focus ring against paper (non-text) |
| ink `#14171a` | paper `#eeece6` | 15.22 | 3 | pass | 2px borders on buttons and checkbox (non-text) |
| dark-ink `#cfd6d9` | dark `#0a0c0d` | 13.32 | 4.5 | pass | text on X-ray surface |
| dark-ink `#cfd6d9` | dark-2 `#14181a` | 12.14 | 4.5 | pass | text on X-ray panels |
| accent-d `#4fd0ea` | dark `#0a0c0d` | 10.77 | 4.5 | pass | accent on dark |
| accent-d `#4fd0ea` | dark-2 `#14181a` | 9.82 | 4.5 | pass | accent on dark panels |
| pass-d `#74d6a0` | dark `#0a0c0d` | 11.07 | 4.5 | pass | pass on dark |
| fail-d `#ff9183` | dark `#0a0c0d` | 8.98 | 4.5 | pass | fail on dark |
| unknown-d `#a7b2ba` | dark `#0a0c0d` | 9.07 | 4.5 | pass | unknown on dark |
| pending-d `#e0b44c` | dark `#0a0c0d` | 10.08 | 4.5 | pass | pending on dark |
| dark `#0a0c0d` | fail-d `#ff9183` | 8.98 | 4.5 | pass | fail chip text on solid fail-d fill |
| dark `#0a0c0d` | accent-d `#4fd0ea` | 10.77 | 4.5 | pass | X-ray knob and pin glyph on accent-d |
| dark-line `#2d3438` | dark `#0a0c0d` | 1.54 | 1 | pass | decorative divider on dark (informational, no requirement) |

`accent` on `paper-2` is 4.19, below 4.5. This is a known constraint already stated in `globals.css`: accent is used for text and borders only on `paper`, never on `paper-2`. The Figma library must keep that rule (do not place accent text on panel fills).

## Component specs

Sources: `src/components/ui/button.tsx`, `checkbox.tsx`, `src/components/report/status-chip.tsx`, `xray-viewer.tsx`, `fix-plan.tsx`.

### Button

| Variant | Default | Hover | Notes |
|---|---|---|---|
| default | fill `accent`, text white | fill `accent-strong` | |
| outline | 2 px `ink` border, text `ink` | fill `ink`, text `paper` | |
| ghost | text `ink` | fill `paper-2` | |
| link | text `accent`, underline | text `accent-strong` | `min-h-0` |

Sizes: default `min-h-11` (44), padding 20x8, 16 px text; sm `min-h-11`, 12x6, 14 px; lg `min-h-12` (48), 24x12, 18 px. Font weight 600. Focus: 3 px `accent` outline, 2 px offset. Disabled: 60 % opacity, `not-allowed` cursor. Square corners, no shadow.

### Status chip

Four states. Colour is never the only signal: each has an icon, a word and a distinct border style.

| State | Label | Paper style | Dark style | Icon |
|---|---|---|---|---|
| pass | Looks fine | 2 px solid `pass` border, `pass` text | `pass-d` | check |
| fail | Needs attention | solid `fail` fill, white text | `fail-d` fill, `dark` text | cross |
| unknown | Could not verify | 2 px dashed `unknown` border | `unknown-d` | question mark |
| pending | Checking | 2 px dotted `pending` border | `pending-d` | clock |

14 px semibold text, padding 8x2, gap 6.

### Checkbox (fix plan row)

Box 28 px, 2 px `ink` border, `paper` fill. Checked: `ink` fill with white check. Focus: 3 px `accent` outline, 2 px offset. Disabled: 60 % opacity. The surrounding label row is `min-h-11` with 12 px vertical padding, so the touch target is at least 44 px even though the box is 28 px. Tab order follows the list.

### X-ray divider

Full-height 2 px `accent-d` line over the screenshot, with a 44 px round knob (`accent-d` fill, 2 px `dark` border, arrows glyph) and a 44 px wide hit area. Focus: the outline on the bar is removed and the knob gets a white ring plus a `dark` ring (3 px each), because an outline on a full-height bar drew two long lines. The layer to the right of the divider shows the dimmed, inverted screenshot. Numbered pins are 24 px circles. Divider position is keyboard operable and the intro animation is skipped for reduced motion (see `xray-viewer.tsx`). Hidden in print.

## Accessibility decisions (as implemented)

- Status is icon plus word plus border style, never colour alone.
- Minimum 44 px targets for buttons, inputs, fix-plan rows and the X-ray knob.
- One focus style everywhere, 3 px, with the teal darkened to 4.91 on paper.
- Accent is banned on `paper-2` because it measures 4.19.
- Reduced motion respected for the X-ray intro.
- Print stylesheet swaps the dark surface for white and hides controls.
- Axe checks run at all widths in `tests/e2e/70-responsive.spec.ts`.

## Not in the code

No dark mode, no elevation scale, no icon set beyond the inline SVGs. The library does not invent them.
