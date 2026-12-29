import { describe, expect, it } from "vitest";
import { checkCrawl } from "@/lib/checks/crawl";
import { failed, fixture, ok, page } from "./helpers";

const robotsOk = ok(fixture("robots-ok.txt"));
const sitemapOk = ok(fixture("sitemap.xml"));
const good = { page: page("good-dental.html"), robots: robotsOk, sitemap: sitemapOk };

describe("checkCrawl", () => {
  it("pass: robots ok, sitemap ok, no noindex", () => {
    const r = checkCrawl(good);
    expect(r.status).toBe("pass");
    expect(r.evidence).toContain("X-Robots-Tag header was not checked");
  });
  it("fail: Disallow / for *", () => {
    const r = checkCrawl({ ...good, robots: ok(fixture("robots-block-all.txt")) });
    expect(r.status).toBe("fail");
    expect(r.evidence).toContain("Disallow: /");
  });
  it("pass: a longer Allow re-opens the site after Disallow /", () => {
    const robots = ok("User-agent: *\nDisallow: /\nAllow: /$\n");
    expect(checkCrawl({ ...good, robots }).evidence).toContain("does not block the whole site");
  });
  it("fail: noindex meta", () => {
    const r = checkCrawl({ ...good, page: page("bad-page.html") });
    expect(r.status).toBe("fail");
    expect(r.evidence).toContain("noindex was found (meta robots)");
  });
  it("fail: noindex via X-Robots-Tag header; other-bot prefix ignored", () => {
    const withHeader = (h: string) => checkCrawl({ ...good, page: ok(fixture("good-dental.html"), 200, [h]) });
    expect(withHeader("noindex").status).toBe("fail");
    expect(withHeader("googlebot: none").status).toBe("fail");
    expect(withHeader("otherbot: noindex").status).toBe("pass");
  });
  it("fail: robots.txt and sitemap 404", () => {
    const r = checkCrawl({ ...good, robots: ok("", 404), sitemap: ok("Not found", 404) });
    expect(r.status).toBe("fail");
    expect(r.evidence).toContain("robots.txt was not found by our crawler");
    expect(r.evidence).toContain("sitemap was not found by our crawler");
  });
  it("fail: sitemap URL returns an HTML page", () => {
    expect(checkCrawl({ ...good, sitemap: ok("<html>Page not found</html>") }).status).toBe("fail");
  });
  it("unknown: robots.txt fetch failed or 5xx or 403 (our bot may be blocked)", () => {
    expect(checkCrawl({ ...good, robots: failed() }).status).toBe("unknown");
    expect(checkCrawl({ ...good, robots: ok("", 503) }).status).toBe("unknown");
    expect(checkCrawl({ ...good, robots: ok("", 403) }).status).toBe("unknown");
  });
  it("unknown: sitemap unreadable, page fetch failed", () => {
    expect(checkCrawl({ ...good, sitemap: failed("timeout") }).status).toBe("unknown");
    expect(checkCrawl({ ...good, page: failed() }).status).toBe("unknown");
  });
  it("a verified problem wins over an unknown part (never hides a real fail)", () => {
    const r = checkCrawl({ ...good, robots: ok(fixture("robots-block-all.txt")), sitemap: failed() });
    expect(r.status).toBe("fail");
  });
  it("an unknown part never turns into fail on its own", () => {
    expect(checkCrawl({ page: failed(), robots: failed(), sitemap: failed() }).status).toBe("unknown");
  });
});
