import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { expectNoAxeViolations, expectNoHorizontalOverflow, findAudit } from "./helpers";

// Outreach drafts (template mode: the e2e server has no Gemini key, which is the first-class no-key path),
// templates, the do-not-contact list, opt-out and erase. Nothing is sent: the mail app link only opens after approval.
// Every record created here is a labelled FIXTURE on example.test.
test.describe.configure({ mode: "serial" });

const api = (request: APIRequestContext, baseURL: string, method: string, path: string, data?: object) =>
  request.fetch(path, { method, headers: { origin: new URL(baseURL).origin, "content-type": "application/json" }, data });

const AGENCY = { name: "FIXTURE Agency", contactPerson: "Sam Fixture", email: "hello@fixture-agency.example.test", phone: "", whatsapp: "", website: "", address: "1 Fixture Street, Example City", signature: "Sam Fixture\nFIXTURE Agency", currency: "USD", timeZone: "UTC" };
const setAgency = async (request: APIRequestContext, baseURL: string, over: object = {}) => {
  const res = await api(request, baseURL, "PUT", "/api/settings/agency", { ...AGENCY, ...over });
  expect(res.status()).toBe(200);
};

test("private outreach pages and APIs refuse a visitor without a session", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { "x-forwarded-for": "10.0.4.1" } });
  const page = await ctx.newPage();
  for (const path of ["/dashboard/outreach/new?auditId=0123456789abcdef01234567", "/dashboard/templates", "/dashboard/settings/suppression"]) {
    await page.goto(path);
    expect(page.url(), path).toContain("/login");
  }
  const id = "0123456789abcdef01234567";
  for (const path of ["/api/templates", "/api/suppression", `/api/outreach/drafts?auditId=${id}`]) expect((await ctx.request.get(path)).status(), path).toBe(401);
  for (const [m, p] of [["POST", "/api/outreach/generate"], ["POST", "/api/outreach/drafts"], ["PATCH", `/api/outreach/drafts/${id}`], ["POST", `/api/outreach/drafts/${id}/approve`], ["POST", `/api/outreach/drafts/${id}/contacted`], ["POST", "/api/templates"], ["POST", "/api/templates/starters"], ["POST", "/api/suppression"], ["DELETE", "/api/suppression"], ["POST", `/api/prospects/${id}/opt-out`], ["POST", `/api/prospects/${id}/erase`], ["POST", `/api/leads/${id}/opt-out`], ["POST", `/api/leads/${id}/erase`]]) {
    const res = await ctx.request.fetch(p, { method: m, headers: { origin: "https://evil.example", "content-type": "application/json" }, data: {} });
    expect([401, 403], `${m} ${p}`).toContain(res.status());
  }
  await ctx.close();
});

