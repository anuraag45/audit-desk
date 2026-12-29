import mongoose, { Schema, type InferSchemaType } from "mongoose";

export const LEAD_STATUSES = ["new", "contacted", "replied", "won", "lost"] as const;

const leadSchema = new Schema(
  {
    // Which audit this lead came from. Indexed below for "leads of this audit".
    auditId: { type: Schema.Types.ObjectId, ref: "Audit", required: true, index: true },
    contactName: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    status: { type: String, enum: LEAD_STATUSES, default: "new" },
    notes: { type: String, default: "" },
  },
  { timestamps: true },
);

// INDEX auditId: find the lead(s) for an audit (declared on the field above).
// INDEX {status, createdAt:-1}: pipeline view "all leads in status X, newest first" served by one index.
leadSchema.index({ status: 1, createdAt: -1 });

export type LeadDoc = InferSchemaType<typeof leadSchema>;
export const Lead = mongoose.models.Lead ?? mongoose.model("Lead", leadSchema);
