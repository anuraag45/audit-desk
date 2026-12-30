// Limited, polite, resumable crawl of one site for the multi-page audit (spec R7).
//
// Hard rules, all enforced here and covered by tests/audit-v2/crawl.test.ts:
//  - EVERY network request goes through fetchSafe (or the fetchFn a test injects in its place). This file
//    imports no http client and calls no global fetch. fetchSafe validates the URL and every redirect hop.
//    validateUrl is also called before each request so a bad address is skipped with a reason.
//  - robots.txt is fetched first and read with the existing parseRobots/isAllowed (RFC 9309). 4xx means no
//    rules, 5xx or a network failure means "unreachable": only the homepage is read, the reason is recorded.
//  - Same site only: same scheme and host (a leading www is ignored) as the audited address. Off-site links
//    are counted and never fetched; a redirect that leaves the site is recorded as skipped and discarded.
//  - Only <a href> targets are read. Forms are never submitted or followed, nothing is logged in to, and links
//    that look like logout, delete, cart, checkout, login, admin and similar are not followed.
//  - Bounded: default 5 pages (max 10), depth 2, concurrency 2, a time budget per request and caps on the
//    queue (50) and the visited set (200).
//  - Resumable: queue, visited set and counters are saved to the AuditRun document after every batch. A
//    request that stops (time budget, crash, closed browser) is continued by calling processRun again.
import { attr, findAll, metaContent, pageProblem, parseHtml, textOf, titleText } from "@/lib/checks/html";
import { isAllowed, parseRobots, type ParsedRobots } from "@/lib/checks/robots";
import { FetchError, USER_AGENT, fetchSafe, validateUrl, type FetchResult } from "@/lib/fetcher";
import { normaliseUrl } from "@/lib/url-normalise";
import { AuditPage } from "@/models/AuditPage";
import { AuditRun } from "@/models/AuditRun";
import { runHtmlChecks, toHtmlPage } from "./define";
import { accessibilityHtmlChecks } from "./checks/accessibility";
import { mixedContentCheck } from "./checks/configuration";
import { mobileHtmlChecks } from "./checks/mobile";
import { seoChecks } from "./checks/seo";
import { sanitizeRichChecks, type RichCheck } from "./types";

export type FetchFn = (url: string) => Promise<FetchResult>;

/** Product token matched against robots.txt groups. Same bot identity as the fetcher's User-Agent. */
export const BOT_TOKEN = USER_AGENT.split("/")[0];
export const DEFAULT_MAX_PAGES = 5;
export const MAX_PAGES = 10;
export const DEFAULT_MAX_DEPTH = 2;
export const DEFAULT_CONCURRENCY = 2;
/** Per request. A single fetch can take 15 s, and the routes allow 60 s, so stay well below. */
export const DEFAULT_BUDGET_MS = 35_000;
export const LOCK_MS = 60_000;
export const MAX_QUEUE = 50;
export const MAX_VISITED = 200;
/** Rows kept per audit including skipped pages. Pages beyond this are only counted. */
export const MAX_PAGE_ROWS = 30;
export const MAX_CRAWL_DELAY_SEC = 5;
export const MAX_QUERY_PARAMS = 2;

export type Mode = "homepage" | "selected" | "crawl";

// ---------- URL rules (pure) ----------

const wwwless = (host: string) => host.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");

/** scheme + host without www. Port is not part of it: the fetcher only allows 80 and 443. */
export function siteKey(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return `${u.protocol}//${wwwless(u.hostname)}`;
  } catch {
    return null;
  }
}

export const sameSite = (url: string, origin: string): boolean => {
  const a = siteKey(url);
  return a !== null && a === siteKey(origin);
};

