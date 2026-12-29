# frontend-design skill: what was fetched

Source: <https://github.com/anthropics/skills/tree/main/skills/frontend-design>, cloned at commit `719bc4d770751e89b8937629f83a2f87bcdef070` (shallow clone into a scratch directory outside the repo, since deleted).
Copied unchanged to `.agents/skills/frontend-design/`. It is NOT used to build the app until you approve a direction.

## File listing

| File | Lines | Bytes | SHA-256 |
|---|---|---|---|
| `SKILL.md` | 71 | 9390 | `d91970639e9f5c37682ac7ab60094d35f1c7c1f38d731bd56396563aee10c1d3` |
| `LICENSE.txt` | 177 | 10174 | `0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594` |

That is the whole directory: no scripts, fonts, templates or assets.

## Licence

`LICENSE.txt` is the standard **Apache License 2.0** text. Nothing was edited. `SKILL.md` front matter says `license: Complete terms in LICENSE.txt`. The file has no copyright-holder line of its own (the only "Copyright" match is the licence's section 2 text). Apache 2.0 allows use, modification and redistribution if the licence text is kept and changes are noted. It is guidance text, not code that ships in the app.

## SKILL.md front matter

```
name: frontend-design
description: Guidance for distinctive, intentional visual design when building new UI or reshaping an existing one. Helps with aesthetic direction, typography, and making choices that don't read as templated defaults.
```

## Key rules (from the file, close to verbatim)

- **Ground in the subject.** Identify the product, audience and primary job; take distinctive choices from the subject's materials and vernacular. Confirm with the client if the brief does not say.
- **Hero.** Open with the most characteristic thing in the subject's world. "A big number with a small label, supporting stats, and a gradient accent is the default treatment."
- **Type.** One family or two; if two, "clearly distinct". Choose deliberately, not your usual defaults. Set a clear type scale. Line length under 80 characters; serif body gets slightly more line-height.
- **Avoid these typographic tells:** accenting one word in a headline; ALL CAPS labels; unnecessary labels above content.
- **Structure is information.** Borders, numbering, dividers must encode something. Numbered markers (01/02/03) only for real sequences.
- **Motion.** Sparing. One orchestrated moment beats scattered effects. "Fade-and-slide-up entrances on each section and hover transitions on every card are the generic default." Motion that answers a user action is welcome.
- **Generic AI-design clusters to avoid unless the brief asks:**
  1. warm cream background (~#F4F1EA) with high-contrast serif and a terracotta accent (~#D97757);
  2. near-black background with one acid-green or vermilion accent;
  3. broadsheet layout with hairlines, zero radius, dense columns;
  4. SaaS card kit (identical rounded cards, same soft grey shadow, gradient washes);
  5. template chrome: tracked ALL-CAPS eyebrows, middle-dot meta strings, "WORD — fragment" labels, tinted near-black, monospace data labels, "→" on links and buttons.
  "Where the brief pins down a visual direction, follow it exactly. The brief's own words always win."
- **Process.** Two passes: (1) a short plan with 4 to 6 named hex colours, type roles, a layout concept with ASCII wireframes, principles; (2) review the plan against the brief, revise anything generic, then code.
- **CSS.** Watch selector specificity so classes do not cancel each other.
- **Restraint.** "Spend your boldness in one place." Quality floor: responsive to mobile, visible keyboard focus, reduced motion respected, accessible contrast. Screenshot your own work and critique it.
- **Writing.** End-user language, active voice, specific CTAs ("Save changes", not "Submit"), same name for an action throughout, errors explain what happened and how to fix it, sentence case.

## How this interacts with our brief

Our brief (near-black viewing surface, warm off-white reading surface) lands inside the skill's cluster 1 and 2 by instruction, and the skill says the brief wins. Mockups still try to avoid the rest: no terracotta, no cards-with-shadows, no eyebrow caps, no gradient, no fade-in. Details in `critique.md`.
