// Business signals (spec R4). Indicators in the HTML the server sent. RULES:
//  - Found = pass. Not found = unknown, NEVER fail: scripts, tag managers and page builders add many
//    of these after load and our crawler does not run JavaScript. Every result carries that limit.
//  - Online booking and the contact form are reported by the legacy `contact` check; they are not
//    repeated here. The chat checks below only NAME what kind of widget script was seen.
//  - A cookie or consent banner indicator says nothing about legal compliance.
// Indicator lists are hand-made and incomplete on purpose. Hosts were taken from each vendor's own
// install snippet (read 2026-12-30), listed in docs/audit-checks.md.
//  - schema.org properties used: aggregateRating, review, openingHours, openingHoursSpecification,
//    address https://schema.org/LocalBusiness
//  - WhatsApp click to chat links https://faq.whatsapp.com/5913398998672934
import { attr, findAll, textOf } from "@/lib/checks/html";
import { JS_LIMIT, jsonLdNodes, matchIndicator, quote, type Def, type HtmlCheckDef, type HtmlPage, type Outcome } from "../define";

const mk = (id: string, name: string, explanation: string, service: Def["service"] = "Web development"): Def => ({ id, name, category: "business", service, source: "html", explanation });
const lim = [JS_LIMIT];

const result = (found: string[], what: string, rec: string, extraLimits: string[] = []): Outcome =>
  found.length
    ? { status: "pass", evidence: `${what} found: ${found.slice(0, 5).join(", ")}.`, limitations: [...extraLimits, ...lim] }
    : { status: "unknown", evidence: `${what} not found in the HTML the server sent. It may still exist if scripts add it.`, recommendation: rec, limitations: [...extraLimits, ...lim] };

const hrefs = (p: HtmlPage) => findAll(p.doc, "a").map((a) => ({ href: (attr(a, "href") ?? "").trim(), text: textOf(a).replace(/\s+/g, " ").trim().toLowerCase() }));
const scripts = (p: HtmlPage) => findAll(p.doc, "script").map((s) => ({ src: (attr(s, "src") ?? "").trim(), inline: textOf(s).slice(0, 4000).toLowerCase() }));

export const SOCIAL_HOSTS = ["facebook.com", "instagram.com", "x.com", "twitter.com", "linkedin.com", "youtube.com", "tiktok.com", "pinterest.com"] as const;
export const REVIEW_HOSTS = ["g.page", "search.google.com/local/reviews", "yelp.com", "healthgrades.com", "ratemds.com", "birdeye.com", "trustpilot.com", "zocdoc.com", "doctor.com"] as const;
export const MAP_HOSTS = ["google.com/maps", "maps.google.com", "maps.app.goo.gl", "openstreetmap.org", "bing.com/maps", "mapbox.com"] as const;
export const LIVE_CHAT_HOSTS = ["widget.intercom.io", "js.intercomcdn.com", "embed.tawk.to", "js.driftt.com", "client.crisp.chat", "cdn.livechatinc.com", "static.zdassets.com", "v2.zopim.com", "widget.podium.com", "connect.podium.com", "wchat.freshchat.com", "static.olark.com", "js.hs-scripts.com", "code.tidio.co"] as const;
export const AI_CHATBOT_HOSTS = ["cdn.botpress.cloud", "cdn.chatbot.com", "app.livechatai.com", "www.chatbase.co", "chatbase.co", "cdn.voiceflow.com", "chat.smith.ai", "widget.birdeye.com", "cdn.landbot.io", "static.landbot.io", "cdn.jsdelivr.net/npm/@botpress"] as const;
export const CONSENT_HOSTS = ["consent.cookiebot.com", "consentcdn.cookiebot.com", "cdn.cookielaw.org", "cdn.termly.io", "app.termly.io", "cdn.iubenda.com", "cdn-cookieyes.com", "cdn.cookie-script.com", "cmp.osano.com", "app.usercentrics.eu", "wp-content/plugins/complianz", "wp-content/plugins/cookie-notice"] as const;

