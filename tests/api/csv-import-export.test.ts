import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { authedAs, state } from "./harness";
import { crossSite, get, login, send } from "../phase2-helpers";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "session" && state.token ? { value: state.token } : undefined) }),
}));

import { GET as exportRoute } from "@/app/api/export/[type]/route";
import { POST as commit } from "@/app/api/import/commit/route";
import { POST as preview } from "@/app/api/import/preview/route";
import { GET as template } from "@/app/api/import/template/route";
import { parseCsv, restoreCell, writeCsv } from "@/lib/csv";
import { rejectedCsv } from "@/lib/csv-import";
import { ActivityLog } from "@/models/ActivityLog";
import { Audit } from "@/models/Audit";
import { FollowUp } from "@/models/FollowUp";
import { Lead } from "@/models/Lead";
import { Prospect } from "@/models/Prospect";
import { Suppression } from "@/models/Suppression";
import { RateLimit } from "@/models/RateLimit";

beforeAll(async () => { await startDb(); await syncAllIndexes(); });
afterAll(stopDb);
beforeEach(async () => { await clearAll(); await login(); });

const exp = (type: string, q = "") => exportRoute(get(`/api/export/${type}${q}`), { params: Promise.resolve({ type }) });
const prev = (target: string, csv: string, mapping?: object) => preview(send("POST", { target, csv, ...(mapping ? { mapping } : {}) }));
type Rejected = { line: number; status: "valid" | "invalid" | "duplicate" | "suppressed"; reasons: string[]; values: Record<string, string> };
type Body = { error: string; total: number; importable: number; counts: Record<string, number>; mapping: Record<string, number | null>; rejected: Rejected[] };
const body = async (r: Response) => (await r.json()) as Body;

const HEAD = "business_name,website,contact_name,email,phone,city,tags,priority,estimated_value,currency,notes";
const PROSPECT_FILE = [
  HEAD,
  "FIXTURE Alpha Dental,alpha.example.test,Ann,ann@example.test,+44 20 7946 0958,Leeds,dental; north,high,500,GBP,first",
  "FIXTURE Beta,beta.example.test,,,,,,,,,",
  ",gamma.example.test,,,,,,,,,",
  "FIXTURE Delta,not a url !!,,,,,,,,,",
  'FIXTURE Evil,evil.example.test,,,,,,,,,"=HYPERLINK(""http://x"")"',
  "FIXTURE Alpha Again,alpha.example.test,,,,,,,,,",
  "FIXTURE Same Email,other.example.test,,ann@example.test,,,,,,,",
  "FIXTURE Bad Prio,prio.example.test,,,,,,urgent,,,",
].join("\r\n");

describe("template, auth and CSRF", () => {
  it("template is a header only file and needs a session", async () => {
    const res = await template(get("/api/import/template?target=prospects"));
    expect(res.status).toBe(200);
    const rows = parseCsv(await res.text());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain("business_name");
    authedAs(undefined);
    expect((await template(get("/api/import/template?target=leads"))).status).toBe(401);
    expect((await exp("prospects")).status).toBe(401);
    expect((await preview(send("POST", { target: "leads", csv: "a\n1" }))).status).toBe(401);
    expect((await commit(send("POST", {}))).status).toBe(401);
  });
  it("import posts from another origin are refused", async () => {
    expect((await preview(send("POST", { target: "leads", csv: "a\n1" }, "/x", crossSite))).status).toBe(403);
    expect((await commit(send("POST", {}, "/x", crossSite))).status).toBe(403);
  });
});

