import { expect, test, type APIRequestContext } from "@playwright/test";
import { expectNoAxeViolations, expectNoHorizontalOverflow } from "./helpers";

// Phase 3 part B screens: extended checks section, pages of a site, comparison, public before/after page,
// competitors and print view. Fixture data comes from scripts/e2e-seed.ts (labelled FIXTURE). Nothing here
// starts a crawl or a PageSpeed run, so no request leaves the machine (the fixture sites are .test addresses).
test.describe.configure({ mode: "serial" });

const WIDTHS = [360, 768, 1280] as const;
let earlier = "";
let later = "";
let competitorId = "";
let publicPath = "";
let linkId = "";

const json = async (request: APIRequestContext, baseURL: string, method: string, path: string, data?: object) =>
  request.fetch(path, { method, headers: { origin: new URL(baseURL).origin, "content-type": "application/json" }, data });

test.beforeAll(async ({ request }) => {
  const res = await request.get("/api/audits?q=FIXTURE%20History%20Dental");
  const items = (await res.json()).items as { id: string; createdAt: string }[];
  expect(items).toHaveLength(2);
  const sorted = [...items].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  earlier = sorted[0].id;
  later = sorted[1].id;
});

test("audit detail links to compare, pages and competitors", async ({ page }) => {
  await page.goto(`/dashboard/audits/${later}`);
  await expect(page.getByRole("link", { name: "Pages of this site" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Competitors" })).toBeVisible();
  await page.getByRole("link", { name: "Compare with this audit" }).click();
  await page.waitForURL(/\/dashboard\/audits\/compare\?a=/);
  await expect(page.getByRole("heading", { name: /Compare audits: FIXTURE History Dental/ })).toBeVisible();
});

test("comparison page: classes, measurements, conditions, screenshots, history chart and table", async ({ page }) => {
  await page.goto(`/dashboard/audits/compare?a=${earlier}&b=${later}`);
  await expect(page.getByRole("heading", { name: "Measurements" })).toBeVisible();
  // Same Lighthouse version on both fixture runs: the mobile score moved 40 to 71, outside the 5 point band.
  const row = page.locator('[data-metric="mobile_performance"]');
  await expect(row).toContainText("Improved");
  await expect(page.locator('[data-metric="lcp_field"]')).toContainText("Not measured");
  await expect(page.getByRole("heading", { name: /^Resolved \(/ })).toBeVisible();
  await expect(page.getByTestId("cmp-counts")).toContainText("resolved");
  await expect(page.getByTestId("history-chart")).toBeVisible();
  await expect(page.getByRole("table", { name: "Score history as a table" })).toBeVisible();
  await expect(page.getByText("business outcome")).toHaveCount(0);
  // The audits are of one business, so comparing a different business is refused with a clear message.
  const other = await page.request.get("/api/audits?q=FIXTURE%20Example%20Domain");
  const otherId = (await other.json()).items[0].id as string;
  await page.goto(`/dashboard/audits/compare?a=${earlier}&b=${otherId}`);
  await expect(page.getByRole("heading", { name: "These audits cannot be compared" })).toBeVisible();
  await expect(page.getByText(/different websites/)).toBeVisible();
});

test("private routes need a session (comparison, pages, competitors, print)", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  for (const path of [`/dashboard/audits/compare?a=${earlier}&b=${later}`, `/dashboard/audits/${later}/pages`, `/dashboard/audits/${later}/competitors`, `/print/audits/${later}/competitors`]) {
    const p = await ctx.newPage();
    await p.goto(path);
    await expect(p).toHaveURL(/\/login/);
    await p.close();
  }
  for (const [method, path] of [["GET", `/api/audits/${later}/compare?with=${earlier}`], ["GET", `/api/audits/${later}/pages`], ["POST", `/api/audits/${later}/pages/run`], ["GET", `/api/audits/${later}/competitors`], ["POST", "/api/comparisons"]] as const) {
    const r = await ctx.request.fetch(path, { method });
    expect(r.status(), `${method} ${path}`).toBe(401);
  }
  await ctx.close();
});

test("public before and after link: create, no-JS and signed-out view, noindex, revoke gives 404", async ({ page, request, browser, baseURL }) => {
  await page.goto(`/dashboard/audits/compare?a=${earlier}&b=${later}`);
  await page.getByRole("button", { name: "Create a public before and after link" }).click();
  await expect(page.getByText(/Public link:/)).toBeVisible();
  const created = await json(request, baseURL!, "POST", "/api/comparisons", { a: earlier, b: later });
  expect(created.status()).toBe(200); // the same link, not a second one
  const body = await created.json();
  linkId = body.id;
  publicPath = `/r/compare/${body.share.slug}`;

  // Signed out and without JavaScript.
  const ctx = await browser.newContext({ baseURL, javaScriptEnabled: false, storageState: { cookies: [], origins: [] } });
  const pub = await ctx.newPage();
  const res = await pub.goto(publicPath);
  expect(res!.status()).toBe(200);
  expect(res!.headers()["x-robots-tag"]).toContain("noindex");
  await expect(pub.getByRole("heading", { level: 1 })).toContainText("FIXTURE History Dental");
  await expect(pub.getByRole("heading", { name: "Measurements" })).toBeVisible();
  await expect(pub.getByRole("table", { name: "Score history as a table" })).toBeVisible();
  const html = await pub.content();
  expect(html).not.toContain("PRIVATE-NOTE-QA-123");
  expect(html).toMatch(/<meta name="robots" content="noindex, nofollow/);
  await ctx.close();

  for (const w of WIDTHS) {
    const c = await browser.newContext({ baseURL, viewport: { width: w, height: 900 }, storageState: { cookies: [], origins: [] } });
    const p = await c.newPage();
    await p.goto(publicPath);
    await expect(p.locator("main")).toBeVisible();
    await p.waitForLoadState("networkidle");
    await expectNoHorizontalOverflow(p);
    await expectNoAxeViolations(p);
    // The screenshot is served through this link only.
    const img = await c.request.get(`${publicPath}/screenshot?side=after`);
    expect(img.status()).toBe(200);
    await c.close();
  }
});

test("revoked before and after link is a 404 for the page and its screenshot, and cannot be re-enabled", async ({ request, browser, baseURL }) => {
  const r = await json(request, baseURL!, "POST", `/api/comparisons/${linkId}/share`, { action: "revoke" });
  expect(r.status()).toBe(200);
  const c = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
  const p = await c.newPage();
  expect((await p.goto(publicPath))!.status()).toBe(404);
  expect((await c.request.get(`${publicPath}/screenshot?side=after`)).status()).toBe(404);
  expect((await json(request, baseURL!, "PATCH", `/api/comparisons/${linkId}/share`, { enabled: true })).status()).toBe(409);
  // Regenerate gives a working new address and the old one stays dead.
  const regen = await (await json(request, baseURL!, "POST", `/api/comparisons/${linkId}/share`, { action: "regenerate" })).json();
  expect((await p.goto(publicPath))!.status()).toBe(404);
  expect((await p.goto(`/r/compare/${regen.share.slug}`))!.status()).toBe(200);
  publicPath = `/r/compare/${regen.share.slug}`;
  await c.close();
});

test("pages screen: fixture pages, skipped by robots, duplicate groups, start options", async ({ page }) => {
  await page.goto(`/dashboard/audits/${later}/pages`);
  await expect(page.getByRole("heading", { name: /Pages: FIXTURE History Dental/ })).toBeVisible();
  await expect(page.getByText("Skipped by robots.txt")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Duplicate titles and descriptions" })).toBeVisible();
  await expect(page.getByText(/Same title on 2 pages/)).toBeVisible();
  await expect(page.getByRole("radio", { name: /Limited crawl/ })).toBeChecked();
  // Starting over needs an explicit confirmation because it replaces the saved page results.
  const start = page.getByRole("button", { name: "Start over" });
  await expect(start).toBeDisabled();
  await page.getByLabel(/I understand this replaces/).check();
  await expect(start).toBeEnabled();
  await page.getByRole("radio", { name: /Selected pages/ }).check();
  await expect(page.getByLabel("Page addresses, one per line")).toBeVisible();
});

test("extended checks section: run, results, score label, axe", async ({ page }) => {
  await page.goto(`/dashboard/audits/${later}`);
  const section = page.locator('section[aria-labelledby="ext-h"]');
  await expect(section.getByTestId("psi-blocks-desktop")).toBeVisible(); // desktop fixture metrics, labelled lab/field
  await expect(section.getByRole("button", { name: "Run desktop PageSpeed" }).or(section.getByRole("button", { name: "Re-run desktop PageSpeed" }))).toBeVisible();
  // The fixture site is a .test address: the fetch fails, so every HTML check is "Could not verify" with the reason.
  await section.getByRole("button", { name: "Run extended checks" }).click();
  await expect(section.getByTestId("audit-score")).toBeVisible();
  await expect(section.getByText("Audit Desk score (not a Lighthouse score)")).toBeVisible();
  await expect(section.getByText("Could not verify").first()).toBeVisible();
});

test("competitors screen and print view show measured fixture data without business claims", async ({ page }) => {
  await page.goto(`/dashboard/audits/${later}/competitors`);
  await expect(page.getByRole("heading", { name: /Competitors: FIXTURE History Dental/ })).toBeVisible();
  const table = page.getByTestId("competitor-table");
  await expect(table).toContainText("FIXTURE Competitor Dental");
  await expect(table).toContainText("Mobile speed");
  await expect(page.getByLabel("Website address")).toBeVisible();
  await expect(page.getByText(/2 more allowed/)).toBeVisible();
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/revenue growth|more patients|you will win|market share is/i);
  await page.getByRole("link", { name: "Print view" }).click();
  await page.waitForURL(/\/print\/audits\//);
  await expect(page.getByRole("button", { name: "Print or save as PDF" })).toBeVisible();
  await expect(page.getByTestId("competitor-table")).toBeVisible();
  const c = await page.request.get(`/api/audits/${later}/competitors`);
  competitorId = (await c.json()).competitors[0].id;
  expect(competitorId).toBeTruthy();
});

for (const w of WIDTHS) {
  test(`new phase 3 pages fit and pass axe at ${w}px`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: w, height: 900 });
    for (const path of [`/dashboard/audits/${later}`, `/dashboard/audits/${later}/pages`, `/dashboard/audits/compare?a=${earlier}&b=${later}`, `/dashboard/audits/${later}/competitors`, `/print/audits/${later}/competitors`]) {
      await page.goto(path);
      await expect(page.locator("main")).toBeVisible();
      await page.waitForLoadState("networkidle");
      await expectNoHorizontalOverflow(page);
      await expectNoAxeViolations(page);
    }
  });
}
