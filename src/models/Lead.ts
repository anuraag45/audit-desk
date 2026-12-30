import mongoose, { Schema, type InferSchemaType } from "mongoose";

import { LEAD_SOURCES, LEAD_STATUSES } from "@/lib/crm-constants";

// The first five statuses are the original ones and stay valid exactly as stored: no migration rewrites them
// (see scripts/migrate-lead-statuses.ts, which only fills missing fields).
export { LEAD_SOURCES, LEAD_STATUSES };
export type { LeadStatus } from "@/lib/crm-constants";

// Documents saved before phase 2 have none of the new fields. A missing `source` means "enquiry".
const isEnquiry = (doc: { source?: string | null }) => (doc.source ?? "enquiry") === "enquiry";

const statusEntry = new Schema(
  { status: { type: String, enum: LEAD_STATUSES, required: true }, at: { type: Date, required: true }, note: { type: String, default: "", maxlength: 300 } },
  { _id: false },
);

const leadSchema = new Schema(
  {
    // Which audit this lead came from. Required for enquiries (they always come from a report), optional otherwise.
    auditId: { type: Schema.Types.ObjectId, ref: "Audit", required: function (this: { source?: string }) { return isEnquiry(this); }, index: true },
    contactName: { type: String, required: function (this: { source?: string }) { return isEnquiry(this); }, trim: true, default: "" },
    email: { type: String, required: function (this: { source?: string }) { return isEnquiry(this); }, lowercase: true, trim: true, default: "" },
    // Which checks the visitor ticked as "please help with this".
    checkIds: { type: [String], enum: ["meta", "crawl", "schema", "speed", "contact"], default: [] },
    status: { type: String, enum: LEAD_STATUSES, default: "new" },
    notes: { type: String, default: "" },

    // ---- phase 2 (all optional, so older documents stay valid) ----
    businessName: { type: String, trim: true, maxlength: 120 },
    phone: { type: String, trim: true, maxlength: 40 },
    whatsapp: { type: String, trim: true, maxlength: 40 },
    source: { type: String, enum: LEAD_SOURCES, default: "enquiry" },
    prospectId: { type: Schema.Types.ObjectId, ref: "Prospect" },
    // Audits attached by a merge (the original audit stays in auditId). Bounded.
    linkedAuditIds: { type: [Schema.Types.ObjectId], default: undefined, validate: [(v: unknown[]) => v.length <= 20, "At most 20 linked audits"] },
    dealValue: { type: Number, min: 0 },
    currency: { type: String, uppercase: true, trim: true, maxlength: 3 },
    // Free text. The owner is a single admin, so this is a label, not an account.
    owner: { type: String, trim: true, maxlength: 80 },
    // Mirror of the earliest open FollowUp (kept by services/followups.ts). Never edited directly.
    followUpAt: { type: Date },
    lastContactedAt: { type: Date },
    archivedAt: { type: Date },
    mergedIntoId: { type: Schema.Types.ObjectId, ref: "Lead" },
    // Set when the owner erased this lead's personal data (services/compliance.ts).
    erasedAt: { type: Date },
    // Newest last, capped at 100 entries by the service ($slice).
    statusHistory: { type: [statusEntry], default: undefined },
  },
  { timestamps: true },
);

// INDEX auditId: find the lead(s) for an audit (declared on the field above).
// INDEX {status, createdAt:-1}: pipeline view "all leads in status X, newest first" served by one index.
leadSchema.index({ status: 1, createdAt: -1 });
// INDEX {archivedAt, status, createdAt:-1}: the default list (active leads, optional status filter).
leadSchema.index({ archivedAt: 1, status: 1, createdAt: -1 });
// INDEX prospectId (sparse): "the lead made from this prospect".
leadSchema.index({ prospectId: 1 }, { sparse: true });
// INDEX email: duplicate warnings and merge candidates.
leadSchema.index({ email: 1 });
// INDEX followUpAt (sparse): leads with a scheduled follow-up.
leadSchema.index({ followUpAt: 1 }, { sparse: true });

export type LeadDoc = InferSchemaType<typeof leadSchema>;
export const Lead = mongoose.models.Lead ?? mongoose.model("Lead", leadSchema);