test("without a postal address the composer explains what is missing and cannot generate", async ({ page, request, baseURL }) => {
  await setAgency(request, baseURL!, { address: "" });
  const { id } = await findAudit(request, "FIXTURE Clinic 21");
  await page.goto(`/dashboard/outreach/new?auditId=${id}`);
  await expect(page.getByRole("alert").filter({ hasText: "postal address" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Generate draft" })).toBeDisabled();
  await expectNoAxeViolations(page);
});

// Observe a completed native write in engines without a clipboard-read permission.
async function copyAndRead(page: Page, browserName: string, label: string) {
  if (browserName !== "chromium") {
    await page.evaluate(() => {
      const clipboard = navigator.clipboard;
      const write = clipboard.writeText.bind(clipboard);
      Object.defineProperty(clipboard, "writeText", {
        configurable: true,
        async value(text: string) {
          await write(text);
          document.documentElement.dataset.copied = text;
          Reflect.deleteProperty(clipboard, "writeText");
        },
      });
    });
  }
  await page.getByRole("button", { name: label }).click();
  if (browserName === "chromium") return page.evaluate(() => navigator.clipboard.readText());
  await page.waitForFunction(() => document.documentElement.dataset.copied !== undefined);
  return page.evaluate(() => {
    const text = document.documentElement.dataset.copied;
    delete document.documentElement.dataset.copied;
    return text;
  });
}

test("template draft: generate, edit, save, copy, approve, mark contacted", async ({ page, request, baseURL, context, browserName }) => {
  if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await setAgency(request, baseURL!);
  const { id } = await findAudit(request, "FIXTURE Clinic 21");
  await page.goto(`/dashboard/outreach/new?auditId=${id}`);
  await expect(page.getByRole("heading", { name: /Draft outreach: FIXTURE Clinic 21/ })).toBeVisible();
  // Only the failed check is listed; "could not verify" results are never written about.
  await expect(page.locator("#iss-h ~ ul")).toContainText("Fix robots");
  await expect(page.getByText("could not be verified. They are never written about as problems.")).toBeVisible();
  await expect(page.getByText("Drafting with Gemini is not configured")).toBeVisible();
  await expect(page.getByLabel(/Gemini draft/)).toBeDisabled();

  await page.getByLabel("Recipient name").fill("Dana Fixture");
  await page.getByLabel("Recipient email").fill("dana@fixture-21.example.test");
  await page.getByLabel("Tone", { exact: true }).selectOption("friendly");
  await page.getByRole("button", { name: "Generate draft" }).click();
  await expect(page.getByText("Template draft", { exact: true })).toBeVisible();
  const full = page.getByTestId("full-message");
  await expect(full).toContainText("Hello Dana,");
  await expect(full).toContainText("Fix robots");
  await expect(full).toContainText("Sam Fixture, FIXTURE Agency");
  await expect(full).toContainText("1 Fixture Street, Example City");
  await expect(full).toContainText("reply with the word STOP");
  await expect(full).not.toContainText("Could not tell");

  await page.getByLabel("Introduction", { exact: true }).fill("I looked at the public pages of your website with an automated check.");
  await page.locator("#dr-greeting").fill("Edited greeting");
  await page.locator("#dr-part").selectOption("greeting");
  await page.getByRole("button", { name: "Regenerate section" }).click();
  await expect(page.locator("#dr-greeting")).toHaveValue("Hello Dana,");
  await expect(full).toContainText("I looked at the public pages of your website");
  await expectNoAxeViolations(page);

  // approve is locked until the review box is ticked
  const approve = page.getByRole("button", { name: "Approve and open in mail app" });
  await expect(approve).toBeDisabled();
  expect(await copyAndRead(page, browserName, "Copy all")).toContain("Subject: ");
  expect(await copyAndRead(page, browserName, "Copy subject")).toContain("FIXTURE Clinic 21");

  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText(/Saved\. Status: draft/)).toBeVisible();
  await expect(page.locator("#hist-h ~ ul li")).toHaveCount(1);

  await page.getByLabel("I reviewed this message").check();
  await expect(approve).toBeEnabled();
  await approve.click();
  await expect(page.getByText(/Nothing has been sent by this app/).first()).toBeVisible();
  await expect(page.getByText(/Saved\. Status: approved/)).toBeVisible();

  // mark contacted: needs the "I sent this myself" box, then lands on the prospect with the timeline entry
  const mark = page.getByRole("button", { name: "Mark contacted" });
  await expect(mark).toBeDisabled();
  const sent = page.getByLabel("I sent this message myself");
  await sent.press("Space");
  await expect(sent).toBeChecked();
  await expect(mark).toBeEnabled();
  const recorded = page.waitForResponse((res) => res.request().method() === "POST" && res.url().endsWith("/contacted"));
  await mark.press("Enter");
  expect((await recorded).ok()).toBe(true);
  await page.waitForURL(/\/dashboard\/prospects\/[a-f0-9]{24}$/);
  await expect(page.getByRole("heading", { name: "FIXTURE Clinic 21" })).toBeVisible();
  await expect(page.getByText(/Contacted\. Added/)).toBeVisible();
  await expect(page.locator("#comm-h ~ *").first()).toContainText("A short note about the FIXTURE Clinic 21 website");
  const pid = page.url().split("/").pop()!;
  const comms = await (await request.get(`/api/communications?entityType=prospect&entityId=${pid}`)).json();
  expect(comms.items[0]).toMatchObject({ direction: "outbound", channel: "email" });
  // the same contact now shows the recent-contact warning
  await page.goto(`/dashboard/outreach/new?auditId=${id}&prospectId=${pid}`);
  await expect(page.getByText(/This contact was emailed recently/)).toBeVisible();
});

test("outreach is reachable from the audits list, the audit detail, the prospect and the lead", async ({ page, request, baseURL }) => {
  const { id } = await findAudit(request, "FIXTURE Clinic 21");
  await page.goto("/dashboard/audits?q=FIXTURE Clinic 21");
  await page.locator('button[aria-label^="Actions for FIXTURE Clinic 21"]:visible').first().click();
  await page.getByRole("menuitem", { name: "Draft outreach" }).or(page.getByRole("link", { name: "Draft outreach" })).first().click();
  await page.waitForURL(new RegExp(`/dashboard/outreach/new\\?auditId=${id}$`));
  await page.goto(`/dashboard/audits/${id}`);
  await page.getByRole("link", { name: "Draft outreach" }).click();
  await page.waitForURL(/outreach\/new\?auditId=/);
  const list = await (await request.get("/api/prospects?q=FIXTURE Clinic 21")).json();
  await page.goto(`/dashboard/prospects/${list.items[0].id}`);
  await page.getByRole("link", { name: "Draft outreach" }).click();
  await page.waitForURL(/outreach\/new\?auditId=.*&prospectId=/);
  const lead = await (await api(request, baseURL!, "POST", "/api/leads", { businessName: "FIXTURE Lead Outreach", contactName: "FIXTURE Lead Person", email: "lead@fixture-lead.example.test", auditId: id })).json();
  expect(lead.id, JSON.stringify(lead)).toBeTruthy();
  await page.goto(`/dashboard/leads/${lead.id}`);
  await page.getByRole("link", { name: "Draft outreach" }).click();
  await page.waitForURL(/outreach\/new\?auditId=.*&leadId=/);
  await expect(page.getByRole("heading", { name: /Draft outreach:/ })).toBeVisible();
});

test("an audit with no verified issues says so and writes a neutral introduction only on request", async ({ page, request }) => {
  const { id } = await findAudit(request, "FIXTURE Clinic 22");
  await page.goto(`/dashboard/outreach/new?auditId=${id}`);
  await expect(page.getByText("This audit has no verified issues. Drafting is not available unless you choose a neutral introduction.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Generate draft" })).toBeDisabled();
  await page.getByLabel(/Write a neutral introduction/).check();
  await page.getByRole("button", { name: "Generate draft" }).click();
  const full = page.getByTestId("full-message");
  await expect(full).toContainText("introduce");
  await expect(full).not.toContainText(/problem|issue|missing/i);
  await expect(page.getByLabel("Verified issues", { exact: true })).toHaveValue("");
});

test("do-not-contact list: adding a domain blocks drafting, removing it allows drafting again", async ({ page, request, baseURL }) => {
  const { id } = await findAudit(request, "FIXTURE Clinic 21");
  await page.goto("/dashboard/settings/suppression");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expectNoAxeViolations(page);
  await page.getByLabel("Type").selectOption("domain");
  await page.getByLabel("Address or domain").fill("https://www.fixture-21.example.test/");
  const [added] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === "/api/suppression" && r.request().method() === "POST"),
    page.getByRole("button", { name: "Add to list" }).click(),
  ]);
  expect(added.ok()).toBe(true);
  await expect(page.getByText("Added to the do-not-contact list.").first()).toBeVisible();
  await expect(page.locator("li", { hasText: "fixture-21.example.test" })).toBeVisible();

  await page.goto(`/dashboard/outreach/new?auditId=${id}`);
  await expect(page.getByText("Drafting is blocked.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Generate draft" })).toHaveCount(0);
  // the server refuses too, whatever the page shows
  const res = await api(request, baseURL!, "POST", "/api/outreach/generate", { auditId: id, recipientName: "x", recipientEmail: "" });
  expect(res.status()).toBe(403);
  expect((await res.json()).code).toBe("suppressed");

  await page.goto("/dashboard/settings/suppression");
  await page.getByRole("button", { name: /Remove fixture-21.example.test/ }).click();
  const [removed] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === "/api/suppression" && r.request().method() === "DELETE"),
    page.locator("dialog[open]").getByRole("button", { name: "Remove", exact: true }).click(),
  ]);
  expect(removed.ok()).toBe(true);
  await expect(page.getByText("Removed from the list.").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Remove fixture-21.example.test/ })).toHaveCount(0);
  await page.goto(`/dashboard/outreach/new?auditId=${id}`);
  await expect(page.getByRole("button", { name: "Generate draft" })).toBeVisible();
});

