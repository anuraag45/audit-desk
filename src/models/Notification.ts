import mongoose, { Schema, type InferSchemaType } from "mongoose";

export const NOTIFICATION_TYPES = [
  "new_lead",
  "audit_complete",
  "audit_failed",
  "speed_failed",
  "gemini_failed",
  "report_expiring",
  "follow_up_due",
  "follow_up_overdue",
] as const;

const notificationSchema = new Schema(
  {
    type: { type: String, required: true, enum: NOTIFICATION_TYPES },
    title: { type: String, required: true, maxlength: 120 },
    body: { type: String, default: "", maxlength: 200 },
    // In-app path only (starts with "/"), never an external URL.
    href: { type: String, default: "", maxlength: 300 },
    // One notification per event: inserting the same key twice is a no-op for the caller.
    dedupeKey: { type: String },
    readAt: { type: Date },
    // Set when the notification is marked read; MongoDB then removes it 90 days later. Unread ones never expire.
    expireAt: { type: Date },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
// INDEX dedupeKey (unique, sparse): de-duplication. Sparse so notifications without a key are allowed.
notificationSchema.index({ dedupeKey: 1 }, { unique: true, sparse: true });
// INDEX {readAt, createdAt:-1}: unread count and the newest-first list.
notificationSchema.index({ readAt: 1, createdAt: -1 });
// INDEX expireAt (TTL, 0 s): removes read notifications at expireAt.
notificationSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

export type NotificationDoc = InferSchemaType<typeof notificationSchema>;
export const Notification = mongoose.models.Notification ?? mongoose.model("Notification", notificationSchema);
