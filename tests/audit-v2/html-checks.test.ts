// One labelled HTML fixture per behaviour. Fixtures are hand-written (see the comment at the top of each file).
import { describe, expect, it } from "vitest";
import { seoChecks } from "@/lib/audit-v2/checks/seo";
import { accessibilityHtmlChecks } from "@/lib/audit-v2/checks/accessibility";
import { mobileHtmlChecks } from "@/lib/audit-v2/checks/mobile";
import { mixedContentCheck } from "@/lib/audit-v2/checks/configuration";
import { businessChecks } from "@/lib/audit-v2/checks/business";
import { technologyChecks } from "@/lib/audit-v2/checks/technology";
import { runHtmlChecks } from "@/lib/audit-v2/define";
import { byId, ctx, pageOf, runDefs, statuses } from "./helpers";

describe("SEO checks", () => {
  it("good-page.html: canonical, h1, headings, social tags and link text pass", () => {
    expect(statuses(runDefs(seoChecks, "good-page.html"))).toEqual({ "seo.canonical": "pass", "seo.h1": "pass", "seo.heading_order": "pass", "seo.social_tags": "pass", "seo.internal_links": "pass" });
  });
  it("bad-page.html: cross-site canonical, two h1, skipped heading, generic links", () => {
    const r = runDefs(seoChecks, "bad-page.html");
    expect(byId(r, "seo.canonical")).toMatchObject({ status: "warning", severity: "medium" });
    expect(byId(r, "seo.h1")).toMatchObject({ status: "warning", severity: "low" });
    expect(byId(r, "seo.heading_order").status).toBe("warning");
    expect(byId(r, "seo.social_tags").status).toBe("warning");
    expect(byId(r, "seo.internal_links").evidence).toMatch(/3 of 4 internal links/);
  });
  it("a server-rendered page with no h1 is a verified fail with severity high", () => {
    const r = runHtmlChecks(seoChecks, pageOf("no-h1.html"), ctx);
    expect(byId(r, "seo.h1")).toMatchObject({ status: "fail", severity: "high" });
    expect(byId(r, "seo.canonical")).toMatchObject({ status: "warning", severity: "low" });
  });
  it("js-shell.html: nothing is failed, everything that depends on content is unknown", () => {
    const r = runDefs(seoChecks, "js-shell.html");
    expect(statuses(r)).toEqual({ "seo.canonical": "unknown", "seo.h1": "unknown", "seo.heading_order": "unknown", "seo.social_tags": "unknown", "seo.internal_links": "unknown" });
    for (const c of r) expect(c.limitations.join(" ")).toMatch(/does not run JavaScript/);
  });
});

describe("accessibility checks", () => {
  it("good-page.html passes lang, alt and labels (empty alt counts as decorative)", () => {
    const r = runDefs(accessibilityHtmlChecks, "good-page.html");
    expect(statuses(r)).toEqual({ "a11y.lang": "pass", "a11y.img_alt": "pass", "a11y.form_labels": "pass" });
    expect(byId(r, "a11y.img_alt").evidence).toMatch(/1 empty for decoration/);
  });
  it("bad-page.html fails with counted evidence", () => {
    const r = runDefs(accessibilityHtmlChecks, "bad-page.html");
    expect(byId(r, "a11y.lang")).toMatchObject({ status: "fail", severity: "medium" });
    expect(byId(r, "a11y.img_alt").evidence).toBe("1 of 3 images have no alt attribute.");
    expect(byId(r, "a11y.form_labels").evidence).toMatch(/^2 of 3 form fields/);
  });
  it("js-shell.html is unknown, not fail", () => {
    expect(statuses(runDefs(accessibilityHtmlChecks, "js-shell.html"))).toEqual({ "a11y.lang": "unknown", "a11y.img_alt": "unknown", "a11y.form_labels": "unknown" });
  });
  it("static page without images or forms is not_applicable", () => {
    const r = runDefs(accessibilityHtmlChecks, "static-minimal.html");
    expect(byId(r, "a11y.img_alt").status).toBe("not_applicable");
    expect(byId(r, "a11y.form_labels").status).toBe("not_applicable");
  });
});