describe("import preview validates and writes nothing", () => {
  it("reports valid, invalid, duplicate rows and guesses the mapping", async () => {
    await Prospect.create({ businessName: "FIXTURE Existing", website: "https://same.example.test", domain: "same.example.test" });
    const res = await prev("prospects", PROSPECT_FILE);
    expect(res.status).toBe(200);
    const a = await body(res);
    expect(a.total).toBe(8);
    expect(a.mapping.businessName).toBe(0);
    expect(a.counts).toEqual({ valid: 2, invalid: 4, duplicate: 2, suppressed: 0 });
    const byLine = (l: number) => a.rejected.find((r) => r.line === l)!;
    expect(byLine(4).reasons.join(" ")).toMatch(/businessName|Too small|expected string/i); // missing name
    expect(byLine(5).reasons.join(" ")).toMatch(/website/i);
    expect(byLine(6).reasons.join(" ")).toMatch(/formula/i);
    expect(byLine(7).status).toBe("duplicate");
    expect(byLine(8).status).toBe("duplicate");
    expect(byLine(9).reasons.join(" ")).toMatch(/Priority/);
    expect(await Prospect.countDocuments()).toBe(1);
  });
  it("detects duplicates of existing prospects by domain and phone, and of leads by email", async () => {
    await Prospect.create({ businessName: "FIXTURE Existing", website: "https://alpha.example.test", domain: "alpha.example.test", phone: "020 7946 0958" });
    const a = await body(await prev("prospects", [HEAD, "FIXTURE One,alpha.example.test,,,,,,,,,", "FIXTURE Two,two.example.test,,,0207946 0958,,,,,,", "FIXTURE Three,three.example.test,,,,,,,,,"].join("\n")));
    expect(a.counts).toMatchObject({ valid: 1, duplicate: 2 });
    await Lead.create({ source: "manual", businessName: "FIXTURE L", email: "l@example.test" });
    const l = await body(await prev("leads", ["business_name,email,status", "FIXTURE L2,L@example.test,new", "FIXTURE L3,l3@example.test,qualified", "FIXTURE L4,l4@example.test,bogus"].join("\n")));
    expect(l.counts).toEqual({ valid: 1, invalid: 1, duplicate: 1, suppressed: 0 });
  });
  it("skips suppressed emails and domains", async () => {
    await Suppression.create({ type: "domain", value: "blocked.example.test", reason: "opted_out" });
    await Suppression.create({ type: "email", value: "no@example.test", reason: "opted_out" });
    const a = await body(await prev("prospects", [HEAD, "FIXTURE A,www.blocked.example.test,,,,,,,,,", "FIXTURE B,b.example.test,,no@example.test,,,,,,,", "FIXTURE C,c.example.test,,,,,,,,,"].join("\n")));
    expect(a.counts).toMatchObject({ valid: 1, suppressed: 2 });
  });
  it("refuses malformed, binary, oversize, empty and badly mapped files with a clear error", async () => {
    expect((await prev("prospects", 'business_name\n"unterminated')).status).toBe(400);
    expect((await body(await prev("prospects", "business_name\n\"abc\"x"))).error).toMatch(/closing quote/);
    expect((await prev("prospects", "business_name\n")).status).toBe(400);
    expect((await body(await prev("prospects", "business_name\nfoo\ufffd"))).error).toMatch(/UTF-8/);
    expect((await prev("prospects", "a,b\n1,2")).status).toBe(400); // no business name column
    expect((await body(await prev("prospects", "business_name,x\nA,B", { businessName: 0, email: 0 }))).error).toMatch(/one field only/);
    const many = ["business_name", ...Array.from({ length: 1001 }, (_, i) => `FIXTURE ${i}`)].join("\n");
    expect((await body(await prev("prospects", many))).error).toMatch(/1000/);
    expect((await preview(send("POST", { target: "prospects", csv: "x".repeat(2_200_000) }))).status).toBe(400);
  });
  it("uses the column mapping the owner chose", async () => {
    const a = await body(await prev("prospects", "Firm,Site\nFIXTURE M,m.example.test", { businessName: 0, website: 1 }));
    expect(a.counts.valid).toBe(1);
    const b = await body(await prev("prospects", "Firm,Site\nFIXTURE M,m.example.test"));
    expect(b.error).toMatch(/Business name/);
  });
});

