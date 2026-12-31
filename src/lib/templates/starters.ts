import type { TemplateCategory } from "./variables";

// Starter templates. They are copied into the database only when the owner presses "Add starter templates",
// and each copy is editable and deletable. They make no promises about results and mention findings only
// through {{verified_issues}}, which holds verified failures only (never "could not verify").
export type Starter = { key: string; name: string; category: TemplateCategory; subject: string; body: string };

const HELLO = "Hello {{contact_name}},";
const INTRO = "I am {{sender_name}} from {{agency_name}}. I looked at the public pages of {{website_url}} with an automated check.";
const CLOSE = "{{signature}}";

export const STARTERS: Starter[] = [
  {
    key: "audit_outreach",
    name: "Audit outreach",
    category: "audit_outreach",
    subject: "A short note about the {{business_name}} website",
    body: `${HELLO}\n\n${INTRO} These points came up and are worth a second look:\n\n{{verified_issues}}\n\nThese are suggestions from an automated check, not a full review. A summary is here: {{report_url}}\n\nIf it would help, I can walk you through them. Just reply to this email.\n\n${CLOSE}`,
  },
  {
    key: "seo",
    name: "SEO outreach",
    category: "seo",
    subject: "Search visibility notes for {{business_name}}",
    body: `${HELLO}\n\n${INTRO} A few search related points came up:\n\n{{verified_issues}}\n\nI make no promise about rankings. These are simple things that can be reviewed. Report: {{report_url}}\n\nWould you like me to explain them?\n\n${CLOSE}`,
  },
  {
    key: "redesign",
    name: "Website redesign outreach",
    category: "redesign",
    subject: "Ideas for the {{business_name}} website",
    body: `${HELLO}\n\n${INTRO} Some points suggest the site could be easier to use:\n\n{{verified_issues}}\n\nIf you are thinking about updating the site, I would be glad to talk through options. Report: {{report_url}}\n\n${CLOSE}`,
  },
  {
    key: "speed",
    name: "Website speed outreach",
    category: "speed",
    subject: "Page speed notes for {{business_name}}",
    body: `${HELLO}\n\n${INTRO} The speed test raised these points:\n\n{{verified_issues}}\n\nSpeed results vary between runs, so treat them as a starting point. Report: {{report_url}}\n\nHappy to explain what could be done.\n\n${CLOSE}`,
  },
  {
    key: "ai_chatbot",
    name: "AI chatbot outreach",
    category: "ai_chatbot",
    subject: "Helping visitors reach {{business_name}}",
    body: `${HELLO}\n\n${INTRO} It looked as if it could be easier for visitors to contact you:\n\n{{verified_issues}}\n\nAn assistant on the site is one option I can explain, with no obligation. Report: {{report_url}}\n\n${CLOSE}`,
  },
  {
    key: "booking",
    name: "Online booking outreach",
    category: "booking",
    subject: "Booking path on the {{business_name}} website",
    body: `${HELLO}\n\n${INTRO} These points relate to how visitors get in touch or book:\n\n{{verified_issues}}\n\nIf a simpler booking path would be useful, I can describe a few options. Report: {{report_url}}\n\n${CLOSE}`,
  },
  {
    key: "first_follow_up",
    name: "First follow-up",
    category: "first_follow_up",
    subject: "Following up: {{business_name}} website notes",
    body: `${HELLO}\n\nI wrote recently about the website notes for {{business_name}}. I am following up once in case the message got buried.\n\n{{verified_issues}}\n\nIf this is not relevant, no problem at all. Reply with STOP and I will not write again.\n\n${CLOSE}`,
  },
  {
    key: "second_follow_up",
    name: "Second follow-up",
    category: "second_follow_up",
    subject: "One more note about {{business_name}}",
    body: `${HELLO}\n\nA short second follow-up about the website notes I sent earlier. The main points were:\n\n{{verified_issues}}\n\nI am happy to answer questions, or to leave it here if you prefer.\n\n${CLOSE}`,
  },
  {
    key: "final_follow_up",
    name: "Final follow-up",
    category: "final_follow_up",
    subject: "Last note about {{business_name}}",
    body: `${HELLO}\n\nThis is my last message about the website notes for {{business_name}}. I will not write again unless you ask me to.\n\nThe report stays available here for now: {{report_url}}\n\n${CLOSE}`,
  },
  {
    key: "proposal_intro",
    name: "Proposal introduction",
    category: "proposal_intro",
    subject: "Proposal for {{business_name}}",
    body: `${HELLO}\n\nHere is an introduction to the proposal for {{business_name}}. It covers these points from the audit:\n\n{{verified_issues}}\n\nPlease tell me what to adjust. You can reach me at {{agency_email}} or {{agency_phone}}.\n\n${CLOSE}`,
  },
];