test("opt-out and delete personal data from a prospect page", async ({ page, request, baseURL }) => {
  const created = await (await api(request, baseURL!, "POST", "/api/prospects", { businessName: "FIXTURE Privacy Dental", website: "https://fixture-privacy.example.test", email: "owner@fixture-privacy.example.test", contactName: "FIXTURE Owner", notes: "private note" })).json();
  await page.goto(`/dashboard/prospects/${created.id}`);
  await page.getByRole("button", { name: "Record opt-out" }).click();
  await page.locator("dialog[open]").getByRole("button", { name: "Record opt-out" }).click();
  await expect(page.getByText("Opt-out recorded.").first()).toBeVisible();
  await page.reload();
  await expect(page.getByRole("status").filter({ hasText: "Do not contact" })).toBeVisible();
  await expect(page.getByText("Drafting is blocked while this prospect is marked do not contact.")).toBeVisible();
  const sup = await (await request.get("/api/suppression")).json();
  expect(sup.items.map((i: { value: string }) => i.value)).toEqual(expect.arrayContaining(["owner@fixture-privacy.example.test", "fixture-privacy.example.test"]));

  await page.getByRole("button", { name: "Delete personal data" }).click();
  const dlg = page.locator("dialog[open]");
  await dlg.getByLabel("Type the business name to confirm").fill("wrong name");
  await dlg.getByRole("button", { name: "Delete personal data" }).click();
  await expect(dlg.getByRole("alert")).toBeVisible();
  await dlg.getByLabel("Type the business name to confirm").fill("FIXTURE Privacy Dental");
  await dlg.getByRole("button", { name: "Delete personal data" }).click();
  await expect(page.getByText("Personal data erased.").first()).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Erased prospect" })).toBeVisible();
  const after = await (await request.get(`/api/prospects/${created.id}`)).json();
  expect(after).toMatchObject({ contactName: "", email: "", notes: "", status: "do_not_contact" });
  const sup2 = await (await request.get("/api/suppression")).json();
  expect(JSON.stringify(sup2)).not.toContain("owner@fixture-privacy");
});

