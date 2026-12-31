import mongoose, { Schema, type InferSchemaType } from "mongoose";

// A recurring re-audit of one website (phase 3, spec R11). The target is the audit the schedule was created from;
// each run creates a NEW audit linked into the same history, never overwriting an old one.
//
// Timing honesty: nextRunAt is the START of the due local calendar day in `timeZone` (stored as a UTC instant).
// A daily cron (Vercel Hobby: once a day, "within the scheduled UTC hour") picks up what is due, so a run happens
// on or after that day, not at a precise time. See docs/scheduling.md.
export const SCHEDULE_FREQUENCIES = ["weekly", "monthly", "custom"] as const;
export const SCHEDULE_STATES = ["active", "paused", "cancelled"] as const;
export const SCHEDULE_RUN_STATUSES = ["success", "failed", "retrying", "never"] as const;
export const MAX_SCHEDULE_HISTORY = 20;

const historySchema = new Schema(
  {
    scheduledFor: { type: Date, required: true },
    at: { type: Date, required: true },
    status: { type: String, enum: ["success", "failed", "retry"], required: true },
    auditId: { type: Schema.Types.ObjectId },
    note: { type: String, default: "", maxlength: 200 },
    trigger: { type: String, enum: ["cron", "manual"], default: "cron" },
  },
  { _id: false },
);

const scheduledAuditSchema = new Schema(
  {
    auditId: { type: Schema.Types.ObjectId, ref: "Audit", required: true },
    frequency: { type: String, enum: SCHEDULE_FREQUENCIES, required: true },
    // 7 for weekly, 7 to 90 for custom, unused for monthly (kept for display).
    everyDays: { type: Number, min: 7, max: 90, default: 7 },
    // Local day of month of the first slot; monthly runs use it, clamped to the month length.
    anchorDay: { type: Number, min: 1, max: 31, default: 1 },
    timeZone: { type: String, required: true, default: "UTC", maxlength: 64 },
    state: { type: String, enum: SCHEDULE_STATES, default: "active" },
    nextRunAt: { type: Date, required: true },
    lastRunAt: { type: Date },
    lastStatus: { type: String, enum: SCHEDULE_RUN_STATUSES, default: "never" },
    retryCount: { type: Number, default: 0, min: 0 },
    maxRetries: { type: Number, default: 2, min: 0, max: 5 },
    lastError: { type: String, default: "", maxlength: 200 },
    // Claim lock: set while a run is in progress, so two overlapping invocations cannot run the same schedule.
    runningUntil: { type: Date },
    // Equals auditId while the schedule is live and is removed on cancel: a unique sparse index on it gives
    // "one live schedule per audit" (duplicate protection) without blocking a new schedule after a cancel.
    liveFor: { type: Schema.Types.ObjectId },
    history: { type: [historySchema], default: [] },
  },
  { timestamps: true },
);
// INDEX {state, nextRunAt}: the cron's "active and due" query.
scheduledAuditSchema.index({ state: 1, nextRunAt: 1 });
// INDEX {auditId}: schedules of an audit.
scheduledAuditSchema.index({ auditId: 1 });
// INDEX unique sparse {liveFor}: at most one live (active or paused) schedule per audit.
scheduledAuditSchema.index({ liveFor: 1 }, { unique: true, sparse: true });

export type ScheduledAuditDoc = InferSchemaType<typeof scheduledAuditSchema>;
export const ScheduledAudit = mongoose.models.ScheduledAudit ?? mongoose.model("ScheduledAudit", scheduledAuditSchema);
