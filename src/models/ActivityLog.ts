import mongoose, { Schema, type InferSchemaType } from "mongoose";

// Short owner-facing history of sensitive or notable actions. Never stores request bodies or secrets.
const activitySchema = new Schema(
  {
    action: { type: String, required: true, maxlength: 60 },
    targetType: { type: String, default: "", maxlength: 40 },
    targetId: { type: String, default: "", maxlength: 40 },
    summary: { type: String, required: true, maxlength: 200 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
// INDEX createdAt desc with TTL 365 days: serves "recent activity" without an in-memory sort and
// bounds storage on Atlas Free. Retention is documented, not silent.
activitySchema.index({ createdAt: -1 }, { expireAfterSeconds: 60 * 60 * 24 * 365 });

export type ActivityLogDoc = InferSchemaType<typeof activitySchema>;
export const ActivityLog = mongoose.models.ActivityLog ?? mongoose.model("ActivityLog", activitySchema);
