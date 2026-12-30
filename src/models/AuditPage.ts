import mongoose, { Schema, type InferSchemaType } from "mongoose";

// One page of a multi-page audit. Belongs to the audit and follows it (client data, no TTL).
// checks hold RichCheck results (validated by sanitizeRichChecks before saving), capped at 25.
const auditPageSchema = new Schema(
  {
    auditId: { type: Schema.Types.ObjectId, ref: "Audit", required: true },
    url: { type: String, required: true, maxlength: 2000 },
    normalizedUrl: { type: String, required: true, maxlength: 2000 },
    state: { type: String, enum: ["queued", "done", "skipped", "failed"], required: true },
    // Why the page was skipped or failed. Plain text built by the app.
    reason: { type: String, default: "", maxlength: 300 },
    httpStatus: { type: Number },
    depth: { type: Number, default: 0 },
    title: { type: String, maxlength: 300 },
    description: { type: String, maxlength: 500 },
    h1: { type: String, maxlength: 200 },
    h1Count: { type: Number },
    checks: { type: [Schema.Types.Mixed], default: [], validate: { validator: (v: unknown[]) => v.length <= 25, message: "checks is limited to 25 results" } },
    fetchedAt: { type: Date },
  },
  { timestamps: true },
);

// INDEX {auditId, normalizedUrl} (unique): one row per page, so a resumed run cannot duplicate a page.
auditPageSchema.index({ auditId: 1, normalizedUrl: 1 }, { unique: true });
// INDEX {auditId, state}: progress counts.
auditPageSchema.index({ auditId: 1, state: 1 });

export type AuditPageDoc = InferSchemaType<typeof auditPageSchema>;
export const AuditPage = mongoose.models.AuditPage ?? mongoose.model("AuditPage", auditPageSchema);
