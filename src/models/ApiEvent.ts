import mongoose, { Schema, type InferSchemaType } from "mongoose";

// One outbound provider call recorded by this app (not the provider's own quota). Reason is short and redacted.
const apiEventSchema = new Schema(
  {
    provider: { type: String, required: true, enum: ["pagespeed", "gemini", "mongodb"] },
    ok: { type: Boolean, required: true },
    httpStatus: { type: Number },
    reason: { type: String, default: "", maxlength: 120 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
// INDEX {provider, createdAt:-1}: last success or failure per provider and recent counts.
apiEventSchema.index({ provider: 1, createdAt: -1 });
// INDEX createdAt TTL 30 days: bounds storage on Atlas Free; retention is documented.
apiEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 30 });

export type ApiEventDoc = InferSchemaType<typeof apiEventSchema>;
export const ApiEvent = mongoose.models.ApiEvent ?? mongoose.model("ApiEvent", apiEventSchema);
