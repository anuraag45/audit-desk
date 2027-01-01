import { expect, test, type Page } from "@playwright/test";
import { expectNoAxeViolations, expectNoHorizontalOverflow, findAudit } from "./helpers";

// UX case study: automated accessibility and keyboard checks (docs/usability/automated-results.md).
// These do not replace usability sessions with people (docs/usability/results.md is still PENDING).

const WIDTHS = [1280, 360] as const;

async function pages(request: Parameters<typeof findAudit>[0]) {
  const hist = await findAudit(request, "History", "&archived=all");
  const { slug } = await findAudit(request, "FIXTURE Clinic 08");
  return { audit: `/dashboard/audits/${hist.id}`, report: `/r/${slug}`, xrayReport: `/r/${hist.slug}` }; // the History audit carries a stored screenshot, so its report has the X-ray
}

async function settle(page: Page) {
  await expect(page.locator("main").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
}

test.describe("axe (wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa)", () => {
  for (const w of WIDTHS) {
    test(`signed-in pages and public report at ${w}px`, async ({ page, request }) => {
      await page.setViewportSize({ width: w, height: 900 });
      const p = await pages(request);
      for (const path of ["/dashboard", p.audit, p.report, p.xrayReport]) {
        await page.goto(path);
        await settle(page);
        await expectNoAxeViolations(page);
      }
    });

    test(`login page at ${w}px`, async ({ browser, baseURL }) => {
      // The shared storage state is signed in, so the login page needs a clean context.
      const ctx = await browser.newContext({ baseURL, viewport: { width: w, height: 900 }, storageState: { cookies: [], origins: [] } });
      const page = await ctx.newPage();
      await page.goto("/login");
      await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
      await expectNoAxeViolations(page);
      await ctx.close();
    });
  }
});

test.describe("keyboard only", () => {
  test("the skip link is the first tab stop and moves focus to the main content", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/dashboard");
    await settle(page);
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to content" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.locator("#content")).toBeFocused();
  });

  test("focus follows DOM order and every stop is visible with a focus indicator", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/dashboard");
    await settle(page);
    // No positive tabindex, which would pull elements out of reading order.
    expect(await page.locator("[tabindex]:not([tabindex='0']):not([tabindex='-1'])").count(), "positive tabindex").toBe(0);
    const seen: { order: number; label: string; box: boolean; indicator: boolean }[] = [];
    for (let i = 0; i < 15; i++) {
      await page.keyboard.press("Tab");
      seen.push(
        await page.evaluate(() => {
          const e = document.activeElement as HTMLElement;
          const r = e.getBoundingClientRect();
          const cs = getComputedStyle(e);
          const all = [...document.querySelectorAll("*")];
          return {
            order: all.indexOf(e),
            label: `${e.tagName} ${(e.getAttribute("aria-label") ?? e.textContent ?? "").trim().slice(0, 30)}`,
            box: r.width > 0 && r.height > 0,
            indicator: (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== "none",
          };
        }),
      );
    }
    expect(seen.filter((s) => !s.box).map((s) => s.label), "focused elements with no box").toEqual([]);
    expect(seen.filter((s) => !s.indicator).map((s) => s.label), "focused elements with no focus indicator").toEqual([]);
    const orders = seen.map((s) => s.order);
    expect(orders, `tab order ${seen.map((s) => s.label).join(" > ")}`).toEqual([...orders].sort((a, b) => a - b));
  });

  test("the X-ray divider moves with the arrow keys and Home and End", async ({ page, request }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const p = await pages(request);
    await page.goto(p.xrayReport);
    await settle(page);
    const divider = page.getByTestId("xray-divider").first();
    await divider.scrollIntoViewIfNeeded();
    await divider.focus();
    await expect(divider).toBeFocused();
    const val = async () => Number(await divider.getAttribute("aria-valuenow"));
    await page.keyboard.press("Home");
    await expect.poll(val).toBe(0);
    await page.keyboard.press("ArrowRight");
    await expect.poll(val).toBe(5);
    await page.keyboard.press("Shift+ArrowRight");
    await expect.poll(val).toBe(25);
    await page.keyboard.press("ArrowLeft");
    await expect.poll(val).toBe(20);
    await page.keyboard.press("End");
    await expect.poll(val).toBe(100);
    await page.keyboard.press("ArrowRight");
    await expect.poll(val).toBe(100); // clamped
    expect(await divider.getAttribute("aria-valuetext")).toBeTruthy();
  });

  test("a key press before the X-ray scrolls into view is not undone by the intro sweep", async ({ page, request }) => {
    // Found by this spec: Home pressed while the viewer was off screen, then the sweep started and moved the divider back to 100.
    await page.setViewportSize({ width: 360, height: 640 });
    const p = await pages(request);
    await page.goto(p.xrayReport);
    await settle(page);
    const divider = page.getByTestId("xray-divider").first();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await divider.evaluate((e) => (e as HTMLElement).focus({ preventScroll: true }));
    await page.keyboard.press("Home");
    await expect.poll(async () => Number(await divider.getAttribute("aria-valuenow"))).toBe(0);
    await divider.scrollIntoViewIfNeeded();
    await page.waitForTimeout(1600); // longer than the 1.2 s sweep
    await page.keyboard.press("ArrowRight");
    await expect.poll(async () => Number(await divider.getAttribute("aria-valuenow"))).toBe(5);
  });

  test("fix plan checkboxes toggle with Space and Tab reaches the send button", async ({ page, request }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const p = await pages(request);
    await page.goto(p.report);
    await settle(page);
    const boxes = page.getByRole("checkbox");
    await expect(boxes.first()).toBeVisible();
    await boxes.first().focus();
    await expect(boxes.first()).toHaveAttribute("aria-checked", "false");
    await page.keyboard.press("Space");
    await expect(boxes.first()).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Space");
    await expect(boxes.first()).toHaveAttribute("aria-checked", "false");
    // The focused checkbox has a visible focus indicator.
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(boxes.first()).toBeFocused();
    const outline = await boxes.first().evaluate((e) => getComputedStyle(e).outlineStyle);
    expect(outline).not.toBe("none");
    // Tab onward from the contact name reaches the email field, then eventually the send button.
    await page.locator("input[name=contactName]").focus();
    await page.keyboard.press("Tab");
    await expect(page.locator("input[name=email]")).toBeFocused();
    const send = page.getByRole("button", { name: "Send my enquiry" });
    for (let i = 0; i < 6 && !(await send.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(send).toBeFocused();
  });
});

test.describe("200 percent zoom and reflow", () => {
  // 200% zoom of a 1280 px window is a 640 px wide layout; WCAG 1.4.10 reflow is 320 px (400%).
  for (const [label, width, height] of [["200%", 640, 450], ["400%", 320, 256]] as const) {
    test(`pages reflow without horizontal scrolling at ${label} zoom`, async ({ page, request }) => {
      await page.setViewportSize({ width, height });
      const p = await pages(request);
      for (const path of ["/dashboard", p.audit, p.report, p.xrayReport]) {
        await page.goto(path);
        await settle(page);
        await expectNoHorizontalOverflow(page);
      }
    });
  }

  test("text stays readable when the browser font size doubles", async ({ page, request }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const p = await pages(request);
    await page.goto(p.report);
    await settle(page);
    await page.addStyleTag({ content: "html{font-size:200% !important}" });
    await expectNoHorizontalOverflow(page);
  });
});
