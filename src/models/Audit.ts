import crypto from "node:crypto";
import mongoose, { Schema, type InferSchemaType } from "mongoose";

// One result of one check. "unknown" is a real state: it means we could not
// tell (fetch failed, JS-rendered page), and must never be treated as "fail".
const checkSchema = new Schema(
  {
    id: { type: String, required: true, enum: ["meta", "crawl", "schema", "speed", "contact"] },
    status: { type: String, required: true, enum: ["pass", "fail", "unknown"] },
    evidence: { type: String, default: "" },
    recommendation: { type: String, default: "" },
    service: { type: String, default: "" },
  },
  { _id: false },
);

const auditSchema = new Schema(
  {
    // 128 random bits (16 bytes) in base64url: unguessable, so the public
    // report URL /r/[slug] is safe to share without auth.
    slug: {
      type: String,
      required: true,
      unique: true,
      default: () => crypto.randomBytes(16).toString("base64url"),
    },
    url: { type: String, required: true },
    businessName: { type: String, required: true, trim: true },
    vertical: { type: String, required: true, default: "dental" },
    checks: { type: [checkSchema], default: [] },
    status: { type: String, enum: ["pending", "complete", "failed"], default: "pending" },
    // URL after redirects. The speed test and the report use this one.
    finalUrl: { type: String, default: "" },
    // Speed runs as a separate request (PageSpeed takes 10-30 s), so the audit is saved first.
    // This is separate from the speed check's own status: a failed speed run stays check "unknown".
    speedState: { type: String, enum: ["pending", "done", "failed"], default: "pending" },
    // robots.txt based AI crawler info (informational, not a check).
    aiCrawlers: { type: Schema.Types.Mixed, default: null },
    // Parts of the PageSpeed response kept for the later design pass. Only what PSI really
    // returned: screenshots and element rectangles. See src/lib/psi.ts.
    psi: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// INDEX slug (unique): public report lookup by slug, and guarantees no two audits share a link.
// INDEX createdAt desc: dashboard lists newest audits first without an in-memory sort.
auditSchema.index({ createdAt: -1 });

export type AuditDoc = InferSchemaType<typeof auditSchema>;
export const Audit = mongoose.models.Audit ?? mongoose.model("Audit", auditSchema);
