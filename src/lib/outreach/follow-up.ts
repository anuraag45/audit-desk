import { cleanUntrusted } from "./prompt";
import { DEFAULT_CTA, type Length, type Sections, type Tone } from "./constants";
import type { Finding } from "./findings";
import { greetingFor } from "./template-draft";

// Follow-up drafts. They are built ONLY from what the owner recorded (communications and notes on the record) and
// from the audit's verified findings. Nothing about a person or an earlier conversation is invented: with no
// recorded outbound message there is nothing to follow up and no draft is made (services/outreach.ts).

export type HistoryItem = { at: Date; direction: "outbound" | "inbound"; channel: string; subject: string; excerpt: string };
export type FollowUpHistory = { items: HistoryItem[]; notes: string };

const MAX_ITEMS = 6;

/** Newest first in, oldest first out, capped. Text is cleaned to one line because replies come from other people. */
export function summariseHistory(rows: { at: Date; direction: string; channel: string; subject?: string; body?: string }[], notes: string): FollowUpHistory {
  const items = rows
    .slice(0, MAX_ITEMS)
    .map((r) => ({ at: r.at, direction: (r.direction === "inbound" ? "inbound" : "outbound") as HistoryItem["direction"], channel: r.channel, subject: cleanUntrusted(r.subject ?? "", 120), excerpt: cleanUntrusted(r.body ?? "", 200) }))
    .reverse();
  return { items, notes: cleanUntrusted(notes, 400) };
}

/** True when there is a recorded message the owner sent (not a private note). */
export const hasOutbound = (h: FollowUpHistory) => h.items.some((i) => i.direction === "outbound" && i.channel !== "note");

const dateLabel = (d: Date, tz: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: tz }).format(d);

const OPENING: Record<Tone, string> = {
  professional: "I am following up on my message of {when}{topic}.",
  friendly: "I wanted to follow up on my note of {when}{topic}.",
  conversational: "Just a quick follow-up on my message of {when}{topic}.",
  consultative: "I am following up on my message of {when}{topic}, in case it is useful.",
  direct: "Following up on my message of {when}{topic}.",
};
const REPLIED: Record<Tone, string> = {
  professional: "Thank you for your reply of {when}.",
  friendly: "Thank you for getting back to me on {when}.",
  conversational: "Thanks for your reply on {when}.",
  consultative: "Thank you for replying on {when}.",
  direct: "Thank you for your reply of {when}.",
};
const fill = (t: string, v: Record<string, string>) => t.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? "");
const FOLLOW_CTA = "If now is not the right time, just let me know and I will leave it there.";

export type FollowUpDraftInput = {
  recipientName: string;
  tone: Tone;
  length: Length;
  reportUrl: string | null;
  cta: string;
  signature: string;
  findings: Finding[];
  history: FollowUpHistory;
  timeZone: string;
};

export function buildFollowUpTemplateDraft(i: FollowUpDraftInput): { subject: string; sections: Sections } {
  const sent = [...i.history.items].reverse().find((x) => x.direction === "outbound" && x.channel !== "note");
  const lastInbound = [...i.history.items].reverse().find((x) => x.direction === "inbound" && x.channel !== "note");
  const replied = !!(sent && lastInbound && lastInbound.at > sent.at);
  const v = { when: dateLabel(replied && lastInbound ? lastInbound.at : (sent?.at ?? new Date()), i.timeZone), topic: sent?.subject ? ` about "${sent.subject}"` : "" };
  const shown = i.findings.slice(0, i.length === "short" ? 2 : i.length === "medium" ? 3 : 6);
  const sections: Sections = {
    greeting: greetingFor(i.recipientName),
    introduction: fill((replied ? REPLIED : OPENING)[i.tone], v) + (shown.length ? " As a reminder, these points came up in the automated check:" : ""),
    issues: shown.map((f) => `${f.label}: ${f.recommendation}`),
    impact: "",
    improvements: "",
    reportLink: shown.length && i.reportUrl ? i.reportUrl : "",
    cta: i.cta.trim() || (i.history.items.length ? FOLLOW_CTA : DEFAULT_CTA),
    signature: i.signature.trim(),
  };
  const subject = sent?.subject ? `Following up: ${sent.subject}`.slice(0, 120) : "Following up on my earlier message";
  return { subject, sections };
}
