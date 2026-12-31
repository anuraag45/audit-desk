import { expect, test, type APIRequestContext } from "@playwright/test";
import { expectNoAxeViolations, expectNoHorizontalOverflow, findAudit } from "./helpers";

// Prospect flows: add, duplicate warning, from an audit, edit, record contact, follow-up, convert, archive, delete.
// Every record created here is a labelled FIXTURE.
test.describe.configure({ mode: "serial" });

const apiJson = async (request: APIRequestContext, baseURL: string, method: string, path: string, data?: object) =>
  request.fetch(path, { method, headers: { origin: new URL(baseURL).origin, "content-type": "application/json" }, data });

test("private prospect pages and APIs refuse a visitor without a session", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { "x-forwarded-for": "10.0.3.1" } });
  const page = await ctx.newPage();
  for (const path of ["/dashboard/prospects", "/dashboard/prospects/new", "/dashboard/follow-ups", "/dashboard/leads/0123456789abcdef01234567"]) {
    await page.goto(path);
    expect(page.url(), path).toContain("/login");
  }
  for (const path of ["/api/prospects", "/api/follow-ups", "/api/leads/summary", "/api/communications?entityType=lead&entityId=0123456789abcdef01234567"]) {
    expect((await ctx.request.get(path)).status(), path).toBe(401);
  }
  const id = "0123456789abcdef01234567";
  for (const [m, p] of [["POST", "/api/prospects"], ["PATCH", `/api/prospects/${id}`], ["DELETE", `/api/prospects/${id}`], ["POST", `/api/prospects/${id}/convert`], ["POST", "/api/prospects/from-audit"], ["POST", "/api/follow-ups"], ["PATCH", `/api/follow-ups/${id}`], ["POST", "/api/leads"], ["POST", "/api/leads/merge"], ["DELETE", `/api/leads/${id}`], ["POST", "/api/communications"]]) {
    const res = await ctx.request.fetch(p, { method: m, headers: { origin: "https://evil.example", "content-type": "application/json" }, data: {} });
    expect([401, 403], `${m} ${p}`).toContain(res.status());
  }
  await ctx.close();
});

test("empty list, then add a prospect by hand", async ({ page }) => {
  await page.goto("/dashboard/prospects");
  await expect(page.getByRole("heading", { name: "Prospects", exact: true })).toBeVisible();
  await expect(page.getByText("No prospects yet.")).toBeVisible();
  await expectNoAxeViolations(page);

  await page.getByRole("link", { name: "Add prospect" }).first().click();
  await page.waitForURL(/\/prospects\/new/);
  await page.getByLabel("Business name").fill("FIXTURE Bright Dental");
  await page.getByLabel("Website").fill("https://www.fixture-bright.example.test/");
  await page.getByLabel("Contact name").fill("FIXTURE Dr Bright");
  await page.getByLabel("Email").fill("dr@fixture-bright.example.test");
  await page.getByLabel("Tags").fill("dental, local");
  await page.getByRole("button", { name: "Add prospect" }).click();
  await page.waitForURL(/\/dashboard\/prospects\/[a-f0-9]{24}$/);
  await expect(page.getByRole("heading", { name: "FIXTURE Bright Dental" })).toBeVisible();
});

test("a duplicate website is flagged with a link to the existing prospect and can be confirmed", async ({ page, request, baseURL }) => {
  const matches = await (await request.get("/api/prospects?q=FIXTURE%20Bright%20Dental")).json();
  if (!matches.items.some((p: { businessName: string }) => p.businessName === "FIXTURE Bright Dental")) {
    const seeded = await apiJson(request, baseURL!, "POST", "/api/prospects", {
      businessName: "FIXTURE Bright Dental", website: "https://www.fixture-bright.example.test/",
    });
    expect(seeded.ok()).toBe(true);
  }
  // Hold the client scripts while the first field is edited.
  let loadScripts!: () => void;
  const scriptsReady = new Promise<void>((resolve) => { loadScripts = resolve; });
  await page.route("**/_next/static/**/*.js", async (route) => { await scriptsReady; await route.continue(); });
  await page.goto("/dashboard/prospects/new", { waitUntil: "commit" });
  try {
    await page.getByLabel("Business name").fill("FIXTURE Bright Dental Second Branch");
  } finally {
    loadScripts();
  }
  await expect(page.getByRole("button", { name: "Add prospect" })).toBeEnabled();
  await page.getByLabel("Website").fill("http://fixture-bright.example.test/contact?utm_source=x");
  await page.getByRole("button", { name: "Add prospect" }).click();
  const alert = page.getByRole("alert").filter({ hasText: "already exists" });
  await expect(alert).toBeVisible();
  await expect(alert.getByRole("link", { name: "FIXTURE Bright Dental" })).toBeVisible();
  await expect(alert).toContainText("the same website");
  await alert.getByRole("button", { name: "Create anyway" }).click();
  await page.waitForURL(/\/dashboard\/prospects\/[a-f0-9]{24}$/);
  await page.unroute("**/_next/static/**/*.js");
});

