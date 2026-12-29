import { describe, expect, it } from "vitest";
import { checkSchema } from "@/lib/checks/schema";
import { failed, ok, page } from "./helpers";

describe("checkSchema", () => {
  it("pass: Dentist inside @graph", () => {
    const r = checkSchema(page("good-dental.html"));
    expect(r.status).toBe("pass");
    expect(r.evidence).toContain("Dentist");
  });
  it("pass: several blocks, arrays, @type arrays and full-URL types; subtype MedicalClinic", () => {
    const r = checkSchema(page("multiple-schemas.html"));
    expect(r.status).toBe("pass");
    expect(r.evidence).toContain("MedicalClinic");
    expect(r.evidence).toContain("Dentist");
  });
  it("pass: microdata itemtype", () => {
    const html = `<html><body><div itemscope itemtype="https://schema.org/Dentist"><span itemprop="name">X</span></div>${"text ".repeat(80)}</body></html>`;
    expect(checkSchema(ok(html)).status).toBe("pass");
  });
  it("fail: malformed JSON-LD is reported, not read", () => {
    const r = checkSchema(page("malformed-jsonld.html"));
    expect(r.status).toBe("fail");
    expect(r.evidence).toContain("invalid JSON");
  });
  it("fail: no structured data on a normal page", () => {
    const r = checkSchema(page("bad-page.html"));
    expect(r.status).toBe("fail");
    expect(r.evidence).toContain("not found by our crawler");
  });
  it("fail: Organization-like type that is not a LocalBusiness subtype", () => {
    const r = checkSchema(page("organization-only.html"));
    expect(r.status).toBe("fail");
    expect(r.evidence).toContain("MedicalOrganization");
  });
  it("pass even when another block is invalid", () => {
    const html = `<html><body><script type="application/ld+json">{bad</script><script type="application/ld+json">{"@type":"Dentist"}</script></body></html>`;
    const r = checkSchema(ok(html));
    expect(r.status).toBe("pass");
    expect(r.evidence).toContain("invalid JSON");
  });
  it("does not crash on hostile nesting", () => {
    const deep = "[".repeat(5000) + "]".repeat(5000);
    const html = `<html><body><script type="application/ld+json">${deep}</script>${"text ".repeat(80)}</body></html>`;
    expect(["fail", "unknown"]).toContain(checkSchema(ok(html)).status);
  });
  it("unknown: JS-only shell", () => {
    expect(checkSchema(page("js-shell.html")).status).toBe("unknown");
  });
  it("unknown: fetch failed and HTTP errors", () => {
    expect(checkSchema(failed()).status).toBe("unknown");
    expect(checkSchema(ok("x", 503)).status).toBe("unknown");
  });
});
