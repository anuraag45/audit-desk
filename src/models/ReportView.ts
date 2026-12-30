import mongoose, { Schema, type InferSchemaType } from "mongoose";

// Retention: rows expire 400 days after the first view of that day (TTL index below). Documented in docs/security.md.
export const REPORT_VIEW_TTL_SECONDS = 400 * 86_400;

// One row per audit, per UTC day, per daily visitor token. Repeat loads the same day raise `views` on the same row
// (one upsert), so storage is bounded by distinct visitors per day, not by page loads.
// `visitorHash` is a truncated HMAC of (UTC day, IP, user agent) with a key derived from AUTH_SECRET and it changes
// every day. No IP address, user agent or cookie id is stored.
const reportViewSchema = new Schema(
  {
    auditId: { type: Schema.Types.ObjectId, ref: "Audit", required: true },
    day: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    visitorHash: { type: String, required: true, match: /^[0-9a-f]{16}$/ },
    views: { type: Number, required: true, min: 1, default: 1 },
    at: { type: Date, required: true },
    lastAt: { type: Date, required: true },
  },
  { versionKey: false },
);

// INDEX {auditId, day, visitorHash} (unique): the upsert key; one row per visitor token per audit per day.
reportViewSchema.index({ auditId: 1, day: 1, visitorHash: 1 }, { unique: true });
// INDEX {auditId, at:-1}: the analytics panel of one audit.
reportViewSchema.index({ auditId: 1, at: -1 });
// INDEX at (TTL 400 days): retention.
reportViewSchema.index({ at: 1 }, { expireAfterSeconds: REPORT_VIEW_TTL_SECONDS });

export type ReportViewDoc = InferSchemaType<typeof reportViewSchema>;
export const ReportView = mongoose.models.ReportView ?? mongoose.model("ReportView", reportViewSchema);
