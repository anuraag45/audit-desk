import mongoose, { Schema, type InferSchemaType } from "mongoose";

import { LENGTHS, SERVICE_FOCUS, TONES } from "@/lib/outreach/constants";

export const DRAFT_STATUSES = ["draft", "approved", "contacted"] as const;

const sectionsSchema = new Schema(
  {
    greeting: { type: String, default: "", maxlength: 200 },
    introduction: { type: String, default: "", maxlength: 1200 },
    issues: { type: [{ type: String, maxlength: 400 }], default: [], validate: [(v: unknown[]) => v.length <= 8, "At most 8 issues"] },
    impact: { type: String, default: "", maxlength: 800 },
    improvements: { type: String, default: "", maxlength: 800 },
    reportLink: { type: String, default: "", maxlength: 2048 },
    cta: { type: String, default: "", maxlength: 400 },
    signature: { type: String, default: "", maxlength: 500 },
  },
  { _id: false },
);

// A saved outreach message. Nothing here is ever sent by the app: the owner copies it or opens their own mail
// app through a mailto: link after approving. Capped at 8 KB per draft (Zod and maxlength).
const draftSchema = new Schema(
  {
    auditId: { type: Schema.Types.ObjectId, ref: "Audit", required: true },
    prospectId: { type: Schema.Types.ObjectId, ref: "Prospect" },
    leadId: { type: Schema.Types.ObjectId, ref: "Lead" },
    recipientName: { type: String, trim: true, maxlength: 120, default: "" },
    recipientEmail: { type: String, trim: true, lowercase: true, maxlength: 254, default: "" },
    settings: {
      tone: { type: String, enum: TONES, default: "professional" },
      length: { type: String, enum: LENGTHS, default: "medium" },
      service: { type: String, enum: SERVICE_FOCUS, default: "any" },
      cta: { type: String, maxlength: 300, default: "" },
      includeLink: { type: Boolean, default: true },
      neutral: { type: Boolean, default: false },
      kind: { type: String, enum: ["outreach", "follow_up"], default: "outreach" },
      templateId: { type: Schema.Types.ObjectId },
    },
    subject: { type: String, trim: true, maxlength: 200, default: "" },
    // null for drafts built from a saved template: those are one block of text in `body`.
    sections: { type: sectionsSchema, default: null },
    footer: { type: String, maxlength: 1000, default: "" },
    body: { type: String, maxlength: 5000, default: "" },
    source: { type: String, enum: ["gemini", "template"], required: true },
    model: { type: String, maxlength: 80, default: "" },
    status: { type: String, enum: DRAFT_STATUSES, default: "draft" },
    guardFlags: { type: [{ type: String, maxlength: 200 }], default: [] },
    issueIds: { type: [String], default: [] },
    contactedAt: { type: Date },
    communicationId: { type: Schema.Types.ObjectId },
  },
  { timestamps: true },
);
// INDEX {auditId, createdAt:-1}: draft history of one audit, newest first (the last 20 are shown).
draftSchema.index({ auditId: 1, createdAt: -1 });
// INDEX {prospectId, createdAt:-1} and {leadId, createdAt:-1} (sparse): history on prospect and lead pages, data deletion.
draftSchema.index({ prospectId: 1, createdAt: -1 }, { sparse: true });
draftSchema.index({ leadId: 1, createdAt: -1 }, { sparse: true });

export type OutreachDraftDoc = InferSchemaType<typeof draftSchema>;
export const OutreachDraft = mongoose.models.OutreachDraft ?? mongoose.model("OutreachDraft", draftSchema);
