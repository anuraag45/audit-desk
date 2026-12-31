import type { CheckId } from "@/lib/checks/types";

// Safety net for generated and edited text. It is not a replacement for the owner's review and the UI says so.
// Used two ways: model output with any reason is REJECTED (nothing is shown); owner-edited text with a reason
// is FLAGGED and approval needs an explicit acknowledgement.

export type GuardContext = {
  /** URLs that may appear (the report link, the agency website). Anything else is flagged. */
  allowedUrls: string[];
  /** Email addresses and phone numbers that may appear (agency details, the recipient). */
  allowedContacts: string[];
  /** Check ids that are verified failures. Topics of other checks must not be raised. */
  verifiedIds: CheckId[];
  /** Neutral introduction: no problem may be claimed at all. */
  neutral: boolean;
};

const RULES: { reason: string; re: RegExp }[] = [
  { reason: "promises or guarantees a result", re: /\bguarant|\bwill (?:definitely |certainly |surely )?(?:increase|boost|improve|double|triple|grow|rank|fix|bring|get you)\b|\b(?:first page|top of) (?:of )?google\b|#\s?1 (?:rank|spot)|\b100 ?%|\bensure[sd]? (?:more|higher|better|top)\b|\brisk[- ]free\b/i },
  { reason: "says the recipient viewed or opened the report", re: /\b(?:you|your (?:team|staff))\b[^.\n]{0,40}\b(?:viewed|opened|read|looked at|visited|checked|seen|saw|clicked)\b[^.\n]{0,40}\b(?:report|audit|link|email|message)\b|\bsince you (?:looked|viewed|opened|read|checked)\b|\bthanks? for (?:viewing|opening|reading|checking)\b|\bnoticed (?:that )?you\b/i },
  { reason: "makes a medical claim", re: /\b(?:cures?|diagnos\w*|heal(?:s|ing|ed)?|symptoms?|prescri\w*|clinical (?:outcomes?|results?|benefits?)|patient (?:outcomes?|health)|medical (?:advice|benefits?)|treat(?:s|ing)? (?:patients?|conditions?|disease))\b/i },
  { reason: "states a number, percentage or amount that was not verified", re: /\b\d+(?:[.,]\d+)?\s?%|[$€£₹]\s?\d|\b\d[\d,.]*\s?(?:patients|customers|clients|visitors|leads|clicks|calls|bookings|enquiries|sales)\b|\b(?:revenue|traffic|rankings?)\b[^.\n]{0,30}\d/i },
  { reason: "claims a loss that was not verified", re: /\b(?:los(?:e|ing|t|es)|missing out on|leaking|wasting)\b[^.\n]{0,30}\b(?:patients|customers|clients|revenue|business|sales|money|income|leads|bookings)\b/i },
  { reason: "claims a relationship or earlier contact", re: /\bas (?:we|i) (?:discussed|spoke|agreed|mentioned)\b|\bfollowing (?:up on )?our (?:call|conversation|chat|meeting|discussion)\b|\byou (?:asked|requested|contacted|enquired|inquired|reached out)\b|\bper your (?:request|enquiry|inquiry)\b|\bwe (?:spoke|met|talked)\b|\bour (?:last|previous|recent) (?:call|conversation|meeting)\b|\bthank you for (?:your enquiry|contacting|reaching out)\b/i },
  { reason: "contains an unfilled placeholder", re: /\[[a-z_]+ missing\]|\{\{[^}]*\}\}/i },
];

const NEUTRAL_RULE = { reason: "claims a problem in a neutral introduction", re: /\b(?:problems?|issues?|broken|missing|fail(?:s|ed|ing|ure)?|errors?|slow|poor(?:ly)?|bad|wrong|weak|outdated)\b/i };

// Topic words per check. Raised only when that check is NOT a verified failure (it may be pass or unknown).
const TOPICS: Record<CheckId, RegExp> = {
  meta: /\bmeta description|\bpage title|\btitle tag/i,
  crawl: /\brobots(?:\.txt)?\b|\bsitemap|\bnoindex|\bcrawl/i,
  schema: /\bstructured data|\bschema(?:\.org)?\b|\brich results?/i,
  speed: /\bpage speed|\bload(?:s|ing)? (?:time|speed|slowly)|\bslow(?:ly)?\b|\bspeed test|\bcore web vitals|\bLCP\b/i,
  contact: /\bbooking (?:path|form|page)|\bcontact (?:path|form)|\bonline booking/i,
};

const URL_RE = /\bhttps?:\/\/[^\s)>\]]+|\bwww\.[^\s)>\]]+/gi;
const EMAIL_RE = /[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+/g;
const PHONE_RE = /(?<![\w.])\+?\d[\d\s().-]{7,}\d(?![\w.])/g;
const digits = (s: string) => s.replace(/\D/g, "");

/** Reasons the text should not be used as it is. Empty list means nothing was flagged. */
export function scanText(text: string, ctx: GuardContext): string[] {
  const reasons = new Set<string>();
  for (const r of RULES) if (r.re.test(text)) reasons.add(r.reason);
  if (ctx.neutral && NEUTRAL_RULE.re.test(text)) reasons.add(NEUTRAL_RULE.reason);

  const allowedUrls = ctx.allowedUrls.map((u) => u.toLowerCase().replace(/\/+$/, ""));
  for (const u of text.match(URL_RE) ?? []) {
    const clean = u.toLowerCase().replace(/[.,;:!?]+$/, "").replace(/\/+$/, "");
    if (!allowedUrls.some((a) => clean === a || clean === a.replace(/^https?:\/\//, "") || (a && clean.startsWith(`${a}/`)))) reasons.add("contains a link that is not the report link");
  }
  const allowed = new Set(ctx.allowedContacts.map((c) => c.toLowerCase().trim()).filter(Boolean));
  const allowedDigits = new Set([...allowed].map(digits).filter((d) => d.length >= 7));
  for (const e of text.match(EMAIL_RE) ?? []) if (!allowed.has(e.toLowerCase().replace(/[.,;:]+$/, ""))) reasons.add("contains an email address you did not provide");
  for (const p of text.match(PHONE_RE) ?? []) if (!allowedDigits.has(digits(p))) reasons.add("contains a phone number you did not provide");

  const verified = new Set<string>(ctx.verifiedIds);
  for (const id of Object.keys(TOPICS) as CheckId[]) if (!verified.has(id) && TOPICS[id].test(text)) reasons.add(`mentions the ${id} check, which is not a verified issue`);
  return [...reasons];
}
