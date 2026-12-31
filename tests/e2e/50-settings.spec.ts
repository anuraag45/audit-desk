import { deflateSync } from "node:zlib";
import { expect, test } from "@playwright/test";
import { expectNoAxeViolations, expectNoHorizontalOverflow, findAudit } from "./helpers";

test.describe.configure({ mode: "serial" });

// A real PNG (solid colour) built here. FIXTURE logo, not a real brand.
function makePng(w: number, h: number, rgb: [number, number, number]) {
  const crcT = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const x of buf) c = crcT[(c ^ x) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (t: string, d: Buffer) => {
    const l = Buffer.alloc(4);
    l.writeUInt32BE(d.length);
    const td = Buffer.concat([Buffer.from(t), d]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([l, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => rgb).flat())]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const upload = (name: string, mimeType: string, buffer: Buffer) => ({ name, mimeType, buffer });

const SETTINGS_PAGES: [string, string][] = [
  ["/dashboard/settings/account", "Change password"],
  ["/dashboard/settings/agency", "Save agency profile"],
  ["/dashboard/settings/branding", "Preview of the report header and footer"],
  ["/dashboard/settings/notifications", "Tell me about"],
  ["/dashboard/settings/health", "MongoDB"],
  ["/dashboard/notifications", "Notifications"],
];

for (const w of [360, 768, 1280]) {
  test(`settings and notification pages: no overflow, no axe violations at ${w}px`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: 900 });
    for (const [path, ready] of SETTINGS_PAGES) {
      await page.goto(path);
      await page.getByText(ready).first().waitFor();
      await expectNoHorizontalOverflow(page);
      await expectNoAxeViolations(page);
    }
  });
}

test("display name persists and shows in the account menu; unsaved changes warn", async ({ page }) => {
  await page.goto("/dashboard/settings/account");
  await page.waitForLoadState("networkidle");
  await page.fill("#displayName", "QA Owner");
  await expect(page.locator("#displayName")).toHaveValue("QA Owner");
  await page.click('button:has-text("Save display name")');
  await expect(page.getByText("Display name saved").first()).toBeVisible();
  await expect(page.locator('header button:has-text("QA Owner")')).toHaveCount(1);
  await page.waitForLoadState("networkidle");
  await page.reload();
  await expect(page.locator("#displayName")).toHaveValue("QA Owner");
  await expect(page.locator('header button:has-text("QA Owner")')).toHaveCount(1);
  await page.fill("#newPassword", "abc");
  await expect(page.locator("#pw-strength")).toContainText("Too short");
  await expect(page.locator("#newPassword")).toHaveAttribute("type", "password");
  await page.check("text=Show passwords");
  await expect(page.locator("#newPassword")).toHaveAttribute("type", "text");
  await page.uncheck("text=Show passwords");
  await page.fill("#currentPassword", "not-the-password");
  await page.fill("#newPassword", "Another-fixture-passphrase-1");
  await page.fill("#confirmPassword", "Another-fixture-passphrase-1");
  await page.click('button:has-text("Change password")');
  await expect(page.getByText("Current password is incorrect").first()).toBeVisible();
  let msg = "";
  page.once("dialog", (d) => {
    msg = d.message();
    void d.dismiss();
  });
  await page.click('nav[aria-label=Main] a:has-text("Leads")');
  expect(msg).toContain("unsaved");
});

test("agency profile: validation, save and persistence", async ({ page }, testInfo) => {
  let loadScripts!: () => void;
  const scriptsReady = new Promise<void>((resolve) => { loadScripts = resolve; });
  await page.route("**/_next/static/**/*.js", async (route) => { await scriptsReady; await route.continue(); });
  await page.goto("/dashboard/settings/agency", { waitUntil: "commit" });
  try {
    await page.fill("#email", "not-an-email");
  } finally {
    loadScripts();
  }
  const agencyName = testInfo.repeatEachIndex ? `Fixture Web Studio ${testInfo.repeatEachIndex}` : "Fixture Web Studio";
  await page.click('button:has-text("Save agency profile")');
  await expect(page.locator("#email-error")).toBeVisible();
  await page.fill("#name", agencyName);
  await page.fill("#email", "hello@fixture-studio.example");
  await page.fill("#website", "https://fixture-studio.example");
  await page.fill("#phone", "+1 555 010 2000");
  await page.selectOption("#currency", "GBP");
  await page.selectOption("#timeZone", "Europe/London");
  await page.click('button:has-text("Save agency profile")');
  await expect(page.getByText("Agency profile saved").first()).toBeVisible();
  await page.reload();
  await expect(page.locator("#name")).toHaveValue(agencyName);
  await expect(page.locator("#timeZone")).toHaveValue("Europe/London");
});

