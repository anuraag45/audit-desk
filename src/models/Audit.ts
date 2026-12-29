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
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

// INDEX slug (unique): public report lookup by slug, and guarantees no two audits share a link.
// INDEX createdAt desc: dashboard lists newest audits first without an in-memory sort.
auditSchema.index({ createdAt: -1 });

export type AuditDoc = InferSchemaType<typeof auditSchema>;
export const Audit = mongoose.models.Audit ?? mongoose.model("Audit", auditSchema);
