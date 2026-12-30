import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { createElement } from "react";
import { ToastProvider } from "@/components/ui/toast";
import { startDb, stopDb, syncAllIndexes, clearAll } from "./db-helper";
import { authedAs, state } from "./api/harness";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
  usePathname: () => "/dashboard/audits",
}));

import AuditsPage from "@/app/dashboard/audits/page";
import AuditDetailPage from "@/app/dashboard/audits/[id]/page";
import NewAuditPage from "@/app/dashboard/audits/new/page";
import { signSession } from "@/lib/auth";
import { safeNextPath } from "@/lib/safe-redirect";
import { Audit } from "@/models/Audit";
import { Lead } from "@/models/Lead";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(async () => {
  await clearAll();
  authedAs(undefined);
});

// Run the async server component inside <Suspense> and return its element tree.
async function content(page: ReactElement): Promise<unknown> {
  const walk = async (node: unknown): Promise<unknown> => {
    if (!isValidElement(node)) return undefined;
    const el = node as ReactElement<{ children?: unknown }>;
    if (typeof el.type === "function" && el.type.constructor.name === "AsyncFunction") return (el.type as (p: unknown) => Promise<unknown>)(el.props);
    for (const k of ([] as unknown[]).concat(el.props?.children ?? [])) {
      const r = await walk(k);
      if (r !== undefined) return r;
    }
    return undefined;
  };
  return walk(page);
}
// Render the page's async server components (and the client components, server-side) to HTML.
async function renderPage(page: unknown): Promise<string> {
  const tree = (await content(page as ReactElement)) as ReactElement;
  const stream = await renderToReadableStream(createElement(ToastProvider, null, tree));
  await stream.allReady;
  return (await new Response(stream).text()).replaceAll("<!-- -->", ""); // React text-node separators
}
const signIn = async () => authedAs(await signSession("64b000000000000000000001", "a@x.com"));
const sp = (o: Record<string, string> = {}) => Promise.resolve(o);

describe("audits pages authenticate on their own", () => {
  it("list redirects to /login without a session", async () => {
    await expect(content(AuditsPage({ searchParams: sp() } as never) as ReactElement)).rejects.toThrow("REDIRECT:/login");
  });
  it("detail redirects to /login without a session", async () => {
    await expect(content(AuditDetailPage({ params: Promise.resolve({ id: "64b000000000000000000009" }) } as never) as ReactElement)).rejects.toThrow("REDIRECT:/login");
  });
  it("new audit redirects to /login without a session", async () => {
    await expect(content(NewAuditPage({ searchParams: sp() }) as ReactElement)).rejects.toThrow("REDIRECT:/login");
  });
});

describe("audits list page", () => {
  it("shows the empty state, then real rows with 'Not recorded' for a missing score", async () => {
    await signIn();
    const empty = await renderPage(AuditsPage({ searchParams: sp() } as never));
    expect(empty).toContain("No audits yet.");

    await Audit.create({ url: "https://bright.example.com/", businessName: "Bright <b>Smile</b>", status: "complete", speedState: "failed", checks: [{ id: "meta", status: "pass" }, { id: "speed", status: "unknown" }] });
    const html = await renderPage(AuditsPage({ searchParams: sp() } as never));
    expect(html).toContain("Bright &lt;b&gt;Smile&lt;/b&gt;"); // escaped
    expect(html).toContain("Not recorded");
    expect(html).toContain("1 could not verify");
    expect(html).toContain("Speed not measured");
    expect(html).toContain("Showing 1 to 1 of 1 audit.");
  });

  it("says when filters caused an empty result and offers Reset", async () => {
    await signIn();
    await Audit.create({ url: "https://a.example.com/", businessName: "A" });
    const html = await renderPage(AuditsPage({ searchParams: sp({ q: "zzz" }) } as never));
    expect(html).toContain("No audits match these filters.");
    expect(html).toContain("Reset filters");
  });

  it("keeps filters in the pagination links", async () => {
    await signIn();
    for (let i = 0; i < 12; i++) await Audit.create({ url: `https://s${i}.example.com/`, businessName: `Dental ${i}` });
    const html = await renderPage(AuditsPage({ searchParams: sp({ q: "dental", pageSize: "10" }) } as never));
    expect(html).toMatch(/href="\/dashboard\/audits\?q=dental&amp;pageSize=10&amp;page=2"/);
  });
});

describe("audit detail page", () => {
  it("shows checks, history and linked leads, labels unknown as could not verify, and keeps notes private to this page", async () => {
    await signIn();
    const first = await Audit.create({ url: "https://bright.example.com/", businessName: "Bright", checks: [{ id: "meta", status: "pass", evidence: "Title ok", recommendation: "", service: "SEO" }] });
    const second = await Audit.create({
      url: "https://bright.example.com/",
      businessName: "Bright",
      privateNotes: "call about invoice",
      previousAuditId: first._id,
      rootAuditId: first._id,
      checks: [
        { id: "meta", status: "fail", evidence: "Title missing", recommendation: "Add a title", service: "SEO" },
        { id: "contact", status: "unknown", evidence: "Could not tell", recommendation: "", service: "" },
      ],
    });
    await Lead.create({ auditId: second._id, contactName: "Dr Lee", email: "lee@example.com" });
    const html = await renderPage(AuditDetailPage({ params: Promise.resolve({ id: String(second._id) }) } as never));
    expect(html).toContain("Title missing");
    expect(html).toContain("Add a title");
    expect(html).toContain("Could not verify");
    expect(html).toContain("Dr Lee");
    expect(html).toContain("call about invoice"); // the owner sees their notes here
    expect(html).toContain(`href="/dashboard/audits/${first._id}"`); // history links the earlier audit
    expect(html).toContain("(this audit)");
    expect(html).toContain("Not recorded");
  });

  it("404s for a malformed or unknown id", async () => {
    await signIn();
    await expect(content(AuditDetailPage({ params: Promise.resolve({ id: "nope" }) } as never) as ReactElement)).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(content(AuditDetailPage({ params: Promise.resolve({ id: "64b0000000000000000000ff" }) } as never) as ReactElement)).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("new audit page prefill", () => {
  it("prefills from query values and escapes them", async () => {
    await signIn();
    const html = await renderPage(NewAuditPage({ searchParams: sp({ url: "https://x.example.com/", name: '"><script>1</script>', type: "other" }) }));
    expect(html).toContain('value="https://x.example.com/"');
    expect(html).not.toContain("<script>1</script>");
    expect(html).toMatch(/<option value="other" selected/);
  });
});

describe("safeNextPath", () => {
  it("accepts only same-site dashboard paths", () => {
    expect(safeNextPath("/dashboard/audits/64b?x=1")).toBe("/dashboard/audits/64b?x=1");
    expect(safeNextPath("/dashboard")).toBe("/dashboard");
    for (const bad of [null, undefined, "", "https://evil.example", "//evil.example", "/\\evil.example", "/dashboardx", "/login", "/r/abc", "javascript:alert(1)", "/dashboard/\n", "/%2e%2e/etc", "dashboard", "/".repeat(400)]) {
      expect(safeNextPath(bad as string), String(bad)).toBe("/dashboard");
    }
  });
});
