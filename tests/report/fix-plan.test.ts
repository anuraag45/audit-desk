import { describe, expect, it } from "vitest";
import { buildFixOptions, enquiryErrorMessage, selectedSummary, toEnquiryPayload, toggleSelected, UNKNOWN_NOTE } from "@/lib/report/fix-plan";
import { checkView, type CheckLike } from "@/lib/report/journey";

const c = (id: string, status: CheckLike["status"]): CheckLike => ({ id, status, evidence: "e", recommendation: `Fix ${id}.`, service: `Service ${id}` });
const views = (checks: CheckLike[], phase: "pending" | "stalled" | "settled" = "settled") => ["meta", "crawl", "schema", "speed", "contact"].map((id) => checkView(id, checks.find((x) => x.id === id), phase));

describe("buildFixOptions", () => {
  it("excludes passes and offers fail and unknown, unknown labelled and without a service", () => {
    const o = buildFixOptions(views([c("meta", "pass"), c("crawl", "fail"), c("schema", "pass"), c("speed", "pass"), c("contact", "unknown")]));
    expect(o.map((x) => x.id)).toEqual(["crawl", "contact"]);
    expect(o[0]).toMatchObject({ title: "Crawling and indexing", fix: "Fix crawl.", service: "Service crawl", unknown: false, state: "fail" });
    expect(o[1]).toMatchObject({ fix: UNKNOWN_NOTE, service: "", unknown: true, state: "unknown" });
  });
  it("does not offer speed while it is pending, but offers a stalled one as unknown", () => {
    const checks = [c("meta", "pass"), c("crawl", "pass"), c("schema", "pass"), c("speed", "unknown"), c("contact", "pass")];
    expect(buildFixOptions(views(checks, "pending"))).toEqual([]);
    expect(buildFixOptions(views(checks, "stalled")).map((x) => [x.id, x.unknown])).toEqual([["speed", true]]);
  });
  it("offers a check that was never saved as unknown", () => {
    const o = buildFixOptions(views([c("meta", "pass")]));
    expect(o.every((x) => x.unknown)).toBe(true);
    expect(o.map((x) => x.id)).toEqual(["crawl", "schema", "speed", "contact"]);
  });
});

describe("selection and payload", () => {
  const offered = buildFixOptions(views([c("meta", "pass"), c("crawl", "fail"), c("schema", "pass"), c("speed", "pass"), c("contact", "unknown")]));
  it("toggles without duplicates", () => {
    expect(toggleSelected(toggleSelected([], "crawl", true), "crawl", true)).toEqual(["crawl"]);
    expect(toggleSelected(["crawl", "contact"], "crawl", false)).toEqual(["contact"]);
    expect(selectedSummary(0)).toBe("Nothing selected");
    expect(selectedSummary(2)).toBe("2 selected");
  });
  it("only sends offered, valid, unique ids", () => {
    const p = toEnquiryPayload(" Ann ", " a@b.co ", ["crawl", "crawl", "meta", "bogus", "contact"], offered);
    expect(p).toEqual({ contactName: "Ann", email: "a@b.co", checkIds: ["crawl", "contact"] });
  });
  it("sends an empty list when nothing is ticked", () => {
    expect(toEnquiryPayload("A", "a@b.co", [], offered).checkIds).toEqual([]);
  });
});

describe("enquiryErrorMessage", () => {
  it("names the real cause instead of blaming the fields", () => {
    expect(enquiryErrorMessage(null)).toMatch(/Could not reach the server/);
    expect(enquiryErrorMessage(429)).toMatch(/Too many requests/);
    expect(enquiryErrorMessage(404)).toMatch(/no longer active/);
    expect(enquiryErrorMessage(400)).toMatch(/name and a valid email/);
    expect(enquiryErrorMessage(500)).toMatch(/our side/);
  });
});
