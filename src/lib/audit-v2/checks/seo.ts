// SEO extras (spec R4). Pure functions of the parsed homepage. Title, description, robots, sitemap,
// noindex and structured data are NOT repeated here: the legacy checks meta, crawl and schema
// already cover them and the adapter exposes those results.
//
// Sources (read 2026-12-30):
//   canonical: https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls
//     ("none of them are required"; do not give different canonical URLs for one page).
//   headings: axe rule heading-order https://dequeuniversity.com/rules/axe/4.11/heading-order (Lighthouse weight 3).
//   Open Graph required tags (title, type, image, url): https://ogp.me/
//   link text: https://developers.google.com/search/docs/crawling-indexing/links-crawlable
// Our own choices (documented in docs/audit-checks.md): more than one h1 is a low warning because
// HTML allows it; a generic internal link text rate of any is a low warning.
import { attr, findAll, textOf } from "@/lib/checks/html";
import { JS_LIMIT, noWww, quote, safeUrl, type HtmlCheckDef } from "../define";

const GOOGLE_CANONICAL = "https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls";
const GENERIC = new Set(["click here", "here", "read more", "learn more", "more", "link", "this link", "details", "click", "view more", "more info"]);

export const seoChecks: HtmlCheckDef[] = [
  {
    id: "seo.canonical",
    name: "Canonical link",
    category: "seo",
    service: "SEO",
    source: "html",
    explanation: "A canonical link tells search engines which address of a page to list when several addresses show the same content.",
    run: ({ doc, finalUrl, jsRendered }) => {
      const links = findAll(doc, "link").filter((l) => (attr(l, "rel") ?? "").toLowerCase().split(/\s+/).includes("canonical"));
      const hrefs = [...new Set(links.map((l) => (attr(l, "href") ?? "").trim()).filter(Boolean))];
      if (hrefs.length === 0) {
        if (jsRendered) return { status: "unknown", evidence: "No canonical link found, but the page sends almost no content without JavaScript.", limitations: [JS_LIMIT] };
        return {
          status: "warning",
          evidence: "No canonical link in the HTML the server sent.",
          recommendation: "Add a self-referencing rel=canonical link to the head of each page, or check the CMS search settings.",
          thresholdSource: GOOGLE_CANONICAL,
          limitations: [JS_LIMIT],
        };
      }
      if (hrefs.length > 1) return { status: "fail", evidence: `${hrefs.length} different canonical addresses are declared.`, recommendation: "Keep a single canonical link per page.", thresholdSource: GOOGLE_CANONICAL };
      const u = safeUrl(hrefs[0], finalUrl);
      if (!u || !/^https?:$/.test(u.protocol)) return { status: "warning", evidence: "The canonical link is not a readable web address.", recommendation: "Use an absolute https address.", thresholdSource: GOOGLE_CANONICAL, severity: ["low", "An unreadable canonical is ignored by search engines."] };
      const here = safeUrl(finalUrl, finalUrl);
      if (here && noWww(u.host) !== noWww(here.host))
        return {
          status: "warning",
          evidence: `The canonical link points to another host (${quote(u.host, 60)}).`,
          recommendation: "Point the canonical link at this site unless the content is intentionally published elsewhere.",
          severity: ["medium", "A canonical on another host asks search engines to list that site instead of this one."],
          thresholdSource: GOOGLE_CANONICAL,
        };
      return { status: "pass", evidence: `One canonical link on the same site (${quote(u.pathname || "/", 60)}).`, thresholdSource: GOOGLE_CANONICAL };
    },
  },
  {
    id: "seo.h1",
    name: "Main heading (h1)",
    category: "seo",
    service: "SEO",
    source: "html",
    explanation: "The h1 is the main heading of the page. One clear h1 states the topic.",
    run: ({ doc, jsRendered }) => {
      const h1s = findAll(doc, "h1").filter((h) => textOf(h).trim() !== "");
      if (h1s.length === 0) {
        if (jsRendered) return { status: "unknown", evidence: "No h1 found, but the page sends almost no content without JavaScript.", limitations: [JS_LIMIT] };
        return { status: "fail", evidence: "No h1 heading with text in the HTML the server sent.", recommendation: "Add one h1 that states what the page is about, for example the practice name and main service.", limitations: [JS_LIMIT] };
      }
      if (h1s.length > 1) return { status: "warning", evidence: `${h1s.length} h1 headings. First: "${quote(textOf(h1s[0]), 60)}".`, recommendation: "Use one h1 and h2 to h6 for the sections below it." };
      return { status: "pass", evidence: `One h1: "${quote(textOf(h1s[0]), 80)}".` };
    },
  },
  {
    id: "seo.heading_order",
    name: "Heading order",
    category: "seo",
    service: "Web development",
    source: "html",
    explanation: "Headings should go down one level at a time (h2 then h3), so the page outline makes sense.",
    run: ({ doc, jsRendered }) => {
      const levels = findAll(doc)
        .filter((e) => /^h[1-6]$/.test(e.tagName))
        .map((e) => Number(e.tagName[1]));
      if (levels.length === 0) return jsRendered ? { status: "unknown", evidence: "No headings found, but the page sends almost no content without JavaScript.", limitations: [JS_LIMIT] } : { status: "not_applicable", evidence: "The page has no headings, see the h1 check." };
      let skips = 0;
      for (let i = 1; i < levels.length; i++) if (levels[i] > levels[i - 1] + 1) skips++;
      if (skips === 0) return { status: "pass", evidence: `${levels.length} headings, no skipped levels.`, thresholdSource: "https://dequeuniversity.com/rules/axe/4.11/heading-order" };
      return {
        status: "warning",
        evidence: `${skips} place${skips === 1 ? "" : "s"} where a heading jumps down more than one level, in ${levels.length} headings.`,
        recommendation: "Change heading levels so each one is at most one level below the previous.",
        thresholdSource: "https://dequeuniversity.com/rules/axe/4.11/heading-order",
      };
    },
  },
  {
    id: "seo.social_tags",
    name: "Open Graph and Twitter tags",
    category: "seo",
    service: "SEO",
    source: "html",
    explanation: "Open Graph tags control the title, image and address shown when the page is shared on social networks and messengers.",
    run: ({ doc, jsRendered }) => {
      const metas = findAll(doc, "meta");
      const keys = new Set(metas.map((m) => (attr(m, "property") ?? attr(m, "name") ?? "").toLowerCase()).filter(Boolean));
      const required = ["og:title", "og:type", "og:image", "og:url"];
      const missing = required.filter((k) => !keys.has(k));
      const twitter = keys.has("twitter:card");
      const base = { thresholdSource: "https://ogp.me/" };
      if (missing.length === required.length && !twitter && jsRendered) return { status: "unknown", evidence: "No social tags found, but the page sends almost no content without JavaScript.", limitations: [JS_LIMIT] };
      if (missing.length === 0) return { status: "pass", evidence: `All four required Open Graph tags present. Twitter card tag: ${twitter ? "yes" : "no"}.`, ...base };
      return {
        status: "warning",
        evidence: `Missing Open Graph tags: ${missing.join(", ")}. Twitter card tag: ${twitter ? "yes" : "no"}.`,
        recommendation: "Add the missing tags (an SEO plugin usually does this) so shared links show a title and image.",
        limitations: [JS_LIMIT],
        ...base,
      };
    },
  },
  {
    id: "seo.internal_links",
    name: "Internal link text",
    category: "seo",
    service: "SEO",
    source: "html",
    explanation: "Links to other pages on the site should say where they lead. Empty or generic text such as \"click here\" does not.",
    run: ({ doc, finalUrl, jsRendered }) => {
      const here = safeUrl(finalUrl, finalUrl);
      let total = 0;
      let bad = 0;
      const examples = new Set<string>();
      for (const a of findAll(doc, "a")) {
        const href = (attr(a, "href") ?? "").trim();
        if (!href || /^(#|mailto:|tel:|javascript:|sms:)/i.test(href)) continue;
        const u = safeUrl(href, finalUrl);
        if (!u || !here || !/^https?:$/.test(u.protocol) || noWww(u.host) !== noWww(here.host)) continue;
        total++;
        const imgAlt = findAll(a, "img").map((i) => attr(i, "alt") ?? "").join(" ");
        const text = (textOf(a) + " " + imgAlt + " " + (attr(a, "aria-label") ?? "") + " " + (attr(a, "title") ?? "")).replace(/\s+/g, " ").trim();
        if (text === "" || GENERIC.has(text.toLowerCase().replace(/[.!»›>→…]+$/g, "").trim())) {
          bad++;
          if (examples.size < 3) examples.add(text === "" ? "(empty)" : `"${quote(text, 30)}"`);
        }
      }
      if (total === 0) return jsRendered ? { status: "unknown", evidence: "No internal links found, but the page sends almost no content without JavaScript.", limitations: [JS_LIMIT] } : { status: "not_applicable", evidence: "No internal links on this page." };
      if (bad === 0) return { status: "pass", evidence: `${total} internal links, none with empty or generic text.`, thresholdSource: "https://developers.google.com/search/docs/crawling-indexing/links-crawlable" };
      return {
        status: "warning",
        evidence: `${bad} of ${total} internal links have empty or generic text, for example ${[...examples].join(", ")}.`,
        recommendation: "Rewrite link text to say where the link goes, for example \"Dental implants\" instead of \"Read more\".",
        thresholdSource: "https://developers.google.com/search/docs/crawling-indexing/links-crawlable",
      };
    },
  },
];
