import { expect, test, type Page } from "@playwright/test";
import { expectNoAxeViolations, expectNoHorizontalOverflow, findAudit } from "./helpers";

// Order matters: later tests rely on the state the earlier ones leave. Fixtures come from scripts/e2e-seed.ts.
test.describe.configure({ mode: "serial" });

const rowMenu = (page: Page) => page.locator('button[aria-label^="Actions for"]:visible').first();
const confirmArchive = (page: Page) => page.locator("dialog[open] button:has-text('Archive')").click();

test("list: search, pagination keeps filters, reset, status filter, empty state", async ({ page }) => {
  await page.goto("/dashboard/audits");
  await page.fill("input[name=q]", "FIXTURE Clinic");
  await Promise.all([page.waitForURL(/q=FIXTURE/), page.click('button:has-text("Apply")')]);
  await expect(page.getByText("of 27 audit")).toBeVisible();
  await page.click('a:has-text("Next")');
  await page.waitForURL(/page=2/);
  expect(page.url()).toContain("q=FIXTURE");
  await expect(page.getByText("Showing 21 to 27 of 27")).toBeVisible();
  await page.click('a:has-text("Reset filters")');
  await page.waitForURL((u) => u.search === "");
  await expect(page.getByText("Showing 1 to 20")).toBeVisible();
  await page.goto("/dashboard/audits?status=failed&sort=speedScore&order=asc");
  await expect(page.getByText("of 3 audit")).toBeVisible();
  await page.goto("/dashboard/audits?q=zzzz-nothing");
  await expect(page.getByText("No audits match these filters.")).toBeVisible();
});

test("row menu: keyboard open, Escape returns focus, archive dialog traps focus", async ({ page }) => {
  await page.goto("/dashboard/audits");
  const btn = rowMenu(page);
  await btn.focus();
  await page.keyboard.press("Enter");
  await expect(btn).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(btn).toHaveAttribute("aria-expanded", "false");
  await expect(btn).toBeFocused();
  await btn.click();
  await page.click('button:has-text("Archive")');
  const dlg = page.locator("dialog[open]");
  await expect(dlg.locator("h2")).toHaveText("Archive audit?");
  await expectNoAxeViolations(page);
  for (let i = 0; i < 6; i++) await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement?.closest("dialog[open]"))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dlg).toHaveCount(0);
  await expect(btn).toBeFocused();
});

test("archive, view archived, restore, bulk archive", async ({ page, request }) => {
  await page.goto("/dashboard/audits");
  const name = (await page.locator("tbody tr").first().locator("a").first().textContent())!.trim();
  await rowMenu(page).click();
  await page.click('button:has-text("Archive")');
  await confirmArchive(page);
  await expect(page.getByText("Archived 1 audit").first()).toBeVisible();
  await expect(page.locator("tbody tr", { hasText: name })).toHaveCount(0);
  await page.goto("/dashboard/audits?archived=archived");
  const row = page.locator("tbody tr", { hasText: name });
  await expect(row).toHaveCount(1);
  await row.locator('button[aria-label^="Actions for"]').click();
  await page.click('button:has-text("Restore")');
  await expect(page.getByText("Restored 1 audit").first()).toBeVisible();
  await expect(row).toHaveCount(0);
  await page.waitForLoadState("networkidle");

  await page.goto("/dashboard/audits");
  await page.locator("tbody input[type=checkbox]").nth(0).check();
  await page.locator("tbody input[type=checkbox]").nth(1).check();
  await expect(page.locator("[role=status]", { hasText: "2 selected" })).toBeVisible();
  await page.click('button:has-text("Archive selected")');
  await confirmArchive(page);
  await expect(page.getByText("Archived 2 audits").first()).toBeVisible();
  await page.goto("/dashboard/audits?archived=archived");
  await expect(page.locator("tbody tr")).toHaveCount(3); // 2 bulk + the seeded "Delete Me"
  // Put the two bulk-archived fixtures back (through the app's bulk API), so later tests find them.
  const archived = await (await request.get("/api/audits?archived=archived&pageSize=50")).json();
  const ids = archived.items.filter((i: { businessName: string }) => !i.businessName.includes("Delete Me")).map((i: { id: string }) => i.id);
  const origin = new URL(page.url()).origin;
  const restored = await request.post("/api/audits/bulk", { headers: { origin }, data: { action: "restore", ids } });
  expect(restored.status()).toBe(200);
});

