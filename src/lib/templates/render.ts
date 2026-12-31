import { isVariable, type TemplateVariable } from "./variables";

// Plain text substitution. No eval, no template engine, no HTML: the result is text that React escapes when it
// is shown and that goes into a mailto: URL percent-encoded. A value containing `$&`, `{{x}}` or `<script>` stays
// literal text because replacement uses a function and values are not scanned again.

export type RenderValues = Partial<Record<TemplateVariable, string>>;
export type RenderResult = { text: string; missing: TemplateVariable[]; unknown: string[] };

export const missingMarker = (name: string) => `[${name} missing]`;

const TOKEN = /\{\{\s*([^{}]*?)\s*\}\}/g;

export function renderTemplate(template: string, values: RenderValues): RenderResult {
  const missing = new Set<TemplateVariable>();
  const unknown = new Set<string>();
  const text = template.replace(TOKEN, (whole, raw: string) => {
    const name = raw.trim();
    if (!isVariable(name)) {
      unknown.add(name);
      return whole; // visible, never silently dropped
    }
    const value = values[name];
    if (value === undefined || value.trim() === "") {
      missing.add(name);
      return missingMarker(name); // a missing value is shown, so it cannot slip into a sent message unnoticed
    }
    return value;
  });
  // Three or more line breaks in a row collapse to one blank line.
  return { text: text.replace(/\n{3,}/g, "\n\n"), missing: [...missing], unknown: [...unknown] };
}

/** Bullet list used for {{verified_issues}}. Empty input gives "" so the variable counts as missing. */
export const bulletList = (items: string[]) => items.map((i) => `- ${i}`).join("\n");

// Sample values for the preview. They are clearly labelled in the UI and never stored.
export const SAMPLE_VALUES: Record<TemplateVariable, string> = {
  business_name: "Sample Business",
  contact_name: "Sample Contact",
  website_url: "https://sample-business.example.test",
  report_url: "https://audit.example.test/r/sample",
  verified_issues: bulletList(["Sample issue one: sample recommendation.", "Sample issue two: sample recommendation."]),
  agency_name: "Sample Agency",
  sender_name: "Sample Sender",
  agency_email: "hello@sample-agency.example.test",
  agency_phone: "+00 000 000 000",
  signature: "Sample Sender\nSample Agency",
};
