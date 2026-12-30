import { expect, test, type APIRequestContext } from "@playwright/test";
import { expectNoAxeViolations, expectNoHorizontalOverflow, findAudit } from "./helpers";

// CSV export and import (two steps, explicit confirmation) and the report views panel.
// Every record created here is a labelled FIXTURE on example.test. Nothing is sent anywhere.
test.describe.configure({ mode: "serial" });

const api = (request: APIRequestContext, baseURL: string, method: string, path: string, data?: object) =>
  request.fetch(path, { method, headers: { origin: new URL(baseURL).origin, "content-type": "application/json" }, data });

const FILE = [
  "Company,Site,Contact,Mail,Telephone",
  "FIXTURE Import One,import-one.example.test,Ida,ida@import-one.example.test,+44 20 7946 0001",
  "FIXTURE Import Two,import-two.example.test,,,",
  ",import-three.example.test,,,",
  'FIXTURE Import Evil,import-evil.example.test,"=HYPERLINK(""http://x"")",,',
  "FIXTURE Import One Again,import-one.example.test,,,",
].join("\r\n");

test("private data routes refuse a visitor without a session", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { "x-forwarded-for": "10.0.5.1" } });
  const page = await ctx.newPage();
  await page.goto("/dashboard/settings/data");
  expect(page.url()).toContain("/login");
  for (const p of ["/api/export/prospects", "/api/import/template?target=leads", `/api/prospects/${"0123456789abcdef01234567"}/data-export`]) expect((await ctx.request.get(p)).status(), p).toBe(401);
  for (const p of ["/api/import/preview", "/api/import/commit"]) {
    const res = await ctx.request.fetch(p, { method: "POST", headers: { origin: "https://evil.example", "content-type": "application/json" }, data: {} });
    expect([401, 403], p).toContain(res.status());
  }
  await ctx.close();
});

test("import wizard: preview first, nothing saved until the confirmation, invalid-row report", async ({ page, request }) => {
  const count = async () => (await (await request.get("/api/prospects?q=FIXTURE%20Import")).json()).total as number;
  expect(await count()).toBe(0);
  await page.goto("/dashboard/settings/data");
  await expect(page.getByRole("heading", { name: "Import prospects or leads" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByLabel("CSV file (UTF-8, up to 2 MB and 1000 rows)").setInputFiles({ name: "fixture-prospects.csv", mimeType: "text/csv", buffer: Buffer.from(FILE, "utf8") });

  // Step 2 and 3: the columns were matched by heading names, the checks ran, nothing was written.
  await expect(page.getByRole("heading", { name: "Step 3. Preview and checks" })).toBeVisible();
  await expect(page.getByLabel("Business name (required)")).toHaveValue("0");
  const counts = page.locator("#imp-3-h ~ ul");
  await expect(counts).toContainText("2Will import");
  await expect(counts).toContainText("2Invalid");
  await expect(counts).toContainText("1Duplicate, skipped");
  await expect(page.getByRole("region", { name: "Preview of the first 20 rows" })).toContainText("starts with = + - or @");
  expect(await count()).toBe(0);

  // Mail and Telephone are matched through aliases.
  await expect(page.getByLabel("Email")).toHaveValue("3");
  await expect(page.getByLabel("Phone")).toHaveValue("4");

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /Download the report of these rows/ }).click();
  expect((await download).suggestedFilename()).toContain("rows-not-imported");

  // Step 4: the button stays disabled until the box is ticked.
  const go = page.getByRole("button", { name: "Import 2 prospects" });
  await expect(go).toBeDisabled();
  await expectNoAxeViolations(page);
  await page.getByLabel(/I have reviewed the preview/).check();
  await expect(go).toBeEnabled();
  await go.click();
  await expect(page.getByRole("heading", { name: "Import finished" })).toBeVisible();
  await expect(page.getByText("2 prospects imported.")).toBeVisible();
  await expect(page.getByText("1 duplicates skipped.")).toBeVisible();
  await expect(page.getByText("2 invalid rows skipped.")).toBeVisible();
  expect(await count()).toBe(2);
  const one = (await (await request.get("/api/prospects?q=FIXTURE%20Import%20One")).json()).items[0];
  expect(one).toMatchObject({ source: "import", status: "new", email: "ida@import-one.example.test" });

  // The same file again: every row is now a duplicate or invalid, so nothing can be imported.
  await page.getByRole("button", { name: "Import another file" }).click();
  await page.getByLabel("CSV file (UTF-8, up to 2 MB and 1000 rows)").setInputFiles({ name: "fixture-prospects.csv", mimeType: "text/csv", buffer: Buffer.from(FILE, "utf8") });
  await expect(page.getByText("No rows can be imported.")).toBeVisible();
});

test("import wizard refuses a file that is not CSV text and a malformed one with a clear message", async ({ page }) => {
  await page.goto("/dashboard/settings/data");
  await page.waitForLoadState("networkidle"); // the file input handler exists only after hydration
  const input = page.getByLabel("CSV file (UTF-8, up to 2 MB and 1000 rows)");
  await input.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("a,b") });
  await expect(page.locator("p[role=alert]")).toContainText("Choose a .csv file");
  await input.setInputFiles({ name: "bad.csv", mimeType: "text/csv", buffer: Buffer.from('business_name\n"never closed') });
  await expect(page.locator("p[role=alert]")).toContainText("never closed");
  await input.setInputFiles({ name: "latin.csv", mimeType: "text/csv", buffer: Buffer.from([0x62, 0x0a, 0xe9, 0xff]) });
  await expect(page.locator("p[role=alert]")).toContainText("not UTF-8");
});

