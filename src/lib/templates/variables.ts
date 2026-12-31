// Fixed whitelist of template variables. Anything else is rejected when a template is saved.
export const TEMPLATE_VARIABLES = [
  "business_name",
  "contact_name",
  "website_url",
  "report_url",
  "verified_issues",
  "agency_name",
  "sender_name",
  "agency_email",
  "agency_phone",
  "signature",
] as const;
export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];

export const TEMPLATE_CATEGORIES = [
  "audit_outreach",
  "seo",
  "redesign",
  "speed",
  "ai_chatbot",
  "booking",
  "first_follow_up",
  "second_follow_up",
  "final_follow_up",
  "proposal_intro",
  "custom",
] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];
export const CATEGORY_LABELS: Record<TemplateCategory, string> = {
  audit_outreach: "Audit outreach",
  seo: "SEO",
  redesign: "Website redesign",
  speed: "Website speed",
  ai_chatbot: "AI chatbot",
  booking: "Online booking",
  first_follow_up: "First follow-up",
  second_follow_up: "Second follow-up",
  final_follow_up: "Final follow-up",
  proposal_intro: "Proposal introduction",
  custom: "Custom",
};

const TOKEN = /\{\{\s*([^{}]*?)\s*\}\}/g;

/** Every {{token}} in the text, in order, trimmed. A token is whatever sits between the braces. */
export function tokensIn(text: string): string[] {
  return [...text.matchAll(TOKEN)].map((m) => m[1]);
}

const ALLOWED = new Set<string>(TEMPLATE_VARIABLES);
export const isVariable = (name: string): name is TemplateVariable => ALLOWED.has(name);

/** Tokens that are not on the whitelist (deduplicated). */
export function unknownVariables(text: string): string[] {
  return [...new Set(tokensIn(text).filter((t) => !ALLOWED.has(t)))];
}
