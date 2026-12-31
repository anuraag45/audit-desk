import { expect, test, type APIRequestContext } from "@playwright/test";
import { expectNoAxeViolations, expectNoHorizontalOverflow } from "./helpers";

// Lead table, board, detail, status history, manual add, merge, archive. Fixture leads come from the seed;
// the ones added here are labelled FIXTURE.
test.describe.configure({ mode: "serial" });

const api = (request: APIRequestContext, baseURL: string, method: string, path: string, data?: object) =>
  request.fetch(path, { method, headers: { origin: new URL(baseURL).origin, "content-type": "application/json" }, data });

test("legacy leads render in the list, table and board, and show their old status", async ({ page }) => {
  await page.goto("/dashboard/leads");
  await expect(page.getByText("FIXTURE Person 1")).toBeVisible();
  await page.getByRole("link", { name: "Table", exact: true }).click();
  await page.waitForURL(/view=table/);
  const row = page.locator("tbody tr", { hasText: "FIXTURE History Dental" }).first();
  await expect(row).toBeVisible();
  await expect(page.locator("tbody tr", { hasText: "Won" }).first()).toBeVisible();
  await page.getByRole("link", { name: "Board", exact: true }).click();
  await page.waitForURL(/view=board/);
  for (const col of ["New", "Contacted", "Replied", "Qualified", "Proposal sent", "Negotiation", "Won", "Lost"]) {
    await expect(page.getByRole("heading", { name: new RegExp(`^${col} `) })).toBeVisible();
  }
});

test("summary shows counts, per currency values and the conversion rule", async ({ page }) => {
  await page.goto("/dashboard/leads");
  const summary = page.getByRole("region", { name: "Summary" }).or(page.locator("section[aria-labelledby=sum-h]"));
  await expect(summary).toContainText("Won: 1");
  await expect(summary).toContainText("Open pipeline value");
  await expect(summary).toContainText("never added together");
});

test("board: a lead moves with the keyboard-reachable Move to select, and it persists", async ({ page, request }) => {
  await page.goto("/dashboard/leads?view=board");
  const card = page.locator("li", { hasText: "FIXTURE History Dental" }).first();
  await expect(card).toBeVisible();
  const select = card.getByLabel(/^Move .* to/);
  await select.focus();
  await select.selectOption("qualified");
  await expect(page.getByText(/moved to Qualified/).first()).toBeVisible();
  await expect(page.locator("section[aria-labelledby=col-qualified]").getByText("FIXTURE History Dental").first()).toBeVisible();
  const leads = (await (await request.get("/api/leads?status=qualified")).json()).leads as { businessName: string }[];
  expect(leads.length).toBeGreaterThanOrEqual(1);
  await page.reload();
  await expect(page.locator("section[aria-labelledby=col-qualified]").getByText("FIXTURE History Dental").first()).toBeVisible();
});

test("detail: change status with a note, see the history, edit deal value", async ({ page, request, baseURL, context }, testInfo) => {
  const dealValue = String(2500 + testInfo.repeatEachIndex);
  const list = await (await request.get("/api/leads?status=qualified")).json();
  let id: string | undefined = list.leads[0]?.id;
  if (!id) {
    const enquiries = await (await request.get("/api/leads?source=enquiry")).json();
    id = enquiries.leads[0].id as string;
    expect((await api(request, baseURL!, "PATCH", `/api/leads/${id}`, { status: "qualified" })).ok()).toBe(true);
  }
  const path = `/dashboard/leads/${id}`;
  await page.goto(path);
  await page.getByLabel("Status", { exact: true }).selectOption("negotiation");
  await page.getByLabel(/Note for the history/).fill("Sent pricing");
  await page.getByRole("button", { name: "Update status" }).click();
  await expect(page.getByText("Status changed to Negotiation.").first()).toBeVisible();
  const history = page.locator("section[aria-labelledby=hist-h]");
  await expect(history).toContainText("Negotiation");
  await expect(history).toContainText("Sent pricing");
  await page.getByLabel("Deal value").fill(dealValue);
  await page.getByLabel("Currency").fill("gbp");
  const [saved] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === `/api/leads/${id}` && r.request().method() === "PATCH"),
    page.getByRole("button", { name: "Save changes" }).click(),
  ]);
  expect(saved.ok()).toBe(true);
  await expect(page.getByText("Lead saved.").first()).toBeVisible();
  const reopened = await context.newPage();
  await reopened.goto(path);
  await expect(reopened.getByLabel("Deal value")).toHaveValue(dealValue);
  await expect(reopened.getByLabel("Currency")).toHaveValue("GBP");
  // The enquiry's own name and email are read-only.
  await expect(reopened.getByLabel("Email")).toHaveAttribute("readonly", "");
});