test("export: files are CSV with a BOM, formulas neutralised, notes only when asked", async ({ request, baseURL }) => {
  const created = await api(request, baseURL!, "POST", "/api/prospects", { businessName: "=SUM(1+1) FIXTURE Export", notes: "FIXTURE-PRIVATE-NOTE", phone: "+44 20 7946 0002" });
  expect(created.status()).toBe(201);
  const plain = await request.get("/api/export/prospects");
  expect(plain.status()).toBe(200);
  expect(plain.headers()["content-type"]).toContain("text/csv");
  expect(plain.headers()["content-disposition"]).toContain("attachment");
  const bytes = await plain.body();
  expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  const text = bytes.toString("utf8");
  expect(text).toContain("'=SUM(1+1) FIXTURE Export");
  expect(text).not.toContain("FIXTURE-PRIVATE-NOTE");
  expect(await (await request.get("/api/export/prospects?notes=1")).text()).toContain("FIXTURE-PRIVATE-NOTE");
  const audits = await (await request.get("/api/export/audits")).text();
  expect(audits).toContain("FIXTURE Clinic 21");
  expect(audits).not.toContain("base64");
  expect((await request.get("/api/export/everything")).status()).toBe(404);
});

test("data page has working export links and passes axe at 360, 768 and 1280", async ({ page }) => {
  await page.goto("/dashboard/settings/data");
  await expect(page.getByRole("link", { name: /Download prospects CSV/ })).toHaveAttribute("href", "/api/export/prospects");
  await expect(page.getByRole("link", { name: /With notes.*prospects/ })).toHaveAttribute("href", "/api/export/prospects?notes=1");
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expectNoAxeViolations(page);
    await expectNoHorizontalOverflow(page);
  }
});

test("outreach settings save the opt-out wording and window, and drafts use them", async ({ page, request, baseURL }) => {
  await page.goto("/dashboard/settings/outreach");
  await page.waitForLoadState("networkidle");
  const footer = page.getByLabel("Opt-out line in every draft footer");
  await footer.clear();
  await footer.fill("Reply NO MORE FIXTURE and I will stop writing to you.");
  await expect(footer).toHaveValue("Reply NO MORE FIXTURE and I will stop writing to you.");
  await page.getByLabel("Recently contacted window (days)").fill("7");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Outreach settings saved.")).toBeVisible();
  expect(await (await request.get("/api/settings/outreach")).json()).toEqual({ optOutLine: "Reply NO MORE FIXTURE and I will stop writing to you.", recentContactDays: 7 });
  const agency = { name: "FIXTURE Agency", contactPerson: "Sam Fixture", email: "hello@fixture-agency.example.test", phone: "", whatsapp: "", website: "", address: "1 Fixture Street, Example City", signature: "", currency: "USD", timeZone: "UTC" };
  expect((await api(request, baseURL!, "PUT", "/api/settings/agency", agency)).status()).toBe(200);
  const { id } = await findAudit(request, "FIXTURE Clinic 25");
  await page.goto(`/dashboard/outreach/new?auditId=${id}`);
  await page.getByLabel("Recipient email").fill("sky@fixture-25.example.test");
  await page.getByRole("button", { name: "Generate draft" }).click();
  await expect(page.getByTestId("full-message")).toContainText("Reply NO MORE FIXTURE");
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expectNoAxeViolations(page);
  }
  await api(request, baseURL!, "PUT", "/api/settings/outreach", { optOutLine: "If you do not want to hear from us again, reply with the word STOP and we will not contact you again.", recentContactDays: 14 });
});

