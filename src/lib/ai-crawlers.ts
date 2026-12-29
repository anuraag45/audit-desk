// AI crawler information for the report. INFO ONLY: it never changes a check's status.
// It answers "does this site's robots.txt allow these crawlers to read the home page?".
// It says nothing about whether any AI product will mention the business. We make no such promise.
//
// Sources (official vendor docs), all read on 2026-12-29. Re-check them before relying on the
// names, vendors rename tokens. Search crawlers and training crawlers are kept apart on purpose:
// blocking one does not block the other, and each vendor documents the settings as independent.
//
// OpenAI   https://developers.openai.com/api/docs/bots
//   OAI-SearchBot: surfaces sites in ChatGPT search. GPTBot: crawls content that may be used for
//   training. "Each setting is independent". ChatGPT-User and OAI-AdsBot exist but are user or ad
//   triggered ("robots.txt rules may not apply"), so they are left out of this list.
// Anthropic https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler
//   Claude-SearchBot: search result quality. ClaudeBot: training data. Claude-User is user
//   requested, left out like ChatGPT-User.
// Perplexity https://docs.perplexity.ai/guides/bots
//   PerplexityBot: surfaces sites in Perplexity search, "not used to crawl content for AI
//   foundation models". Perplexity-User is user triggered and "generally ignores robots.txt".
// Google    https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers
//   Google-Extended: a robots.txt control token only (no separate HTTP user agent). It controls
//   use for Gemini training/grounding and does not affect Google Search ranking or inclusion.
// Apple     https://support.apple.com/en-us/119829
//   Applebot-Extended: control token only, "does not crawl webpages". Disallowing it opts content
//   out of Apple foundation model training. Applebot itself (search) is a separate token.
// Common Crawl https://commoncrawl.org/ccbot
//   CCBot: builds the open Common Crawl dataset that other parties use for training.
//
// Robots matching follows RFC 9309, see robots.ts.
import { isAllowed, parseRobots } from "./checks/robots";
import type { Fetched } from "./checks/types";

export type CrawlerKind = "search" | "training";

export type AiCrawler = { token: string; vendor: string; kind: CrawlerKind };

export const AI_CRAWLERS: readonly AiCrawler[] = [
  { token: "OAI-SearchBot", vendor: "OpenAI", kind: "search" },
  { token: "Claude-SearchBot", vendor: "Anthropic", kind: "search" },
  { token: "PerplexityBot", vendor: "Perplexity", kind: "search" },
  { token: "GPTBot", vendor: "OpenAI", kind: "training" },
  { token: "ClaudeBot", vendor: "Anthropic", kind: "training" },
  { token: "Google-Extended", vendor: "Google", kind: "training" },
  { token: "Applebot-Extended", vendor: "Apple", kind: "training" },
  { token: "CCBot", vendor: "Common Crawl", kind: "training" },
];

// unknown = we could not read robots.txt, so we cannot say. Never shown as blocked.
export type Access = "allowed" | "blocked" | "unknown";

export type AiCrawlerAccess = AiCrawler & { access: Access };

export type AiCrawlerReport = {
  search: AiCrawlerAccess[];
  training: AiCrawlerAccess[];
  note: string;
};

const NOTE =
  "Based on the robots.txt our crawler could read, for the home page only. Allowing or blocking a crawler is the site owner's choice and does not guarantee any result in AI products or search.";

export function analyseAiCrawlers(robots: Fetched): AiCrawlerReport {
  // RFC 9309 2.3.1.3: a 4xx robots.txt means "unavailable", so everything may be crawled.
  // Other failures (5xx, network, our own block) leave us unable to say, so unknown.
  let access: (token: string) => Access;
  if (robots.ok && robots.status >= 200 && robots.status < 300) {
    const parsed = parseRobots(robots.body);
    access = (token) => (isAllowed(parsed, token, "/") ? "allowed" : "blocked");
  } else if (robots.ok && (robots.status === 404 || robots.status === 410)) {
    access = () => "allowed";
  } else {
    access = () => "unknown";
  }
  const rows = AI_CRAWLERS.map((c) => ({ ...c, access: access(c.token) }));
  return {
    search: rows.filter((r) => r.kind === "search"),
    training: rows.filter((r) => r.kind === "training"),
    note: NOTE,
  };
}