test("list: search, filter, sort, reset and pagination controls", async ({ page }) => {
  await page.goto("/dashboard/prospects");
  await expect(page.getByRole("link", { name: "FIXTURE Bright Dental", exact: true })).toBeVisible();
  await page.getByLabel(/Search name/).fill("second branch");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByRole("link", { name: "FIXTURE Bright Dental Second Branch" })).toBeVisible();
  await expect(page.getByRole("link", { name: "FIXTURE Bright Dental", exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "Reset filters" }).first().click();
  await expect(page.getByRole("link", { name: "FIXTURE Bright Dental", exact: true })).toBeVisible();
  await page.getByLabel("Status").selectOption("contacted");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("No prospects match these filters.")).toBeVisible();
  await page.getByRole("link", { name: "Reset filters" }).first().click();
  await expect(page.getByRole("link", { name: "FIXTURE Bright Dental", exact: true })).toBeVisible();
  await page.goto("/dashboard/prospects?sort=businessName&order=asc");
  await expect(page.locator("tbody tr").first()).toContainText("FIXTURE Bright Dental");
});

test("save an audit as a prospect: linked once, reused on the second click", async ({ page, request }) => {
  const { id, name } = await findAudit(request, "FIXTURE Clinic 22");
  await page.goto(`/dashboard/audits/${id}`);
  await page.getByRole("button", { name: "Save as prospect" }).click();
  await page.waitForURL(/\/dashboard\/prospects\/[a-f0-9]{24}$/);
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await expect(page.getByRole("link", { name })).toBeVisible(); // linked audit
  await expect(page.getByLabel("Status")).toHaveValue("audited");
  const url = page.url();
  await page.goto(`/dashboard/audits/${id}`);
  await page.getByRole("button", { name: "Save as prospect" }).click();
  await page.waitForURL(/\/dashboard\/prospects\/[a-f0-9]{24}$/);
  expect(page.url()).toBe(url);
});

