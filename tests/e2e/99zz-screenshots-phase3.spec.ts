import fs from "node:fs";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";

// Documentation screenshots of phase 3 pages, FIXTURE data only (the e2e server's in-memory database). Skipped unless
// E2E_SCREENSHOTS=1. Output: docs/screenshots/phase-3/*.png. Review before committing: no secrets, no real customer data.
test.skip(process.env.E2E_SCREENSHOTS !== "1", "set E2E_SCREENSHOTS=1 to refresh docs/screenshots/phase-3");
test.describe.configure({ mode: "serial" });
const OUT = path.resolve(__dirname, "../../docs/screenshots/phase-3");

const api = (request: APIRequestContext, baseURL: string, method: string, p: string, data?: object) =>
  request.fetch(p, { method, headers: { origin: new URL(baseURL).origin, "content-type": "application/json" }, data });

const ids = { earlier: "", later: "", report: "", compare: "" };
test.beforeAll(async ({ request, baseURL, browserName }) => {
  if (browserName !== "chromium") return;
  const items = (await (await request.get("/api/audits?q=FIXTURE%20History%20Dental")).json()).items as { id: string; createdAt: string }[];
  const sorted = [...items].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  ids.earlier = sorted[0].id;
  ids.later = sorted[1].id;
  // Earlier specs may have revoked these links, so make fresh ones through the app's own APIs.
  expect((await api(request, baseURL!, "POST", `/api/audits/${ids.later}/share`, { action: "regenerate" })).status()).toBe(200);
  ids.report = `/r/${(await (await request.get(`/api/audits/${ids.later}`)).json()).slug}`;
  const cmp = await api(request, baseURL!, "POST", "/api/comparisons", { a: ids.earlier, b: ids.later });
  const body = await cmp.json();
  ids.compare = body.share?.enabled === false ? "" : `/r/compare/${body.share.slug}`;
});

for (const [label, width, height] of [["mobile", 390, 844], ["desktop", 1280, 900]] as const) {
  test(`phase 3 screenshots ${label}`, async ({ page, browser, baseURL, browserName }) => {
    test.skip(browserName !== "chromium", "screenshots are taken with Chromium only");
    test.setTimeout(240_000);
    fs.mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    const shots: [string, string][] = [
      ["audit-detail-extended", `/dashboard/audits/${ids.later}`],
      ["compare", `/dashboard/audits/compare?a=${ids.earlier}&b=${ids.later}`],
      ["pages", `/dashboard/audits/${ids.later}/pages`],
      ["competitors", `/dashboard/audits/${ids.later}/competitors`],
      ["schedules", "/dashboard/schedules"],
      ["analytics", "/dashboard/analytics?range=all"],
      ["internal-report", `/print/audits/${ids.later}/report`],
    ];
    for (const [name, url] of shots) {
      await page.goto(url);
      await page.waitForLoadState("networkidle");
      await page.screenshot({ path: path.join(OUT, `${name}-${label}.png`), fullPage: true });
    }
    // Public pages as a signed-out visitor.
    const anon = await browser.newContext({ baseURL, viewport: { width, height }, storageState: { cookies: [], origins: [] } });
    const p = await anon.newPage();
    const pub: [string, string][] = [["public-report", ids.report], ["public-report-summary", `${ids.report}?variant=summary`]];
    if (ids.compare) pub.push(["public-before-after", ids.compare]);
    for (const [name, url] of pub) {
      const res = await p.goto(url);
      expect(res!.status(), url).toBe(200);
      await p.waitForLoadState("networkidle");
      await p.screenshot({ path: path.join(OUT, `${name}-${label}.png`), fullPage: true });
    }
    await anon.close();
  });
}