// Path segments that mean "do something" or "private area". Matched per segment, case-insensitive.
const FORBIDDEN_SEGMENT = /^(log-?out|log-?off|sign-?out|log-?in|sign-?in|sign-?up|register|registration|delete|remove|cancel|unsubscribe|cart|basket|checkout|add-to-cart|wp-admin|wp-login\.php|admin|administrator|my-account|account|dashboard|order|orders|payment|pay|download|print)$/i;
const FORBIDDEN_FRAGMENT = /(logout|signout|delete|add-to-cart|addtocart|unsubscribe)/i;
const FORBIDDEN_QUERY_KEY = /^(add-to-cart|add_to_cart|action|logout|delete|remove|unsubscribe|download)$/i;
// Not HTML pages: never requested.
const NON_HTML = /\.(pdf|docx?|xlsx?|pptx?|zip|rar|gz|jpe?g|png|gif|webp|avif|svg|ico|mp4|mp3|mov|avi|css|js|json|xml|txt|csv|woff2?|ttf)$/i;

/** True for addresses that look like actions, private areas or files. Never fetched, even when listed by hand. */
export function isForbiddenPath(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return true;
  }
  const segs = u.pathname.split("/").filter(Boolean);
  if (NON_HTML.test(u.pathname)) return true;
  if (segs.some((s) => FORBIDDEN_SEGMENT.test(s) || FORBIDDEN_FRAGMENT.test(s))) return true;
  for (const k of u.searchParams.keys()) if (FORBIDDEN_QUERY_KEY.test(k)) return true;
  return false;
}

/** Key used for the visited set and the unique page row. Same rules as duplicate detection. */
export const pageKey = (url: string): string | null => normaliseUrl(url);

/** Query strings with more than two parameters are skipped when discovered (calendars, filters, search). */
const tooManyParams = (url: string) => [...new URL(url).searchParams.keys()].length > MAX_QUERY_PARAMS;

/** Resolves and classifies every <a href> of a page. Pure. Order is document order, duplicates removed. */
export function extractLinks(html: string, pageUrl: string, origin: string): { follow: string[]; offSite: number; forbidden: number } {
  const doc = parseHtml(html);
  const seen = new Set<string>();
  const follow: string[] = [];
  let offSite = 0;
  let forbidden = 0;
  for (const a of findAll(doc, "a")) {
    const href = (attr(a, "href") ?? "").trim();
    if (!href || href.startsWith("#") || /^(mailto|tel|javascript|data|sms|whatsapp):/i.test(href)) continue;
    if (attr(a, "download") !== undefined) {
      forbidden++;
      continue;
    }
    let u: URL;
    try {
      u = new URL(href, pageUrl);
    } catch {
      continue;
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") continue;
    u.hash = "";
    if (!sameSite(u.href, origin)) {
      offSite++;
      continue;
    }
    if (isForbiddenPath(u.href) || tooManyParams(u.href)) {
      forbidden++;
      continue;
    }
    const key = pageKey(u.href);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    follow.push(u.href);
  }
  return { follow, offSite, forbidden };
}

/** <loc> entries of a sitemap that are on the same site. Does not follow nested sitemaps. */
export function sitemapUrls(xml: string, origin: string, limit = 50): string[] {
  const out: string[] = [];
  for (const m of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
    const raw = m[1].replace(/&amp;/g, "&");
    if (!sameSite(raw, origin) || isForbiddenPath(raw)) continue;
    try {
      if (new URL(raw).protocol !== "http:" && new URL(raw).protocol !== "https:") continue;
    } catch {
      continue;
    }
    out.push(raw);
    if (out.length >= limit) break;
  }
  return out;
}

/** Crawl-delay for our token (or "*") from robots.txt text. parseRobots ignores this directive, so it is read here. */
export function crawlDelaySeconds(text: string): number | undefined {
  type G = { agents: string[]; delay?: number };
  const groups: G[] = [];
  let cur: G | null = null;
  let lastAgent = false;
  for (const raw of text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const i = line.indexOf(":");
    if (i < 0) continue;
    const key = line.slice(0, i).trim().toLowerCase();
    const val = line.slice(i + 1).trim();
    if (key === "user-agent") {
      if (!cur || !lastAgent) {
        cur = { agents: [] };
        groups.push(cur);
      }
      cur.agents.push(val.toLowerCase());
      lastAgent = true;
    } else {
      lastAgent = false;
      if (key === "crawl-delay" && cur) {
        const n = Number(val);
        if (Number.isFinite(n) && n >= 0) cur.delay = n;
      }
    }
  }
  const own = groups.filter((g) => g.agents.includes(BOT_TOKEN.toLowerCase()));
  const use = own.length ? own : groups.filter((g) => g.agents.includes("*"));
  const delays = use.map((g) => g.delay).filter((d): d is number => d !== undefined);
  return delays.length ? Math.max(...delays) : undefined;
}

// ---------- duplicate grouping (pure) ----------

export type PageForGroups = { url: string; title?: string | null; description?: string | null; h1?: string | null };
export type DuplicateGroup = { field: "title" | "description" | "h1"; value: string; urls: string[] };

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/** Pages sharing the same non-empty title, description or first h1. Groups need at least two pages. */
export function groupDuplicates(pages: PageForGroups[]): DuplicateGroup[] {
  const out: DuplicateGroup[] = [];
  for (const field of ["title", "description", "h1"] as const) {
    const by = new Map<string, { value: string; urls: string[] }>();
    for (const p of pages) {
      const v = p[field];
      if (!v || !norm(v)) continue;
      const k = norm(v);
      const g = by.get(k) ?? { value: v.replace(/\s+/g, " ").trim(), urls: [] };
      g.urls.push(p.url);
      by.set(k, g);
    }
    for (const g of by.values()) if (g.urls.length >= 2) out.push({ field, value: g.value.slice(0, 200), urls: g.urls });
  }
  return out;
}

// ---------- run state ----------

export type RunLimits = { maxPages: number; maxDepth: number; concurrency: number };
export type CreateRunInput = { auditId: unknown; rootUrl: string; mode: Mode; urls?: string[]; maxPages?: number };
export type CreateRunResult = { ok: true; rejected: { url: string; reason: string }[] } | { ok: false; status: number; error: string };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.floor(n)));