test("add a manual lead with validation, then merge it into another lead safely", async ({ page, request, baseURL }) => {
  await page.goto("/dashboard/leads");
  await page.getByRole("button", { name: "Add lead" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Business name").fill("FIXTURE Walk-in Clinic");
  await dlg.getByRole("button", { name: "Add lead" }).click();
  await expect(dlg.getByRole("alert")).toBeVisible(); // needs a way to contact them
  await dlg.getByLabel("Phone").fill("555 0100");
  await dlg.getByLabel("Deal value").fill("400");
  await dlg.getByLabel("Currency").fill("usd");
  await dlg.getByRole("button", { name: "Add lead" }).click();
  await page.waitForURL(/\/dashboard\/leads\/[a-f0-9]{24}$/);
  await expect(page.getByRole("heading", { name: "FIXTURE Walk-in Clinic" })).toBeVisible();
  const targetUrl = page.url();

  const dup = await (await api(request, baseURL!, "POST", "/api/leads", { businessName: "FIXTURE Walk-in Clinic Duplicate", email: "dup@fixture.example.test", notes: "Second note", dealValue: 300, currency: "EUR" })).json();
  await page.getByRole("button", { name: "Merge with another lead" }).click();
  const merge = page.getByRole("dialog");
  await merge.getByLabel("Lead to merge in").selectOption(dup.id);
  await merge.getByRole("button", { name: "Preview merge" }).click();
  await expect(merge.getByRole("region", { name: "Merge preview" })).toBeVisible();
  await expect(merge.getByRole("button", { name: "Merge leads" })).toBeDisabled(); // a value choice is needed first
  await merge.getByLabel(/Keep the deal value from/).selectOption("target");
  await merge.getByRole("button", { name: "Merge leads" }).click();
  await expect(page.getByText(/Leads merged/).first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.goto(targetUrl);
  await expect(page.getByLabel("Notes", { exact: true })).toHaveValue(/Second note/);
  await expect(page.getByLabel("Email")).toHaveValue("dup@fixture.example.test");
  // The merged lead is archived and points back, never deleted.
  const merged = await (await request.get(`/api/leads/${dup.id}`)).json();
  expect(merged).toMatchObject({ archived: true });
  expect(merged.mergedIntoId).toBeTruthy();
});

test("archive, restore and delete a lead with confirmation", async ({ page, request, baseURL }) => {
  const created = await (await api(request, baseURL!, "POST", "/api/leads", { businessName: "FIXTURE Delete Lead", email: "del@fixture.example.test" })).json();
  await page.goto(`/dashboard/leads/${created.id}`);
  await page.getByRole("button", { name: "Archive" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText("Archived", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByRole("button", { name: "Archive" })).toBeVisible();
  await page.getByRole("button", { name: "Archive" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Archive" }).click();
  await page.getByRole("button", { name: "Delete permanently" }).click();
  await page.getByRole("dialog").getByLabel(/Type the name/).fill("FIXTURE Delete Lead");
  await page.getByRole("dialog").getByRole("button", { name: "Delete permanently" }).click();
  await page.waitForURL(/\/dashboard\/leads$/);
  expect((await request.get(`/api/leads/${created.id}`)).status()).toBe(404);
});

for (const width of [360, 768, 1280]) {
  test(`leads pages: no overflow and no axe violations at ${width}px`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 900 });
    const leads = (await (await request.get("/api/leads?limit=1")).json()).leads as { id: string }[];
    for (const path of ["/dashboard/leads", "/dashboard/leads?view=table", "/dashboard/leads?view=board", `/dashboard/leads/${leads[0].id}`]) {
      await page.goto(path);
      await expect(page.locator("h1")).toBeVisible();
      await page.waitForLoadState("networkidle");
      await expectNoHorizontalOverflow(page);
      await expectNoAxeViolations(page);
    }
  });
}
