import { expect, test } from "@playwright/test";
import { PASSWORD, EMAIL, expectNoAxeViolations, expectNoHorizontalOverflow, login } from "./helpers";

// These tests sign in on their own. A distinct client IP keeps them clear of the setup project's login limit.
test.use({ storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { "x-forwarded-for": "10.0.1.1" } });

const SECRETS = [PASSWORD, "wrong-password-xyz", EMAIL];
function watchUrls(page: import("@playwright/test").Page) {
  const urls: string[] = [];
  page.on("request", (r) => urls.push(r.url()));
  page.on("framenavigated", (f) => urls.push(f.url()));
  return () => {
    expect(urls.length).toBeGreaterThan(0);
    const leaked = urls.filter((u) => SECRETS.some((s) => decodeURIComponent(u).includes(s)));
    expect(leaked, "URLs containing a credential").toEqual([]);
  };
}

test.describe("login without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("wrong password shows an error and a clean URL, then the right one signs in", async ({ page }) => {
    const check = watchUrls(page);
    await page.goto("/login");
    await page.fill("input[name=email]", EMAIL);
    await page.fill("input[name=password]", "wrong-password-xyz");
    await Promise.all([page.waitForURL(/error=invalid/), page.click("button")]);
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe("/login?error=invalid");
    await expect(page.locator("[role=alert]")).toHaveText("Invalid email or password");
    await page.fill("input[name=email]", EMAIL);
    await page.fill("input[name=password]", PASSWORD);
    await Promise.all([page.waitForURL((u) => u.pathname === "/dashboard"), page.click("button")]);
    expect(new URL(page.url()).search).toBe("");
    check();
  });
});

test("login with JavaScript keeps credentials out of every URL and honours a safe next", async ({ page }) => {
  const check = watchUrls(page);
  await login(page, { next: "/dashboard/audits?status=failed" });
  expect(page.url()).toBe(new URL("/dashboard/audits?status=failed", page.url()).href);
  check();
});

test("an external next target is ignored", async ({ page }) => {
  await login(page, { next: "https://evil.example/" });
  expect(new URL(page.url()).pathname).toBe("/dashboard");
  expect(new URL(page.url()).origin).toBe(new URL(test.info().project.use.baseURL!).origin);
});

test("private pages and APIs refuse a visitor without a session", async ({ page, request }) => {
  await page.goto("/dashboard/audits");
  expect(page.url()).toContain("/login");
  for (const path of ["/api/audits", "/api/leads", "/api/notifications", "/api/settings/agency", "/api/settings/health"]) {
    expect((await request.get(path)).status(), path).toBe(401);
  }
});

test("every state-changing private API refuses another origin", async ({ page }) => {
  await login(page, { next: "/dashboard" });
  const id = "0123456789abcdef01234567";
  const calls: [string, string][] = [
    ["POST", "/api/audits"], ["POST", "/api/audits/bulk"], ["PATCH", `/api/audits/${id}`], ["DELETE", `/api/audits/${id}`], ["POST", `/api/audits/${id}/rerun`],
    ["POST", `/api/audits/${id}/speed`], ["PATCH", `/api/audits/${id}/share`], ["POST", `/api/audits/${id}/share`], ["PATCH", `/api/leads/${id}`], ["POST", `/api/leads/${id}/draft`],
    ["POST", "/api/notifications/read"], ["PATCH", "/api/settings/account"], ["POST", "/api/settings/password"], ["POST", "/api/settings/sessions"],
    ["PUT", "/api/settings/agency"], ["PUT", "/api/settings/branding"], ["POST", "/api/settings/branding/logo"], ["DELETE", "/api/settings/branding/logo"],
    ["PUT", "/api/settings/notifications"], ["POST", "/api/settings/health/test"],
  ];
  for (const [method, path] of calls) {
    const res = await page.request.fetch(path, { method, headers: { origin: "https://evil.example", "content-type": "application/json" }, data: {} });
    expect(res.status(), `${method} ${path}`).toBe(403);
  }
});

test("login page has no axe violations and no overflow at 360 px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/login");
  await expectNoHorizontalOverflow(page);
  await expectNoAxeViolations(page);
  await page.goto("/login?error=invalid");
  await expectNoAxeViolations(page);
});

test("logout ends the session", async ({ page }) => {
  await login(page);
  await page.getByRole("button", { name: /account|menu/i }).first().click();
  await page.getByRole("button", { name: /log ?out|sign ?out/i }).click();
  await page.waitForURL(/\/login/);
  expect((await page.request.get("/api/audits")).status()).toBe(401);
});

test("an expired session shows the sign-in dialog on the next action", async ({ page, context }) => {
  await login(page);
  await page.goto("/dashboard/audits");
  await context.clearCookies();
  await page.locator('button[aria-label^="Actions for"]:visible').first().click();
  await page.getByRole("button", { name: "Archive" }).click();
  await page.locator("dialog[open] button:has-text('Archive')").click();
  const dlg = page.locator("dialog[open]:has-text('Your session has ended')");
  await expect(dlg).toBeVisible();
  await expectNoAxeViolations(page);
  expect(await dlg.locator("a:has-text('Sign in again')").getAttribute("href")).toMatch(/^\/login\?next=%2Fdashboard%2Faudits/);
});
