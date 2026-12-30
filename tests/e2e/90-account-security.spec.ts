import { expect, test } from "@playwright/test";
import { PASSWORD, SECURITY_EMAIL, login } from "./helpers";

// Uses the second fixture account, so the shared signed-in session of the other specs is never invalidated.
// A distinct client IP keeps it clear of the login rate limit used by the other specs.
test.use({ storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { "x-forwarded-for": "10.0.2.1" } });
test.describe.configure({ mode: "serial" });

const NEW_PASSWORD = "Fixture-new-passphrase-9";

test("password change without JavaScript: clean URL, other sessions signed out, restore", async ({ browser, baseURL }) => {
  const other = await browser.newContext({ baseURL: baseURL!, extraHTTPHeaders: { "x-forwarded-for": "10.0.2.1" } });
  const op = await other.newPage();
  await login(op, { email: SECURITY_EMAIL });

  const ctx = await browser.newContext({ baseURL: baseURL!, javaScriptEnabled: false, extraHTTPHeaders: { "x-forwarded-for": "10.0.2.1" } });
  const p = await ctx.newPage();
  const urls: string[] = [];
  p.on("request", (r) => urls.push(r.url()));
  p.on("framenavigated", (f) => urls.push(f.url()));
  await p.goto("/login");
  await p.fill("input[name=email]", SECURITY_EMAIL);
  await p.fill("input[name=password]", PASSWORD);
  await Promise.all([p.waitForURL((u) => u.pathname === "/dashboard"), p.click("button")]);
  await p.goto("/dashboard/settings/account");
  await p.fill("#currentPassword", PASSWORD);
  await p.fill("#newPassword", NEW_PASSWORD);
  await p.fill("#confirmPassword", NEW_PASSWORD);
  await Promise.all([p.waitForURL(/password=ok/), p.click('button:has-text("Change password")')]);
  expect(new URL(p.url()).pathname + new URL(p.url()).search).toBe("/dashboard/settings/account?password=ok");
  await expect(p.locator("[role=status]:has-text('Password changed')")).toHaveCount(1);
  expect(urls.filter((u) => [PASSWORD, NEW_PASSWORD].some((s) => decodeURIComponent(u).includes(s)))).toEqual([]);
  await p.goto("/dashboard");
  expect(new URL(p.url()).pathname, "this browser stays signed in").toBe("/dashboard");
  expect((await op.request.get("/api/audits")).status(), "the other browser is signed out").toBe(401);
  await other.close();
  await ctx.close();

  // Restore the fixture password with a fresh JS session and sign out all other sessions.
  const c2 = await browser.newContext({ baseURL: baseURL!, extraHTTPHeaders: { "x-forwarded-for": "10.0.2.1" } });
  const q = await c2.newPage();
  await login(q, { email: SECURITY_EMAIL, password: NEW_PASSWORD });
  await q.goto("/dashboard/settings/account");
  await q.fill("#currentPassword", NEW_PASSWORD);
  await q.fill("#newPassword", PASSWORD);
  await q.fill("#confirmPassword", PASSWORD);
  await q.click('button:has-text("Change password")');
  await expect(q.getByText("Password changed").first()).toBeVisible();

  const c3 = await browser.newContext({ baseURL: baseURL!, extraHTTPHeaders: { "x-forwarded-for": "10.0.2.1" } });
  const r = await c3.newPage();
  await login(r, { email: SECURITY_EMAIL });
  await q.click('button:has-text("Log out other sessions")');
  await expect(q.getByText("Done: Every other session was signed out.", { exact: true })).toBeVisible();
  expect((await r.request.get("/api/audits")).status()).toBe(401);
  expect((await q.request.get("/api/audits")).status()).toBe(200);
  await c2.close();
  await c3.close();
});
