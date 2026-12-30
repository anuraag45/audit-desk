import { expect, test } from "@playwright/test";
import { VIEWPORTS, expectNoAxeViolations, expectNoHorizontalOverflow, findAudit } from "./helpers";

// Every private page and the public report at each required width: no horizontal scrolling, no axe violations.
for (const w of VIEWPORTS) {
  test(`pages fit and pass axe at ${w}px`, async ({ page, request }) => {
    await page.setViewportSize({ width: w, height: 900 });
    const hist = await findAudit(request, "History", "&archived=all");
    const paths = ["/dashboard?range=all", "/dashboard/audits", "/dashboard/audits/new", `/dashboard/audits/${hist.id}`, "/dashboard/leads", "/dashboard/notifications", "/dashboard/settings", "/dashboard/settings/account", "/dashboard/settings/agency", "/dashboard/settings/branding", "/dashboard/settings/notifications", "/dashboard/settings/health"];
    for (const path of paths) {
      await page.goto(path);
      await expect(page.locator("main")).toBeVisible();
      await page.waitForLoadState("networkidle"); // a late client navigation (poll, redirect) must settle before measuring
      await expectNoHorizontalOverflow(page);
      await expectNoAxeViolations(page);
    }
    const { slug } = await findAudit(request, "FIXTURE Clinic 08");
    await page.goto(`/r/${slug}`);
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page);
  });
}

test("the mobile drawer opens, traps nothing it should not, and closes with Escape", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/dashboard");
  const open = page.getByRole("button", { name: /menu|navigation/i }).first();
  await open.click();
  await expect(page.locator("nav[aria-label=Main] a:visible").first()).toBeVisible();
  await expectNoAxeViolations(page);
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
});
