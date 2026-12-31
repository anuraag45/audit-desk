import { chromium, expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { expectNoAxeViolations, expectNoHorizontalOverflow } from "./helpers";

// Phase 3 part C: report variants and A4 print, scheduled re-audits, analytics. FIXTURE data from scripts/e2e-seed.ts.
// Each engine checks the print stylesheet. Playwright exposes PDF output only in Chromium.
let printer: Browser | undefined;
test.afterAll(async () => {
  await printer?.close();
  printer = undefined;
});

async function renderPdf(page: Page, options: Parameters<Page["pdf"]>[0]) {
  if (page.context().browser()?.browserType().name() === "chromium") return page.pdf(options);
  printer ??= await chromium.launch();
  const printPage = await printer.newPage({
    storageState: await page.context().storageState(),
    ignoreHTTPSErrors: page.url().startsWith("https://127.0.0.1:"),
  });
  try {
    if (page.url() === "about:blank") await printPage.setContent(await page.content());
    else {
      await printPage.goto(page.url(), { waitUntil: "networkidle" });
      expect(printPage.url()).toBe(page.url());
    }
    await printPage.emulateMedia({ media: "print" });
    return await printPage.pdf(options);
  } finally {
    await printPage.close();
  }
}
test.describe.configure({ mode: "serial" });

const WIDTHS = [360, 768, 1280] as const;
const CRON_SECRET = "e2e-cron-secret-0123456789"; // set by scripts/e2e-server.ts, a fixture value
let later = "";
let publicPath = "";
let compareLink = "";

const api = (request: APIRequestContext, baseURL: string, method: string, path: string, data?: object) =>
  request.fetch(path, { method, headers: { origin: new URL(baseURL).origin, "content-type": "application/json" }, data });

const pdfPages = (buf: Buffer) => (buf.toString("latin1").match(/\/Type\s*\/Page(?![A-Za-z])/g) ?? []).length;
const report = (label: string, n: number) => console.log(`PDF pages (A4, Chromium): ${label} = ${n}`);

/** A4 PDF through the print stylesheet. margins come from the page's own @page rule. */
async function printPdf(page: Page, path: string, ranges?: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
  await page.emulateMedia({ media: "print" });
  return renderPdf(page, { format: "A4", printBackground: true, preferCSSPageSize: true, ...(ranges ? { pageRanges: ranges } : {}) });
}

/** Heuristic for a blank page: a one-page PDF with real content is clearly bigger than the same PDF of an empty page. */
async function blankSize(page: Page) {
  await page.goto("about:blank");
  await page.setContent("<html><body></body></html>");
  await page.emulateMedia({ media: "print" });
  return (await renderPdf(page, { format: "A4" })).length;
}

async function noBlankPages(page: Page, path: string, count: number, floor: number) {
  for (let i = 1; i <= count; i++) {
    const one = await printPdf(page, path, String(i));
    expect(pdfPages(one), `${path} page ${i} is one page`).toBe(1);
    expect(one.length, `${path} page ${i} looks blank (size ${one.length}, empty page ${floor})`).toBeGreaterThan(floor + 1200);
  }
}

/** In print media nothing may be wider than A4, no image taller than 90 mm, and no control may be visible. The existing report's step headers (aria-expanded) and the X-ray pin rows are buttons that carry printed content, so they are not counted as controls. */
async function expectPrintClean(page: Page, path: string) {
  await page.setViewportSize({ width: 794, height: 1123 }); // A4 at 96 dpi
  await page.goto(path);
  await page.waitForLoadState("networkidle");
  await page.emulateMedia({ media: "print" });
  const r = await page.evaluate(() => {
    const over = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const tallImages = [...document.images].filter((i) => i.getBoundingClientRect().height > 90 * 3.7795 + 2).map((i) => i.src);
    const wide = [...document.querySelectorAll("main *")].filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1 && getComputedStyle(e).display !== "none").slice(0, 3).map((e) => `${e.tagName}.${e.className}`.slice(0, 80));
    const controls = [...document.querySelectorAll("button:not([aria-expanded]), form, input, select, textarea, [role=checkbox]")].filter((e) => !e.closest(".xray-rack") && getComputedStyle(e).display !== "none" && e.getBoundingClientRect().height > 0).map((e) => `${e.tagName} "${(e.textContent ?? "").trim().slice(0, 40)}" in ${e.closest("section, form, header")?.className?.toString().slice(0, 50)}`);
    return { over, tallImages, wide, controls };
  });
  expect(r.over, "horizontal overflow in print").toBeLessThanOrEqual(0);
  expect(r.tallImages, "images over 90 mm").toEqual([]);
  expect(r.wide, "elements wider than the page").toEqual([]);
  expect(r.controls, "visible controls in print").toEqual([]);
}

