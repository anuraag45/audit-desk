// Configuration checks (spec R4). HTTPS, the http-to-https redirect, certificate validity and mixed
// content. All network reads happen in run.ts through the existing fetchSafe; this module only
// interprets what came back.
//
// TLS honesty: fetchSafe verifies the certificate chain with Node's normal TLS (verification is
// never turned off). A successful https response therefore proves "chain accepted by normal TLS".
// The fetcher does not expose the peer certificate, so the EXPIRY DATE is unknown and says so. We
// do not open our own sockets and do not scan ports or probe vulnerabilities.
//
// Sources (read 2026-12-30):
//   Mixed content: https://developer.mozilla.org/en-US/docs/Web/Security/Mixed_content
//     (active content such as script, stylesheet and iframe is blocked; passive content such as images is
//     upgraded or warned about).
//   HTTPS and serving every page over it: https://web.dev/articles/why-https-matters
import { attr, findAll } from "@/lib/checks/html";
import { JS_LIMIT, quote, safeUrl, type Def, type HtmlCheckDef, type Outcome } from "../define";

export type FetchProbe = { ok: true; status: number; finalUrl: string } | { ok: false; code: string; reason: string };
export type ConfigInput = {
  /** The page we audited, after redirects (audit.finalUrl or url). */
  pageUrl: string;
  /** Result of fetching it for this run. */
  page: FetchProbe;
  /** Result of fetching the http:// form of the same host (only when the page is https). */
  httpProbe?: FetchProbe;
};

const mk = (id: string, name: string, explanation: string, source: Def["source"]): Def => ({ id, name, category: "configuration", service: "Web development", source, explanation });
const WHY_HTTPS = "https://web.dev/articles/why-https-matters";
const MIXED = "https://developer.mozilla.org/en-US/docs/Web/Security/Mixed_content";
const TLS_ERR = /certificate|cert_|self[- ]signed|ssl|tls|handshake|unable to verify|hostname\/ip does not match/i;

export function httpsOutcome(i: ConfigInput): { def: Def; outcome: Outcome } {
  const def = mk("config.https", "Served over HTTPS", "Visitors should reach the site over an encrypted connection.", "http");
  if (!i.page.ok) return { def, outcome: { status: "unknown", evidence: `The page could not be fetched for this check (${quote(i.page.reason, 100)}).` } };
  const u = safeUrl(i.page.finalUrl, i.page.finalUrl);
  if (u?.protocol === "https:") return { def, outcome: { status: "pass", evidence: `The page was reached at ${quote(u.origin, 80)} over HTTPS.`, thresholdSource: WHY_HTTPS } };
  return { def, outcome: { status: "fail", evidence: `The page was reached at ${quote(u?.origin ?? i.page.finalUrl, 80)} over plain HTTP.`, recommendation: "Install a TLS certificate (most hosts offer one free) and redirect all pages to https.", thresholdSource: WHY_HTTPS } };
}

export function redirectOutcome(i: ConfigInput): { def: Def; outcome: Outcome } {
  const def = mk("config.http_redirect", "HTTP redirects to HTTPS", "Typing the http:// address should lead to the https:// page.", "http");
  const pageHttps = safeUrl(i.pageUrl, i.pageUrl)?.protocol === "https:";
  if (!i.httpProbe) return { def, outcome: pageHttps ? { status: "unknown", evidence: "The http:// form of the address was not requested." } : { status: "not_applicable", evidence: "The page is not served over HTTPS, see the HTTPS check." } };
  const p = i.httpProbe;
  if (!p.ok) return { def, outcome: { status: "unknown", evidence: `The http:// address could not be fetched (${quote(p.reason, 100)}). That does not prove a missing redirect.`, limitations: ["One request to the http:// address. Some networks or hosts refuse it for reasons unrelated to the site setup."] } };
  const f = safeUrl(p.finalUrl, p.finalUrl);
  if (f?.protocol === "https:") return { def, outcome: { status: "pass", evidence: `http:// leads to ${quote(f.origin + f.pathname, 80)} (HTTP ${p.status}).`, thresholdSource: WHY_HTTPS } };
  return { def, outcome: { status: "fail", evidence: `The http:// address answered HTTP ${p.status} on plain HTTP without redirecting to https.`, recommendation: "Add a permanent redirect from http to https in the host or CMS settings.", thresholdSource: WHY_HTTPS } };
}

