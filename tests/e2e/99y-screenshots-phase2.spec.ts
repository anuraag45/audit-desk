import fs from "node:fs";
import path from "node:path";
import { test, type APIRequestContext } from "@playwright/test";
import { findAudit } from "./helpers";

// Documentation screenshots of FIXTURE data only (the e2e server's in-memory database). Skipped unless E2E_SCREENSHOTS=1.
// Output: docs/screenshots/phase-2/*.png. Review before committing: no secrets, no real customer data.
test.skip(process.env.E2E_SCREENSHOTS !== "1", "set E2E_SCREENSHOTS=1 to refresh docs/screenshots/phase-2");
test.describe.configure({ mode: "serial" });
const OUT = path.resolve(__dirname, "../../docs/screenshots/phase-2");

const api = (request: APIRequestContext, baseURL: string, method: string, p: string, data?: object) =>
  request.fetch(p, { method, headers: { origin: new URL(baseURL).origin, "content-type": "application/json" }, data });

const ids = { prospect: "", lead: "", audit: "" };
test.beforeAll(async ({ request, baseURL, browserName }) => {
  if (browserName !== "chromium") return;
  await api(request, baseURL!, "PUT", "/api/settings/agency", { name: "FIXTURE Agency", contactPerson: "Sam Fixture", email: "hello@fixture-agency.example.test", phone: "", whatsapp: "", website: "", address: "1 Fixture Street, Example City", signature: "Sam Fixture\nFIXTURE Agency", currency: "USD", timeZone: "UTC" });
  const p = await (await api(request, baseURL!, "POST", "/api/prospects", { businessName: "FIXTURE Screenshot Dental", email: "shot@fixture.example.test", website: "https://shot-fixture.example.test", city: "Example City", priority: "high" })).json();
  ids.prospect = p.id;
  const past = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  await api(request, baseURL!, "POST", "/api/follow-ups", { date: past, time: "09:00", timeZone: "UTC", prospectId: p.id, type: "email", note: "FIXTURE check-in" });
  await api(request, baseURL!, "POST", "/api/templates/starters", {});
  const l = await (await request.get("/api/leads?limit=1")).json();
  ids.lead = (l.leads as { id: string }[])[0].id;
  ids.audit = (await findAudit(request, "FIXTURE Clinic 21")).id;
});

for (const [label, width, height] of [["mobile", 390, 844], ["desktop", 1280, 900]] as const) {
  test(`phase 2 screenshots ${label}`, async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "screenshots are taken with Chromium only");
    fs.mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width, height });
    const shots: [string, string][] = [
      ["overview", "/dashboard?range=all"],
      ["prospects", "/dashboard/prospects"],
      ["prospect-detail", `/dashboard/prospects/${ids.prospect}`],
      ["leads-board", "/dashboard/leads?view=board"],
      ["lead-detail", `/dashboard/leads/${ids.lead}`],
      ["follow-ups", "/dashboard/follow-ups?view=overdue"],
      ["templates", "/dashboard/templates"],
      ["outreach-composer", `/dashboard/outreach/new?auditId=${ids.audit}`],
      ["audit-detail-analytics", `/dashboard/audits/${ids.audit}`],
      ["settings-outreach", "/dashboard/settings/outreach"],
      ["settings-suppression", "/dashboard/settings/suppression"],
      ["settings-data", "/dashboard/settings/data"],
    ];
    for (const [name, url] of shots) {
      await page.goto(url);
      await page.waitForLoadState("networkidle");
      await page.screenshot({ path: path.join(OUT, `${name}-${label}.png`), fullPage: true });
    }
  });
}