const signedOut = (browser: Browser, baseURL: string, extra: object = {}) => browser.newContext({ baseURL, storageState: { cookies: [], origins: [] }, ...extra });

test.beforeAll(async ({ request, baseURL }) => {
  const res = await request.get("/api/audits?q=FIXTURE%20History%20Dental");
  const items = (await res.json()).items as { id: string; createdAt: string }[];
  later = [...items].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[1].id;
  // 30-audits revokes the public link of this audit, so make a fresh working one (regenerate gives a new address; the old one stays dead).
  const regen = await api(request, baseURL!, "POST", `/api/audits/${later}/share`, { action: "regenerate" });
  expect(regen.status()).toBe(200);
  const detail = await (await request.get(`/api/audits/${later}`)).json();
  publicPath = `/r/${detail.slug}`;
  expect((await request.get(publicPath)).status(), "regenerated public report is reachable").toBe(200);
  // Agency contacts and CTA for the report (set through the app's own settings API).
  expect((await api(request, baseURL!, "PUT", "/api/settings/agency", { name: "FIXTURE Agency", contactPerson: "Pat Fixture", email: "hello@agency.example.test", phone: "+1 555 0100", whatsapp: "", website: "https://agency.example.test", address: "", signature: "", currency: "USD", timeZone: "UTC" })).status()).toBe(200);
  expect((await api(request, baseURL!, "PUT", "/api/settings/branding", { primaryColor: "", secondaryColor: "", displayName: "FIXTURE Agency", contactLines: ["Open Monday to Friday"], footer: "", introduction: "Thank you for your time.", ctaLabel: "Book a call", ctaUrl: "https://agency.example.test/book" })).status()).toBe(200);
  // Deal values in three currencies on leads this spec creates (earlier specs may have changed or removed the seeded ones).
  const set = [["won", 2000, "USD"], ["won", 3000, "USD"], ["lost", 500, "EUR"], ["contacted", 750, "GBP"], ["negotiation", 900, "EUR"], ["qualified", 1200, "USD"]] as const;
  for (const [i, [status, dealValue, currency]] of set.entries()) {
    const r = await api(request, baseURL!, "POST", "/api/leads", { businessName: `FIXTURE Money ${i + 1}`, contactName: `Money ${i + 1}`, email: `money${i + 1}@fixture.example.test`, status, dealValue, currency, auditId: later });
    expect(r.status(), `lead ${i}`).toBe(201);
  }
});

test("public report: new sections, server rendered without JavaScript, no private data, noindex", async ({ browser, baseURL }) => {
  const ctx = await signedOut(browser, baseURL!, { javaScriptEnabled: false });
  const page = await ctx.newPage();
  const res = await page.goto(publicPath);
  expect(res!.status()).toBe(200);
  expect(res!.headers()["x-robots-tag"]).toContain("noindex");
  for (const name of ["Executive summary", "About this business", "Key findings", "Results by category", "Speed and quality metrics", "Page findings", "Suggested next steps", "Contact"]) await expect(page.getByRole("heading", { name, exact: true }), name).toBeVisible();
  await expect(page.getByTestId("contacts")).toContainText("hello@agency.example.test");
  await expect(page.getByRole("link", { name: "Book a call" }).first()).toHaveAttribute("href", "https://agency.example.test/book");
  const html = await page.content();
  for (const secret of ["PRIVATE-NOTE-QA-123", "Internal only", "2000", "3000 USD", "estimatedValue", "dealValue"]) expect(html, secret).not.toContain(secret);
  expect(html).toMatch(/<meta name="robots" content="noindex, nofollow/);
  // The existing parts are still there.
  await expect(page.getByRole("heading", { name: "Findings", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: /AI crawler access/ })).toBeVisible();
  await ctx.close();
});

test("summary variant: one page, only summary parts, no controls", async ({ browser, baseURL }) => {
  const ctx = await signedOut(browser, baseURL!);
  const page = await ctx.newPage();
  await page.goto(`${publicPath}?variant=summary`);
  await expect(page.locator("article[data-variant=summary]")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Executive summary" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Results by category" })).toHaveCount(0);
  const pdf = await printPdf(page, `${publicPath}?variant=summary`);
  report("summary", pdfPages(pdf));
  expect(pdfPages(pdf), "summary prints on one A4 page").toBe(1);
  await expectPrintClean(page, `${publicPath}?variant=summary`);
  await ctx.close();
});

