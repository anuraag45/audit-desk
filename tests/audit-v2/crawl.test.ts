import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { clearAll, startDb, stopDb, syncAllIndexes } from "../db-helper";
import { FetchError } from "@/lib/fetcher";
import { MAX_QUEUE, createRun, crawlDelaySeconds, extractLinks, groupDuplicates, isForbiddenPath, processRun, readRun, sameSite, sitemapUrls } from "@/lib/audit-v2/crawl";
import { AuditPage } from "@/models/AuditPage";
import { AuditRun } from "@/models/AuditRun";
import { ORIGIN, fakeSite, html } from "./crawl-helpers";

const auditId = new mongoose.Types.ObjectId();
beforeAll(async () => {
  await startDb();
  await syncAllIndexes();
});
afterAll(stopDb);
beforeEach(clearAll);

const ROBOTS_OPEN = { type: "text/plain", body: "User-agent: *\nDisallow:\n" };
const root = `${ORIGIN}/`;

describe("url rules", () => {
  it("same site ignores www and scheme-less ports but rejects other hosts and subdomains", () => {
    expect(sameSite("https://www.clinic.example.test/a", root)).toBe(true);
    expect(sameSite("https://clinic.example.test/a?x=1", root)).toBe(true);
    expect(sameSite("https://evil.example.test/", root)).toBe(false);
    expect(sameSite("https://blog.clinic.example.test/", root)).toBe(false);
    expect(sameSite("http://clinic.example.test/", root)).toBe(false); // scheme must match
    expect(sameSite("javascript:alert(1)", root)).toBe(false);
  });
  it("forbidden paths: logout, delete, cart, admin, login, files", () => {
    for (const p of ["/logout", "/wp-admin/", "/shop/cart", "/checkout", "/my-account/orders", "/a/delete/5", "/login", "/brochure.pdf", "/page?action=delete", "/user-signout"]) expect(isForbiddenPath(`${ORIGIN}${p}`), p).toBe(true);
    for (const p of ["/", "/about", "/services/implants", "/contact-us", "/administration-of-care"]) expect(isForbiddenPath(`${ORIGIN}${p}`), p).toBe(false);
  });
  it("extractLinks keeps same-site pages once, counts off-site and forbidden, ignores mailto, tel, anchors, forms", () => {
    const page = html("Home", ["/about", "/about#team", "https://www.clinic.example.test/about/", "https://other.example.test/x", "mailto:a@b.test", "tel:123", "#top", "/logout", "javascript:void(0)", "/services?a=1&b=2&c=3"], '<form action="/delete-account" method="post"><button>x</button></form>');
    const r = extractLinks(page, root, ORIGIN);
    expect(r.follow).toEqual([`${ORIGIN}/about`]);
    expect(r.offSite).toBe(1);
    expect(r.forbidden).toBe(2); // /logout and the 3-parameter URL; the form action is never read
  });
  it("sitemap loc entries are same-site only", () => {
    const xml = `<urlset><url><loc>${ORIGIN}/a</loc></url><url><loc>https://evil.test/b</loc></url><url><loc>${ORIGIN}/logout</loc></url></urlset>`;
    expect(sitemapUrls(xml, ORIGIN)).toEqual([`${ORIGIN}/a`]);
  });
  it("crawl-delay for our token or the star group", () => {
    expect(crawlDelaySeconds("User-agent: *\nCrawl-delay: 3\n")).toBe(3);
    expect(crawlDelaySeconds("User-agent: AuditDeskBot\nCrawl-delay: 9\nUser-agent: *\nCrawl-delay: 1\n")).toBe(9);
    expect(crawlDelaySeconds("User-agent: other\nCrawl-delay: 9\n")).toBeUndefined();
  });
  it("duplicate groups need two pages and ignore case and spacing", () => {
    const g = groupDuplicates([
      { url: "a", title: "Dentist  Home", description: "Same", h1: "A" },
      { url: "b", title: "dentist home", description: "Same", h1: "B" },
      { url: "c", title: "Other", description: "", h1: "" },
    ]);
    expect(g).toEqual([
      { field: "title", value: "Dentist Home", urls: ["a", "b"] },
      { field: "description", value: "Same", urls: ["a", "b"] },
    ]);
  });
});

