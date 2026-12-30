import mongoose, { Schema, type InferSchemaType } from "mongoose";

export const SUPPRESSION_TYPES = ["email", "domain"] as const;
export const SUPPRESSION_REASONS = ["opted_out", "bounced", "requested_deletion", "manual"] as const;

// "Do not contact" list. `value` is a lower-case email or a bare domain (no scheme, no www.). After a data
// deletion the value is `sha256:<hex>` of the lower-case email, so the person is not re-added but the address
// is not kept. Lookups check the plain and the hashed form (src/lib/services/suppression.ts).
const suppressionSchema = new Schema(
  {
    type: { type: String, enum: SUPPRESSION_TYPES, required: true },
    value: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    reason: { type: String, enum: SUPPRESSION_REASONS, default: "manual" },
    source: { type: String, trim: true, maxlength: 80, default: "" },
    note: { type: String, trim: true, maxlength: 300, default: "" },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
// INDEX {type, value} (unique): one entry per address or domain, and the lookup used at every enforcement point.
suppressionSchema.index({ type: 1, value: 1 }, { unique: true });
// INDEX createdAt:-1: the newest-first list on the suppression page.
suppressionSchema.index({ createdAt: -1 });

export type SuppressionDoc = InferSchemaType<typeof suppressionSchema>;
export const Suppression = mongoose.models.Suppression ?? mongoose.model("Suppression", suppressionSchema);
