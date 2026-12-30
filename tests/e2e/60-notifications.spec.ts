import { expect, test } from "@playwright/test";
import { expectNoAxeViolations, findAudit, freshIp } from "./helpers";

test.describe.configure({ mode: "serial" });

const bell = (page: import("@playwright/test").Page) => page.locator('header a[href="/dashboard/notifications"]');
const enquire = (request: import("@playwright/test").APIRequestContext, slug: string) =>
  request.post(`/api/r/${slug}/enquiry`, { headers: { "x-forwarded-for": freshIp() }, data: { contactName: "FIXTURE Visitor", email: "v@fixture.test", checkIds: [] } });
const unread = async (request: import("@playwright/test").APIRequestContext) => (await (await request.get("/api/notifications")).json()).unreadCount as number;

test("history, unread badge, lazy expiry notice created once, pagination", async ({ page, request }) => {
  await page.goto("/dashboard/notifications");
  await expect(page.getByText("FIXTURE notification").first()).toBeVisible();
  expect(await bell(page).getAttribute("aria-label")).toMatch(/\d+ unread/);
  const list = async () => (await (await request.get("/api/notifications?list=1&pageSize=50")).json()).items as { type: string }[];
  expect((await list()).filter((i) => i.type === "report_expiring")).toHaveLength(1);
  await page.reload();
  expect((await list()).filter((i) => i.type === "report_expiring"), "de-duplicated after a reload").toHaveLength(1);
  await expect(page.locator("nav[aria-label=Pagination]")).toHaveCount(1);
  await page.click('nav[aria-label=Pagination] a:has-text("Next")');
  await page.waitForURL(/page=2/);
});

test("mark one read lowers the count by one", async ({ page, request }) => {
  await page.goto("/dashboard/notifications");
  const before = await unread(request);
  await page.locator('button:has-text("Mark read")').first().click();
  await expect.poll(() => unread(request)).toBe(before - 1);
});

test("a new enquiry reaches the bell without a reload, mark all read clears it", async ({ page, request, baseURL }) => {
  await page.goto("/dashboard/notifications");
  const { slug } = await findAudit(request, "FIXTURE Clinic 05");
  const label = await bell(page).getAttribute("aria-label");
  expect((await enquire(request, slug)).status()).toBe(201);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(bell(page)).not.toHaveAttribute("aria-label", label!, { timeout: 8000 });
  await page.click('button:has-text("Mark all read")');
  await page.waitForSelector("text=0 unread");
  await expect(bell(page)).toHaveAttribute("aria-label", "Notifications");
  void baseURL;
});

test("a disabled notification type creates nothing", async ({ page, request }) => {
  await page.goto("/dashboard/settings/notifications");
  await page.uncheck('label:has-text("New enquiry or lead") input');
  await page.click('button:has-text("Save preferences")');
  await expect(page.getByText("Notification preferences saved").first()).toBeVisible();
  const { slug } = await findAudit(request, "FIXTURE Clinic 06");
  await enquire(request, slug);
  expect(await unread(request)).toBe(0);
  await expectNoAxeViolations(page);
});
