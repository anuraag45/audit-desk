import mongoose, { Schema } from "mongoose";

const rateLimitSchema = new Schema(
  {
    key: { type: String, required: true, unique: true }, // e.g. "login:ip:1.2.3.4"
    count: { type: Number, required: true },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false },
);

// INDEX TTL on expiresAt (expireAfterSeconds: 0): Mongo deletes the row itself
// once the window ends, so we need no cleanup job. The TTL monitor runs about
// once a minute, so rate-limit.ts also checks expiresAt itself.
rateLimitSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RateLimit = mongoose.models.RateLimit ?? mongoose.model("RateLimit", rateLimitSchema);