export const businessChecks: HtmlCheckDef[] = [
  {
    ...mk("business.contact_page", "Contact page link", "A visible link to a contact or appointment page.", "AI chatbot or voice agent"),
    run: (p) => {
      const found = hrefs(p).filter((l) => /(^|\/)(contact(-us|us)?|get-in-touch|appointments?|make-appointment|request-appointment)(\/|\.|\?|#|$)/i.test(l.href.replace(/^https?:\/\/[^/]+/i, "")) || /^contact( us)?$/.test(l.text));
      return result([...new Set(found.map((f) => quote(f.href.replace(/^https?:\/\/[^/]+/i, "") || "/", 50)))], "Contact page link", "Add a clear Contact link to the main menu.");
    },
  },
  {
    ...mk("business.phone", "Phone number link", "A tel: link lets mobile visitors call with one tap.", "Web development"),
    run: (p) => {
      const n = hrefs(p).filter((l) => /^tel:/i.test(l.href)).length;
      return result(n ? [`${n} tel: link${n === 1 ? "" : "s"}`] : [], "Tap-to-call phone link", "Make the phone number a tel: link.");
    },
  },
  {
    ...mk("business.email", "Email link", "A mailto: link for visitors who prefer email.", "Web development"),
    run: (p) => {
      const n = hrefs(p).filter((l) => /^mailto:/i.test(l.href)).length;
      return result(n ? [`${n} mailto: link${n === 1 ? "" : "s"}`] : [], "Email link", "Add an email link, or rely on the contact form.");
    },
  },
  {
    ...mk("business.whatsapp", "WhatsApp link", "A WhatsApp click-to-chat link.", "AI chatbot or voice agent"),
    run: (p) => result(hrefs(p).some((l) => matchIndicator(l.href, ["wa.me", "api.whatsapp.com", "web.whatsapp.com", "whatsapp.com/send"])) ? ["WhatsApp link"] : [], "WhatsApp link", "Only add WhatsApp if the practice will answer messages there."),
  },
  {
    ...mk("business.social", "Social profile links", "Links to the practice's social profiles.", "SEO"),
    run: (p) => {
      const nets = new Set<string>();
      for (const l of hrefs(p)) {
        if (/sharer|share\?|intent\/tweet|\/share\//i.test(l.href)) continue;
        const h = matchIndicator(l.href, SOCIAL_HOSTS);
        if (h) nets.add(h.replace(/\.com$/, ""));
      }
      return result([...nets], "Social profile links", "Link the practice's active profiles from the footer.");
    },
  },
  {
    ...mk("business.reviews", "Reviews indicator", "Review ratings in structured data or links to review sites.", "SEO"),
    run: (p) => {
      const found: string[] = [];
      const ld = jsonLdNodes(p.doc);
      if (ld.some((n) => "aggregateRating" in n)) found.push("aggregateRating in JSON-LD");
      else if (ld.some((n) => n["@type"] === "Review" || "review" in n)) found.push("review in JSON-LD");
      const hosts = new Set<string>();
      for (const l of hrefs(p)) {
        const h = matchIndicator(l.href, REVIEW_HOSTS);
        if (h) hosts.add(h);
      }
      if (hosts.size) found.push(`links to ${[...hosts].join(", ")}`);
      return result(found, "Reviews indicator", "Link to the Google reviews page and consider review markup only for genuine, visible reviews.", ["Presence of markup says nothing about the quality or truth of reviews."]);
    },
  },
  {
    ...mk("business.hours", "Opening hours in structured data", "Opening hours declared as schema.org data. Hours written only as visible text are not counted.", "SEO"),
    run: (p) => result(jsonLdNodes(p.doc).some((n) => "openingHours" in n || "openingHoursSpecification" in n) ? ["openingHours in JSON-LD"] : [], "Opening hours in JSON-LD", "Add openingHoursSpecification to the LocalBusiness markup."),
  },
  {
    ...mk("business.location", "Location indicator", "A postal address in structured data or an embedded map.", "SEO"),
    run: (p) => {
      const found: string[] = [];
      if (jsonLdNodes(p.doc).some((n) => "address" in n)) found.push("address in JSON-LD");
      for (const f of findAll(p.doc, "iframe")) {
        const h = matchIndicator(attr(f, "src") ?? "", MAP_HOSTS);
        if (h) {
          found.push(`map embed (${h})`);
          break;
        }
      }
      return result(found, "Location indicator", "Add the full address as LocalBusiness markup and show it on the page.");
    },
  },
  {
    ...mk("business.policy_links", "Privacy and terms links", "Links to a privacy policy and terms page. Their content is not read.", "Web development"),
    run: (p) => {
      const types = new Set<string>();
      for (const l of hrefs(p)) {
        const path = l.href.toLowerCase();
        if (/privacy/.test(path) || /^privacy( policy| notice)?$/.test(l.text)) types.add("privacy");
        if (/(^|[/-])terms(-of-(use|service)|-and-conditions)?(\/|\.|$)/.test(path) || /^terms( of (use|service))?( and conditions)?$/.test(l.text)) types.add("terms");
      }
      return result([...types], "Policy link", "Link the privacy policy in the footer. Ask a lawyer what the practice must publish.", ["A link does not show the policy is adequate or that the practice complies with any law."]);
    },
  },
  {
    ...mk("business.live_chat", "Live chat widget indicator", "A script from a known live chat vendor. The legacy contact check already covers whether any chat widget exists; this only names the vendor.", "AI chatbot or voice agent"),
    run: (p) => result([...new Set(scripts(p).map((s) => matchIndicator(s.src, LIVE_CHAT_HOSTS)).filter((x): x is string => !!x))], "Live chat widget script", "Check who answers the chat and when."),
  },
  {
    ...mk("business.ai_chatbot", "AI chatbot indicator", "A script from a known AI chatbot vendor. Absence is not proof there is no chatbot.", "AI chatbot or voice agent"),
    run: (p) => result([...new Set(scripts(p).map((s) => matchIndicator(s.src, AI_CHATBOT_HOSTS)).filter((x): x is string => !!x))], "AI chatbot script", "Consider an assistant that answers common questions and hands bookings to the front desk."),
  },
  {
    ...mk("business.consent_banner", "Cookie or consent banner indicator", "A script from a known consent tool. Informational only.", "Web development"),
    run: (p) => result([...new Set(scripts(p).map((s) => matchIndicator(s.src, CONSENT_HOSTS)).filter((x): x is string => !!x))], "Consent tool script", "Ask a lawyer whether the practice needs consent handling.", ["A banner does not prove compliance with any privacy law. Absence does not prove non-compliance."]),
  },
];