describe("mobile checks", () => {
  it("viewport: pass, warning on user-scalable=no, unknown on shell without tag", () => {
    expect(byId(runDefs(mobileHtmlChecks, "good-page.html"), "mobile.viewport").status).toBe("pass");
    expect(byId(runDefs(mobileHtmlChecks, "bad-page.html"), "mobile.viewport")).toMatchObject({ status: "warning", severity: "medium" });
    expect(byId(runDefs(mobileHtmlChecks, "js-shell.html"), "mobile.viewport").status).toBe("unknown");
  });
  it("viewport missing on a static page is a fail (high)", () => {
    const r = runDefs(mobileHtmlChecks, "mixed-images-only.html");
    expect(byId(r, "mobile.viewport")).toMatchObject({ status: "fail", severity: "high" });
  });
  it("responsive images: never worse than a low warning", () => {
    expect(byId(runDefs(mobileHtmlChecks, "good-page.html"), "mobile.responsive_images").status).toBe("pass");
    const bad = byId(runDefs(mobileHtmlChecks, "bad-page.html"), "mobile.responsive_images");
    expect(bad).toMatchObject({ status: "warning", severity: "low" });
  });
});

describe("mixed content", () => {
  it("clean https page passes, with the JS limitation", () => {
    const c = byId(runDefs([mixedContentCheck], "good-page.html"), "config.mixed_content");
    expect(c.status).toBe("pass");
    expect(c.limitations.join(" ")).toMatch(/JavaScript/);
  });
  it("http script on https page fails; http image only is a warning", () => {
    expect(byId(runDefs([mixedContentCheck], "bad-page.html"), "config.mixed_content")).toMatchObject({ status: "fail", severity: "medium" });
    expect(byId(runDefs([mixedContentCheck], "mixed-images-only.html"), "config.mixed_content")).toMatchObject({ status: "warning", severity: "low" });
  });
  it("http page: not applicable", () => {
    expect(byId(runDefs([mixedContentCheck], "bad-page.html", "http://x.example/"), "config.mixed_content").status).toBe("not_applicable");
  });
});

describe("business checks", () => {
  it("good-page.html: every indicator found", () => {
    const r = runDefs(businessChecks, "good-page.html");
    for (const c of r) expect(c.status, c.id).toBe("pass");
    expect(byId(r, "business.reviews").evidence).toMatch(/aggregateRating/);
    expect(byId(r, "business.consent_banner").limitations.join(" ")).toMatch(/does not prove compliance/);
  });
  it("static-minimal.html: not found is unknown, NEVER fail", () => {
    const r = runDefs(businessChecks, "static-minimal.html");
    for (const c of r) expect(c.status, c.id).toBe("unknown");
    for (const c of r) expect(c.severity).toBeUndefined();
  });
  it("js-shell.html: unknown with the JavaScript limit", () => {
    for (const c of runDefs(businessChecks, "js-shell.html")) {
      expect(c.status).toBe("unknown");
      expect(c.limitations.join(" ")).toMatch(/JavaScript/);
    }
  });
  it("share links are not counted as social profiles", () => {
    const r = runDefs(businessChecks, "bad-page.html");
    expect(byId(r, "business.social").status).toBe("unknown");
  });
});

describe("technology checks", () => {
  it("good-page.html: WordPress, Google tag, Meta pixel found", () => {
    const r = runDefs(technologyChecks, "good-page.html");
    expect(byId(r, "tech.cms").evidence).toMatch(/WordPress/);
    expect(byId(r, "tech.analytics").evidence).toMatch(/Google Analytics tag/);
    expect(byId(r, "tech.pixels").evidence).toMatch(/Meta pixel/);
  });
  it("nothing found is unknown and none of them can fail or warn", () => {
    for (const f of ["static-minimal.html", "js-shell.html", "bad-page.html"]) for (const c of runDefs(technologyChecks, f)) expect(["pass", "unknown"]).toContain(c.status);
    expect(byId(runDefs(technologyChecks, "static-minimal.html"), "tech.cms").status).toBe("unknown");
  });
});

describe("page unavailable", () => {
  it("every HTML check becomes unknown with the reason", () => {
    const all = [...seoChecks, ...accessibilityHtmlChecks, ...mobileHtmlChecks, mixedContentCheck, ...businessChecks, ...technologyChecks];
    const r = runHtmlChecks(all, { ok: false, reason: "the page answered with HTTP 503" }, ctx);
    expect(r).toHaveLength(all.length);
    for (const c of r) {
      expect(c.status).toBe("unknown");
      expect(c.evidence).toMatch(/HTTP 503/);
    }
  });
});
