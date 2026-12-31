import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "./db-helper";
import { authedAs, state } from "./api/harness";
import { login } from "./phase2-helpers";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

import ProspectsPage from "@/app/dashboard/prospects/page";
import NewProspectPage from "@/app/dashboard/prospects/new/page";
import ProspectPage from "@/app/dashboard/prospects/[id]/page";
import FollowUpsPage from "@/app/dashboard/follow-ups/page";
import LeadPage from "@/app/dashboard/leads/[id]/page";
import LeadsPage from "@/app/dashboard/leads/page";
import { NAV_ITEMS, breadcrumbs } from "@/components/shell/nav";
import { isValidElement, type ReactElement } from "react";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(async () => {
  await clearAll();
  authedAs(undefined);
});

// The page body is an async server component inside <Suspense>: walk the tree and run it, as React would.
async function findAndRun(node: unknown): Promise<void> {
  if (!isValidElement(node)) return;
  const el = node as ReactElement<{ children?: unknown }>;
  if (typeof el.type === "function" && el.type.constructor.name === "AsyncFunction") {
    await (el.type as (p: unknown) => Promise<unknown>)(el.props);
    return;
  }
  for (const k of ([] as unknown[]).concat(el.props?.children ?? [])) await findAndRun(k);
}
const sp = { searchParams: Promise.resolve({}) } as never;
const id = { params: Promise.resolve({ id: "a".repeat(24) }) } as never;

describe("every new private page authenticates on its own", () => {
  it("redirects to /login without a session", async () => {
    await expect(findAndRun(ProspectsPage(sp))).rejects.toThrow("REDIRECT:/login");
    await expect(findAndRun(NewProspectPage())).rejects.toThrow("REDIRECT:/login");
    await expect(findAndRun(ProspectPage(id))).rejects.toThrow("REDIRECT:/login");
    await expect(findAndRun(FollowUpsPage(sp))).rejects.toThrow("REDIRECT:/login");
    await expect(findAndRun(LeadPage(id))).rejects.toThrow("REDIRECT:/login");
    await expect(findAndRun(LeadsPage({ searchParams: Promise.resolve({ view: "board" }) }))).rejects.toThrow("REDIRECT:/login");
  });
  it("renders for a signed-in user, and a missing record is a 404 not a crash", async () => {
    await login();
    await expect(findAndRun(ProspectsPage(sp))).resolves.toBeUndefined();
    await expect(findAndRun(FollowUpsPage(sp))).resolves.toBeUndefined();
    await expect(findAndRun(ProspectPage(id))).rejects.toThrow("NOT_FOUND");
    await expect(findAndRun(LeadPage(id))).rejects.toThrow("NOT_FOUND");
  });
});

describe("navigation lists only what is built", () => {
  it("has Prospects, Follow-ups and Templates with real routes, in the planned order", () => {
    expect(NAV_ITEMS.map((n) => n.label)).toEqual(["Overview", "Audits", "Prospects", "Leads", "Follow-ups", "Templates", "Schedules", "Analytics", "Settings"]);
    expect(NAV_ITEMS.map((n) => n.href)).toEqual(["/dashboard", "/dashboard/audits", "/dashboard/prospects", "/dashboard/leads", "/dashboard/follow-ups", "/dashboard/templates", "/dashboard/schedules", "/dashboard/analytics", "/dashboard/settings"]);
  });
  it("breadcrumbs name the new pages", () => {
    expect(breadcrumbs("/dashboard/prospects/new").map((c) => c.label)).toEqual(["Overview", "Prospects", "New prospect"]);
    expect(breadcrumbs("/dashboard/follow-ups").map((c) => c.label)).toEqual(["Overview", "Follow-ups"]);
    expect(breadcrumbs("/dashboard/audits/new").map((c) => c.label)).toEqual(["Overview", "Audits", "New audit"]);
  });
});
