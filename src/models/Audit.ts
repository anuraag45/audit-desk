import crypto from "node:crypto";
import mongoose, { Schema, type InferSchemaType } from "mongoose";
import { normaliseUrl } from "@/lib/url-normalise";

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

    // ---- Phase 1 additions. Every field is optional or defaulted, so audits saved before this
    // change stay valid and keep their public report URL (absence of `share` means public). ----
    // Canonical form used for duplicate detection (src/lib/url-normalise.ts). Set on save;
    // legacy rows are backfilled by scripts/migrate-phase1.ts.
    normalizedUrl: { type: String },
    host: { type: String },
    // Soft delete: archived audits leave default lists and Overview counts but stay public if shared.
    archivedAt: { type: Date, default: null },
    // Owner-only notes. Never selected by the public report, screenshot or enquiry routes.
    privateNotes: { type: String, default: "", maxlength: 5000 },
    // Mobile PageSpeed performance score 0 to 100, only when PSI returned a number. Legacy audits: undefined.
    speedScore: { type: Number, min: 0, max: 100 },
    // Denormalised check counts for sorting and list rows. "unknown" is never counted as fail.
    passCount: { type: Number },
    failCount: { type: Number },
    unknownCount: { type: Number },
    // Re-audit history: previous audit of the same normalised URL and the first one of the chain.
    previousAuditId: { type: Schema.Types.ObjectId, ref: "Audit" },
    rootAuditId: { type: Schema.Types.ObjectId, ref: "Audit" },
    // Share state. enabled defaults to true so every existing report URL keeps working.
    share: {
      enabled: { type: Boolean, default: true },
      expiresAt: { type: Date },
      revokedAt: { type: Date },
      regeneratedAt: { type: Date },
    },
    // Phase 3 checks live here, not in `checks`, because checks[].id is an enum other code relies on.
    // Shape is defined by the phase 3 design; capped so a document cannot grow without bound.
    extended: {
      type: [Schema.Types.Mixed],
      default: [],
      validate: { validator: (v: unknown[]) => v.length <= 80, message: "extended is limited to 80 results" },
    },
    // When the extended checks last ran, and the Audit Desk score computed then. The score is NOT a
    // Lighthouse score. scoreVersion is stored so old results are never silently recomputed.
    extendedAt: { type: Date },
    scoreVersion: { type: String },
    auditScore: { type: Number, min: 0, max: 100 },
    coverage: { type: Number, min: 0, max: 1 },
    // Numbers extracted from the stored PageSpeed result, lab and field kept apart (src/lib/audit-v2/psi-metrics.ts).
    psiMetrics: { type: Schema.Types.Mixed },
    // Desktop PageSpeed numbers (same shape as psiMetrics, strategy "desktop"), from the Lighthouse route.
    psiMetricsDesktop: { type: Schema.Types.Mixed },

    // ---- Phase 3 part B. All optional. ----
    // Set on an audit created as a competitor of another audit (max 3 per audit, enforced in the route).
    competitorOf: { type: Schema.Types.ObjectId, ref: "Audit" },
    // Slot 1 to 3 of an active competitor. A unique partial index on {competitorOf, competitorSlot} makes the
    // cap of 3 race-safe: two simultaneous adds cannot both take the same slot. Unset when the competitor is removed.
    competitorSlot: { type: Number, min: 1, max: 3 },
    // Scheduled re-audits (service built later): idempotency key of one run of one schedule.
    scheduleId: { type: Schema.Types.ObjectId },
    scheduledFor: { type: Date },
  },
  { timestamps: { createdAt: true, updatedAt: true } },
);

// Keep derived fields in step on every save/create. Direct updateOne calls must set them explicitly.
auditSchema.pre("validate", function () {
  if (!this.normalizedUrl && this.url) {
    const n = normaliseUrl(this.url);
    if (n) {
      this.normalizedUrl = n;
      this.host = new URL(n).host;
    }
  }
  if (this.isNew || this.isModified("checks")) {
    const s = (st: string) => this.checks.filter((c) => c.status === st).length;
    this.passCount = s("pass");
    this.failCount = s("fail");
    this.unknownCount = s("unknown");
  }
});

// INDEX slug (unique): public report lookup by slug, and guarantees no two audits share a link.
// INDEX share.expiresAt (sparse): the bounded "report expiring soon" notification lookup.
auditSchema.index({ "share.expiresAt": 1 }, { sparse: true });
// INDEX createdAt desc: dashboard lists newest audits first without an in-memory sort.
auditSchema.index({ createdAt: -1 });
// INDEX {archivedAt, createdAt:-1}: default list and Overview (active audits, newest first).
auditSchema.index({ archivedAt: 1, createdAt: -1 });
// INDEX {normalizedUrl, createdAt:-1}: duplicate lookup and re-audit history for one site.
auditSchema.index({ normalizedUrl: 1, createdAt: -1 });
// INDEX {rootAuditId, createdAt:-1}: history chain on the audit detail page.
auditSchema.index({ rootAuditId: 1, createdAt: -1 });
// INDEX {status, createdAt:-1}: status filter plus date sort, and Overview status counts.
auditSchema.index({ status: 1, createdAt: -1 });
// INDEX speedScore, failCount: metric sorts on the audits list.
auditSchema.index({ speedScore: 1 });
auditSchema.index({ failCount: 1 });
// INDEX {competitorOf} (sparse): competitors of one audit.
auditSchema.index({ competitorOf: 1 }, { sparse: true });
// INDEX unique partial {competitorOf, competitorSlot}: at most 3 active competitors per audit, enforced by the database.
auditSchema.index({ competitorOf: 1, competitorSlot: 1 }, { unique: true, partialFilterExpression: { competitorSlot: { $exists: true } } });
// INDEX unique partial {scheduleId, scheduledFor}: a schedule can create at most one audit per due time.
auditSchema.index({ scheduleId: 1, scheduledFor: 1 }, { unique: true, partialFilterExpression: { scheduleId: { $exists: true }, scheduledFor: { $exists: true } } });

export type AuditDoc = InferSchemaType<typeof auditSchema>;
export const Audit = mongoose.models.Audit ?? mongoose.model("Audit", auditSchema);
