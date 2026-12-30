import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { startDb, stopDb, syncAllIndexes, clearAll } from "../db-helper";
import { auditImprovements, commonFailures, conversion, followUpCompletion, industries, money, NO_CURRENCY, outreach, rate, responseRate, toMoneyRows } from "@/lib/analytics/dashboard";
import { getLeadMetrics, parseRange } from "@/lib/overview";
import { Audit } from "@/models/Audit";
import { Communication } from "@/models/Communication";
import { FollowUp } from "@/models/FollowUp";
import { Lead } from "@/models/Lead";
import { OutreachDraft } from "@/models/OutreachDraft";
import { Prospect } from "@/models/Prospect";

// FIXTURE data only. Each test builds the records it counts, so every expected number is derivable from the test.
beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(clearAll);

const all = () => parseRange({ range: "all" }, "UTC");
const ck = (id: string, status: string) => ({ id, status, evidence: "x", recommendation: "", service: "SEO" });
const lead = (over: object) => Lead.create({ source: "manual", contactName: "FIXTURE", email: "f@fixture.test", ...over });

describe("rate and ratio", () => {
  it("a zero denominator is null (No data), never 0", () => {
    expect(rate(0, 0)).toBeNull();
    expect(rate(3, 0)).toBeNull();
    expect(rate(1, 4)).toBe(0.25);
  });
});

describe("money is grouped per currency and never added across currencies", () => {
  it("pure grouping keeps USD, EUR and 'Not set' apart and computes the average per currency", () => {
    const rows = toMoneyRows([
      { currency: "USD", kind: "won", sum: 3000, withValue: 2 },
      { currency: "EUR", kind: "won", sum: 900, withValue: 1 },
      { currency: "", kind: "won", sum: 500, withValue: 1 },
      { currency: "usd", kind: "open_lead", sum: 1000, withValue: 1 },
      { currency: "USD", kind: "open_prospect", sum: 250, withValue: 1 },
      { currency: "EUR", kind: "lost", sum: 400, withValue: 1 },
    ]);
    expect(rows.map((r) => r.currency)).toEqual(["EUR", "USD", NO_CURRENCY]);
    const by = Object.fromEntries(rows.map((r) => [r.currency, r]));
    expect(by.USD).toMatchObject({ closedWon: 3000, wonWithValue: 2, averageDeal: 1500, estimatedPipeline: 1250, estimatedCount: 2 });
    expect(by.EUR).toMatchObject({ closedWon: 900, averageDeal: 900, lostValue: 400, estimatedPipeline: 0 });
    expect(by[NO_CURRENCY]).toMatchObject({ closedWon: 500, averageDeal: 500 });
    // No row holds a mixed total: 3000 + 900 + 500 would be 4400.
    expect(rows.some((r) => r.closedWon === 4400 || r.closedWon === 3900)).toBe(false);
  });

  it("from the database: open leads and prospects are estimates, won leads are closed, converted prospects are not double counted", async () => {
    await lead({ status: "won", dealValue: 2000, currency: "USD" });
    await lead({ status: "won", dealValue: 1000, currency: "USD" });
    await lead({ status: "won", dealValue: 700, currency: "GBP" });
    await lead({ status: "lost", dealValue: 300, currency: "USD" });
    await lead({ status: "negotiation", dealValue: 5000, currency: "EUR" });
    await lead({ status: "new", dealValue: 100 }); // no currency
    await lead({ status: "won" }); // no value: not in the average
    await lead({ status: "won", dealValue: 9999, currency: "USD", archivedAt: new Date() }); // archived: left out
    await Prospect.create({ businessName: "FIXTURE P1", status: "audited", estimatedValue: 400, currency: "USD" });
    await Prospect.create({ businessName: "FIXTURE P2", status: "converted", estimatedValue: 800, currency: "USD" }); // counted as its lead
    await Prospect.create({ businessName: "FIXTURE P3", status: "do_not_contact", estimatedValue: 800, currency: "USD" });
    const rows = Object.fromEntries((await money(all())).map((r) => [r.currency, r]));
    expect(rows.USD).toMatchObject({ closedWon: 3000, wonWithValue: 2, averageDeal: 1500, lostValue: 300, estimatedPipeline: 400 });
    expect(rows.GBP).toMatchObject({ closedWon: 700, averageDeal: 700, estimatedPipeline: 0 });
    expect(rows.EUR).toMatchObject({ estimatedPipeline: 5000, closedWon: 0, averageDeal: null });
    expect(rows[NO_CURRENCY]).toMatchObject({ estimatedPipeline: 100 });
    expect(Object.keys(rows).sort()).toEqual(["EUR", "GBP", NO_CURRENCY, "USD"]);
  });

  it("no values at all gives no rows", async () => {
    await lead({ status: "won" });
    expect(await money(all())).toEqual([]);
  });
});

