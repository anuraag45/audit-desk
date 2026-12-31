import { expect, test, type APIRequestContext } from "@playwright/test";
import { VIEWPORTS, expectNoAxeViolations, expectNoHorizontalOverflow, findAudit } from "./helpers";

// Every phase 2 page at all seven required widths: no horizontal scrolling and no axe violations (WCAG 2.2 AA).
// Records are labelled FIXTURE and use example.test addresses. Runs last in the suite so the other specs have
// already left realistic data (prospects, leads, follow-ups, templates, drafts) behind; it also seeds what it needs.
test.describe.configure({ mode: "serial" });

const api = (request: APIRequestContext, baseURL: string, method: string, path: string, data?: object) =>
  request.fetch(path, { method, headers: { origin: new URL(baseURL).origin, "content-type": "application/json" }, data });

let prospectId = "";
let leadId = "";
let auditId = "";
test.beforeAll(async ({ request, baseURL }) => {
  const p = await api(request, baseURL!, "POST", "/api/prospects", { businessName: "FIXTURE Axe Dental", email: "axe@fixture.example.test", website: "https://axe-fixture.example.test" });
  prospectId = (await p.json()).id;
  const l = await api(request, baseURL!, "POST", "/api/leads", { businessName: "FIXTURE Axe Lead", contactName: "Axe Lead", email: "axe-lead@fixture.example.test" });
  leadId = (await l.json()).id;
  await api(request, baseURL!, "POST", "/api/templates/starters", {});
  auditId = (await findAudit(request, "FIXTURE Clinic 21")).id;
});

for (const w of VIEWPORTS) {
  test(`phase 2 pages fit and pass axe at ${w}px`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: w, height: 900 });
    const paths = [
      "/dashboard?range=all",
      "/dashboard/prospects",
      "/dashboard/prospects/new",
      `/dashboard/prospects/${prospectId}`,
      "/dashboard/leads",
      "/dashboard/leads?view=table",
      "/dashboard/leads?view=board",
      `/dashboard/leads/${leadId}`,
      "/dashboard/follow-ups?view=overdue",
      "/dashboard/follow-ups?view=today",
      "/dashboard/follow-ups?view=upcoming",
      "/dashboard/follow-ups?view=completed",
      "/dashboard/templates",
      `/dashboard/outreach/new?auditId=${auditId}`,
      `/dashboard/audits/${auditId}`,
      "/dashboard/settings/outreach",
      "/dashboard/settings/suppression",
      "/dashboard/settings/data",
    ];
    for (const path of paths) {
      await page.goto(path);
      await expect(page.locator("main")).toBeVisible();
      await page.waitForLoadState("networkidle");
      await expectNoHorizontalOverflow(page);
      await expectNoAxeViolations(page);
    }
  });
}

test("Overview shows the site-wide report view figures labelled as estimates", async ({ page }) => {
  await page.goto("/dashboard?range=all");
  await expect(page.getByRole("heading", { name: "Public report views (estimates)" })).toBeVisible();
  for (const label of ["Views (est.)", "Unique views (est.)", "Enquiries", "Enquiries per unique view (est.)"]) {
    await expect(page.locator("li", { has: page.locator("p", { hasText: new RegExp(`^${label.replace(/[().]/g, "\\$&")}$`) }) }).first()).toBeVisible();
  }
});
