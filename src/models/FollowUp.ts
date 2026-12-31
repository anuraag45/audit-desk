import mongoose, { Schema, type InferSchemaType } from "mongoose";

import { FOLLOW_UP_STATES, FOLLOW_UP_TYPES } from "@/lib/crm-constants";

export { FOLLOW_UP_STATES, FOLLOW_UP_TYPES };

// A reminder for the owner. Times are stored in UTC; `timeZone` (IANA) is how the owner entered and sees it.
// State machine: open -> done | cancelled. done and cancelled are final. Snooze and reschedule apply to open only.
const followUpSchema = new Schema(
  {
    dueAt: { type: Date, required: true },
    timeZone: { type: String, required: true, maxlength: 64 },
    type: { type: String, enum: FOLLOW_UP_TYPES, default: "email" },
    note: { type: String, maxlength: 500, default: "" },
    prospectId: { type: Schema.Types.ObjectId, ref: "Prospect" },
    leadId: { type: Schema.Types.ObjectId, ref: "Lead" },
    auditId: { type: Schema.Types.ObjectId, ref: "Audit" },
    state: { type: String, enum: FOLLOW_UP_STATES, default: "open" },
    completedAt: { type: Date },
    snoozedUntil: { type: Date },
    // snoozedUntil when set, otherwise dueAt. Stored so one index serves every view.
    effectiveDueAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: true } },
);
followUpSchema.pre("validate", function () {
  if (!this.prospectId && !this.leadId && !this.auditId) this.invalidate("prospectId", "A follow-up must link to a prospect, lead or audit");
});

// INDEX {state, effectiveDueAt}: Overdue, Today, Upcoming and Completed views and the notification sweep.
followUpSchema.index({ state: 1, effectiveDueAt: 1 });
// INDEX {prospectId, state}, {leadId, state}: follow-ups of one record and the "next follow-up" mirror.
followUpSchema.index({ prospectId: 1, state: 1 }, { sparse: true });
followUpSchema.index({ leadId: 1, state: 1 }, { sparse: true });

export type FollowUpDoc = InferSchemaType<typeof followUpSchema>;
export const FollowUp = mongoose.models.FollowUp ?? mongoose.model("FollowUp", followUpSchema);
