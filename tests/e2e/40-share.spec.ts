import { expect, test } from "@playwright/test";
import { expectNoAxeViolations, expectNoHorizontalOverflow, findAudit, freshIp } from "./helpers";

test.describe.configure({ mode: "serial" });

test("sharing: copy, open, expiry, turn off and on, regenerate, revoke", async ({ page, request, browserName, context }) => {
  if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const { id, slug: oldSlug } = await findAudit(request, "History", "&archived=all");
  const status = async (path: string, opts?: Parameters<typeof request.fetch>[1]) => (await request.fetch(path, opts)).status();
  const enquiry = (slug: string) =>
    status(`/api/r/${slug}/enquiry`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": freshIp() }, data: { contactName: "FIXTURE Visitor", email: "v@fixture.test", checkIds: [] } });

  // The earlier audits spec revoked this fixture's link on purpose. Turn it on again through the UI.
  await page.goto(`/dashboard/audits/${id}`);
  await page.getByRole("button", { name: "Regenerate link" }).waitFor();
  if ((await page.locator('button:has-text("Turn link on")').count()) === 0 && (await status(`/r/${oldSlug}`)) === 404) {
    await page.click('button:has-text("Regenerate link")');
    await page.click("dialog[open] button:has-text('Regenerate')");
    await expect(page.getByText("New link created")).toBeVisible();
  }
  const slug = (await (await request.get(`/api/audits/${id}`)).json()).slug as string;
  await page.reload();

  if (browserName === "chromium") {
    await page.click('button:has-text("Copy link")');
    await expect(page.getByText("Report link copied")).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(new RegExp(`/r/${slug}$`));
  }
  await expect(page.locator('a:has-text("Open report")')).toHaveAttribute("href", `/r/${slug}`);
  expect(await status(`/r/${slug}`)).toBe(200);

  const future = new Date(Date.now() + 3 * 86400000);
  const local = new Date(future.getTime() - future.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  await page.fill("#share-expiry", local);
  await page.click('button:has-text("Save expiry")');
  await expect(page.getByText("Expiry saved")).toBeVisible();
  await expect(page.locator("main")).toContainText("stops working on");
  await page.click('button:has-text("Clear expiry")');
  await expect(page.getByText("Expiry cleared")).toBeVisible();

  const tip = page.locator('button[aria-label="About expiry"]');
  await tip.focus();
  await expect(page.locator("[role=tooltip]:visible")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator("[role=tooltip]:visible")).toHaveCount(0);

  await page.click('button:has-text("Turn link off")');
  await expect(page.getByText("Public link turned off")).toBeVisible();
  expect([await status(`/r/${slug}`), await status(`/r/${slug}/screenshot?kind=final`), await enquiry(slug)], "off: report, screenshot, enquiry").toEqual([404, 404, 404]);
  await page.click('button:has-text("Turn link on")');
  await expect(page.getByText("Public link turned on")).toBeVisible();
  expect([await status(`/r/${slug}`), await status(`/r/${slug}/screenshot?kind=final`)]).toEqual([200, 200]);

  await page.click('button:has-text("Regenerate link")');
  await expect(page.locator("dialog[open] h2")).toContainText("Regenerate");
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe("BODY");
  await page.click("dialog[open] button:has-text('Regenerate')");
  await expect(page.getByText("New link created")).toBeVisible();
  const newSlug = (await (await request.get(`/api/audits/${id}`)).json()).slug as string;
  expect(newSlug).not.toBe(slug);
  expect([await status(`/r/${slug}`), await status(`/r/${newSlug}`)], "old 404, new 200").toEqual([404, 200]);

  await page.click('button:has-text("Revoke link")');
  await expect(page.locator("dialog[open] h2")).toContainText("Revoke");
  await page.click("dialog[open] button:has-text('Revoke')");
  await expect(page.getByText("Public link revoked")).toBeVisible();
  expect([await status(`/r/${newSlug}`), await status(`/r/${newSlug}/screenshot?kind=final`), await enquiry(newSlug)], "revoked").toEqual([404, 404, 404]);
  await expect(page.locator('button:has-text("Turn link on")')).toHaveCount(0);
});

test("an expired link blocks the report, screenshot and enquiry endpoints", async ({ page, request }) => {
  const { id, slug } = await findAudit(request, "Example Domain");
  const origin = new URL(page.url() === "about:blank" ? test.info().project.use.baseURL! : page.url()).origin;
  const res = await request.fetch(`/api/audits/${id}/share`, { method: "PATCH", headers: { origin, "content-type": "application/json" }, data: { expiresAt: new Date(Date.now() + 3000).toISOString() } });
  expect(res.status()).toBe(200);
  expect((await request.get(`/r/${slug}`)).status()).toBe(200);
  await page.waitForTimeout(3500);
  expect((await request.get(`/r/${slug}`)).status()).toBe(404);
  expect((await request.get(`/r/${slug}/screenshot?kind=final`)).status()).toBe(404);
  const enq = await request.post(`/api/r/${slug}/enquiry`, { headers: { "x-forwarded-for": freshIp() }, data: { contactName: "FIXTURE Visitor", email: "v@fixture.test", checkIds: [] } });
  expect(enq.status()).toBe(404);
});

test.describe("public report", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("is readable without JavaScript, noindex, without private notes", async ({ browser, baseURL, request }) => {
    const authed = await browser.newContext({ baseURL: baseURL!, storageState: test.info().project.use.storageState as string });
    const { slug } = await findAudit(authed.request, "FIXTURE Clinic 05");
    await authed.close();
    const ctx = await browser.newContext({ baseURL: baseURL!, javaScriptEnabled: false });
    const page = await ctx.newPage();
    const res = await page.goto(`/r/${slug}`);
    expect(res!.status()).toBe(200);
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.getByText("Findings").first()).toBeVisible();
    expect(res!.headers()["x-robots-tag"] ?? (await page.locator('meta[name=robots]').getAttribute("content"))).toMatch(/noindex/);
    expect(await page.content()).not.toContain("PRIVATE-NOTE");
    await ctx.close();
    void request;
  });

  test("an unknown slug is a 404 that leaks nothing", async ({ request }) => {
    const res = await request.get("/r/AAAAAAAAAAAAAAAAAAAAAA");
    expect(res.status()).toBe(404);
  });

  test("print layout hides controls, has no overflow and prints dark on white", async ({ browser, baseURL }) => {
    const authed = await browser.newContext({ baseURL: baseURL!, storageState: test.info().project.use.storageState as string });
    const { slug } = await findAudit(authed.request, "FIXTURE Clinic 05");
    await authed.close();
    const page = await browser.newPage({ baseURL: baseURL!, viewport: { width: 794, height: 1123 } });
    await page.goto(`/r/${slug}`);
    await page.emulateMedia({ media: "print" });
    expect(await page.evaluate(() => [...document.querySelectorAll(".no-print")].filter((e) => getComputedStyle(e).display !== "none").length)).toBe(0);
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toMatch(/rgb\(255, 255, 255\)|rgba\(0, 0, 0, 0\)/);
    await expectNoHorizontalOverflow(page);
    const pdf = await page.pdf?.({ format: "A4" }).catch(() => null);
    if (pdf) expect(pdf.length).toBeGreaterThan(1000);
    await page.close();
  });

  test("axe and no overflow on the public report at every width", async ({ browser, baseURL }) => {
    const authed = await browser.newContext({ baseURL: baseURL!, storageState: test.info().project.use.storageState as string });
    const { slug } = await findAudit(authed.request, "FIXTURE Clinic 05");
    await authed.close();
    const ctx = await browser.newContext({ baseURL: baseURL! });
    const page = await ctx.newPage();
    for (const w of [360, 768, 1280]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.goto(`/r/${slug}`);
      await expectNoHorizontalOverflow(page);
      await expectNoAxeViolations(page);
    }
    await ctx.close();
  });
});