const crawlSite = () => ({
  "https://clinic.example.test/robots.txt": ROBOTS_OPEN,
  [root]: { body: html("Home", ["/a", "/b", "/c", "/d", "/e", "/f", "/logout", "https://off.example.test/"]) },
  [`${ORIGIN}/a`]: { body: html("Page A", ["/a1"]) },
  [`${ORIGIN}/b`]: { body: html("Page B") },
  [`${ORIGIN}/c`]: { body: html("Page C") },
  [`${ORIGIN}/d`]: { body: html("Page D") },
  [`${ORIGIN}/e`]: { body: html("Page E") },
  [`${ORIGIN}/f`]: { body: html("Page F") },
  [`${ORIGIN}/a1`]: { body: html("Page A1") },
});

describe("processRun limits", () => {
  it("default crawl reads at most 5 pages, never fetches off-site or forbidden links", async () => {
    await createRun({ auditId, rootUrl: root, mode: "crawl" });
    const site = fakeSite(crawlSite());
    const r = await processRun(auditId, { fetchFn: site.fn });
    expect(r.done).toBe(true);
    const { run, pages } = await readRun(auditId);
    expect(run?.limits.maxPages).toBe(5);
    expect(pages.filter((p) => p.state === "done")).toHaveLength(5);
    expect(site.calls.filter((u) => !u.endsWith("robots.txt") && !u.endsWith("sitemap.xml"))).toHaveLength(5);
    expect(site.calls.some((u) => u.includes("off.example") || u.includes("logout"))).toBe(false);
    expect(run?.offSite).toBeGreaterThanOrEqual(1);
    expect(run?.forbidden).toBeGreaterThanOrEqual(1);
  });
  it("maxPages is clamped to 10", async () => {
    await createRun({ auditId, rootUrl: root, mode: "crawl", maxPages: 99 });
    expect((await readRun(auditId)).run?.limits.maxPages).toBe(10);
  });
  it("depth limit: pages two links away are not followed with depth 2 but depth-3 pages are never queued", async () => {
    const d = (n: number) => `${ORIGIN}/d${n}`;
    const site = fakeSite({
      "https://clinic.example.test/robots.txt": ROBOTS_OPEN,
      [root]: { body: html("Home", ["/d1"]) },
      [d(1)]: { body: html("D1", ["/d2"]) },
      [d(2)]: { body: html("D2", ["/d3"]) },
      [d(3)]: { body: html("D3") },
    });
    await createRun({ auditId, rootUrl: root, mode: "crawl", maxPages: 10 });
    await processRun(auditId, { fetchFn: site.fn });
    expect(site.calls).not.toContain(d(3));
    expect(site.calls).toContain(d(2));
  });
  it("loops are broken by the visited set: pages linking to each other are read once", async () => {
    const site = fakeSite({
      "https://clinic.example.test/robots.txt": ROBOTS_OPEN,
      [root]: { body: html("Home", ["/x", "/"]) },
      [`${ORIGIN}/x`]: { body: html("X", ["/", "/x", "/x/", "/x#frag", "https://www.clinic.example.test/x"]) },
    });
    await createRun({ auditId, rootUrl: root, mode: "crawl", maxPages: 10 });
    await processRun(auditId, { fetchFn: site.fn });
    expect(site.calls.filter((u) => u === `${ORIGIN}/x`)).toHaveLength(1);
    expect(site.calls.filter((u) => u === root)).toHaveLength(1);
  });
  it("homepage mode reads exactly one page and follows nothing", async () => {
    const site = fakeSite(crawlSite());
    await createRun({ auditId, rootUrl: root, mode: "homepage" });
    await processRun(auditId, { fetchFn: site.fn });
    expect(site.calls.filter((u) => !u.endsWith("robots.txt"))).toEqual([root]);
  });
  it("the queue is capped", async () => {
    const many = Array.from({ length: 120 }, (_, i) => `/p${i}`);
    const site = fakeSite({ "https://clinic.example.test/robots.txt": ROBOTS_OPEN, [root]: { body: html("Home", many) } });
    await createRun({ auditId, rootUrl: root, mode: "crawl", maxPages: 1 });
    await processRun(auditId, { fetchFn: site.fn });
    const { run } = await readRun(auditId);
    expect(run?.queue.length).toBeLessThanOrEqual(MAX_QUEUE);
    expect(run?.queueTruncated).toBe(true);
  });
});