test("report branding: upload checks, colour contrast, live preview, public report and no-JS", async ({ page, request, browser, baseURL }) => {
  const { slug } = await findAudit(request, "FIXTURE Clinic 07");
  const before = await (await request.get(`/r/${slug}`)).text();
  expect(before).not.toContain("brand-header");
  expect(before).not.toContain("brand-footer");

  await page.goto("/dashboard/settings/branding");
  const bad: [string, ReturnType<typeof upload>][] = [
    ["SVG", upload("logo.svg", "image/svg+xml", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'))],
    ["HTML renamed .png", upload("fake.png", "image/png", Buffer.from("<html><script>alert(1)</script></html>"))],
    ["over 200 KB", upload("big.png", "image/png", Buffer.concat([makePng(10, 10, [1, 2, 3]), Buffer.alloc(210 * 1024)]))],
  ];
  for (const [why, file] of bad) {
    await page.setInputFiles("#logo", file);
    await page.click('button:has-text("Upload logo")');
    await expect(page.locator("form [role=alert]").first(), `rejected: ${why}`).toBeVisible();
  }
  await page.setInputFiles("#logo", upload("logo.png", "image/png", makePng(120, 48, [0, 111, 134])));
  await page.click('button:has-text("Upload logo")');
  await expect(page.getByText("Logo uploaded").first()).toBeVisible();
  const logo = await request.get("/api/branding/logo");
  expect(logo.status()).toBe(200);
  expect(logo.headers()["content-type"]).toBe("image/png");
  expect(logo.headers()["x-content-type-options"]).toBe("nosniff");

  await page.fill("#primaryColor", "#ffff00");
  await page.fill("#displayName", "Fixture Web Studio");
  await page.click('button:has-text("Save report branding")');
  await expect(page.locator("#primaryColor-error")).toContainText("too light");
  await page.fill("#primaryColor", "#006f86");
  await page.fill("#introduction", "Thanks for your time. This audit was prepared for you.");
  await page.fill("#contactLines", "hello@fixture-studio.example\n+1 555 010 2000");
  await page.fill("#footer", "Fixture Web Studio, 1 Example Street.");
  await page.fill("#ctaLabel", "Book a call");
  await page.fill("#ctaUrl", "https://fixture-studio.example/book");
  await expect(page.locator('[data-testid=brand-preview]:has-text("Book a call")')).toHaveCount(1);
  await page.click('button:has-text("Save report branding")');
  await expect(page.getByText("Report branding saved").first()).toBeVisible();

  const ctx = await browser.newContext({ baseURL: baseURL! });
  const pub = await ctx.newPage();
  await pub.goto(`/r/${slug}`);
  await expect(pub.locator("[data-testid=brand-header]")).toHaveCount(1);
  await expect(pub.locator("[data-testid=brand-footer]")).toHaveCount(1);
  expect(await pub.locator("[data-testid=brand-header] img").evaluate((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0)).toBe(true);
  await expect(pub.locator("h1")).toHaveCount(1);
  for (const w of [360, 1280]) {
    await pub.setViewportSize({ width: w, height: 900 });
    await expectNoHorizontalOverflow(pub);
    await expectNoAxeViolations(pub);
  }
  expect(await (await request.get(`/r/${slug}`)).text()).toContain("noindex");
  await ctx.close();
  const nj = await browser.newContext({ baseURL: baseURL!, javaScriptEnabled: false });
  const np = await nj.newPage();
  await np.goto(`/r/${slug}`);
  await expect(np.locator("[data-testid=brand-footer]")).toHaveCount(1);
  await nj.close();
});

test("API health: live MongoDB status, the quota label, keys never shown", async ({ page }) => {
  await page.goto("/dashboard/settings/health");
  await page.getByText("MongoDB").first().waitFor();
  const t = await page.locator("main").innerText();
  expect(t).toContain("Connected");
  expect(t).toContain("This is not your provider quota");
  expect(t).toContain("Not configured");
  expect(t).not.toMatch(/AIza|key=/i);
  await expect(page.locator('button:has-text("Test Gemini connection")')).toBeDisabled();
});
