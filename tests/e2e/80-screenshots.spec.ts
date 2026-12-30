import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import { findAudit } from "./helpers";

// Documentation screenshots of FIXTURE data only. Skipped unless E2E_SCREENSHOTS=1.
// They overwrite docs/screenshots/phase-1/*.png. Review them before committing: no secrets, no real customer data.
test.skip(process.env.E2E_SCREENSHOTS !== "1", "set E2E_SCREENSHOTS=1 to refresh docs/screenshots/phase-1");
const OUT = path.resolve(__dirname, "../../docs/screenshots/phase-1");

for (const [label, width, height] of [["mobile", 390, 844], ["desktop", 1280, 900]] as const) {
  test(`screenshots ${label}`, async ({ page, request, browserName }) => {
    test.skip(browserName !== "chromium", "screenshots are taken with Chromium only");
    fs.mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    const hist = await findAudit(request, "History", "&archived=all");
    const { slug } = await findAudit(request, "FIXTURE Clinic 08");
    const shots: [string, string][] = [
      ["overview", "/dashboard?range=all"],
      ["audits-list", "/dashboard/audits"],
      ["audit-detail", `/dashboard/audits/${hist.id}`],
      ["new-audit", "/dashboard/audits/new"],
      ["leads", "/dashboard/leads"],
      ["notifications", "/dashboard/notifications"],
      ["settings-account", "/dashboard/settings/account"],
      ["settings-agency", "/dashboard/settings/agency"],
      ["settings-branding", "/dashboard/settings/branding"],
      ["settings-notifications", "/dashboard/settings/notifications"],
      ["settings-health", "/dashboard/settings/health"],
      ["public-report", `/r/${slug}`],
    ];
    for (const [name, url] of shots) {
      await page.goto(url);
      await page.waitForLoadState("networkidle");
      await page.screenshot({ path: path.join(OUT, `${name}-${label}.png`), fullPage: true });
    }
  });
}