describe("robots.txt", () => {
  it("disallowed pages are listed as skipped and never fetched", async () => {
    const site = fakeSite({
      "https://clinic.example.test/robots.txt": { type: "text/plain", body: "User-agent: *\nDisallow: /private\n" },
      [root]: { body: html("Home", ["/private/records", "/public"]) },
      [`${ORIGIN}/public`]: { body: html("Public") },
      [`${ORIGIN}/private/records`]: { body: html("Secret") },
    });
    await createRun({ auditId, rootUrl: root, mode: "crawl" });
    await processRun(auditId, { fetchFn: site.fn });
    expect(site.calls).not.toContain(`${ORIGIN}/private/records`);
    const { pages } = await readRun(auditId);
    expect(pages.find((p) => p.url.endsWith("/private/records"))).toMatchObject({ state: "skipped", reason: "Skipped by robots.txt" });
  });
  it("a rule for our own bot token wins over star", async () => {
    const site = fakeSite({
      "https://clinic.example.test/robots.txt": { type: "text/plain", body: "User-agent: *\nDisallow:\nUser-agent: AuditDeskBot\nDisallow: /\n" },
      [root]: { body: html("Home") },
    });
    await createRun({ auditId, rootUrl: root, mode: "homepage" });
    await processRun(auditId, { fetchFn: site.fn });
    expect(site.calls).toEqual(["https://clinic.example.test/robots.txt"]);
    expect((await readRun(auditId)).pages[0]).toMatchObject({ state: "skipped" });
  });
  it("robots 404 means no rules; robots 500 limits the crawl to the home page and records why", async () => {
    const mk = (robots: object) => fakeSite({ "https://clinic.example.test/robots.txt": robots as never, [root]: { body: html("Home", ["/a"]) }, [`${ORIGIN}/a`]: { body: html("A") } });
    const open = mk({ status: 404, body: "" });
    await createRun({ auditId, rootUrl: root, mode: "crawl" });
    await processRun(auditId, { fetchFn: open.fn });
    expect(open.calls).toContain(`${ORIGIN}/a`);
    expect((await readRun(auditId)).run?.robots.state).toBe("missing");

    const down = mk({ status: 503, body: "" });
    await createRun({ auditId, rootUrl: root, mode: "crawl", reset: true });
    await processRun(auditId, { fetchFn: down.fn });
    expect(down.calls).not.toContain(`${ORIGIN}/a`);
    const { run, pages } = await readRun(auditId);
    expect(run?.robots.state).toBe("unreachable");
    expect(pages.find((p) => p.url.endsWith("/a"))?.reason).toMatch(/robots.txt could not be read/);
  });
  it("a declared crawl delay serialises requests and sleeps between batches; above 5 s other pages are skipped", async () => {
    const sleeps: number[] = [];
    const site = fakeSite({
      "https://clinic.example.test/robots.txt": { type: "text/plain", body: "User-agent: *\nCrawl-delay: 2\n" },
      [root]: { body: html("Home", ["/a", "/b"]) },
      [`${ORIGIN}/a`]: { body: html("A") },
      [`${ORIGIN}/b`]: { body: html("B") },
    });
    await createRun({ auditId, rootUrl: root, mode: "crawl" });
    await processRun(auditId, { fetchFn: site.fn, sleep: async (ms) => void sleeps.push(ms) });
    expect(sleeps).toEqual([2000, 2000]);

    const slow = fakeSite({
      "https://clinic.example.test/robots.txt": { type: "text/plain", body: "User-agent: *\nCrawl-delay: 30\n" },
      [root]: { body: html("Home", ["/a"]) },
      [`${ORIGIN}/a`]: { body: html("A") },
    });
    await createRun({ auditId, rootUrl: root, mode: "crawl", reset: true });
    await processRun(auditId, { fetchFn: slow.fn, sleep: async () => {} });
    expect(slow.calls).not.toContain(`${ORIGIN}/a`);
    expect((await readRun(auditId)).pages.find((p) => p.url.endsWith("/a"))?.reason).toMatch(/delay above 5 s/);
  });
});

