// Check: contact (can a patient reach out or book online from the home page?).
// Service: AI chatbot or voice agent (an online way to answer questions and book is what that
// service adds). Looks for three things in the HTML we were given: a contact/booking FORM, a
// BOOKING LINK, or a CHAT WIDGET script.
//
// LIMITS, stated in the report: signatures are a hand-made list (below), not exhaustive, and we
// read raw HTML without running JavaScript. Many chat and booking widgets are injected by
// scripts or tag managers, so one may exist and not be found by our crawler. For that reason a
// near-empty script-built page is "unknown", never "fail".
import { attr, findAll, looksJsRendered, pageProblem, parseHtml, textOf } from "./html";
import type { Doc, El } from "./html";
import type { CheckResult, Fetched } from "./types";
import { JS_CAVEAT } from "./types";

// Hosts of common scheduling tools (match against the link's host or the script's host).
const BOOKING_HOSTS = [
  "calendly.com", "acuityscheduling.com", "as.me", "zocdoc.com", "nexhealth.com", "localmed.com",
  "squareup.com/appointments", "setmore.com", "simplybook.me", "mindbodyonline.com",
];
// Hosts of common chat widget scripts.
const CHAT_HOSTS = [
  "widget.intercom.io", "js.intercomcdn.com", "embed.tawk.to", "js.driftt.com", "client.crisp.chat",
  "cdn.livechatinc.com", "code.tidio.co", "js.usemessages.com", "js.hs-scripts.com", "static.zdassets.com",
  "v2.zopim.com", "widget.podium.com", "connect.podium.com", "wchat.freshchat.com", "static.olark.com",
  "chat.smith.ai", "widget.birdeye.com", "cdn.chatbot.com", "cdn.botpress.cloud", "app.livechatai.com",
];
// Visible link text that means "book an appointment" (lower-case, checked as a substring).
const BOOKING_TEXT = ["book online", "book an appointment", "book appointment", "book now", "request an appointment", "request appointment", "schedule an appointment", "schedule appointment", "schedule online"];

function hostMatch(url: string, hosts: string[]): string | null {
  const u = url.trim().toLowerCase().replace(/^(https?:)?\/\//, "");
  return hosts.find((h) => u.startsWith(h) || u.startsWith("www." + h) || u.includes("." + h)) ?? null;
}

// A form counts only if a person can send us a way to reach them: a message box, a phone field,
// or an email field next to at least one other field. A lone email box is a newsletter signup,
// a search box is not a contact form, and a password field means a login form.
function contactForms(doc: Doc): El[] {
  return findAll(doc, "form").filter((f) => {
    if ((attr(f, "role") ?? "").toLowerCase() === "search") return false;
    const types = findAll(f, "input").map((i) => (attr(i, "type") ?? "text").toLowerCase());
    if (types.includes("password")) return false;
    const fields = types.filter((t) => !["hidden", "submit", "button", "image", "reset", "checkbox", "radio"].includes(t));
    const hasMessage = findAll(f, "textarea").length > 0;
    return hasMessage || types.includes("tel") || (types.includes("email") && fields.length >= 2);
  });
}

export function checkContact(page: Fetched): CheckResult {
  const base = { id: "contact", service: "AI chatbot or voice agent" } as const;
  const problem = pageProblem(page);
  if (problem || !page.ok) {
    return { ...base, status: "unknown", evidence: `We could not check contact options because ${problem}.`, recommendation: "Re-run the audit later, or check the page by hand." };
  }
  const doc = parseHtml(page.body);

  const found: string[] = [];
  const forms = contactForms(doc);
  if (forms.length > 0) found.push(`contact form (${forms.length})`);

  const bookingLinks = new Set<string>();
  for (const a of findAll(doc, "a")) {
    const href = attr(a, "href") ?? "";
    const text = textOf(a).replace(/\s+/g, " ").trim().toLowerCase();
    const host = hostMatch(href, BOOKING_HOSTS);
    if (host) bookingLinks.add(host);
    else if (BOOKING_TEXT.some((t) => text.includes(t))) bookingLinks.add(`link "${text.slice(0, 40)}"`);
  }
  for (const f of findAll(doc, "iframe")) {
    const host = hostMatch(attr(f, "src") ?? "", BOOKING_HOSTS);
    if (host) bookingLinks.add(host);
  }
  if (bookingLinks.size > 0) found.push(`booking link (${[...bookingLinks].join(", ")})`);

  const chat = new Set<string>();
  for (const s of findAll(doc, "script")) {
    const host = hostMatch(attr(s, "src") ?? "", CHAT_HOSTS);
    if (host) chat.add(host);
  }
  if (chat.size > 0) found.push(`chat widget (${[...chat].join(", ")})`);

  if (found.length > 0) {
    return { ...base, status: "pass", evidence: `Found by our crawler: ${found.join("; ")}.`, recommendation: "Check that messages and bookings are answered quickly, including out of hours." };
  }
  if (looksJsRendered(doc)) {
    return { ...base, status: "unknown", evidence: `Contact form, booking link and chat widget not found by our crawler, but the page sends almost no content without JavaScript. ${JS_CAVEAT}`, recommendation: "Check the rendered page by hand." };
  }
  return {
    ...base,
    status: "fail",
    evidence: `Contact form, online booking link and chat widget not found by our crawler on the home page. ${JS_CAVEAT}`,
    recommendation: "Add a way to ask a question or book online, for example a short enquiry form, a booking link, or a chat or voice assistant that answers common questions and passes bookings to the front desk.",
  };
}
