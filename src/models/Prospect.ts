import mongoose, { Schema, type InferSchemaType } from "mongoose";

import { PROSPECT_PRIORITIES, PROSPECT_SOURCES, PROSPECT_STATUSES } from "@/lib/crm-constants";

export { PROSPECT_PRIORITIES, PROSPECT_SOURCES, PROSPECT_STATUSES };
export type { ProspectStatus } from "@/lib/crm-constants";

// A business the owner is researching or has audited. No enquiry is needed. Contact fields are typed
// by the owner; nothing here is ever scraped from a website.
const prospectSchema = new Schema(
  {
    businessName: { type: String, required: true, trim: true, maxlength: 120 },
    website: { type: String, trim: true, maxlength: 300, default: "" },
    // Host of the normalised website (see normaliseUrl). Empty when there is no website. Used for duplicate detection.
    domain: { type: String, lowercase: true, trim: true, default: "" },
    contactName: { type: String, trim: true, maxlength: 120, default: "" },
    email: { type: String, lowercase: true, trim: true, maxlength: 254, default: "" },
    phone: { type: String, trim: true, maxlength: 40, default: "" },
    whatsapp: { type: String, trim: true, maxlength: 40, default: "" },
    city: { type: String, trim: true, maxlength: 80, default: "" },
    country: { type: String, trim: true, maxlength: 80, default: "" },
    industry: { type: String, trim: true, maxlength: 80, default: "" },
    source: { type: String, enum: PROSPECT_SOURCES, default: "manual" },
    status: { type: String, enum: PROSPECT_STATUSES, default: "new" },
    priority: { type: String, enum: PROSPECT_PRIORITIES, default: "normal" },
    tags: { type: [{ type: String, trim: true, maxlength: 30 }], default: [], validate: [(v: unknown[]) => v.length <= 10, "At most 10 tags"] },
    notes: { type: String, default: "", maxlength: 5000 },
    auditIds: { type: [Schema.Types.ObjectId], default: [], validate: [(v: unknown[]) => v.length <= 50, "At most 50 linked audits"] },
    lastContactedAt: { type: Date },
    // Mirror of the earliest open FollowUp (kept by services/followups.ts). Never edited directly.
    nextFollowUpAt: { type: Date },
    estimatedValue: { type: Number, min: 0 },
    currency: { type: String, uppercase: true, trim: true, maxlength: 3 },
    archivedAt: { type: Date },
    leadId: { type: Schema.Types.ObjectId, ref: "Lead" },
    // Set when the owner erased this prospect's personal data (services/compliance.ts). The shell stays so the person is not re-added.
    anonymisedAt: { type: Date },
  },
  { timestamps: true },
);

// INDEX {archivedAt, status, createdAt:-1}: the default list and the status filter.
prospectSchema.index({ archivedAt: 1, status: 1, createdAt: -1 });
// INDEX domain (partial, domain != ""): duplicate detection. Not unique: a duplicate is warned about, not forbidden.
prospectSchema.index({ domain: 1 }, { partialFilterExpression: { domain: { $gt: "" } } });
// INDEX email (partial, email != ""): duplicate detection.
prospectSchema.index({ email: 1 }, { partialFilterExpression: { email: { $gt: "" } } });
// INDEX nextFollowUpAt (sparse): "has a follow-up" filter and sort.
prospectSchema.index({ nextFollowUpAt: 1 }, { sparse: true });
// INDEX auditIds (multikey): prospects linked to an audit.
prospectSchema.index({ auditIds: 1 });
// INDEX businessName: name sort.
prospectSchema.index({ businessName: 1 });

export type ProspectDoc = InferSchemaType<typeof prospectSchema>;
export const Prospect = mongoose.models.Prospect ?? mongoose.model("Prospect", prospectSchema);
