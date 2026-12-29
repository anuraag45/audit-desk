import { describe, expect, it } from "vitest";
import { checkMeta } from "@/lib/checks/meta";
import { failed, ok, page } from "./helpers";

describe("checkMeta", () => {
  it("pass: good title and description", () => {
    const r = checkMeta(page("good-dental.html"));
    expect(r.status).toBe("pass");
    expect(r.service).toBe("SEO");
  });
  it("fail: short title, missing description, on a normal page", () => {
    const r = checkMeta(page("bad-page.html"));
    expect(r.status).toBe("fail");
    expect(r.evidence).toContain("Title is short");
    expect(r.evidence).toContain("Meta description not found by our crawler");
    expect(r.evidence).toContain("JavaScript");
  });
  it("fail: description too long", () => {
    const html = `<html><head><title>A decent page title here</title><meta name="description" content="${"x".repeat(200)}"></head><body>${"word ".repeat(100)}</body></html>`;
    const r = checkMeta(ok(html));
    expect(r.status).toBe("fail");
    expect(r.evidence).toContain("may be cut off");
  });
  it("unknown: fetch failed", () => {
    expect(checkMeta(failed()).status).toBe("unknown");
  });
  it.each([403, 404, 429, 500, 503])("unknown (never fail): page answered HTTP %i", (s) => {
    expect(checkMeta(ok("<html></html>", s)).status).toBe("unknown");
  });
  it("unknown: JS-only shell with nothing in the raw HTML", () => {
    const r = checkMeta(page("js-shell.html"));
    expect(r.status).toBe("unknown");
    expect(r.evidence).toContain("does not run JavaScript");
  });
  it("fail stays fail on a shell when a tag IS present but the wrong size", () => {
    const shell = `<html><head><title>Hi</title></head><body><div id="root"></div><script src="/a.js"></script></body></html>`;
    expect(checkMeta(ok(shell)).status).toBe("fail");
  });
});
