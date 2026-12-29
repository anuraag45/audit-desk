# Outside code candidates (nothing installed in the app)

Measured on 2026-12-29 in a scratch directory (`/projects/sandbox/.tools/bundle`, outside the repo) with `npm view` and an esbuild production bundle (`--minify`, ESM, `process.env.NODE_ENV=production`, react/react-dom external), then gzip. These are bundle sizes of the library code only, before Next.js tree-shaking or code splitting, so treat them as upper bounds for what a client component would add. App stack for comparison: Next 16.5.3, React 19.3.1, Tailwind 4.3.3.

| Candidate | Source | Licence | Version | Measured cost |
|---|---|---|---|---|
| shadcn/ui (CLI copies component source into the repo) | <https://github.com/shadcn-ui/ui>, <https://ui.shadcn.com> | MIT (`LICENSE.md`, "Copyright (c) 2023 shadcn") | CLI `shadcn` 4.24.1 | No runtime of its own. Button deps (class-variance-authority + clsx + tailwind-merge + @radix-ui/react-slot): 33.4 KB min / 10.7 KB gzip. Checkbox (@radix-ui/react-checkbox + clsx + tailwind-merge): 53.0 KB min / 17.2 KB gzip. Shared parts overlap, so both together cost less than the sum. |
| Motion (`motion` npm package, React API `motion/react`) | <https://github.com/motiondivision/motion>, <https://motion.dev> | MIT | 15.0.3 (depends on `framer-motion` 15.0.3) | `motion.div` import: 154.5 KB min / 55.7 KB gzip. `LazyMotion` + `domAnimation` + `m`: 97.1 KB min / 37.2 KB gzip. Hooks only (`useSpring`, `useInView`, `useMotionValue`): 14.9 KB min / 5.9 KB gzip. `animate` from `motion/mini`: 8.4 KB min / 3.2 KB gzip. Install size on disk is large (framer-motion 12 MB, motion-dom 7.1 MB), but that is not shipped to the browser. |

## Magic UI candidates (up to 3)

Magic UI is distributed through a shadcn-style registry: you copy a single `.tsx` file into the repo. Repo: <https://github.com/magicuidesign/magicui>, site <https://magicui.design>. Licence: MIT ("Copyright (c) Magic UI", `LICENSE.md`). Source sizes below come from the registry JSON at `https://magicui.design/r/<name>.json`.

| Component | Why it might fit | Registry file size | Runtime dependency | Measured cost |
|---|---|---|---|---|
| Animated Circular Progress Bar (`animated-circular-progress-bar`) | A score ring, if we ever show "checks passed". | 3788 B source | none | 0 KB library cost (plain SVG and CSS). Brief says no numbers that imply measurement, so likely unneeded. |
| Number Ticker (`number-ticker`) | Counting up a count of checks. | 2145 B source | `motion` | About 5.9 KB gzip for the hooks it uses (`useSpring`, `useInView`, `useMotionValue`), measured above. Counting animation is motion on page load, which the design rules discourage. |
| Border Beam (`border-beam`) | Animated border highlight. | 2483 B source | `motion` | Source plus `motion` (cost as above; not measured separately). **Reject:** it is a moving glow, which the brief excludes. Listed so the exclusion is explicit. |

Also considered and rejected: Blur Fade (`blur-fade`, 2765 B source, needs `motion`): it is a fade-in entrance, which the brief excludes.

## Recommendation

Neither mockup needs any of this. The divider, tray, path and checkboxes are plain HTML/CSS plus about 6 lines of JS (mockup A) or 8 lines (mockup B). If you want an accessible checkbox or button primitive later, shadcn's Checkbox costs about 17 KB gzip for what native `<input type="checkbox">` already does, so native is the cheaper default. Motion is only worth adding if you want animation that the CSS cannot do, and we have no such need in this brief.

Gaps: Magic UI has no npm package, so bundle cost for its components is the copied source plus its dependency, not a separate install. Bundle figures are from one esbuild configuration, not a Next.js production build.

## Decision (design pass, as built)

Installed in the app (exact versions and licences read from `node_modules/<pkg>/package.json`):

| Package | Version | Licence | Used for |
|---|---|---|---|
| shadcn/ui `button`, `checkbox` (source copied by `npx shadcn@4.24.1 add`, then edited) | CLI 4.24.1 (not a dependency) | MIT | `src/components/ui/button.tsx`, `checkbox.tsx`: the enquiry submit button and the fix-plan checkboxes. |
| `@radix-ui/react-checkbox` | 1.4.8 | MIT | Checkbox primitive under the shadcn checkbox. |
| `@radix-ui/react-slot` | 1.5.6 | MIT | `asChild` in the shadcn button. |
| `class-variance-authority` | 0.7.1 | **Apache-2.0** (not MIT) | Button variants. |
| `clsx` | 2.1.1 | MIT | `cn()` in `src/lib/utils.ts`. |
| `tailwind-merge` | 3.7.3 | MIT | `cn()` in `src/lib/utils.ts`. |
| `motion` | 15.0.3 (pulls `framer-motion` and `motion-dom` 15.0.3, MIT) | MIT | Only `animate` from `motion/mini` (WAAPI), for the one X-ray intro sweep. |

Not used: **Magic UI**. Number Ticker would be motion on page load that explains nothing (the report shows no scores to count). Border Beam is a moving glow and Blur Fade is a fade-in entrance, both excluded by the brief. The circular progress bar would imply a score.

Measured cost in the real build (see README, "Bundle cost"): on `/r/[slug]`, Radix modules are 22,072 bytes and motion modules 8,066 bytes of minified JS; cva + clsx + tailwind-merge 30,463 bytes (tailwind-merge alone 29,349). That is more than the native-checkbox recommendation above would cost; the Radix checkbox was kept because it was the planned shadcn component and Lighthouse stayed at 99 to 100 for performance.
