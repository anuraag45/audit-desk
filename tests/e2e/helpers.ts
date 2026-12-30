import fs from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type APIRequestContext, type Page } from "@playwright/test";

// Fixture account created by scripts/e2e-seed.ts. Not a real credential.
export const EMAIL = "e2e@example.test";
export const SECURITY_EMAIL = "e2e-security@example.test";
export const PASSWORD = "e2e-fixture-password-123456";
export const VIEWPORTS = [360, 390, 768, 1024, 1280, 1440, 1920] as const;
export const STATE_DIR = path.resolve(__dirname, "../../.e2e");

export type Manifest = {
  audits: { total: number; complete: number; failed: number; pending: number; thisMonth: number };
  leads: { total: number; new: number; contacted: number; won: number; lost: number };
};
export function readManifest(baseURL: string): Manifest {
  const port = new URL(baseURL).port;
  return JSON.parse(fs.readFileSync(path.join(STATE_DIR, `manifest-${port}.json`), "utf8"));
}

/** Every distinct WCAG 2.x A/AA/2.2 AA violation fails the test and is listed with its selectors. */
export async function expectNoAxeViolations(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const summary = r.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")}`);
  expect(summary, "axe violations").toEqual([]);
}

export async function expectNoHorizontalOverflow(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, "horizontal overflow in px").toBeLessThanOrEqual(0);
}

export async function login(page: Page, opts: { email?: string; password?: string; next?: string } = {}) {
  await page.goto(`/login${opts.next ? `?next=${encodeURIComponent(opts.next)}` : ""}`);
  await page.fill("input[name=email]", opts.email ?? EMAIL);
  await page.fill("input[name=password]", opts.password ?? PASSWORD);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/login")), page.click("button")]);
}

/** Fixture audits are found through the app's own list API, by name. */
export async function findAudit(request: APIRequestContext, q: string, extra = "") {
  const res = await request.get(`/api/audits?q=${encodeURIComponent(q)}${extra}`);
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.items.length, `audit matching "${q}"`).toBeGreaterThan(0);
  const item = body.items[0];
  const detail = await (await request.get(`/api/audits/${item.id}`)).json();
  return { id: item.id as string, slug: detail.slug as string, name: item.businessName as string, total: body.total as number };
}

let ipCounter = 10;
/** A distinct client IP per call, so public-endpoint rate limits do not couple unrelated tests. */
export const freshIp = () => `10.9.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;
