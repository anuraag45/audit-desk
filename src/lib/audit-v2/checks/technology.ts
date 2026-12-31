// Technology indicators (spec R4). Reports what the served HTML SHOWS. Never a claim of absence:
// not found is "unknown", and nothing here can fail. Category `technology` has weight 0 in the score.
// Markers are public, documented footprints (read 2026-12-30):
//   WordPress: wp-content / wp-includes paths, generator meta  https://developer.wordpress.org/reference/functions/wp_generator/
//   Shopify: cdn.shopify.com  https://shopify.dev/docs/storefronts/themes/best-practices/performance/platform
//   Wix: static.wixstatic.com, generator "Wix.com"; Squarespace: static1.squarespace.com; Webflow: generator "Webflow", data-wf-page
//   Google tag: googletagmanager.com/gtag/js, /gtm.js  https://developers.google.com/tag-platform/gtagjs/install
//   Meta pixel: connect.facebook.net/.../fbevents.js  https://developers.facebook.com/docs/meta-pixel/get-started
//   Others use the host of the vendor's own install snippet.
import { attr, findAll, textOf } from "@/lib/checks/html";
import { allUrls, JS_LIMIT, type Def, type HtmlCheckDef, type HtmlPage, type Outcome } from "../define";

const mk = (id: string, name: string, explanation: string): Def => ({ id, name, category: "technology", service: "Web development", source: "html", explanation });
const limits = [JS_LIMIT, "Indicators only. Not finding one does not mean the tool is absent, and finding one does not show it works."];
const outcome = (found: string[], what: string): Outcome =>
  found.length
    ? { status: "pass", evidence: `${what[0].toUpperCase()}${what.slice(1)} indicator found: ${found.join(", ")}.`, limitations: limits }
    : { status: "unknown", evidence: `No ${what} indicator in the HTML the server sent.`, limitations: limits };

function haystack(p: HtmlPage): { urls: string; inline: string; generator: string; html: string } {
  const urls = allUrls(p.doc).map((u) => u.url.toLowerCase()).join("\n");
  const inline = findAll(p.doc, "script").map((s) => textOf(s).slice(0, 6000).toLowerCase()).join("\n").slice(0, 100_000);
  const gen = findAll(p.doc, "meta").find((m) => (attr(m, "name") ?? "").toLowerCase() === "generator");
  const html = findAll(p.doc, "html")[0];
  return { urls, inline, generator: (gen && attr(gen, "content") ? attr(gen, "content")! : "").toLowerCase(), html: html ? html.attrs.map((a) => a.name).join(" ") : "" };
}

export const technologyChecks: HtmlCheckDef[] = [
  {
    ...mk("tech.cms", "Website platform indicator", "Which website platform the page footprint points to."),
    run: (p) => {
      const h = haystack(p);
      const found: string[] = [];
      if (/wp-content|wp-includes|wp-json/.test(h.urls) || h.generator.includes("wordpress")) found.push("WordPress");
      if (h.urls.includes("cdn.shopify.com")) found.push("Shopify");
      if (h.urls.includes("wixstatic.com") || h.generator.includes("wix.com")) found.push("Wix");
      if (h.urls.includes("squarespace.com") || h.urls.includes("squarespace-cdn.com") || h.generator.includes("squarespace")) found.push("Squarespace");
      if (h.generator.includes("webflow") || /data-wf-page/.test(findAll(p.doc, "html")[0]?.attrs.map((a) => a.name).join(" ") ?? "")) found.push("Webflow");
      if (h.urls.includes("cdn-website.com")) found.push("Duda");
      return outcome(found, "platform");
    },
  },
  {
    ...mk("tech.analytics", "Analytics indicator", "Whether a known analytics tool script is present."),
    run: (p) => {
      const h = haystack(p);
      const t = h.urls + "\n" + h.inline;
      const found: string[] = [];
      if (/googletagmanager\.com\/gtag\/js|google-analytics\.com\/(analytics|ga)\.js|gtag\(/.test(t)) found.push("Google Analytics tag");
      if (/googletagmanager\.com\/gtm\.js|googletagmanager\.com\/ns\.html/.test(t)) found.push("Google Tag Manager");
      if (/plausible\.io\/js/.test(t)) found.push("Plausible");
      if (/matomo|piwik/.test(h.urls)) found.push("Matomo");
      if (/static\.hotjar\.com/.test(t)) found.push("Hotjar");
      if (/clarity\.ms\/tag/.test(t)) found.push("Microsoft Clarity");
      return outcome(found, "analytics");
    },
  },
  {
    ...mk("tech.pixels", "Advertising pixel indicator", "Whether a known advertising pixel script is present. Consent and purpose are not assessed."),
    run: (p) => {
      const h = haystack(p);
      const t = h.urls + "\n" + h.inline;
      const found: string[] = [];
      if (/connect\.facebook\.net\/[^"'\s]*fbevents\.js|fbq\(/.test(t)) found.push("Meta pixel");
      if (/snap\.licdn\.com|px\.ads\.linkedin\.com/.test(t)) found.push("LinkedIn Insight");
      if (/analytics\.tiktok\.com/.test(t)) found.push("TikTok pixel");
      if (/googleadservices\.com|googleads\.g\.doubleclick\.net/.test(t)) found.push("Google Ads");
      if (/bat\.bing\.com/.test(t)) found.push("Microsoft Ads");
      if (/static\.ads-twitter\.com/.test(t)) found.push("X ads pixel");
      return outcome(found, "advertising pixel");
    },
  },
];
