import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "./db-helper";
import { authedAs, state } from "./api/harness";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));
// redirect() throws in Next.js; mirror that so the page stops rendering.
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
}));

import DashboardLayout from "@/app/dashboard/layout";
import OverviewPage from "@/app/dashboard/page";
import NewAuditPage from "@/app/dashboard/audits/new/page";
import LeadsPage from "@/app/dashboard/leads/page";
import { signSession } from "@/lib/auth";
import { Audit } from "@/models/Audit";
import { User } from "@/models/User";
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

// The page body is a server component inside <Suspense>; walk the element tree to find and run the
// auth-checking async component, exactly as React would.
async function findAndRun(node: unknown): Promise<void> {
  if (!isValidElement(node)) return;
  const el = node as ReactElement<{ children?: unknown }>;
  if (typeof el.type === "function" && el.type.constructor.name === "AsyncFunction") {
    await (el.type as (p: unknown) => Promise<unknown>)(el.props);
    return;
  }
  const kids = ([] as unknown[]).concat(el.props?.children ?? []);
  for (const k of kids) await findAndRun(k);
}

describe("private dashboard pages authenticate on their own", () => {
  it("layout redirects to /login without a session", async () => {
    await expect(DashboardLayout({ children: null } as never)).rejects.toThrow("REDIRECT:/login");
  });
  it("layout rejects a token whose session version is stale", async () => {
    const u = await User.create({ email: "a@x.com", passwordHash: "h", sessionVersion: 2 });
    authedAs(await signSession(String(u._id), "a@x.com", 1));
    await expect(DashboardLayout({ children: null } as never)).rejects.toThrow("REDIRECT:/login");
  });
  it("overview content redirects to /login without a session", async () => {
    await expect(findAndRun(OverviewPage({ searchParams: Promise.resolve({}) } as never))).rejects.toThrow("REDIRECT:/login");
  });
  it("new audit content redirects to /login without a session", async () => {
    await expect(findAndRun(NewAuditPage())).rejects.toThrow("REDIRECT:/login");
  });
  it("leads content redirects to /login without a session", async () => {
    await expect(findAndRun(LeadsPage())).rejects.toThrow("REDIRECT:/login");
  });
  it("the layout renders the shell for a signed-in user", async () => {
    const u = await User.create({ email: "a@x.com", passwordHash: "h", displayName: "Alex" });
    authedAs(await signSession(String(u._id), "a@x.com"));
    const el = (await DashboardLayout({ children: null } as never)) as ReactElement<{ email: string; displayName: string; unread: number | null }>;
    expect(el.props).toMatchObject({ email: "a@x.com", displayName: "Alex", unread: 0 });
  });
  it("overview content runs for a signed-in user with no audits (empty state path)", async () => {
    const u = await User.create({ email: "a@x.com", passwordHash: "h" });
    authedAs(await signSession(String(u._id), "a@x.com"));
    expect(await Audit.countDocuments()).toBe(0);
    await expect(findAndRun(OverviewPage({ searchParams: Promise.resolve({}) } as never))).resolves.toBeUndefined();
  });
});