describe("common failures", () => {
  it("counts only fail (never unknown), legacy and extended, finished own audits in the range, and excludes competitors and archived", async () => {
    const mk = (over: object) => Audit.create({ url: `https://${Math.random().toString(36).slice(2)}.example.test/`, businessName: "FIXTURE", status: "complete", checks: [], ...over });
    await mk({ checks: [ck("meta", "fail"), ck("crawl", "unknown"), ck("contact", "fail")], extended: [{ id: "seo.h1", name: "Main heading", status: "fail" }, { id: "seo.canonical", name: "Canonical", status: "warning" }] });
    await mk({ checks: [ck("meta", "fail"), ck("crawl", "unknown")], extended: [{ id: "seo.h1", name: "Main heading", status: "fail" }] });
    await mk({ checks: [ck("meta", "fail")], archivedAt: new Date() });
    const parent = await mk({});
    await mk({ checks: [ck("meta", "fail")], competitorOf: parent._id });
    await mk({ checks: [ck("meta", "fail")], status: "failed" });
    const f = await commonFailures(all());
    expect(f.auditsConsidered).toBe(3); // two with checks plus the empty parent; archived, competitor and failed are out
    const by = Object.fromEntries(f.rows.map((r) => [r.id, r.count]));
    expect(by).toEqual({ meta: 2, contact: 1, "seo.h1": 2 });
    expect(f.rows[0].count).toBe(2);
  });

  it("empty database", async () => {
    expect(await commonFailures(all())).toEqual({ auditsConsidered: 0, rows: [] });
  });
});

describe("industries", () => {
  it("buckets missing industry as Not set", async () => {
    await Prospect.create({ businessName: "A", industry: "Dental" });
    await Prospect.create({ businessName: "B", industry: "Dental" });
    await Prospect.create({ businessName: "C" });
    await Audit.create({ url: "https://a.example.test/", businessName: "A", vertical: "dental", checks: [] });
    const r = await industries(all());
    expect(r.prospects).toEqual([{ label: "Dental", count: 2 }, { label: "Not set", count: 1 }]);
    expect(r.audits).toEqual([{ label: "dental", count: 1 }]);
  });
});

