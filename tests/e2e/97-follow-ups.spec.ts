import { expect, test, type APIRequestContext } from "@playwright/test";
import { expectNoAxeViolations, expectNoHorizontalOverflow } from "./helpers";

// Follow-up flows: create, validation (date and IANA zone), views, complete, snooze, reschedule, cancel,
// overdue on Overview and in notifications.
test.describe.configure({ mode: "serial" });

const api = (request: APIRequestContext, baseURL: string, method: string, path: string, data?: object) =>
  request.fetch(path, { method, headers: { origin: new URL(baseURL).origin, "content-type": "application/json" }, data });

let prospectId = "";
test.beforeAll(async ({ request, baseURL }) => {
  const res = await api(request, baseURL!, "POST", "/api/prospects", { businessName: "FIXTURE Follow-up Dental", email: "fu@fixture.example.test" });
  prospectId = (await res.json()).id;
});

test("empty views say so, and the four views are links", async ({ page }) => {
  await page.goto("/dashboard/follow-ups");
  await expect(page.getByRole("heading", { name: "Follow-ups", exact: true })).toBeVisible();
  await expect(page.getByText("Nothing is overdue.")).toBeVisible();
  for (const v of ["Overdue", "Today", "Upcoming", "Completed"]) await expect(page.getByRole("link", { name: new RegExp(`^${v} \\(\\d+\\)$`) })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Overdue/ })).toHaveAttribute("aria-current", "page");
});

test("create a follow-up: invalid zone is rejected, a valid one is stored with its zone", async ({ page }) => {
  await page.goto("/dashboard/follow-ups?view=upcoming");
  await page.locator("#fu-link").selectOption({ label: "FIXTURE Follow-up Dental" });
  await page.locator("#fu-date").fill("2099-06-01");
  await page.locator("#fu-time").fill("14:00");
  await page.locator("#fu-zone").fill("Mars/Phobos");
  await page.getByRole("button", { name: "Schedule follow-up" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /zone/i })).toBeVisible();
  await page.locator("#fu-zone").fill("America/New_York");
  await page.locator("#fu-note").fill("Send the proposal");
  await page.getByRole("button", { name: "Schedule follow-up" }).click();
  await expect(page.getByText("Follow-up scheduled.").first()).toBeVisible();
});

test("the follow-up is stored in UTC with its zone and listed on a sensible view", async ({ page, request }) => {
  // 2099-06-01 14:00 in New York (EDT, UTC-4) is 18:00 UTC.
  const body = await (await request.get("/api/follow-ups?view=upcoming")).json();
  expect(body.counts.upcoming).toBe(0); // 2099 is beyond the 30 day window
  const prospect = await (await request.get(`/api/prospects/${prospectId}`)).json();
  expect(new Date(prospect.nextFollowUpAt).toISOString()).toBe("2099-06-01T18:00:00.000Z");
  await page.goto(`/dashboard/prospects/${prospectId}`);
  await expect(page.getByText(/America\/New_York/).first()).toBeVisible();
  await expect(page.getByText("Send the proposal")).toBeVisible();
});

test("an overdue follow-up shows on Overview, in the Overdue view and as one notification", async ({ page, request, baseURL }) => {
  const past = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
  const res = await api(request, baseURL!, "POST", "/api/follow-ups", { date: past, time: "08:00", timeZone: "UTC", prospectId, type: "call", note: "Chase reply" });
  expect(res.status()).toBe(201);
  await page.goto("/dashboard/follow-ups");
  await expect(page.getByText("Chase reply")).toBeVisible();
  await page.goto("/dashboard?range=all");
  const tile = async (label: string) => (await page.locator("li", { has: page.locator("p", { hasText: new RegExp(`^${label}$`) }) }).first().locator("p.font-display").innerText()).trim();
  expect(await tile("Overdue follow-ups")).toBe("1");
  const first = (await (await request.get("/api/notifications?list=1&pageSize=50")).json()).items as { type: string }[];
  expect(first.filter((n) => n.type === "follow_up_overdue")).toHaveLength(1);
  await page.reload();
  const again = (await (await request.get("/api/notifications?list=1&pageSize=50")).json()).items as { type: string }[];
  expect(again.filter((n) => n.type === "follow_up_overdue"), "de-duplicated after reload").toHaveLength(1);
});

