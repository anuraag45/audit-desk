// Plain constants shared by models, Zod schemas, server code and client components. No imports.

export const TONES = ["professional", "friendly", "conversational", "consultative", "direct"] as const;
export type Tone = (typeof TONES)[number];
export const LENGTHS = ["short", "medium", "detailed"] as const;
export type Length = (typeof LENGTHS)[number];
// Approximate target words per length (prompt hint only, never enforced as a hard limit).
export const LENGTH_WORDS: Record<Length, number> = { short: 80, medium: 140, detailed: 220 };

export const SERVICE_FOCUS = ["any", "SEO", "Web development", "AI chatbot or voice agent"] as const;
export type ServiceFocus = (typeof SERVICE_FOCUS)[number];
export const SERVICE_LABELS: Record<ServiceFocus, string> = {
  any: "Any verified issue",
  SEO: "SEO",
  "Web development": "Web development",
  "AI chatbot or voice agent": "AI chatbot or voice agent",
};

export const DEFAULT_CTA = "If it would help, I can send a short written summary of these points. Just reply to this email.";
export const OPT_OUT_LINE = "If you do not want to hear from us again, reply with the word STOP and we will not contact you again.";

// Days after an outbound contact during which a new draft shows a "recently contacted" warning.
export const RECENT_CONTACT_DAYS = 14;

export type Sections = {
  greeting: string;
  introduction: string;
  issues: string[];
  impact: string;
  improvements: string;
  reportLink: string;
  cta: string;
  signature: string;
};

// The body is always built from the sections and the footer, so the footer (sender identity, postal address,
// opt-out line) cannot be dropped by editing a section.
export function assembleBody(s: Sections, footer: string): string {
  const parts = [
    s.greeting,
    s.introduction,
    s.issues.filter((i) => i.trim()).map((i) => `- ${i.trim()}`).join("\n"),
    s.impact,
    s.improvements,
    s.reportLink ? `Your report: ${s.reportLink}` : "",
    s.cta,
    s.signature,
    footer ? `--\n${footer}` : "",
  ];
  return parts.map((p) => p.trim()).filter(Boolean).join("\n\n");
}

export const EMPTY_SECTIONS: Sections = { greeting: "", introduction: "", issues: [], impact: "", improvements: "", reportLink: "", cta: "", signature: "" };