/**
 * Creates (or, with reset, replaces) the run for an audit. Selected URLs are validated here: off-site and
 * forbidden addresses are rejected, not queued. The homepage is always the first page.
 * Existing unfinished work is never discarded silently: without `reset` a run that is not done gives 409.
 */
export async function createRun(input: CreateRunInput & { reset?: boolean }): Promise<CreateRunResult> {
  const rootKey = pageKey(input.rootUrl);
  if (!rootKey) return { ok: false, status: 400, error: "The audit address is not a valid web address." };
  const existing = await AuditRun.findOne({ auditId: input.auditId }).select("state").lean<{ state: string } | null>();
  if (existing && !input.reset) return { ok: false, status: 409, error: "This audit already has a page run. Continue it, or start over (this removes its page results)." };

  const rejected: { url: string; reason: string }[] = [];
  const queue: { url: string; depth: number }[] = [{ url: input.rootUrl, depth: 0 }];
  const seen = new Set([rootKey]);
  if (input.mode === "selected") {
    for (const raw of input.urls ?? []) {
      let u: URL;
      try {
        u = validateUrl(raw);
      } catch (e) {
        rejected.push({ url: raw.slice(0, 200), reason: e instanceof FetchError ? e.message : "not a valid web address" });
        continue;
      }
      u.hash = "";
      if (!sameSite(u.href, input.rootUrl)) {
        rejected.push({ url: raw.slice(0, 200), reason: "not on the audited site" });
        continue;
      }
      if (isForbiddenPath(u.href)) {
        rejected.push({ url: raw.slice(0, 200), reason: "looks like an action, a private area or a file, so it is not read" });
        continue;
      }
      const k = pageKey(u.href);
      if (!k || seen.has(k)) continue;
      if (queue.length >= MAX_PAGES) {
        rejected.push({ url: raw.slice(0, 200), reason: `more than ${MAX_PAGES} pages` });
        continue;
      }
      seen.add(k);
      queue.push({ url: u.href, depth: 1 });
    }
  }
  const maxPages = input.mode === "homepage" ? 1 : input.mode === "selected" ? queue.length : clamp(input.maxPages ?? DEFAULT_MAX_PAGES, 1, MAX_PAGES);

  if (existing) {
    await AuditPage.deleteMany({ auditId: input.auditId });
    await AuditRun.deleteOne({ auditId: input.auditId });
  }
  await AuditRun.create({
    auditId: input.auditId,
    mode: input.mode,
    origin: new URL(input.rootUrl).origin,
    limits: { maxPages, maxDepth: DEFAULT_MAX_DEPTH, concurrency: DEFAULT_CONCURRENCY },
    queue,
    visited: [...seen].slice(0, MAX_VISITED),
    state: "idle",
  });
  return { ok: true, rejected };
}