export function tlsOutcome(i: ConfigInput): { def: Def; outcome: Outcome } {
  const def = mk("config.tls", "Certificate accepted by normal TLS", "Whether a browser-grade TLS handshake succeeds. We use the same certificate verification as any HTTPS client.", "tls");
  const lim = ["The fetcher does not expose the certificate, so we cannot read the expiry date or issuer."];
  const pageHttps = safeUrl(i.pageUrl, i.pageUrl)?.protocol === "https:";
  if (i.page.ok) {
    if (safeUrl(i.page.finalUrl, i.page.finalUrl)?.protocol === "https:") return { def, outcome: { status: "pass", evidence: "An https request completed with certificate verification on, so the chain was accepted. Expiry date: unknown.", limitations: lim, thresholdSource: WHY_HTTPS } };
    return { def, outcome: { status: "unknown", evidence: "The page was reached over plain HTTP, so no TLS handshake was tested.", limitations: lim } };
  }
  if (pageHttps && i.page.code === "network" && TLS_ERR.test(i.page.reason)) return { def, outcome: { status: "fail", evidence: `The TLS handshake failed: ${quote(i.page.reason, 120)}.`, recommendation: "Renew or reinstall the certificate, and include intermediate certificates.", limitations: lim, thresholdSource: WHY_HTTPS } };
  return { def, outcome: { status: "unknown", evidence: `The page could not be fetched (${quote(i.page.reason, 100)}), which is not clearly a certificate problem.`, limitations: lim } };
}

export function certificateExpiryOutcome(): { def: Def; outcome: Outcome } {
  return {
    def: mk("config.tls_expiry", "Certificate expiry date", "When the certificate expires.", "tls"),
    outcome: { status: "unknown", evidence: "Not measurable: the protected fetcher does not expose the peer certificate.", limitations: ["Check the expiry in a browser (padlock, certificate details) or ask the host."] },
  };
}

const ACTIVE = new Set(["script", "iframe", "link"]);
export const mixedContentCheck: HtmlCheckDef = {
  ...mk("config.mixed_content", "Mixed content", "An https page should not load scripts, styles, frames or images over http.", "html"),
  run: ({ doc, finalUrl }) => {
    if (safeUrl(finalUrl, finalUrl)?.protocol !== "https:") return { status: "not_applicable", evidence: "The page is not served over HTTPS, so mixed content does not apply." };
    const found: { tag: string; url: string }[] = [];
    for (const [tag, attrName] of [["img", "src"], ["script", "src"], ["iframe", "src"], ["link", "href"]] as const) {
      for (const el of findAll(doc, tag)) {
        if (tag === "link" && !(attr(el, "rel") ?? "").toLowerCase().split(/\s+/).includes("stylesheet")) continue;
        const v = (attr(el, attrName) ?? "").trim();
        if (/^http:\/\//i.test(v)) found.push({ tag, url: v });
      }
    }
    const lim = ["Only resources written in the served HTML are seen. Resources added by JavaScript or CSS are not.", JS_LIMIT];
    if (found.length === 0) return { status: "pass", evidence: "No http:// images, scripts, stylesheets or frames in the served HTML.", thresholdSource: MIXED, limitations: lim };
    const active = found.filter((f) => ACTIVE.has(f.tag));
    const tags = [...new Set(found.map((f) => f.tag))].join(", ");
    return {
      status: active.length ? "fail" : "warning",
      evidence: `${found.length} http:// resources on an https page (${tags}). First: ${quote(found[0].url, 70)}.`,
      recommendation: "Change the addresses to https or remove them.",
      thresholdSource: MIXED,
      limitations: lim,
    };
  },
};