test("templates: starters, edit with live preview, unknown variable blocked, duplicate, default, delete", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.getByRole("link", { name: "Templates" }).first()).toBeVisible();
  await page.getByRole("link", { name: "Templates" }).first().click();
  await page.waitForURL(/\/dashboard\/templates$/);
  await expect(page.getByText("No templates yet.")).toBeVisible();
  await expectNoAxeViolations(page);

  await page.getByRole("button", { name: "Add starter templates" }).click();
  await expect(page.getByText(/Added 10 starter templates/).first()).toBeVisible();
  await expect(page.locator("ul li h3")).toHaveCount(10);
  await page.getByRole("link", { name: "Website speed" }).click();
  await expect(page.locator("ul li h3")).toHaveCount(1);
  await page.getByRole("link", { name: "All", exact: true }).click();

  await page.getByRole("button", { name: /^Edit SEO outreach$/ }).click();
  await expect(page.getByText("Preview with sample values")).toBeVisible();
  await expect(page.locator("#tpl-prev-h ~ pre")).toContainText("Hello Sample Contact");
  await page.getByLabel("Body").fill("Hello {{contact_name}}, {{not_allowed}}");
  await expect(page.getByRole("alert").filter({ hasText: "Unknown variables: {{not_allowed}}" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save template" })).toBeDisabled();
  await page.getByLabel("Body").fill("Hello {{contact_name}} from {{agency_name}}. <b>bold</b>");
  await page.getByRole("button", { name: "{{signature}}" }).click();
  await expect(page.locator("#tpl-prev-h ~ pre")).toContainText("<b>bold</b>"); // shown as text, never as markup
  await expect(page.locator("#tpl-prev-h ~ pre b")).toHaveCount(0);
  await page.getByRole("button", { name: "Save template" }).click();
  await expect(page.getByText("Template saved.").first()).toBeVisible();

  await page.getByRole("button", { name: /^Duplicate SEO outreach$/ }).click();
  await expect(page.getByText("Template duplicated.").first()).toBeVisible();
  await expect(page.locator("ul li h3", { hasText: "SEO outreach (copy)" })).toBeVisible();
  await page.getByRole("button", { name: /^Make default SEO outreach$/ }).click();
  await expect(page.getByText("Default for SEO set.").first()).toBeVisible();
  await expect(page.locator("li", { hasText: "SEO outreach" }).first().getByText("Default", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Delete SEO outreach \(copy\)$/ }).click();
  await page.locator("dialog[open]").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("Template deleted.").first()).toBeVisible();
  await expect(page.locator("ul li h3")).toHaveCount(10);
  await page.getByRole("button", { name: "Add starter templates" }).click();
  await expect(page.getByText("All starter templates are already there.").first()).toBeVisible();
});