test("snooze, reschedule, complete with a log, and cancel", async ({ page, request, baseURL }) => {
  await page.goto("/dashboard/follow-ups");
  const item = page.locator("li", { hasText: "Chase reply" });
  // Snooze by one day counts from now (or from the due time if that is later), so an overdue item leaves Overdue.
  await item.getByRole("button", { name: /^Snooze/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "1 day" }).click();
  await expect(page.getByText("Snoozed for 1 day.").first()).toBeVisible();

  await expect(page.getByText("Nothing is overdue.")).toBeVisible();
  await page.goto("/dashboard/follow-ups?view=upcoming");
  await page.locator("li", { hasText: "Chase reply" }).getByRole("button", { name: /^Reschedule/ }).click();
  const dlg = page.getByRole("dialog");
  await dlg.locator('input[name="date"]').fill("2099-01-02");
  await dlg.locator('input[name="time"]').fill("09:15");
  await dlg.locator('input[name="timeZone"]').fill("Not/AZone");
  await dlg.getByRole("button", { name: "Reschedule" }).click();
  await expect(dlg.getByRole("alert")).toBeVisible();
  await dlg.locator('input[name="timeZone"]').fill("Asia/Kolkata");
  await dlg.getByRole("button", { name: "Reschedule" }).click();
  await expect(page.getByText("Rescheduled.").first()).toBeVisible();
  const all = await (await request.get(`/api/prospects/${prospectId}`)).json();
  expect(new Date(all.nextFollowUpAt).getTime()).toBeLessThan(new Date("2099-06-01T18:00:00Z").getTime()); // earliest open one is the rescheduled 2099-01-02 03:45 UTC
  expect(new Date(all.nextFollowUpAt).toISOString()).toBe("2099-01-02T03:45:00.000Z");

  // Complete with a log.
  await page.goto(`/dashboard/prospects/${prospectId}`);
  await page.getByRole("button", { name: /^Complete follow-up for FIXTURE Follow-up Dental$/ }).first().click();
  await page.getByRole("dialog").getByLabel(/Log what happened/).fill("Replied, wants a quote");
  await page.getByRole("dialog").getByRole("button", { name: "Mark done" }).click();
  await expect(page.getByText("Marked done.").first()).toBeVisible();
  // The "Schedule next" step follows; skipping it refreshes the page.
  await expect(page.getByRole("dialog", { name: "Schedule next follow-up?" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Skip" }).click();
  await expect(page.getByText("Replied, wants a quote")).toBeVisible(); // the timeline entry

  await page.goto("/dashboard/follow-ups?view=completed");
  await expect(page.getByText("Chase reply")).toBeVisible();
  // A completed follow-up cannot be acted on again.
  const done = await (await request.get("/api/follow-ups?view=completed")).json();
  const res = await api(request, baseURL!, "PATCH", `/api/follow-ups/${done.items[0].id}`, { action: "cancel" });
  expect(res.status()).toBe(409);

  // Cancel the remaining one through the dialog.
  await page.goto(`/dashboard/prospects/${prospectId}`);
  await page.getByRole("button", { name: /^Cancel follow-up for/ }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel follow-up" }).click();
  await expect(page.getByText("Cancelled.").first()).toBeVisible();
  await expect(page.getByText("No open follow-ups.")).toBeVisible();
  const final = await (await request.get(`/api/prospects/${prospectId}`)).json();
  expect(final.nextFollowUpAt).toBeNull();
});

test("Schedule next after completing creates the next follow-up, and the nav badge counts overdue plus due today", async ({ page, request, baseURL }) => {
  const past = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  await api(request, baseURL!, "POST", "/api/follow-ups", { date: past, time: "08:00", timeZone: "UTC", prospectId, type: "call", note: "Badge one" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/dashboard/follow-ups");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: /^Follow-ups \(1 overdue or due today\)/ })).toBeVisible();

  await page.locator("li", { hasText: "Badge one" }).getByRole("button", { name: /^Complete/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Mark done" }).click();
  const dlg = page.getByRole("dialog", { name: "Schedule next follow-up?" });
  await dlg.locator('input[name="date"]').fill("2099-03-03");
  await dlg.locator('input[name="time"]').fill("10:00");
  await dlg.locator('input[name="note"]').fill("Second touch");
  await dlg.getByRole("button", { name: "Schedule next" }).click();
  await expect(page.getByText("Next follow-up scheduled.").first()).toBeVisible();
  const list = await (await request.get(`/api/prospects/${prospectId}`)).json();
  expect(list.nextFollowUpAt).toBeTruthy();
  await page.waitForLoadState("networkidle");
  await page.goto("/dashboard/prospects/" + prospectId);
  await expect(page.getByText("Second touch")).toBeVisible();
  // Nothing is overdue or due today any more, so no badge.
  await expect(nav.getByRole("link", { name: /^Follow-ups( \(current page\))?$/ })).toBeVisible();
  await expect(nav.getByText(/overdue or due today/)).toHaveCount(0);
  await page.locator("li", { hasText: "Second touch" }).getByRole("button", { name: /^Cancel follow-up/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel follow-up" }).click();
  await expect(page.getByText("Cancelled.").first()).toBeVisible();
});

for (const width of [360, 768, 1280]) {
  test(`follow-ups page: no overflow and no axe violations at ${width}px`, async ({ page, request, baseURL }) => {
    await page.setViewportSize({ width, height: 900 });
    await api(request, baseURL!, "POST", "/api/follow-ups", { date: "2099-02-02", time: "09:00", timeZone: "UTC", prospectId, note: `Axe ${width}` });
    for (const view of ["overdue", "today", "upcoming", "completed"]) {
      await page.goto(`/dashboard/follow-ups?view=${view}`);
      await expect(page.locator("h1")).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await expectNoAxeViolations(page);
    }
    // With an open follow-up and the action buttons present.
    await page.goto(`/dashboard/prospects/${prospectId}`);
    await expect(page.getByText(`Axe ${width}`)).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await expectNoAxeViolations(page);
  });
}
