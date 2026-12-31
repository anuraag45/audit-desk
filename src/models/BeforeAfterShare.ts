import crypto from "node:crypto";
import mongoose, { Schema, type InferSchemaType } from "mongoose";

// Public before/after page for two audits of one business. It has its OWN unguessable slug and its own
// on/off, expiry and revoke state, independent of the two audits' report links, so the owner can share the
// improvement story without exposing (or having to keep alive) the full reports.
// Only ids of audits are stored. The public page rebuilds everything from the audits at request time and
// never renders private notes, ids or audit slugs.
const beforeAfterSchema = new Schema(
  {
    slug: { type: String, required: true, unique: true, default: () => crypto.randomBytes(16).toString("base64url") },
    fromAuditId: { type: Schema.Types.ObjectId, ref: "Audit", required: true },
    toAuditId: { type: Schema.Types.ObjectId, ref: "Audit", required: true },
    // Same field names as Audit.share so lib/share.ts isPubliclyVisible decides visibility for both.
    enabled: { type: Boolean, default: true },
    expiresAt: { type: Date },
    revokedAt: { type: Date },
    regeneratedAt: { type: Date },
  },
  { timestamps: true },
);

// INDEX slug (unique): public lookup, and no two links share an address.
// INDEX {fromAuditId, toAuditId} (unique): one before/after link per pair of audits.
beforeAfterSchema.index({ fromAuditId: 1, toAuditId: 1 }, { unique: true });
// INDEX toAuditId: links shown on an audit.
beforeAfterSchema.index({ toAuditId: 1 });

export type BeforeAfterDoc = InferSchemaType<typeof beforeAfterSchema>;
export const BeforeAfterShare = mongoose.models.BeforeAfterShare ?? mongoose.model("BeforeAfterShare", beforeAfterSchema);
