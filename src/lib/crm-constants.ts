// Plain constants shared by the models, the Zod schemas and the client components. No imports, so a client
// component can use them without pulling Mongoose into the browser bundle.

// Lead pipeline in display order. The first five are the original statuses and stay valid as stored.
export const LEAD_STATUSES = ["new", "contacted", "replied", "qualified", "proposal_sent", "negotiation", "won", "lost"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const LEAD_SOURCES = ["enquiry", "manual", "prospect", "import"] as const;
export const STATUS_LABELS: Record<LeadStatus, string> = {
  new: "New",
  contacted: "Contacted",
  replied: "Replied",
  qualified: "Qualified",
  proposal_sent: "Proposal sent",
  negotiation: "Negotiation",
  won: "Won",
  lost: "Lost",
};
// A stored status outside the known set (never expected) is shown as it is, not hidden.
export const statusLabel = (s: string) => (STATUS_LABELS as Record<string, string>)[s] ?? s;

export const PROSPECT_STATUSES = ["new", "audited", "draft_prepared", "contacted", "replied", "interested", "follow_up_required", "converted", "not_interested", "do_not_contact"] as const;
export type ProspectStatus = (typeof PROSPECT_STATUSES)[number];
export const PROSPECT_STATUS_LABELS: Record<ProspectStatus, string> = {
  new: "New",
  audited: "Audited",
  draft_prepared: "Draft prepared",
  contacted: "Contacted",
  replied: "Replied",
  interested: "Interested",
  follow_up_required: "Follow-up required",
  converted: "Converted",
  not_interested: "Not interested",
  do_not_contact: "Do not contact",
};
export const prospectStatusLabel = (s: string) => (PROSPECT_STATUS_LABELS as Record<string, string>)[s] ?? s;
export const PROSPECT_PRIORITIES = ["low", "normal", "high"] as const;
export const PROSPECT_SOURCES = ["manual", "audit", "import", "enquiry"] as const;

export const FOLLOW_UP_TYPES = ["email", "call", "message", "meeting", "other"] as const;
export const FOLLOW_UP_STATES = ["open", "done", "cancelled"] as const;

export const COMM_ENTITIES = ["prospect", "lead"] as const;
export const COMM_DIRECTIONS = ["outbound", "inbound"] as const;
export const COMM_CHANNELS = ["email", "phone", "whatsapp", "meeting", "note"] as const;

// App-owned short names for the five checks, used when a note lists what an enquiry asked about.
export const CHECK_NOTE_LABELS: Record<string, string> = {
  meta: "page title and description",
  crawl: "search engine access",
  schema: "structured data",
  speed: "mobile speed",
  contact: "contact and booking path",
};