type RunDoc = {
  _id: unknown;
  auditId: unknown;
  mode: Mode;
  origin: string;
  limits: RunLimits;
  queue: { url: string; depth: number }[];
  visited: string[];
  robots: { state: "pending" | "ok" | "missing" | "unreachable"; crawlDelaySec?: number };
  sitemapDone: boolean;
  fetched: number;
  offSite: number;
  forbidden: number;
  queueTruncated: boolean;
  state: string;
};

export type ProcessOptions = {
  fetchFn?: FetchFn;
  budgetMs?: number;
  /** Clock in ms, injectable for tests. */
  clock?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

export type ProcessResult = { locked: boolean; done: boolean; processed: number; remaining: number };

const skipRow = (auditId: unknown, url: string, depth: number, reason: string) => ({ auditId, url, normalizedUrl: pageKey(url) ?? url, state: "skipped" as const, reason, depth });

async function savePage(auditId: unknown, row: Record<string, unknown> & { normalizedUrl: string }) {
  const count = await AuditPage.countDocuments({ auditId });
  const exists = count >= MAX_PAGE_ROWS ? await AuditPage.exists({ auditId, normalizedUrl: row.normalizedUrl }) : true;
  if (!exists) return false;
  await AuditPage.updateOne({ auditId, normalizedUrl: row.normalizedUrl }, { $set: row }, { upsert: true });
  return true;
}

function pageChecks(body: string, finalUrl: string, now: Date): { checks: RichCheck[]; title?: string; description?: string; h1?: string; h1Count: number } {
  const doc = parseHtml(body);
  const page = { ok: true as const, ...toHtmlPage(doc, finalUrl) };
  const ctx = { now, pageUrl: finalUrl };
  const checks = sanitizeRichChecks([...runHtmlChecks(seoChecks, page, ctx), ...runHtmlChecks(accessibilityHtmlChecks, page, ctx), ...runHtmlChecks(mobileHtmlChecks, page, ctx), ...runHtmlChecks([mixedContentCheck], page, ctx)]);
  const h1s = findAll(doc, "h1");
  return { checks, title: titleText(doc)?.slice(0, 300), description: metaContent(doc, "description")?.replace(/\s+/g, " ").trim().slice(0, 500), h1: h1s[0] ? textOf(h1s[0]).replace(/\s+/g, " ").trim().slice(0, 200) : undefined, h1Count: h1s.length };
}

/**
 * Processes queued pages until the time budget, the page limit or the end of the queue. Safe to call again
 * and again: state is saved after every batch. Returns locked:true when another request holds the run.
 */
export async function processRun(auditId: unknown, opts: ProcessOptions = {}): Promise<ProcessResult> {
  const fetchFn = opts.fetchFn ?? fetchSafe;
  const clock = opts.clock ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const started = clock();
  const budget = opts.budgetMs ?? DEFAULT_BUDGET_MS;
  const timeLeft = () => budget - (clock() - started);

  // Claim. A lock that has expired (crashed request) can be taken over.
  const now = new Date();
  const claimed = await AuditRun.findOneAndUpdate(
    { auditId, state: { $in: ["idle", "running"] }, $or: [{ lockedUntil: { $exists: false } }, { lockedUntil: null }, { lockedUntil: { $lt: now } }] },
    { $set: { state: "running", lockedUntil: new Date(now.getTime() + LOCK_MS), startedAt: now } },
    { returnDocument: "after" },
  ).lean<RunDoc | null>();
  if (!claimed) {
    const cur = await AuditRun.findOne({ auditId }).select("state queue").lean<{ state: string; queue: unknown[] } | null>();
    return { locked: cur?.state === "running" || cur?.state === "idle", done: cur?.state === "done", processed: 0, remaining: cur?.queue?.length ?? 0 };
  }
  const run = claimed;
  const origin = run.origin;
  let processed = 0;
  let robots: ParsedRobots = { groups: [], sitemaps: [] };

  const persist = async (extra: Record<string, unknown> = {}) => {
    await AuditRun.updateOne(
      { _id: run._id },
      { $set: { queue: run.queue.slice(0, MAX_QUEUE), visited: run.visited.slice(0, MAX_VISITED), fetched: run.fetched, offSite: run.offSite, forbidden: run.forbidden, queueTruncated: run.queueTruncated, sitemapDone: run.sitemapDone, robots: run.robots, lockedUntil: new Date(Date.now() + LOCK_MS), ...extra } },
    );
  };

  try {
    // robots.txt first, always through the same fetcher. Re-read on a resume (cheap, one request) so rules are current.
    try {
      const r = await fetchFn(`${origin}/robots.txt`);
      if (r.status >= 200 && r.status < 300) {
        robots = parseRobots(r.body);
        run.robots = { state: "ok", crawlDelaySec: crawlDelaySeconds(r.body) };
      } else if (r.status >= 400 && r.status < 500) run.robots = { state: "missing" };
      else run.robots = { state: "unreachable" };
    } catch {
      run.robots = { state: "unreachable" };
    }
    const delay = Math.min(run.robots.crawlDelaySec ?? 0, MAX_CRAWL_DELAY_SEC);
    const delayTooLong = (run.robots.crawlDelaySec ?? 0) > MAX_CRAWL_DELAY_SEC;
    const concurrency = delay > 0 ? 1 : run.limits.concurrency; // a declared delay means one request at a time

    const rootKey = pageKey(origin + "/");
    const blockedReason = (url: string): string | null => {
      let path = "/";
      try {
        const u = new URL(url);
        path = u.pathname + u.search;
      } catch {
        return "not a valid web address";
      }
      const isRoot = pageKey(url) === rootKey;
      if (run.robots.state === "unreachable" && !isRoot) return "robots.txt could not be read, so only the home page is read";
      if (!isAllowed(robots, BOT_TOKEN, path)) return "Skipped by robots.txt";
      if (delayTooLong && !isRoot) return `robots.txt asks for a delay above ${MAX_CRAWL_DELAY_SEC} s between requests`;
      return null;
    };

    // Sitemap seeds a crawl once, from the same site only (one request, nested sitemaps are not followed).
    if (run.mode === "crawl" && !run.sitemapDone && run.robots.state !== "unreachable") {
      run.sitemapDone = true;
      const declared = robots.sitemaps[0];
      const smUrl = declared && sameSite(declared, origin) ? declared : `${origin}/sitemap.xml`;
      try {
        if (isAllowed(robots, BOT_TOKEN, new URL(smUrl).pathname)) {
          const r = await fetchFn(smUrl);
          if (r.status >= 200 && r.status < 300) {
            for (const u of sitemapUrls(r.body, origin)) {
              const k = pageKey(u);
              if (!k || run.visited.includes(k)) continue;
              if (run.visited.length >= MAX_VISITED || run.queue.length >= MAX_QUEUE) {
                run.queueTruncated = true;
                break;
              }
              run.visited.push(k);
              run.queue.push({ url: u, depth: 1 });
            }
          }
        }
      } catch {
        /* a missing sitemap is normal */
      }
      await persist();
    }

    const handle = async (item: { url: string; depth: number }) => {
      const key = pageKey(item.url) ?? item.url;
      const block = blockedReason(item.url);
      if (block) return { skipped: block, item, key };
      try {
        validateUrl(item.url);
      } catch (e) {
        return { skipped: e instanceof FetchError ? `address refused: ${e.message}` : "address refused", item, key };
      }
      try {
        const r = await fetchFn(item.url);
        return { r, item, key };
      } catch (e) {
        return { failed: e instanceof FetchError ? `${e.code}: ${e.message}`.slice(0, 280) : "unexpected error while fetching", item, key };
      }
    };

    while (run.queue.length > 0 && run.fetched < run.limits.maxPages && timeLeft() > 0) {
      const room = run.limits.maxPages - run.fetched;
      const batch = run.queue.splice(0, Math.min(concurrency, room));
      const results = await Promise.all(batch.map(handle));
      for (const res of results) {
        const { item, key } = res;
        if ("skipped" in res && res.skipped) {
          await savePage(run.auditId, skipRow(run.auditId, item.url, item.depth, res.skipped));
          continue;
        }
        run.fetched++;
        if ("failed" in res && res.failed) {
          await savePage(run.auditId, { ...skipRow(run.auditId, item.url, item.depth, res.failed), state: "failed" });
          continue;
        }
        const r = res.r!;
        const finalKey = pageKey(r.finalUrl) ?? key;
        if (!sameSite(r.finalUrl, origin)) {
          await savePage(run.auditId, skipRow(run.auditId, item.url, item.depth, "Skipped: the address redirects to another site"));
          run.fetched--; // nothing of the other site was read, so it does not use up the limit
          continue;
        }
        if (finalKey !== key && (blockedReason(r.finalUrl) || isForbiddenPath(r.finalUrl))) {
          await savePage(run.auditId, skipRow(run.auditId, item.url, item.depth, "Skipped: the address redirects to a page that is not read"));
          run.fetched--;
          continue;
        }
        if (!/text\/html|application\/xhtml\+xml/i.test(r.contentType)) {
          await savePage(run.auditId, { ...skipRow(run.auditId, item.url, item.depth, `Skipped: not an HTML page (${(r.contentType || "unknown type").slice(0, 60)})`) });
          run.fetched--;
          continue;
        }
        const problem = pageProblem({ ok: true, status: r.status, body: r.body });
        if (problem) {
          await savePage(run.auditId, { ...skipRow(run.auditId, item.url, item.depth, `The page ${problem.replace(/^the page /, "")}`), state: "failed", httpStatus: r.status });
          continue;
        }
        const out = pageChecks(r.body, r.finalUrl, new Date());
        await savePage(run.auditId, {
          auditId: run.auditId,
          url: r.finalUrl,
          normalizedUrl: finalKey,
          state: "done",
          reason: "",
          httpStatus: r.status,
          depth: item.depth,
          title: out.title,
          description: out.description,
          h1: out.h1,
          h1Count: out.h1Count,
          checks: out.checks,
          fetchedAt: new Date(),
        });
        processed++;
        if (finalKey !== key && !run.visited.includes(finalKey) && run.visited.length < MAX_VISITED) run.visited.push(finalKey);
        // Discovery: crawl mode only, and only below the depth limit.
        if (run.mode === "crawl" && item.depth < run.limits.maxDepth) {
          const links = extractLinks(r.body, r.finalUrl, origin);
          run.offSite += links.offSite;
          run.forbidden += links.forbidden;
          for (const l of links.follow) {
            const k = pageKey(l);
            if (!k || run.visited.includes(k)) continue;
            if (run.visited.length >= MAX_VISITED || run.queue.length >= MAX_QUEUE) {
              run.queueTruncated = true;
              break;
            }
            run.visited.push(k);
            run.queue.push({ url: l, depth: item.depth + 1 });
          }
        }
      }
      await persist();
      if (delay > 0 && run.queue.length > 0 && timeLeft() > delay * 1000) await sleep(delay * 1000);
    }
  } catch (e) {
    await persist({ state: "failed", lastError: (e instanceof Error ? e.message : "unexpected error").slice(0, 200), lockedUntil: null });
    throw e;
  }

  // Queue entries left once the page limit is reached are not fetched: the run is complete.
  const done = run.queue.length === 0 || run.fetched >= run.limits.maxPages;
  await persist({ state: done ? "done" : "running", lockedUntil: null });
  return { locked: false, done, processed, remaining: done ? 0 : run.queue.length };
}

/** Pages and run summary for the UI. Pure read. */
export async function readRun(auditId: unknown) {
  const [run, pages] = await Promise.all([
    AuditRun.findOne({ auditId }).lean<RunDoc & { lastError?: string; updatedAt?: Date } | null>(),
    AuditPage.find({ auditId }).sort({ createdAt: 1 }).limit(MAX_PAGE_ROWS).lean<
      { url: string; state: string; reason?: string; httpStatus?: number; depth?: number; title?: string; description?: string; h1?: string; h1Count?: number; checks: RichCheck[] }[]
    >(),
  ]);
  return { run, pages, duplicates: groupDuplicates(pages.filter((p) => p.state === "done")) };
}