test("follow-up draft needs a recorded message, then is written only from the record", async ({ page, request, baseURL }) => {
  const { id: auditId } = await findAudit(request, "FIXTURE Clinic 22");
  const p = await (await api(request, baseURL!, "POST", "/api/prospects/from-audit", { auditId })).json();
  expect((await api(request, baseURL!, "PATCH", `/api/prospects/${p.id}`, { contactName: "Fay", email: "fay@followed.example.test", notes: "Prefers mornings." })).status()).toBe(200);
  const gen = await api(request, baseURL!, "POST", "/api/outreach/generate", { kind: "follow_up", auditId, prospectId: p.id, recipientName: "Fay", recipientEmail: "fay@followed.example.test" });
  expect(gen.status()).toBe(409);
  expect((await gen.json()).code).toBe("no_history");
  expect((await api(request, baseURL!, "POST", "/api/communications", { entityType: "prospect", entityId: p.id, direction: "outbound", channel: "email", subject: "FIXTURE first note", body: "x", at: new Date(Date.now() - 5 * 86_400_000).toISOString() })).status()).toBe(201);
  await page.goto(`/dashboard/outreach/new?auditId=${auditId}&prospectId=${p.id}&kind=follow_up`);
  await expect(page.getByRole("heading", { name: /Draft follow-up: FIXTURE Clinic 22/ })).toBeVisible();
  await expect(page.getByText("It does not say that the person read or viewed anything.")).toBeVisible();
  await page.getByRole("button", { name: "Generate draft" }).click();
  await expect(page.getByTestId("full-message")).toContainText("FIXTURE first note");
  await expect(page.getByTestId("full-message")).toContainText("following up");
  await expectNoAxeViolations(page);
  // The prospect page offers the same entry point.
  await page.goto(`/dashboard/prospects/${p.id}`);
  await expect(page.getByRole("link", { name: "Draft a follow-up" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Download their data (JSON)" })).toBeVisible();
});

test("report views: a browser visit counts, a bot and the signed-in owner do not, numbers are labelled estimates", async ({ page, request, browser, baseURL }) => {
  const { id, slug } = await findAudit(request, "FIXTURE Clinic 23");
  const panel = async () => {
    await page.goto(`/dashboard/audits/${id}`);
    return page.locator("section[aria-labelledby=analytics-h]");
  };
  await expect(await panel()).toContainText("Page loads counted0");

  // Owner preview (this context holds the session cookie): not counted.
  expect((await page.request.get(`/r/${slug}`)).status()).toBe(200);
  // Known crawler: not counted.
  const bot = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] }, userAgent: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", extraHTTPHeaders: { "x-forwarded-for": "10.0.6.1" } });
  expect((await bot.request.get(`/r/${slug}`)).status()).toBe(200);
  await bot.close();
  // An ordinary browser, signed out: counted, twice, as one approximate visitor.
  const visitor = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] }, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36", extraHTTPHeaders: { "x-forwarded-for": "10.0.6.2" } });
  const vp = await visitor.newPage();
  await vp.goto(`/r/${slug}`);
  await vp.goto(`/r/${slug}`);
  await visitor.close();

  await expect.poll(async () => (await (await panel()).textContent()) ?? "", { timeout: 15_000 }).toContain("Page loads counted2");
  const text = await (await panel()).innerText();
  expect(text).toContain("Approximate unique visitors");
  expect(text).toContain("about 1");
  expect(text).toContain("These are estimates");
  expect(text).toContain("cannot show who looked at the report");
  expect(text).not.toMatch(/viewed by|was viewed|read it/i);
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expectNoAxeViolations(page);
    await expectNoHorizontalOverflow(page);
  }
});
