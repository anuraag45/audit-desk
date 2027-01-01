# Prototype flow spec

> **NO FIGMA FILE EXISTS YET.** No Figma tool was available when this was written, so nothing here was created in Figma. The files in this folder are import-ready assets plus manual steps.
>
> FIGMA_FILE_URL: NOT YET CREATED
> PROTOTYPE_URL: NOT YET CREATED

This spec lists the frames, hotspots and transitions to wire in Figma after following [MANUAL_STEPS.md](MANUAL_STEPS.md). Frame names match the top-level group ids inside each SVG. Content in the frames is illustrative placeholder text, not real audit data. Flow diagram: `user-flow.svg`.

## Frames

| Frame name | File | Size |
|---|---|---|
| Report/Desktop-1280 (hi-fi) | report-desktop-1280-hifi.svg | 1280x1500 |
| Report/Desktop-1280-lofi | report-desktop-1280-lofi.svg | 1280x1500 |
| Report/Mobile-360 (hi-fi) | report-mobile-360-hifi.svg | 360x1240 |
| Report/Mobile-360-lofi | report-mobile-360-lofi.svg | 360x1240 |
| Dashboard/Desktop-1280 (hi-fi) | dashboard-desktop-1280-hifi.svg | 1280x900 |
| Dashboard/Desktop-1280-lofi | dashboard-desktop-1280-lofi.svg | 1280x900 |
| Dashboard/Mobile-360 (hi-fi) | dashboard-mobile-360-hifi.svg | 360x1000 |
| Dashboard/Mobile-360-lofi | dashboard-mobile-360-lofi.svg | 360x1000 |
| Flow/User-flows | user-flow.svg | 1280x560 (documentation, not part of the prototype) |

Low-fi frames are for review of layout only and are not linked into the prototype.

## Prototype A: agency user (starting frame Dashboard/Desktop-1280)

| # | From frame | Hotspot (layer) | Trigger | Action | To |
|---|---|---|---|---|---|
| A1 | Dashboard/Desktop-1280 | `button/default` "New audit" | On click | Navigate to | Dashboard/Desktop-1280 (stand-in: the new-audit form is not drawn, see gaps) |
| A2 | Dashboard/Desktop-1280 | `panel/audits` row "example-clinic-two.test" | On click | Navigate to | Report/Desktop-1280 |
| A3 | Dashboard/Mobile-360 | `button/default` "New audit" | On tap | Navigate to | Dashboard/Mobile-360 (stand-in) |
| A4 | Dashboard/Mobile-360 | `panel/audits` row | On tap | Navigate to | Report/Mobile-360 |

Transition: Instant for navigation between pages, matching the app (full page loads, no animated route transition).

## Prototype B: clinic visitor (starting frame Report/Desktop-1280, repeat on Mobile-360)

| # | Frame | Hotspot (layer) | Trigger | Action | Result |
|---|---|---|---|---|---|
| B1 | Report | `xray-divider` | While dragging | Drag (Figma "Drag" trigger) with a 2-variant component `xray-divider` (position 20 %, 50 %) and Smart animate, 200 ms ease-out | Divider moves, dimmed layer width changes |
| B2 | Report | `pin/1` or `pin-list` row 1 | On click | Scroll to | finding-row/1 |
| B3 | Report | `checkbox/unchecked` | On click | Change to | `checkbox/checked` variant (Instant) |
| B4 | Report | `checkbox/checked` | On click | Change to | `checkbox/unchecked` variant |
| B5 | Report | `button/default` "Send enquiry" | On click | Open overlay | Overlay/Sent (to be drawn, see gaps) |

Keyboard: Figma prototypes can trigger on key press. Optional: Left and Right arrow keys on the divider variant to match the real slider (`role="slider"`, arrow keys in `xray-viewer.tsx`).

## Interactive component variants to build

| Component | Variants (property = values) | Source of truth |
|---|---|---|
| Button | variant = default, outline, ghost, link; size = default, sm, lg; state = rest, hover, focus, disabled | `src/components/ui/button.tsx` |
| Status chip | state = pass, fail, unknown, pending; surface = paper, dark | `src/components/report/status-chip.tsx` |
| Checkbox | checked = true, false; state = rest, focus, disabled | `src/components/ui/checkbox.tsx` |
| X-ray divider | position = 20, 50, 80; state = rest, focus | `src/components/report/xray-viewer.tsx` |

## Gaps (not drawn, not claimed)

New audit form, scanning progress, audit detail, leads page, enquiry success and error states, login. These exist in the app (see `docs/ux/screenshots/` for real login and enquiry captures) but are not in the SVG set. Hotspots A1, A3 and B5 use stand-ins until those frames are drawn.