describe("import commit needs explicit confirmation", () => {
  it("writes only after confirm and the matching row count, then skips rejected rows", async () => {
    const a = await body(await prev("prospects", PROSPECT_FILE));
    expect(await Prospect.countDocuments()).toBe(0); // preview alone never imports
    expect((await commit(send("POST", { target: "prospects", csv: PROSPECT_FILE, mapping: a.mapping, expectedRows: a.importable }))).status).toBe(400); // no confirm flag
    expect((await commit(send("POST", { target: "prospects", csv: PROSPECT_FILE, mapping: a.mapping, confirm: false, expectedRows: a.importable }))).status).toBe(400);
    expect((await commit(send("POST", { target: "prospects", csv: PROSPECT_FILE, mapping: a.mapping, confirm: true, expectedRows: 7 }))).status).toBe(409);
    expect(await Prospect.countDocuments()).toBe(0);
    const res = await commit(send("POST", { target: "prospects", csv: PROSPECT_FILE, mapping: a.mapping, confirm: true, expectedRows: a.importable }));
    expect(res.status).toBe(201);
    expect(await body(res)).toEqual({ inserted: 2, failed: 0, skipped: { invalid: 4, duplicate: 2, suppressed: 0 } });
    const docs = await Prospect.find().sort({ businessName: 1 }).lean();
    expect(docs.map((d) => d.businessName as string)).toEqual(["FIXTURE Alpha Dental", "FIXTURE Beta"]);
    expect(docs[0]).toMatchObject({ source: "import", status: "new", domain: "alpha.example.test", tags: ["dental", "north"], priority: "high", estimatedValue: 500, currency: "GBP", phone: "+44 20 7946 0958" });
    expect(await ActivityLog.countDocuments({ action: "import.csv" })).toBe(1);
    // importing the same file again adds nothing: everything is now a duplicate
    const again = await body(await prev("prospects", PROSPECT_FILE));
    expect(again.counts.valid).toBe(0);
  });
  it("re-validates on the server: a stale or edited file cannot import more than the owner confirmed", async () => {
    const small = [HEAD, "FIXTURE One,one.example.test,,,,,,,,,"].join("\n");
    const bigger = [HEAD, "FIXTURE One,one.example.test,,,,,,,,,", "FIXTURE Two,two.example.test,,,,,,,,,"].join("\n");
    const a = await body(await prev("prospects", small));
    const res = await commit(send("POST", { target: "prospects", csv: bigger, mapping: a.mapping, confirm: true, expectedRows: a.importable }));
    expect(res.status).toBe(409);
    expect(await Prospect.countDocuments()).toBe(0);
  });
  it("imports leads with status history and the import source", async () => {
    const csv = ["business_name,contact_name,email,deal_value,currency,status", "FIXTURE Lead Co,Lee,lee@example.test,1200,USD,qualified"].join("\n");
    const a = await body(await prev("leads", csv));
    const res = await commit(send("POST", { target: "leads", csv, mapping: a.mapping, confirm: true, expectedRows: 1 }));
    expect(res.status).toBe(201);
    const l = (await Lead.findOne().lean()) as { statusHistory: { status: string; note: string }[] } | null;
    expect(l).toMatchObject({ source: "import", status: "qualified", dealValue: 1200, currency: "USD", businessName: "FIXTURE Lead Co" });
    expect(l!.statusHistory[0]).toMatchObject({ status: "qualified", note: "Imported from CSV" });
  });
  it("is rate limited to 5 commits per hour", async () => {
    const csv = "business_name\nFIXTURE X";
    const a = await body(await prev("prospects", csv));
    let last = 0;
    for (let i = 0; i < 6; i++) last = (await commit(send("POST", { target: "prospects", csv, mapping: a.mapping, confirm: true, expectedRows: 1 }))).status;
    expect(last).toBe(429);
    expect(await RateLimit.countDocuments({ key: /^import:user:/ })).toBe(1);
  });
});

describe("invalid-row report", () => {
  it("is a CSV with the reason and neutralised formulas", async () => {
    const a = await body(await prev("prospects", PROSPECT_FILE));
    const out = parseCsv(rejectedCsv("prospects", a.rejected));
    expect(out[0].slice(0, 3)).toEqual(["line", "result", "reason"]);
    expect(out).toHaveLength(1 + a.rejected.length);
    expect(out.flat().some((c) => c.startsWith("=HYPERLINK"))).toBe(false);
    expect(out.flat().some((c) => c.startsWith("'=HYPERLINK"))).toBe(true);
  });
});

