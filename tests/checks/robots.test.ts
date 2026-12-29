import { describe, expect, it } from "vitest";
import { analyseAiCrawlers } from "@/lib/ai-crawlers";
import { isAllowed, parseRobots } from "@/lib/checks/robots";
import { failed, fixture, ok } from "./helpers";

const allowed = (txt: string, token: string, path: string) => isAllowed(parseRobots(txt), token, path);

describe("robots.txt per RFC 9309", () => {
  const rfc = `User-Agent: *
Disallow: *.gif$
Disallow: /example/
Allow: /publications/

User-Agent: foobot
Disallow:/
Allow:/example/page.html
Allow:/example/allowed.gif

User-Agent: barbot
User-Agent: bazbot
Disallow: /example/page.html

User-Agent: quxbot
`;
  it("RFC 5.1 example: * group", () => {
    expect(allowed(rfc, "somebot", "/example/x")).toBe(false);
    expect(allowed(rfc, "somebot", "/publications/a")).toBe(true);
    expect(allowed(rfc, "somebot", "/a/b.gif")).toBe(false);
    expect(allowed(rfc, "somebot", "/a/b.gif?x")).toBe(true); // "$" anchors the end
  });
  it("RFC 5.1 example: specific group replaces *, longest match wins", () => {
    expect(allowed(rfc, "foobot", "/")).toBe(false);
    expect(allowed(rfc, "foobot", "/example/page.html")).toBe(true);
    expect(allowed(rfc, "FooBot", "/other")).toBe(false); // case-insensitive token
  });
  it("RFC 5.1 example: several user-agent lines share one group; empty group allows all", () => {
    expect(allowed(rfc, "barbot", "/example/page.html")).toBe(false);
    expect(allowed(rfc, "bazbot", "/example/page.html")).toBe(false);
    expect(allowed(rfc, "bazbot", "/example/other")).toBe(true);
    expect(allowed(rfc, "quxbot", "/example/page.html")).toBe(true);
  });
  it("RFC 5.2 longest match", () => {
    const t = "User-Agent: foobot\nAllow: /example/page/\nDisallow: /example/page/disallowed.gif\n";
    expect(allowed(t, "foobot", "/example/page/disallowed.gif")).toBe(false);
    expect(allowed(t, "foobot", "/example/page/ok.gif")).toBe(true);
  });
  it("tie: allow wins", () => {
    expect(allowed("User-agent: *\nDisallow: /a\nAllow: /a\n", "x", "/a")).toBe(true);
  });
  it("groups with the same token are merged", () => {
    const t = "user-agent: ExampleBot\ndisallow: /foo\n\nuser-agent: ExampleBot\ndisallow: /baz\n";
    expect(allowed(t, "examplebot", "/foo")).toBe(false);
    expect(allowed(t, "examplebot", "/baz")).toBe(false);
    expect(allowed(t, "examplebot", "/bar")).toBe(true);
  });
  it("no matching group and no * group: allowed. Rules before any user-agent are ignored", () => {
    expect(allowed("User-agent: other\nDisallow: /\n", "x", "/")).toBe(true);
    expect(allowed("Disallow: /\n", "x", "/")).toBe(true);
  });
  it("Sitemap and unknown lines do not end a group; comments, BOM, CRLF handled", () => {
    const t = "\uFEFFUser-agent: *\r\nSitemap: https://e.test/s.xml\r\nCrawl-delay: 5\r\nDisallow: /p # private\r\n";
    expect(allowed(t, "x", "/p/1")).toBe(false);
    expect(parseRobots(t).sitemaps).toEqual(["https://e.test/s.xml"]);
  });
  it("empty Disallow allows everything; wildcard and percent-encoding", () => {
    expect(allowed("User-agent: *\nDisallow:\n", "x", "/a")).toBe(true);
    expect(allowed("User-agent: *\nDisallow: /this/*/exactly\n", "x", "/this/a/b/exactly")).toBe(false);
    expect(allowed("User-agent: *\nDisallow: /foo/bar/baz\n", "x", "/foo/bar/%62%61%7A")).toBe(false);
    expect(allowed("User-agent: *\nDisallow: /foo/bar/ツ\n", "x", "/foo/bar/%E3%83%84")).toBe(false);
  });
  it("Disallow: /* also blocks the home page", () => {
    expect(allowed("User-agent: *\nDisallow: /*\n", "x", "/")).toBe(false);
  });
});

describe("analyseAiCrawlers (info only)", () => {
  it("lists search and training crawlers separately and reads robots.txt", () => {
    const rep = analyseAiCrawlers(ok(fixture("robots-ok.txt")));
    expect(rep.search.map((c) => c.token)).toEqual(["OAI-SearchBot", "Claude-SearchBot", "PerplexityBot"]);
    expect(rep.training.map((c) => c.token)).toEqual(["GPTBot", "ClaudeBot", "Google-Extended", "Applebot-Extended", "CCBot"]);
    expect(rep.search.every((c) => c.access === "allowed")).toBe(true);
    // robots-ok.txt blocks GPTBot only: blocking training must not block search crawlers
    expect(rep.training.find((c) => c.token === "GPTBot")?.access).toBe("blocked");
    expect(rep.training.find((c) => c.token === "ClaudeBot")?.access).toBe("allowed");
  });
  it("Disallow / for * blocks all, an explicit group re-allows one", () => {
    const rep = analyseAiCrawlers(ok("User-agent: *\nDisallow: /\n\nUser-agent: OAI-SearchBot\nAllow: /\n"));
    expect(rep.search.find((c) => c.token === "OAI-SearchBot")?.access).toBe("allowed");
    expect(rep.search.find((c) => c.token === "PerplexityBot")?.access).toBe("blocked");
  });
  it("unknown when robots.txt could not be read, allowed when it is a 404", () => {
    expect(analyseAiCrawlers(failed()).search.every((c) => c.access === "unknown")).toBe(true);
    expect(analyseAiCrawlers(ok("", 500)).training.every((c) => c.access === "unknown")).toBe(true);
    expect(analyseAiCrawlers(ok("", 404)).training.every((c) => c.access === "allowed")).toBe(true);
  });
});