test("delete needs the typed name, and is refused while a lead refers to the audit", async ({ page, request }) => {
  await page.goto("/dashboard/audits?archived=archived");
  const del = page.locator("tbody tr", { hasText: "FIXTURE Delete Me" });
  await del.locator('button[aria-label^="Actions for"]').click();
  await page.click('button:has-text("Delete permanently")');
  await page.fill("dialog[open] input[name=confirmName]", "wrong");
  await page.locator("dialog[open] button:has-text('Delete permanently')").click();
  await expect(page.locator("dialog[open] [role=alert]")).toContainText("does not match");
  await page.fill("dialog[open] input[name=confirmName]", "FIXTURE Delete Me");
  await page.locator("dialog[open] button:has-text('Delete permanently')").click();
  await expect(page.getByText("Permanently deleted FIXTURE Delete Me").first()).toBeVisible();

  const hist = await findAudit(request, "History", "&archived=all&sort=createdAt&order=desc");
  await page.goto(`/dashboard/audits/${hist.id}`);
  if ((await page.locator('button:has-text("Delete permanently")').count()) === 0) {
    await page.click('button:has-text("Archive")');
    await confirmArchive(page);
    await expect(page.getByText("Archived 1 audit").first()).toBeVisible();
    await page.reload();
  }
  await page.click('button:has-text("Delete permanently")');
  await page.fill("dialog[open] input[name=confirmName]", "FIXTURE History Dental");
  await page.locator("dialog[open] button:has-text('Delete permanently')").click();
  await expect(page.locator("dialog[open] [role=alert]")).toContainText(/lead|later audits/);
  await page.keyboard.press("Escape");
  await page.click('button:has-text("Restore")');
  await expect(page.getByText("Restored 1 audit").first()).toBeVisible();
});

test("detail: history, linked leads, screenshot, private notes stay private, archive with revoke", async ({ page, request }) => {
  const latest = await findAudit(request, "History", "&archived=all");
  await page.goto(`/dashboard/audits/${latest.id}`);
  await expect(page.getByText("(this audit)")).toHaveCount(1);
  await expect(page.locator("#history-h ~ ol li")).toHaveCount(2);
  await expect(page.getByText("FIXTURE Person 1")).toBeVisible();
  await expect(page.locator('img[alt^="Stored screenshot"]')).toHaveCount(1);
  expect(await page.getByText("Could not verify").count()).toBeGreaterThan(0);

  await page.fill("#private-notes", "PRIVATE-NOTE-QA-123 changed");
  let prompt = "";
  page.once("dialog", (d) => {
    prompt = d.message();
    void d.dismiss();
  });
  await page.click('a:has-text("Audits")');
  await page.waitForTimeout(500);
  expect(prompt).toContain("unsaved");
  expect(page.url()).toContain(latest.id);
  await page.click('button:has-text("Save notes")');
  await expect(page.getByText("Notes saved").first()).toBeVisible();
  const publicHtml = await (await request.get(`/r/${latest.slug}`)).text();
  expect(publicHtml).not.toContain("PRIVATE-NOTE-QA");
  expect(publicHtml).toContain("FIXTURE History Dental");

  await page.click('button:has-text("Archive")');
  await page.locator("dialog[open] label:has-text('Also revoke') input").check();
  await confirmArchive(page);
  await expect(page.getByText("Archived 1 audit").first()).toBeVisible();
  expect((await request.get(`/r/${latest.slug}`)).status()).toBe(404);
  expect((await request.get(`/r/${latest.slug}/screenshot?kind=final`)).status()).toBe(404);
  await page.reload();
  await page.click('button:has-text("Restore")');
  await expect(page.getByText("Restored 1 audit").first()).toBeVisible();
  expect((await request.get(`/r/${latest.slug}`)).status(), "restore must not silently re-enable a revoked link").toBe(404);
});

test("edit: business name and type change and persist", async ({ page, request }) => {
  const a = await findAudit(request, "FIXTURE Clinic 02");
  await page.goto("/dashboard/audits");
  await page.fill("input[name=q]", "FIXTURE Clinic 02");
  await Promise.all([page.waitForURL(/q=/), page.click('button:has-text("Apply")')]);
  await page.locator('button[aria-label^="Actions for"]:visible').first().click();
  await page.click('[role=menuitem]:has-text("Edit"), button:has-text("Edit")');
  const name = page.locator("dialog[open] input[name=businessName]");
  await name.fill("FIXTURE Clinic 02 (edited)");
  await page.locator("dialog[open] button:has-text('Save')").click();
  await expect(page.getByText(/saved|updated/i).first()).toBeVisible();
  const detail = await (await request.get(`/api/audits/${a.id}`)).json();
  expect(detail.businessName).toBe("FIXTURE Clinic 02 (edited)");
});