test("full public report prints on A4: cover page, no blank pages, no clipping, no huge images, no controls", async ({ browser, baseURL }) => {
  test.setTimeout(180_000);
  const ctx = await signedOut(browser, baseURL!);
  const page = await ctx.newPage();
  const empty = await blankSize(page);
  const pdf = await printPdf(page, publicPath);
  const n = pdfPages(pdf);
  report("public full report", n);
  expect(n, "cover plus content").toBeGreaterThanOrEqual(3);
  expect(n, "no runaway page count").toBeLessThanOrEqual(14);
  await noBlankPages(page, publicPath, n, empty);
  await expectPrintClean(page, publicPath);
  // The cover is print only.
  await page.emulateMedia({ media: "screen" });
  await page.goto(publicPath);
  await expect(page.getByTestId("report-cover")).toBeHidden();
  await ctx.close();
});

test("internal report: needs a session, shows private notes and labelled estimates, prints on A4", async ({ page, request, browser, baseURL }) => {
  test.setTimeout(180_000);
  const path = `/print/audits/${later}/report`;
  const anon = await signedOut(browser, baseURL!);
  const p = await anon.newPage();
  await p.goto(path);
  await expect(p).toHaveURL(/\/login/);
  expect((await anon.request.get(`/api/audits/${later}/screenshot`)).status()).toBe(401);
  await anon.close();

  await page.goto(path);
  await expect(page.getByTestId("internal-panel")).toContainText("PRIVATE-NOTE-QA-123");
  await expect(page.getByTestId("internal-panel")).toContainText("Estimate, not revenue");
  await expect(page.getByRole("button", { name: "Print or save as PDF" })).toBeVisible();
  expect((await request.get(`/api/audits/${later}/screenshot`)).status()).toBe(200);
  const empty = await blankSize(page);
  const pdf = await printPdf(page, path);
  const n = pdfPages(pdf);
  report("internal report", n);
  expect(n).toBeGreaterThanOrEqual(2);
  expect(n).toBeLessThanOrEqual(14);
  await noBlankPages(page, path, n, empty);
  await expectPrintClean(page, path);
  // The public report of the same audit never has it.
  const pub = await request.get(publicPath);
  expect(await pub.text()).not.toContain("PRIVATE-NOTE-QA-123");
});

test("before/after public page and competitor print view print on A4", async ({ page, request, browser, baseURL }) => {
  test.setTimeout(180_000);
  const items = (await (await request.get("/api/audits?q=FIXTURE%20History%20Dental")).json()).items as { id: string; createdAt: string }[];
  const [a, b] = [...items].sort((x, y) => x.createdAt.localeCompare(y.createdAt));
  const created = await (await api(request, baseURL!, "POST", "/api/comparisons", { a: a.id, b: b.id })).json();
  compareLink = `/r/compare/${created.share.slug}`;
  const anon = await signedOut(browser, baseURL!);
  const p = await anon.newPage();
  const empty = await blankSize(p);
  for (const path of [compareLink, `/print/audits/${later}/competitors`]) {
    const ctx = path.startsWith("/r/") ? anon : (await browser.newContext({ baseURL, storageState: await page.context().storageState() }));
    const pg = path.startsWith("/r/") ? p : await ctx.newPage();
    const pdf = await printPdf(pg, path);
    const n = pdfPages(pdf);
    report(path.replace(/\/[A-Za-z0-9_-]{22}/, "/<link>").replace(/[a-f0-9]{24}/, "<id>"), n);
    expect(n, path).toBeGreaterThanOrEqual(1);
    expect(n, path).toBeLessThanOrEqual(8);
    await noBlankPages(pg, path, n, empty);
    await expectPrintClean(pg, path);
    if (!path.startsWith("/r/")) await ctx.close();
  }
  // The public report now points to the public before/after link.
  const anon2 = await signedOut(browser, baseURL!);
  const q = await anon2.newPage();
  await q.goto(publicPath);
  await expect(q.getByTestId("before-after")).toContainText("resolved");
  await expect(q.getByTestId("before-after").getByRole("link")).toHaveAttribute("href", compareLink);
  await anon2.close();
  await anon.close();
});

