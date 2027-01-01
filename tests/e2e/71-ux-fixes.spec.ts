import { expect, test } from "@playwright/test";
import { findAudit } from "./helpers";

// UX case study fixes (docs/ux/heuristic-evaluation.md). Each test pins one fixed finding.

test.describe("login form", () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test("fields have visible labels and 44 px touch targets (H-01)", async ({ page }) => {
    await page.goto("/login");
    for (const name of ["Email", "Password"]) {
      const input = page.getByLabel(name);
      await expect(input).toHaveCount(1);
      expect(await input.getAttribute("placeholder")).toBeNull();
      expect((await input.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    expect((await page.getByRole("button", { name: "Sign in" }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(page.locator("label", { hasText: "Email" })).toBeVisible();
  });

  test("a lost connection shows a message and re-enables the button (H-02)", async ({ page }) => {
    await page.goto("/login");
    await page.route("**/api/auth/login", (r) => r.abort());
    await page.getByLabel("Email").fill("e2e@example.test");
    await page.getByLabel("Password").fill("not-the-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.locator("p[role=alert]")).toContainText("Could not reach the server");
    await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });
});

test("enquiry errors name the cause (H-03)", async ({ page, request }) => {
  const { slug } = await findAudit(request, "FIXTURE Clinic 08");
  await page.goto(`/r/${slug}`);
  await page.waitForLoadState("networkidle");
  await page.locator("input[name=contactName]").fill("FIXTURE Visitor");
  await page.locator("input[name=email]").fill("v@fixture.test");
  const send = page.getByRole("button", { name: "Send my enquiry" });
  await page.route("**/api/r/*/enquiry", (r) => r.abort());
  await send.click();
  await expect(page.locator("p[role=alert]")).toContainText("Could not reach the server");
  await page.unroute("**/api/r/*/enquiry");
  await page.route("**/api/r/*/enquiry", (r) => r.fulfill({ status: 404, contentType: "application/json", body: "{}" }));
  await send.click();
  await expect(page.locator("p[role=alert]")).toContainText("no longer active");
});

test("ticked fixes stay ticked after a failed enquiry (H-03)", async ({ page, request }) => {
  const { slug } = await findAudit(request, "FIXTURE Clinic 08");
  await page.goto(`/r/${slug}`);
  await page.waitForLoadState("networkidle");
  const boxes = page.getByRole("checkbox");
  expect(await boxes.count()).toBeGreaterThan(1);
  await boxes.nth(0).click();
  await boxes.nth(1).click();
  await expect(page.getByText("2 selected")).toBeVisible();
  await page.locator("input[name=contactName]").fill("FIXTURE Visitor");
  await page.locator("input[name=email]").fill("v@fixture.test");
  await page.route("**/api/r/*/enquiry", (r) => r.abort());
  await page.getByRole("button", { name: "Send my enquiry" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("Your ticked fixes are kept");
  await expect(boxes.nth(0)).toBeChecked();
  await expect(boxes.nth(1)).toBeChecked();
  await expect(page.getByText("2 selected")).toBeVisible();
});