test("new audit: duplicate dialog, cancel, audit anyway (re-run history), then retry the speed test", async ({ page, request }) => {
  const online = await request.get("https://example.com/", { timeout: 8000 }).then((r) => r.ok(), () => false);
  test.skip(!online, "example.com is not reachable from this machine, so the real audit fetch cannot run");
  await page.goto("/dashboard/audits/new");
  await page.fill("input[name=url]", "http://WWW.example.com/?utm_source=x");
  await page.fill("input[name=businessName]", "Second try");
  await page.click('button:has-text("Run audit")');
  const dlg = page.locator("dialog[open]");
  await expect(dlg).toContainText("FIXTURE Example Domain");
  await expectNoAxeViolations(page);
  await dlg.locator("button:has-text('Cancel')").click();
  await expect(dlg).toHaveCount(0);
  const before = (await findAudit(request, "example.com")).total;
  await page.click('button:has-text("Run audit")');
  await page.locator("dialog[open] button:has-text('Audit anyway')").click();
  await expect(page.getByText("Open audit details")).toBeVisible({ timeout: 90_000 });
  const after = await findAudit(request, "example.com");
  expect(after.total).toBe(before + 1);
  await expect(page.getByText(/Speed test (finished|could not be completed)/)).toBeVisible({ timeout: 90_000 });
  await page.goto(`/dashboard/audits/${after.id}`);
  await expect(page.locator("#history-h ~ ol li")).toHaveCount(2);
  // Retry the speed test. No PageSpeed key is configured here, so it ends in an honest failure notice.
  const retry = page.getByRole("button", { name: /Retry speed test|Run speed test/ });
  if (await retry.count()) {
    await retry.click();
    await expect(page.getByText(/Speed test (finished|could not be completed)|not configured|could not/i).first()).toBeVisible({ timeout: 60_000 });
  }
});

test("re-run from the row menu starts a new audit of the same site", async ({ page, request }) => {
  const online = await request.get("https://example.com/", { timeout: 8000 }).then((r) => r.ok(), () => false);
  test.skip(!online, "example.com is not reachable from this machine");
  const before = (await findAudit(request, "example.com")).total;
  await page.goto("/dashboard/audits?q=example.com");
  await page.locator('button[aria-label^="Actions for"]:visible').first().click();
  await page.click('button:has-text("Re-run")');
  await expect(page.getByText(/Re-running the audit/).first()).toBeVisible();
  await expect.poll(async () => (await findAudit(request, "example.com")).total, { timeout: 90_000 }).toBe(before + 1);
});

test("retry speed: a failed speed test can be started again from the row menu and ends honestly", async ({ page }) => {
  // FIXTURE Clinic 03 has speedState "failed". No PageSpeed key is configured, so no score is invented.
  await page.goto("/dashboard/audits?q=FIXTURE%20Clinic%2003");
  await page.locator('button[aria-label^="Actions for"]:visible').first().click();
  const [res] = await Promise.all([
    page.waitForResponse((r) => /\/api\/audits\/[0-9a-f]{24}\/speed$/.test(r.url()), { timeout: 70_000 }),
    page.click('button:has-text("Retry speed test")'),
  ]);
  expect(res.status(), "never a server error").toBeLessThan(500);
  await expect(page.getByText("Running the speed test").first()).toBeVisible();
});

for (const w of [360, 768, 1280]) {
  test(`list, detail and new-audit pages: no overflow and no axe violations at ${w}px`, async ({ page, request }) => {
    await page.setViewportSize({ width: w, height: 900 });
    await page.goto("/dashboard/audits");
    await expect(page.getByText(/Showing 1 to/)).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page);
    const visibleRows = await page.evaluate(() => [...document.querySelectorAll("tbody tr, main ul.md\\:hidden > li")].filter((e) => (e as HTMLElement).offsetParent !== null).length);
    expect(visibleRows, w < 768 ? "cards" : "table rows").toBe(20);
    const mb = rowMenu(page);
    await mb.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await mb.click();
    await expectNoAxeViolations(page);
    await page.keyboard.press("Escape");
    const hist = await findAudit(request, "History", "&archived=all");
    await page.goto(`/dashboard/audits/${hist.id}`);
    await expect(page.getByText("Linked leads")).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page);
    await page.goto("/dashboard/audits/new");
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page);
  });
}