test("schedules: honest timing text, due view, cron needs the bearer secret, Run now, daily job, pause and resume", async ({ page, request, baseURL }) => {
  test.setTimeout(240_000);
  await page.goto("/dashboard/schedules");
  await expect(page.getByText(/not at a precise time/)).toBeVisible();
  await expect(page.getByTestId("cron-status")).toContainText("Automatic daily runs are configured");
  await expect(page.getByTestId("due-row")).toHaveCount(2);

  // Cron route: no session fallback (the request carries the owner's cookie) and no query secret.
  expect((await request.get("/api/cron/run-due")).status()).toBe(401);
  expect((await request.get("/api/cron/run-due", { headers: { authorization: "Bearer wrong" } })).status()).toBe(401);
  expect((await request.get(`/api/cron/run-due?secret=${CRON_SECRET}`)).status()).toBe(401);

  // Run now on the oldest due schedule. The fixture site is a .test address, so the checks come back "could not verify";
  // PageSpeed is stopped by the quota guard (PSI_DAILY_BUDGET=1), so nothing leaves the machine.
  const first = page.getByTestId("due-row").first();
  const name = (await first.locator("a").first().innerText()).trim();
  await first.getByRole("button", { name: /^Run now/ }).click();
  await expect(page.getByTestId("due-row")).toHaveCount(1, { timeout: 120_000 });
  const audits = await (await request.get(`/api/audits?q=${encodeURIComponent(name)}`)).json();
  expect(audits.total).toBeGreaterThanOrEqual(2); // the original and the scheduled re-audit, history kept

  // The daily job does the other one, and a second call finds nothing due.
  const run = await request.get("/api/cron/run-due", { headers: { authorization: `Bearer ${CRON_SECRET}` }, timeout: 150_000 });
  expect(run.status()).toBe(200);
  expect(await run.json()).toMatchObject({ due: 1, processed: 1, succeeded: 1, remainingDue: 0 });
  const again = await (await request.get("/api/cron/run-due", { headers: { authorization: `Bearer ${CRON_SECRET}` } })).json();
  expect(again).toMatchObject({ due: 0, processed: 0 });

  await page.goto("/dashboard/schedules");
  await expect(page.getByTestId("due-row")).toHaveCount(0);
  await expect(page.getByText("Nothing is due.")).toBeVisible();
  const row = page.getByTestId("schedule-row").filter({ hasText: name });
  await expect(row).toContainText("On or after");
  await row.getByText(/^History \(/).click();
  await expect(row.getByRole("table")).toContainText("Succeeded");
  await row.getByRole("button", { name: /^Pause/ }).click();
  await expect(row.getByText("Paused", { exact: true })).toBeVisible();
  await row.getByRole("button", { name: /^Resume/ }).click();
  await expect(row.getByText("Active", { exact: true })).toBeVisible();
  void baseURL;
});

for (const w of WIDTHS) {
  test(`new phase 3 part C pages fit and pass axe at ${w}px`, async ({ page, browser, baseURL }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: w, height: 900 });
    for (const path of ["/dashboard/schedules", "/dashboard/analytics?range=all", "/dashboard/analytics?range=custom&from=2001-01-01&to=2001-01-02", `/print/audits/${later}/report`]) {
      await page.goto(path);
      await expect(page.locator("main")).toBeVisible();
      await page.waitForLoadState("networkidle");
      const culprits = await page.evaluate(() => [...document.querySelectorAll("main *")].filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1).slice(0, 4).map((e) => `${e.tagName}.${String(e.className).slice(0, 60)}`));
      expect(culprits, `${path} at ${w}px: elements past the right edge`).toEqual([]);
      await expectNoHorizontalOverflow(page);
      await expectNoAxeViolations(page);
    }
    const anon = await signedOut(browser, baseURL!, { viewport: { width: w, height: 900 } });
    const p = await anon.newPage();
    for (const path of [publicPath, `${publicPath}?variant=summary`]) {
      await p.goto(path);
      await p.waitForLoadState("networkidle");
      await expectNoHorizontalOverflow(p);
      await expectNoAxeViolations(p);
    }
    await anon.close();
  });
}