describe("outreach, response and conversion", () => {
  it("response rate: replies after the first outbound over contacted entities, with the denominator", async () => {
    const [p1, p2, p3, l1] = await Promise.all([Prospect.create({ businessName: "P1" }), Prospect.create({ businessName: "P2" }), Prospect.create({ businessName: "P3" }), lead({ status: "contacted" })]);
    const at = (d: string) => new Date(`2026-03-${d}T10:00:00Z`);
    const c = (entityType: string, e: { _id: unknown }, direction: string, day: string) => Communication.create({ entityType, entityId: e._id, direction, channel: "email", at: at(day) });
    await c("prospect", p1, "outbound", "01");
    await c("prospect", p1, "inbound", "03"); // replied
    await c("prospect", p2, "outbound", "02");
    await c("prospect", p2, "inbound", "01"); // reply BEFORE the outbound: not a response to it
    await c("prospect", p3, "inbound", "02"); // inbound only: not contacted by us
    await c("lead", l1, "outbound", "04");
    expect(await responseRate(all())).toEqual({ numerator: 1, denominator: 3, rate: 1 / 3 });
  });

  it("response rate with nobody contacted is null", async () => {
    expect(await responseRate(all())).toEqual({ numerator: 0, denominator: 0, rate: null });
  });

  it("outreach counts", async () => {
    const a = await Audit.create({ url: "https://a.example.test/", businessName: "A", checks: [] });
    await OutreachDraft.create({ auditId: a._id, source: "template", status: "draft" });
    await OutreachDraft.create({ auditId: a._id, source: "template", status: "contacted", contactedAt: new Date() });
    const p = await Prospect.create({ businessName: "P" });
    await Communication.create({ entityType: "prospect", entityId: p._id, direction: "outbound", channel: "email", at: new Date() });
    expect(await outreach(all())).toEqual({ draftsSaved: 2, markedContacted: 1, outboundLogged: 1, inboundLogged: 0 });
  });

  it("conversion: prospect to lead, lead to won (past New) and win rate (ended deals), zero denominators are null", async () => {
    expect((await conversion(all(), await getLeadMetrics(all()))).prospectToLead.rate).toBeNull();
    await Prospect.create({ businessName: "A", status: "converted" });
    await Prospect.create({ businessName: "B", status: "audited" });
    await Prospect.create({ businessName: "C", status: "new" });
    await Prospect.create({ businessName: "D", status: "new", archivedAt: new Date() });
    for (const status of ["new", "new", "contacted", "won", "won", "lost"]) await lead({ status });
    const c = await conversion(all(), await getLeadMetrics(all()));
    expect(c.prospectToLead).toEqual({ numerator: 1, denominator: 3, rate: 1 / 3 });
    expect(c.leadToWon).toEqual({ numerator: 2, denominator: 4, rate: 0.5 });
    expect(c.winRate).toEqual({ numerator: 2, denominator: 3, rate: 2 / 3 });
  });
});

describe("follow-up completion", () => {
  it("done over due and past, cancelled and future ones excluded", async () => {
    const day = 86_400_000;
    const f = (offset: number, state: string) => FollowUp.create({ dueAt: new Date(Date.now() + offset * day), effectiveDueAt: new Date(Date.now() + offset * day), timeZone: "UTC", state, prospectId: new Types.ObjectId() });
    await f(-3, "done");
    await f(-2, "done");
    await f(-2, "open");
    await f(-1, "cancelled");
    await f(5, "open");
    expect(await followUpCompletion(all())).toEqual({ numerator: 2, denominator: 3, rate: 2 / 3 });
  });
  it("none due is null", async () => {
    expect((await followUpCompletion(all())).rate).toBeNull();
  });
});

describe("audit improvements from comparison data", () => {
  it("counts resolved and new checks for comparable re-audits and leaves out incomparable pairs", async () => {
    const early = await Audit.create({ url: "https://site.example.test/", businessName: "FIXTURE", status: "complete", createdAt: new Date("2026-01-01"), checks: [ck("meta", "fail"), ck("contact", "fail"), ck("crawl", "pass")] });
    await Audit.create({ url: "https://site.example.test/", businessName: "FIXTURE", status: "complete", previousAuditId: early._id, rootAuditId: early._id, checks: [ck("meta", "pass"), ck("contact", "pass"), ck("crawl", "fail")] });
    const other = await Audit.create({ url: "https://other.example.test/", businessName: "FIXTURE2", status: "complete", checks: [ck("meta", "fail")] });
    await Audit.create({ url: "https://different.example.test/", businessName: "FIXTURE3", status: "complete", previousAuditId: other._id, checks: [ck("meta", "pass")] }); // different site: not comparable
    const r = await auditImprovements(all());
    expect(r).toMatchObject({ reAudits: 2, compared: 1, notComparable: 1, resolved: 2, newProblems: 1, improvedAudits: 1, capped: false });
  });
  it("no re-audits", async () => {
    expect(await auditImprovements(all())).toMatchObject({ reAudits: 0, compared: 0 });
  });
});

describe("date range", () => {
  it("only records created inside the range are counted", async () => {
    await lead({ status: "won", dealValue: 100, currency: "USD", createdAt: new Date("2020-01-01") });
    await lead({ status: "won", dealValue: 50, currency: "USD" });
    const recent = parseRange({ range: "7d" }, "UTC");
    expect((await money(recent)).find((r) => r.currency === "USD")!.closedWon).toBe(50);
    expect((await money(all())).find((r) => r.currency === "USD")!.closedWon).toBe(150);
  });
});
