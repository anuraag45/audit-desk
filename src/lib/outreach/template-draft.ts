import { DEFAULT_CTA, type Length, type Sections, type Tone } from "./constants";
import type { Finding } from "./findings";

// Deterministic draft with no AI. It is a first-class mode: it works with no GEMINI_API_KEY and is labelled
// "Template draft" in the UI. Only verified findings are used and nothing is promised.

const INTRO: Record<Tone, string> = {
  professional: "I am {sender} from {agency}. I reviewed the public pages of {business} with an automated check.",
  friendly: "I am {sender} from {agency}. I took a quick look at the {business} website and wanted to share a few notes.",
  conversational: "I am {sender} at {agency}. I was looking at the {business} website and a few things stood out.",
  consultative: "I am {sender} from {agency}. I help local businesses with their websites, and I ran an automated check on the {business} pages.",
  direct: "I am {sender} from {agency}. An automated check of the {business} website found the following.",
};
const NEUTRAL_INTRO: Record<Tone, string> = {
  professional: "I am {sender} from {agency}. I am writing to introduce our work helping local businesses with their websites.",
  friendly: "I am {sender} from {agency}. I wanted to say hello and introduce what we do for local businesses.",
  conversational: "I am {sender} at {agency}. I am getting in touch to introduce us, since we work with local businesses on their websites.",
  consultative: "I am {sender} from {agency}. I help local businesses with their websites and wanted to introduce myself.",
  direct: "I am {sender} from {agency}. We build and maintain websites for local businesses.",
};
const IMPACT = "These are suggestions from an automated check of the public pages, not a full review. Each one can be looked at on its own.";
const IMPROVEMENTS = "I can explain each point and suggest simple improvements, with no obligation.";
const MAX_ISSUES: Record<Length, number> = { short: 2, medium: 3, detailed: 6 };

const fill = (t: string, v: Record<string, string>) => t.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? "");
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";
export const greetingFor = (recipientName: string) => (firstName(recipientName) ? `Hello ${firstName(recipientName)},` : "Hello,");

export type TemplateDraftInput = {
  businessName: string;
  recipientName: string;
  tone: Tone;
  length: Length;
  senderName: string;
  agencyName: string;
  reportUrl: string | null;
  cta: string;
  signature: string;
  findings: Finding[];
  neutral: boolean;
};

export function buildTemplateDraft(i: TemplateDraftInput): { subject: string; sections: Sections } {
  const v = { sender: i.senderName.trim(), agency: i.agencyName.trim(), business: i.businessName.trim() };
  const shown = i.neutral ? [] : i.findings.slice(0, MAX_ISSUES[i.length]);
  const sections: Sections = {
    greeting: greetingFor(i.recipientName),
    introduction: fill((i.neutral ? NEUTRAL_INTRO : INTRO)[i.tone], v) + (shown.length ? " These points came up:" : ""),
    issues: shown.map((f) => `${f.label}: ${f.recommendation}`),
    impact: shown.length && i.length !== "short" ? IMPACT : "",
    improvements: i.length === "short" ? "" : IMPROVEMENTS,
    reportLink: shown.length && i.reportUrl ? i.reportUrl : "",
    cta: i.cta.trim() || DEFAULT_CTA,
    signature: i.signature.trim(),
  };
  const subject = i.neutral ? `Introduction from ${v.agency}` : `A short note about the ${v.business} website`;
  return { subject, sections };
}
