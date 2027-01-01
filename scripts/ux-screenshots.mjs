// Captures the UX case study before/after screenshots from a running e2e fixture server (FIXTURE data only).
// Usage: node scripts/ux-screenshots.mjs <before|after> [baseUrl]
// Start the server first: npx tsx scripts/e2e-server.ts 3211 27655 (needs `npm run build`).
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const label = process.argv[2];
if (label !== "before" && label !== "after") throw new Error("first argument must be before or after");
const base = process.argv[3] ?? "http://127.0.0.1:3211";
const out = path.resolve("docs/ux/screenshots");
fs.mkdirSync(out, { recursive: true });
const ip = `10.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}.7`;

const browser = await chromium.launch();
const sizes = [["1280", { width: 1280, height: 800 }], ["360", { width: 360, height: 800 }]];

for (const [name, viewport] of sizes) {
  const ctx = await browser.newContext({ viewport, baseURL: base, extraHTTPHeaders: { "x-forwarded-for": ip } });
  const page = await ctx.newPage();

  // Login: default state, then the server cannot be reached.
  await page.goto("/login");
  await page.screenshot({ path: `${out}/login-${label}-${name}.png` });
  await page.route("**/api/auth/login", (r) => r.abort());
  await page.fill("input[name=email]", "e2e@example.test");
  await page.fill("input[name=password]", "wrong-password-value");
  await page.click("button");
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/login-offline-${label}-${name}.png` });
  await page.unroute("**/api/auth/login");

  // Sign in for real to find a fixture report slug.
  await page.goto("/login");
  await page.fill("input[name=email]", "e2e@example.test");
  await page.fill("input[name=password]", "e2e-fixture-password-123456");
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login")), page.click("button")]);
  const list = await (await ctx.request.get("/api/audits?q=" + encodeURIComponent("FIXTURE Clinic 08"))).json();
  const detail = await (await ctx.request.get(`/api/audits/${list.items[0].id}`)).json();

  // Public report fix plan: the enquiry request fails (network), then is refused as not found.
  const pub = await browser.newContext({ viewport, baseURL: base });
  const rp = await pub.newPage();
  await rp.goto(`/r/${detail.slug}`);
  await rp.waitForLoadState("networkidle");
  const plan = rp.getByRole("heading", { name: /fix plan|Questions about/ }).locator("xpath=ancestor::section[1]");
  await plan.scrollIntoViewIfNeeded();
  await rp.fill("input[name=contactName]", "FIXTURE Visitor");
  await rp.fill("input[name=email]", "v@fixture.test");
  for (const [tag, handler] of [
    ["enquiry-offline", (r) => r.abort()],
    ["enquiry-expired", (r) => r.fulfill({ status: 404, contentType: "application/json", body: '{"error":"Not found"}' })],
  ]) {
    await rp.route("**/api/r/*/enquiry", handler);
    await rp.getByRole("button", { name: /Send my enquiry/ }).click();
    await rp.getByRole("alert").waitFor();
    await plan.screenshot({ path: `${out}/${tag}-${label}-${name}.png` });
    await rp.unroute("**/api/r/*/enquiry");
  }
  await pub.close();
  await ctx.close();
}
await browser.close();
