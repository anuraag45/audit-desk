// WCAG 2.x contrast for the token pairs the UI actually uses.
// Reads docs/design-system/tokens.json. Usage: node scripts/contrast-check.mjs [--json]
// Exit code 1 if any pair misses its required ratio (4.5 text, 3 non-text UI).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const TOKENS_PATH = path.join(root, "docs/design-system/tokens.json");

export function loadColors(file = TOKENS_PATH) {
  const tokens = JSON.parse(readFileSync(file, "utf8"));
  return Object.fromEntries(Object.entries(tokens.color).map(([k, v]) => [k, v.value]));
}

function channel(c) {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// [foreground token, background token, required ratio, where it is used]
export const PAIRS = [
  ["ink", "paper", 4.5, "body text on paper"],
  ["ink-soft", "paper", 4.5, "secondary text on paper"],
  ["accent", "paper", 4.5, "links, focus ring, accent text on paper"],
  ["pass", "paper", 4.5, "pass chip text on paper"],
  ["fail", "paper", 4.5, "fail text on paper"],
  ["unknown", "paper", 4.5, "unknown chip text on paper"],
  ["pending", "paper", 4.5, "pending chip text on paper"],
  ["ink", "paper-2", 4.5, "text on panels"],
  ["ink-soft", "paper-2", 4.5, "secondary text on panels"],
  ["pass", "paper-2", 4.5, "pass on panels"],
  ["fail", "paper-2", 4.5, "fail on panels"],
  ["unknown", "paper-2", 4.5, "unknown on panels"],
  ["pending", "paper-2", 4.5, "pending on panels"],
  ["accent", "paper-2", 4.5, "NOT USED: accent is never placed on paper-2 (documented in globals.css)"],
  ["white", "accent", 4.5, "default button text"],
  ["white", "accent-strong", 4.5, "default button hover text"],
  ["white", "fail", 4.5, "fail chip text on solid fail fill"],
  ["paper", "ink", 4.5, "outline button hover text"],
  ["white", "ink", 4.5, "checked checkbox mark on ink fill"],
  ["accent", "paper", 3, "focus ring against paper (non-text)"],
  ["ink", "paper", 3, "2px borders on buttons and checkbox (non-text)"],
  ["dark-ink", "dark", 4.5, "text on X-ray surface"],
  ["dark-ink", "dark-2", 4.5, "text on X-ray panels"],
  ["accent-d", "dark", 4.5, "accent on dark"],
  ["accent-d", "dark-2", 4.5, "accent on dark panels"],
  ["pass-d", "dark", 4.5, "pass on dark"],
  ["fail-d", "dark", 4.5, "fail on dark"],
  ["unknown-d", "dark", 4.5, "unknown on dark"],
  ["pending-d", "dark", 4.5, "pending on dark"],
  ["dark", "fail-d", 4.5, "fail chip text on solid fail-d fill"],
  ["dark", "accent-d", 4.5, "X-ray knob and pin glyph on accent-d"],
  ["dark-line", "dark", 1, "decorative divider on dark (informational, no requirement)"],
];

export function computeAll(colors = loadColors()) {
  return PAIRS.map(([fg, bg, min, use]) => {
    const ratio = contrast(colors[fg], colors[bg]);
    // Round down to 2 decimals so a displayed ratio never overstates compliance.
    const shown = Math.floor(ratio * 100) / 100;
    const notUsed = use.startsWith("NOT USED");
    return { fg, bg, min, use, fgHex: colors[fg], bgHex: colors[bg], ratio: shown, pass: ratio >= min, notUsed };
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rows = computeAll();
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(rows, null, 2));
  } else {
    for (const r of rows) {
      const flag = r.notUsed ? "n/a " : r.pass ? "PASS" : "FAIL";
      console.log(`${flag} ${r.ratio.toFixed(2).padStart(5)} (min ${r.min}) ${r.fg} ${r.fgHex} on ${r.bg} ${r.bgHex}: ${r.use}`);
    }
  }
  const failed = rows.filter((r) => !r.pass && !r.notUsed);
  if (failed.length) {
    console.error(`${failed.length} pair(s) below the required ratio`);
    process.exit(1);
  }
}