test("edit, record a contact, schedule a follow-up, convert to a lead (counted once)", async ({ page, request, baseURL }) => {
  const list = await (await request.get("/api/prospects?q=FIXTURE%20Bright%20Dental&pageSize=50")).json();
  const mine = list.items.find((p: { businessName: string }) => p.businessName === "FIXTURE Bright Dental");
  await page.goto(`/dashboard/prospects/${mine.id}`);

  await page.getByLabel("Notes", { exact: true }).fill("Asked about online booking.");
  await page.getByLabel("Priority").selectOption("high");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Prospect saved.").first()).toBeVisible();

  await page.getByLabel("Direction").selectOption("outbound");
  await page.getByLabel("Channel").selectOption("phone");
  await page.getByLabel("Subject").fill("Intro call");
  await page.getByLabel("What happened").fill("Spoke to reception, asked to call back Friday.");
  await page.getByRole("button", { name: "Record", exact: true }).click();
  await expect(page.getByText("Recorded.").first()).toBeVisible();
  await expect(page.getByText("Intro call")).toBeVisible();

  await page.locator("#pfu-date").fill("2099-03-04");
  await page.locator("#pfu-time").fill("10:30");
  await page.locator("#pfu-zone").fill("Europe/Paris");
  await page.locator("#pfu-note").fill("Call back");
  await page.getByRole("button", { name: "Schedule follow-up" }).click();
  await expect(page.getByText("Follow-up scheduled.").first()).toBeVisible();
  await expect(page.getByText(/Europe\/Paris/).first()).toBeVisible();

  await page.getByRole("button", { name: "Convert to lead" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Convert to lead" }).click();
  await page.waitForURL(/\/dashboard\/leads\/[a-f0-9]{24}$/);
  await expect(page.getByRole("heading", { name: "FIXTURE Bright Dental" })).toBeVisible();
  await expect(page.getByText("Intro call")).toBeVisible(); // the prospect's history shows on the lead, not copied
  await expect(page.getByText("Converted from a prospect")).toBeVisible();

  // The prospect is converted and links to the lead; a second conversion is refused.
  const second = await apiJson(request, baseURL!, "POST", `/api/prospects/${mine.id}/convert`);
  expect(second.status()).toBe(409);
  await page.goto(`/dashboard/prospects/${mine.id}`);
  await expect(page.getByRole("link", { name: "Open lead" })).toBeVisible();

  // Overview counts the business once: the lead, not the prospect as well.
  await page.goto("/dashboard?range=all");
  const tile = async (label: string) => (await page.locator("li", { has: page.locator("p", { hasText: new RegExp(`^${label}$`) }) }).first().locator("p.font-display").innerText()).trim();
  const prospects = Number(await tile("Prospects"));
  const leads = Number(await tile("Active leads"));
  expect(await tile("In pipeline")).toBe(String(prospects + leads));
  const all = await (await request.get("/api/prospects?archived=all&pageSize=50")).json();
  const notConverted = all.items.filter((p: { status: string }) => p.status !== "converted").length;
  expect(prospects).toBe(notConverted);
  expect(all.items.some((p: { status: string }) => p.status === "converted")).toBe(true);
});

test("archive, restore and delete need confirmation; delete asks for the name and the history choice", async ({ page, request }) => {
  const list = await (await request.get("/api/prospects?q=Second%20Branch")).json();
  const id = list.items[0].id as string;
  await page.goto(`/dashboard/prospects/${id}`);
  await page.getByRole("button", { name: "Archive" }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg).toContainText("Nothing is deleted".replace("Nothing is deleted", "Notes, communications and follow-ups are kept"));
  await dlg.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Archived", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Archive" }).click();
  await dlg.getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText("Archived", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByRole("button", { name: "Archive" })).toBeVisible();
  await page.getByRole("button", { name: "Archive" }).click();
  await dlg.getByRole("button", { name: "Archive" }).click();
  await page.getByRole("button", { name: "Delete permanently" }).click();
  await dlg.getByLabel(/Type the business name/).fill("wrong name");
  await dlg.getByRole("button", { name: "Delete permanently" }).click();
  await expect(dlg.getByRole("alert")).toContainText("does not match");
  await dlg.getByLabel(/Type the business name/).fill("FIXTURE Bright Dental Second Branch");
  await dlg.getByRole("button", { name: "Delete permanently" }).click();
  await page.waitForURL(/\/dashboard\/prospects$/);
  expect((await request.get(`/api/prospects/${id}`)).status()).toBe(404);
});

test("do not contact blocks follow-ups and conversion in the UI", async ({ page, request, baseURL }) => {
  const created = await (await apiJson(request, baseURL!, "POST", "/api/prospects", { businessName: "FIXTURE Opt Out", email: "optout@fixture.example.test" })).json();
  await page.goto(`/dashboard/prospects/${created.id}`);
  await page.getByLabel("Status").selectOption("do_not_contact");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Prospect saved.").first()).toBeVisible();
  await page.reload();
  await expect(page.getByRole("status").filter({ hasText: "Do not contact" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Convert to lead" })).toHaveCount(0);
  await expect(page.locator("#pfu-date")).toHaveCount(0);
  expect((await apiJson(request, baseURL!, "POST", "/api/follow-ups", { date: "2099-01-01", time: "09:00", prospectId: created.id })).status()).toBe(409);
});

for (const width of [360, 768, 1280]) {
  test(`prospects pages: no overflow and no axe violations at ${width}px`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 900 });
    const list = await (await request.get("/api/prospects?pageSize=50")).json();
    const id = list.items[0].id as string;
    for (const path of ["/dashboard/prospects", "/dashboard/prospects/new", `/dashboard/prospects/${id}`]) {
      await page.goto(path);
      await expect(page.locator("h1")).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await expectNoAxeViolations(page);
    }
  });
}
