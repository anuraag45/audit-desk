import fs from "node:fs";
import path from "node:path";
import { isValidElement, type ReactElement } from "react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { authedAs, state } from "../api/harness";
import { login } from "../phase2-helpers";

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

import OutreachPage from "@/app/dashboard/outreach/new/page";
import TemplatesPage from "@/app/dashboard/templates/page";
import SuppressionPage from "@/app/dashboard/settings/suppression/page";
import { Audit } from "@/models/Audit";
import { Suppression } from "@/models/Suppression";

beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(async () => {
  await clearAll();
  authedAs(undefined);
});

async function findAndRun(node: unknown): Promise<unknown> {
  if (!isValidElement(node)) return;
  const el = node as ReactElement<{ children?: unknown }>;
  if (typeof el.type === "function" && el.type.constructor.name === "AsyncFunction") return (el.type as (p: unknown) => Promise<unknown>)(el.props);
  for (const k of ([] as unknown[]).concat(el.props?.children ?? [])) {
    const r = await findAndRun(k);
    if (r !== undefined) return r;
  }
}
const sp = (o: Record<string, string> = {}) => ({ searchParams: Promise.resolve(o) }) as never;
const text = (n: unknown): string => {
  const seen = new WeakSet<object>();
  return JSON.stringify(n, (k, v) => {
    if (typeof v === "function" || k === "_owner" || k === "_store") return undefined;
    if (v && typeof v === "object") {
      if (seen.has(v)) return undefined;
      seen.add(v);
    }
    return v;
  });
};

describe("new private pages authenticate on their own", () => {
  it("redirect to /login without a session", async () => {
    await expect(findAndRun(OutreachPage(sp({ auditId: "a".repeat(24) })))).rejects.toThrow("REDIRECT:/login");
    await expect(findAndRun(TemplatesPage(sp()))).rejects.toThrow("REDIRECT:/login");
    await expect(findAndRun(SuppressionPage())).rejects.toThrow("REDIRECT:/login");
  });
  it("render when signed in", async () => {
    await login();
    await expect(findAndRun(TemplatesPage(sp()))).resolves.toBeDefined();
    await expect(findAndRun(SuppressionPage())).resolves.toBeDefined();
    const none = await findAndRun(OutreachPage(sp()));
    expect(text(none)).toContain("Open an audit and choose Draft outreach.");
    const missing = await findAndRun(OutreachPage(sp({ auditId: "a".repeat(24) })));
    expect(text(missing)).toContain("no longer exists");
  });
  it("the composer page shows the block instead of the form for a suppressed business, and refuses unfinished audits", async () => {
    await login();
    const done = await Audit.create({ url: "https://fixture-s.example.test/", businessName: "FIXTURE S", status: "complete", checks: [{ id: "meta", status: "fail", recommendation: "Fix.", service: "SEO" }] });
    const pending = await Audit.create({ url: "https://fixture-p.example.test/", businessName: "FIXTURE P", status: "pending", checks: [] });
    const open = text(await findAndRun(OutreachPage(sp({ auditId: String(done._id) }))));
    expect(open).not.toContain("Drafting is blocked.");
    expect(open).toContain("FIXTURE S");
    await Suppression.create({ type: "domain", value: "fixture-s.example.test" });
    const blocked = text(await findAndRun(OutreachPage(sp({ auditId: String(done._id) }))));
    expect(blocked).toContain("Drafting is blocked.");
    expect(blocked).toContain("do-not-contact list");
    expect(text(await findAndRun(OutreachPage(sp({ auditId: String(pending._id) }))))).toContain("is not complete");
  });
});

describe("no path sends email", () => {
  const root = path.resolve(__dirname, "../..");
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [path.join(dir, e.name)] : []));
  // Code lines only: comment lines are ignored so a sentence like "no mailto: link is built here" is not a hit.
  const codeLines = (file: string) => fs.readFileSync(file, "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l));
  const filesWith = (re: RegExp) => walk(path.join(root, "src")).filter((f) => codeLines(f).some((l) => re.test(l))).map((f) => path.relative(root, f).split(path.sep).join("/")).sort();

  it("has no mail-sending dependency", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    expect(names.filter((n) => /mail|smtp|sendgrid|mailgun|postmark|resend|twilio|aws-sdk.*ses/i.test(n))).toEqual([]);
  });
  it("has no source code that imports a mailer or opens an SMTP or raw socket connection", () => {
    expect(filesWith(/nodemailer|smtp|sendgrid|mailgun|postmark|sendmail|from "resend"|net\.connect|tls\.connect|createConnection/i)).toEqual([]);
  });
  it("mailto: is produced only by the builder and the older lead draft box (both need the owner's click); the new composer opens it only after the approve response", () => {
    expect(filesWith(/[`"']mailto:/)).toEqual(["src/app/dashboard/leads/leads-list.tsx", "src/lib/outreach/mailto.ts"]);
    expect(filesWith(/window\.location\.href *=/)).toEqual(["src/components/outreach/composer.tsx"]);
    const composer = fs.readFileSync(path.join(root, "src/components/outreach/composer.tsx"), "utf8");
    // the only assignment sits inside the approve handler, after a successful approve response
    const at = composer.indexOf("window.location.href");
    expect(composer.lastIndexOf("async function approve", at)).toBeGreaterThan(composer.lastIndexOf("async function ensureSaved", at));
    expect(composer.lastIndexOf("async function contacted", at)).toBeLessThan(composer.lastIndexOf("async function approve", at));
  });
});