test("analytics: real fixture numbers, currencies never combined, empty state shows No data", async ({ page }) => {
  await page.goto("/dashboard/analytics?range=all");
  await expect(page.getByRole("heading", { name: "Analytics", level: 1 })).toBeVisible();
  // Expected figures are computed here from the leads API, not from the page's own code.
  const leads = (await (await page.request.get("/api/leads?limit=100&hasValue=yes&archived=active")).json()).leads as { status: string; dealValue: number | null; currency: string }[];
  const fmt = (n: number, c: string) => new Intl.NumberFormat("en-GB", { style: "currency", currency: c, maximumFractionDigits: 0 }).format(n);
  const sum = (status: string, cur: string) => leads.filter((l) => l.status === status && l.currency === cur && l.dealValue).reduce((a, l) => a + (l.dealValue ?? 0), 0);
  const closed = page.getByTestId("closed-table");
  const currencies = [...new Set(leads.filter((l) => (l.status === "won" || l.status === "lost") && l.dealValue && l.currency).map((l) => l.currency))];
  expect(currencies).toEqual(expect.arrayContaining(["USD", "EUR"]));
  await expect(closed.locator("tbody tr")).toHaveCount(currencies.length); // one row per currency, no combined row
  for (const c of currencies) {
    const row = closed.getByRole("row", { name: new RegExp(`^${c}`) });
    await expect(row).toContainText(fmt(sum("won", c), c));
    if (sum("won", c) === 0) await expect(row).toContainText("No data"); // no won deal in this currency: no average is borrowed from another
  }
  expect(sum("won", "USD")).toBeGreaterThanOrEqual(5000);
  const est = page.getByTestId("estimated-table");
  for (const c of ["EUR", "GBP", "USD"]) await expect(est.getByRole("rowheader", { name: c })).toBeVisible();
  const text = await page.locator("main").innerText();
  expect(text, "no cross-currency total").not.toMatch(/total in all currencies|combined total/i);
  await expect(page.getByText("Estimates, not revenue", { exact: false }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: /Audit volume/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Most common failures/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Report engagement \(estimates\)/ })).toBeVisible();
  // SVG chart with its table fallback.
  await expect(page.locator("svg[role=img]").first()).toBeVisible();
  await page.getByText("Show data as a table").first().click();
  await expect(page.getByRole("table").first()).toBeVisible();

  await page.goto("/dashboard/analytics?range=custom&from=2001-01-01&to=2001-01-02");
  await expect(page.getByText("No audits in this range.").first()).toBeVisible();
  await expect(page.getByText("No data").first()).toBeVisible();
  await expect(page.getByText("No open leads or prospects with a value in this range.")).toBeVisible();
});

test("analytics and schedules need a session", async ({ browser, baseURL }) => {
  const ctx = await signedOut(browser, baseURL!);
  for (const path of ["/dashboard/analytics", "/dashboard/schedules"]) {
    const p = await ctx.newPage();
    await p.goto(path);
    await expect(p).toHaveURL(/\/login/);
  }
  for (const [m, path] of [["GET", "/api/schedules"], ["POST", "/api/schedules"], ["POST", `/api/schedules/${later}/run`], ["PATCH", `/api/schedules/${later}`]] as const) expect((await ctx.request.fetch(path, { method: m })).status(), path).toBe(401);
  await ctx.close();
});