describe("export", () => {
  it("exports prospects with contacts, neutralises formulas, excludes notes by default and erased rows", async () => {
    await Prospect.create({ businessName: "=cmd|' /C calc'!A0", domain: "", phone: "+44 7000 000000", email: "p@example.test", notes: "PRIVATE-NOTE" });
    await Prospect.create({ businessName: "Erased prospect", anonymisedAt: new Date() });
    const res = await exp("prospects");
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("content-disposition")).toContain("attachment");
    const bytes = new Uint8Array(await res.clone().arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]); // UTF-8 BOM
    const text = await res.text();
    expect(text).not.toContain("PRIVATE-NOTE");
    const rows = parseCsv(text);
    expect(rows).toHaveLength(2);
    expect(rows[1][1]).toBe("'=cmd|' /C calc'!A0");
    expect(rows[1][5]).toBe("'+44 7000 000000");
    expect(restoreCell(rows[1][5])).toBe("+44 7000 000000");
    const withNotes = await (await exp("prospects", "?notes=1")).text();
    expect(withNotes).toContain("PRIVATE-NOTE");
    expect(await ActivityLog.countDocuments({ action: "export.csv" })).toBe(2);
  });
  it("exports audits: report link only when public, no private notes by default, no screenshots", async () => {
    const pub = await Audit.create({ url: "http://a.test/", businessName: "FIXTURE Public", status: "complete", privateNotes: "SECRET-NOTE", psi: { finalScreenshot: "data:image/png;base64,AAAA" } });
    const rev = await Audit.create({ url: "http://b.test/", businessName: "FIXTURE Revoked", status: "complete", share: { enabled: true, revokedAt: new Date() } });
    const text = await (await exp("audits")).text();
    expect(text).not.toContain("SECRET-NOTE");
    expect(text).not.toContain("base64");
    expect(text).not.toContain(rev.slug);
    expect(text).toContain(`/r/${pub.slug}`);
    expect(await (await exp("audits", "?notes=1")).text()).toContain("SECRET-NOTE");
  });
  it("exports leads and follow-ups, rejects unknown types, and round trips a prospect export through the importer", async () => {
    const lead = await Lead.create({ source: "manual", businessName: "FIXTURE L", email: "l@example.test", notes: "LEAD-NOTE" });
    await FollowUp.create({ dueAt: new Date(), effectiveDueAt: new Date(), timeZone: "UTC", leadId: lead._id, note: "FU-NOTE" });
    const leads = await (await exp("leads")).text();
    expect(leads).toContain("FIXTURE L");
    expect(leads).not.toContain("LEAD-NOTE");
    const fu = await (await exp("follow-ups")).text();
    expect(parseCsv(fu)).toHaveLength(2);
    expect(fu).not.toContain("FU-NOTE");
    expect((await exp("passwords")).status).toBe(404);
    await Prospect.create({ businessName: "FIXTURE Round, \"Trip\"", website: "https://round.example.test", domain: "round.example.test", email: "r@example.test", phone: "+44 1234 567890", city: "Hull" });
    const csv = await (await exp("prospects")).text();
    await Prospect.deleteMany({});
    const a = await body(await prev("prospects", csv));
    expect(a.counts).toMatchObject({ valid: 1, invalid: 0 });
    await commit(send("POST", { target: "prospects", csv, mapping: a.mapping, confirm: true, expectedRows: 1 }));
    expect(await Prospect.findOne({ domain: "round.example.test" }).lean()).toMatchObject({ businessName: 'FIXTURE Round, "Trip"', phone: "+44 1234 567890", email: "r@example.test" });
  });
  it("is rate limited to 10 per hour", async () => {
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await exp("audits")).status;
    expect(last).toBe(429);
  });
  it("writer output of hostile cells never starts with a formula character", () => {
    for (const c of ["=1", "+1", "-1", "@a", "\tx", "\rx"]) expect(parseCsv(writeCsv([[c]]))[0][0].startsWith("'")).toBe(true);
  });
});