describe("same-site enforcement", () => {
  it("selected mode rejects off-site, forbidden and invalid addresses and never fetches them", async () => {
    const site = fakeSite({ "https://clinic.example.test/robots.txt": ROBOTS_OPEN, [root]: { body: html("Home") }, [`${ORIGIN}/about`]: { body: html("About") } });
    const r = await createRun({ auditId, rootUrl: root, mode: "selected", urls: ["https://evil.example.test/steal", `${ORIGIN}/about`, `${ORIGIN}/logout`, "ftp://clinic.example.test/x", "http://127.0.0.1/admin", "not a url"] });
    expect(r.ok && r.rejected.map((x) => x.reason)[0]).toBe("not on the audited site");
    expect(r.ok && r.rejected.map((x) => x.reason)[1]).toMatch(/action, a private area/);
    expect(r.ok && r.rejected).toHaveLength(5);
    await processRun(auditId, { fetchFn: site.fn });
    expect(site.calls.filter((u) => !u.endsWith("robots.txt")).sort()).toEqual([root, `${ORIGIN}/about`].sort());
  });
  it("a redirect that leaves the site is skipped and its content is not stored", async () => {
    const site = fakeSite({
      "https://clinic.example.test/robots.txt": ROBOTS_OPEN,
      [root]: { body: html("Home", ["/go"]) },
      [`${ORIGIN}/go`]: { body: html("Elsewhere"), finalUrl: "https://off.example.test/landing" },
    });
    await createRun({ auditId, rootUrl: root, mode: "crawl" });
    await processRun(auditId, { fetchFn: site.fn });
    const { pages } = await readRun(auditId);
    const go = pages.find((p) => p.url.endsWith("/go"));
    expect(go).toMatchObject({ state: "skipped", reason: expect.stringMatching(/redirects to another site/) });
    expect(go?.title).toBeUndefined();
  });
  it("a page that fails to fetch is recorded as failed and the crawl continues; non-HTML is skipped", async () => {
    const site = fakeSite({
      "https://clinic.example.test/robots.txt": ROBOTS_OPEN,
      [root]: { body: html("Home", ["/bad", "/feed", "/ok", "/gone"]) },
      [`${ORIGIN}/bad`]: new FetchError("timeout", "took too long"),
      [`${ORIGIN}/feed`]: { type: "application/rss+xml", body: "<rss/>" },
      [`${ORIGIN}/ok`]: { body: html("Ok") },
      [`${ORIGIN}/gone`]: { status: 404, body: "no" },
    });
    await createRun({ auditId, rootUrl: root, mode: "crawl", maxPages: 10 });
    await processRun(auditId, { fetchFn: site.fn });
    const { pages } = await readRun(auditId);
    const st = (s: string) => pages.find((p) => p.url.endsWith(s))?.state;
    expect([st("/bad"), st("/feed"), st("/ok"), st("/gone")]).toEqual(["failed", "skipped", "done", "failed"]);
    expect(pages.find((p) => p.url.endsWith("/gone"))?.httpStatus).toBe(404);
  });
});

