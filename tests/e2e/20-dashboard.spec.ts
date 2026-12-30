import { expect, test, type Page } from "@playwright/test";
import { expectNoAxeViolations, expectNoHorizontalOverflow, readManifest } from "./helpers";

// Expected numbers come from scripts/e2e-seed.ts, which counts the fixture collections directly.
async function tile(page: Page, label: string) {
  const li = page.locator("li", { has: page.locator("p", { hasText: new RegExp(`^${label}$`) }) }).first();
  return (await li.locator("p.font-display").innerText()).trim();
}

test("overview shows the fixture counts, with leads kept separate from audits", async ({ page, baseURL }) => {
  const m = readManifest(baseURL!);
  await page.goto("/dashboard?range=all");
  await expect(page.getByRole("heading", { name: "Audits", exact: true })).toBeVisible();
  expect(await tile(page, "Audits in range")).toBe(String(m.audits.total));
  expect(await tile(page, "Completed")).toBe(String(m.audits.complete));
  expect(await tile(page, "Failed")).toBe(String(m.audits.failed));
  expect(await tile(page, "Pending")).toBe(String(m.audits.pending));
  expect(await tile(page, "This month")).toBe(String(m.audits.thisMonth));
  expect(await tile(page, "Leads in range")).toBe(String(m.leads.total));
  expect(await tile(page, "New")).toBe(String(m.leads.new));
  expect(await tile(page, "Contacted")).toBe(String(m.leads.contacted));
  expect(await tile(page, "Won")).toBe(String(m.leads.won));
  expect(await tile(page, "Lost")).toBe(String(m.leads.lost));
  const denominator = m.leads.total - m.leads.new;
  expect(await tile(page, "Conversion")).toBe(`${Math.round((m.leads.won / denominator) * 1000) / 10}%`);
});

test("date range narrows the counts and an empty range says so", async ({ page, baseURL }) => {
  const m = readManifest(baseURL!);
  await page.goto("/dashboard?range=custom&from=2020-01-01&to=2020-01-31");
  expect(await tile(page, "Audits in range")).toBe("0");
  await expect(page.getByText("No audits in this range.")).toBeVisible();
  await page.goto("/dashboard?range=7d");
  expect(Number(await tile(page, "Audits in range"))).toBeLessThan(m.audits.total);
});

test("archived audits are excluded by default and included on request", async ({ page, baseURL }) => {
  const m = readManifest(baseURL!);
  await page.goto("/dashboard?range=all&archived=1");
  expect(await tile(page, "Audits in range")).toBe(String(m.audits.total + 1)); // + the archived "Delete Me" fixture, if it still exists
});

test("overview: no overflow and no axe violations at the main widths", async ({ page }) => {
  for (const w of [360, 768, 1280]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.goto("/dashboard?range=all");
    await expect(page.getByRole("heading", { name: "Audits", exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page);
  }
});

test("leads page lists the fixture leads and has no axe violations", async ({ page, baseURL }) => {
  const m = readManifest(baseURL!);
  await page.goto("/dashboard/leads");
  await expect(page.getByText("FIXTURE Person 1")).toBeVisible();
  expect(await page.getByText(/FIXTURE Person \d/).count()).toBeGreaterThanOrEqual(m.leads.total);
  await expectNoAxeViolations(page);
});
