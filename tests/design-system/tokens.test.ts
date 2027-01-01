import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { computeAll, contrast } from "../../scripts/contrast-check.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const css = readFileSync(path.join(root, "src/app/globals.css"), "utf8");
const tokens = JSON.parse(readFileSync(path.join(root, "docs/design-system/tokens.json"), "utf8"));

// Custom properties declared in the first :root block.
const rootBlock = css.match(/:root\s*{([^}]*)}/)![1];
const cssVars: Record<string, string> = {};
for (const m of rootBlock.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) cssVars[m[1]] = m[2].toLowerCase();

describe("design tokens match globals.css", () => {
  it("reads every colour custom property from :root", () => {
    expect(Object.keys(cssVars).length).toBe(19);
  });

  it("has a tokens.json colour for every :root colour with the same value", () => {
    for (const [name, value] of Object.entries(cssVars)) {
      expect(tokens.color[name], `token ${name} missing`).toBeDefined();
      expect(tokens.color[name].value.toLowerCase(), name).toBe(value);
    }
  });

  it("has no tokens.json colour that is absent from globals.css (except white)", () => {
    for (const name of Object.keys(tokens.color)) {
      if (name === "white") continue;
      expect(cssVars[name], `${name} not in globals.css`).toBeDefined();
    }
  });

  it("matches the fonts, breakpoints and sizes the code uses", () => {
    expect(css).toContain('--font-display: var(--font-bricolage), "Arial Narrow", sans-serif');
    expect(tokens.fontFamilies.display.value).toBe("Bricolage Grotesque");
    expect(tokens.fontFamilies.sans.value).toBe("IBM Plex Sans");
    const layout = readFileSync(path.join(root, "src/app/layout.tsx"), "utf8");
    expect(layout).toContain('weight: ["500", "800"]');
    expect(layout).toContain('weight: ["400", "500", "600"]');
    expect(css).toContain("outline: 3px solid var(--accent)");
    expect(css).toContain("outline-offset: 2px");
    expect(tokens.borderWidth["focus-ring"].value).toBe("3");
    const button = readFileSync(path.join(root, "src/components/ui/button.tsx"), "utf8");
    expect(button).toContain("min-h-11");
    expect(tokens.sizing["target-min"].value).toBe("44");
    const checkbox = readFileSync(path.join(root, "src/components/ui/checkbox.tsx"), "utf8");
    expect(checkbox).toContain("size-7");
    expect(tokens.sizing.checkbox.value).toBe("28");
    // Tailwind 4 has no breakpoint override in the project.
    expect(css).not.toContain("--breakpoint-");
  });
});

describe("contrast script", () => {
  it("computes known WCAG values", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
  });

  it("every pair that the UI uses meets its required ratio", () => {
    const failing = computeAll().filter((r) => !r.pass && !r.notUsed);
    expect(failing).toEqual([]);
  });

  it("agrees with the ratios documented in the globals.css header comment (to 0.02)", () => {
    const rows = computeAll();
    const get = (fg: string, bg: string) => {
      const row = rows.find((r) => r.fg === fg && r.bg === bg);
      if (!row) throw new Error(`no pair ${fg} on ${bg}`);
      return row.ratio;
    };
    expect(Math.abs(get("ink", "paper") - 15.23)).toBeLessThanOrEqual(0.02);
    expect(Math.abs(get("accent", "paper") - 4.91)).toBeLessThanOrEqual(0.02);
    expect(Math.abs(get("accent-d", "dark") - 10.77)).toBeLessThanOrEqual(0.02);
    expect(Math.abs(get("fail-d", "dark") - 8.99)).toBeLessThanOrEqual(0.02);
  });
});