describe("resume", () => {
  it("a run that runs out of time continues from the saved queue without repeating pages", async () => {
    const site = fakeSite(crawlSite());
    await createRun({ auditId, rootUrl: root, mode: "crawl", maxPages: 6 });
    // A fake clock that jumps 10 s per reading: only the first batch fits in a 15 s budget.
    let t = 0;
    const clock = () => (t += 10_000);
    const first = await processRun(auditId, { fetchFn: site.fn, budgetMs: 15_000, clock });
    expect(first.done).toBe(false);
    expect(first.remaining).toBeGreaterThan(0);
    const mid = await readRun(auditId);
    expect(mid.run?.state).toBe("running");
    const fetchedBefore = mid.run!.fetched;
    expect(fetchedBefore).toBeGreaterThan(0);
    expect(fetchedBefore).toBeLessThan(6);

    let guard = 0;
    while (!(await processRun(auditId, { fetchFn: site.fn, budgetMs: 15_000, clock })).done && guard++ < 10);
    const end = await readRun(auditId);
    expect(end.run?.state).toBe("done");
    expect(end.pages.filter((p) => p.state === "done")).toHaveLength(6);
    const pageCalls = site.calls.filter((u) => !u.endsWith("robots.txt") && !u.endsWith("sitemap.xml"));
    expect(new Set(pageCalls).size).toBe(pageCalls.length); // nothing fetched twice
  });
  it("after a crash (state running, lock expired) the next call takes over; an unexpired lock gives locked", async () => {
    const site = fakeSite(crawlSite());
    await createRun({ auditId, rootUrl: root, mode: "crawl", maxPages: 3 });
    await AuditRun.updateOne({ auditId }, { $set: { state: "running", lockedUntil: new Date(Date.now() + 60_000) } });
    const blocked = await processRun(auditId, { fetchFn: site.fn });
    expect(blocked).toMatchObject({ locked: true, processed: 0 });
    expect(site.calls).toHaveLength(0);
    await AuditRun.updateOne({ auditId }, { $set: { lockedUntil: new Date(Date.now() - 1000) } });
    const r = await processRun(auditId, { fetchFn: site.fn });
    expect(r.done).toBe(true);
    expect(await AuditPage.countDocuments({ auditId, state: "done" })).toBe(3);
  });
  it("two overlapping requests: only one claims the run", async () => {
    const site = fakeSite(crawlSite());
    await createRun({ auditId, rootUrl: root, mode: "crawl", maxPages: 3 });
    const [a, b] = await Promise.all([processRun(auditId, { fetchFn: site.fn }), processRun(auditId, { fetchFn: site.fn })]);
    expect([a.locked, b.locked].sort()).toEqual([false, true]);
    const pageCalls = site.calls.filter((u) => !u.endsWith("robots.txt") && !u.endsWith("sitemap.xml"));
    expect(new Set(pageCalls).size).toBe(pageCalls.length);
  });
  it("an existing run is not replaced without reset", async () => {
    await createRun({ auditId, rootUrl: root, mode: "crawl" });
    expect(await createRun({ auditId, rootUrl: root, mode: "crawl" })).toMatchObject({ ok: false, status: 409 });
  });
});

describe("results", () => {
  it("per page checks are stored and duplicate titles are grouped", async () => {
    const site = fakeSite({
      "https://clinic.example.test/robots.txt": ROBOTS_OPEN,
      [root]: { body: html("Same Title", ["/a", "/b"]) },
      [`${ORIGIN}/a`]: { body: html("Same Title") },
      [`${ORIGIN}/b`]: { body: html("Different") },
    });
    await createRun({ auditId, rootUrl: root, mode: "crawl" });
    await processRun(auditId, { fetchFn: site.fn });
    const { pages, duplicates } = await readRun(auditId);
    expect(pages.every((p) => p.state === "done" && p.checks.length > 5 && p.checks.length <= 25)).toBe(true);
    expect(duplicates.find((g) => g.field === "title")?.urls).toHaveLength(2);
  });
});