test("a saved template is used by the composer and shows missing values visibly", async ({ page, request }) => {
  await setAgencyIfNeeded(request);
  const { id } = await findAudit(request, "FIXTURE Clinic 23");
  await page.goto(`/dashboard/outreach/new?auditId=${id}`);
  await page.getByLabel("Start from").selectOption({ label: "Audit outreach" });
  await page.getByRole("button", { name: "Generate draft" }).click();
  const full = page.getByTestId("full-message");
  await expect(full).toContainText("Hello [contact_name missing],");
  await expect(page.getByRole("alert").filter({ hasText: "unfilled placeholder" })).toBeVisible();
  // approving needs the flag to be acknowledged
  await page.getByLabel("I reviewed this message").check();
  await expect(page.getByRole("button", { name: "Approve and open in mail app" })).toBeDisabled();
  await page.getByLabel("I have checked these points").check();
  await expect(page.getByRole("button", { name: "Approve and open in mail app" })).toBeEnabled();
});

async function setAgencyIfNeeded(request: APIRequestContext) {
  const cur = await (await request.get("/api/settings/agency")).json();
  expect(cur.address).toBeTruthy();
}

test("completion screen links to the composer after a real audit", async ({ page, request }) => {
  const online = await request.get("https://example.com/", { timeout: 8000 }).then((r) => r.ok(), () => false);
  test.skip(!online, "example.com is not reachable from this machine, so the real audit fetch cannot run");
  await page.goto("/dashboard/audits/new");
  await page.fill("input[name=url]", "https://example.com/");
  await page.fill("input[name=businessName]", "FIXTURE Completion Check");
  await page.click('button:has-text("Run audit")');
  const again = page.locator("dialog[open] button:has-text('Audit anyway')");
  const completed = page.getByText("Open audit details");
  await expect(again.or(completed)).toBeVisible({ timeout: 90_000 });
  if (await again.isVisible()) await again.click();
  await expect(page.getByText("Open audit details")).toBeVisible({ timeout: 90_000 });
  await page.getByRole("link", { name: "Draft outreach" }).click();
  await page.waitForURL(/\/dashboard\/outreach\/new\?auditId=/);
  await expect(page.getByRole("heading", { name: /Draft outreach: FIXTURE Completion Check/ })).toBeVisible();
});

for (const width of [360, 768, 1280]) {
  test(`new pages: no overflow and no axe violations at ${width}px`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 900 });
    const { id } = await findAudit(request, "FIXTURE Clinic 23");
    await page.goto(`/dashboard/outreach/new?auditId=${id}`);
    await expect(page.getByRole("heading", { name: /Draft outreach:/ })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page);
    await page.getByRole("button", { name: "Generate draft" }).click();
    await expect(page.getByTestId("full-message")).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page);
    for (const path of ["/dashboard/templates", "/dashboard/settings/suppression"]) {
      await page.goto(path);
      await expect(page.locator("h1")).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await expectNoAxeViolations(page);
    }
    await page.goto("/dashboard/templates");
    await page.getByRole("button", { name: "New template" }).click();
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page);
  });
}
