import mongoose, { Schema, type InferSchemaType } from "mongoose";

import { COMM_CHANNELS, COMM_DIRECTIONS, COMM_ENTITIES } from "@/lib/crm-constants";

export { COMM_CHANNELS, COMM_DIRECTIONS, COMM_ENTITIES };

// One recorded contact (or note) on a prospect or lead. The app never sends anything: every outbound
// entry is the owner recording what they did themselves.
const communicationSchema = new Schema(
  {
    entityType: { type: String, enum: COMM_ENTITIES, required: true },
    entityId: { type: Schema.Types.ObjectId, required: true },
    direction: { type: String, enum: COMM_DIRECTIONS, required: true },
    channel: { type: String, enum: COMM_CHANNELS, required: true },
    subject: { type: String, trim: true, maxlength: 200, default: "" },
    body: { type: String, maxlength: 5000, default: "" },
    at: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
// INDEX {entityType, entityId, at:-1}: the timeline of one prospect or lead, newest first.
communicationSchema.index({ entityType: 1, entityId: 1, at: -1 });
// INDEX at:-1: recent communications across everything.
communicationSchema.index({ at: -1 });

export type CommunicationDoc = InferSchemaType<typeof communicationSchema>;
export const Communication = mongoose.models.Communication ?? mongoose.model("Communication", communicationSchema);
