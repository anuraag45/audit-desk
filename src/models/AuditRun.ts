import mongoose, { Schema, type InferSchemaType } from "mongoose";

// State of one multi-page crawl for one audit, so a request that cannot finish can be resumed from the
// database (no queue service, no background worker). All arrays are capped by crawl.ts and by validators here.
const auditRunSchema = new Schema(
  {
    auditId: { type: Schema.Types.ObjectId, ref: "Audit", required: true },
    mode: { type: String, enum: ["homepage", "selected", "crawl"], required: true },
    // Origin of the audited site (scheme://host[:port]); every page must match it after www normalisation.
    origin: { type: String, required: true },
    limits: {
      maxPages: { type: Number, required: true, min: 1, max: 10 },
      maxDepth: { type: Number, required: true, min: 0, max: 3 },
      concurrency: { type: Number, required: true, min: 1, max: 3 },
    },
    queue: {
      type: [new Schema({ url: { type: String, required: true }, depth: { type: Number, required: true } }, { _id: false })],
      default: [],
      validate: { validator: (v: unknown[]) => v.length <= 50, message: "queue is limited to 50 urls" },
    },
    visited: { type: [String], default: [], validate: { validator: (v: unknown[]) => v.length <= 200, message: "visited is limited to 200 urls" } },
    robots: {
      fetchedAt: { type: Date },
      // ok: rules read. missing: 4xx, nothing restricted (RFC 9309). unreachable: 5xx or network, only the homepage is read.
      state: { type: String, enum: ["pending", "ok", "missing", "unreachable"], default: "pending" },
      crawlDelaySec: { type: Number },
    },
    sitemapDone: { type: Boolean, default: false },
    // Pages fetched so far (done or failed). Skipped pages do not count toward the limit.
    fetched: { type: Number, default: 0 },
    // Links seen but not followed, counted only (off-site, forbidden, over limits).
    offSite: { type: Number, default: 0 },
    forbidden: { type: Number, default: 0 },
    queueTruncated: { type: Boolean, default: false },
    state: { type: String, enum: ["idle", "running", "done", "failed"], default: "idle" },
    startedAt: { type: Date },
    // Two overlapping run requests must not process the same page: claimed with findOneAndUpdate.
    lockedUntil: { type: Date },
    lastError: { type: String, maxlength: 200 },
  },
  { timestamps: true },
);

// INDEX auditId (unique): one run per audit; lookup by audit.
auditRunSchema.index({ auditId: 1 }, { unique: true });

export type AuditRunDoc = InferSchemaType<typeof auditRunSchema>;
export const AuditRun = mongoose.models.AuditRun ?? mongoose.model("AuditRun", auditRunSchema);
