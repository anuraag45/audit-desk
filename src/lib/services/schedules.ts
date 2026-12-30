import { Types } from "mongoose";
import { logActivity } from "@/lib/activity";
import { redact } from "@/lib/api-events";
import { getAgencyTimeZone, isValidTimeZone } from "@/lib/agency";
import { afterFailure, firstSlot, missedPeriods, nextSlot, psiGuard, transition, type Action, type Frequency, type Rule } from "@/lib/audit-v2/schedule";
import { runAuditWithEvents } from "@/lib/audit-runner";
import { checkSpeed } from "@/lib/checks/speed";
import { getEnv } from "@/lib/env";
import { createNotification } from "@/lib/notifications";
import { extractPsiMetrics } from "@/lib/audit-v2/psi-metrics";
import { extractStoredPsi, fetchPsi } from "@/lib/psi";
import { recordApiEvent } from "@/lib/api-events";
import { lineageFor } from "@/lib/services/audits";
import { performanceScore } from "@/lib/speed-score";
import { localDateParts } from "@/lib/time-zone";
import { ApiEvent } from "@/models/ApiEvent";
import { Audit } from "@/models/Audit";
import { MAX_SCHEDULE_HISTORY, ScheduledAudit } from "@/models/ScheduledAudit";

/** At most this many schedules per invocation of the daily job. 3 x (audit + PageSpeed) stays well inside 300 s. */
export const MAX_PER_INVOCATION = 3;
/** The job stops starting new schedules after this long, leaving room for one more run to finish before 300 s. */
export const INVOCATION_BUDGET_MS = 150_000;
const LOCK_MS = 5 * 60_000;

type Row = {
  _id: Types.ObjectId;
  auditId: Types.ObjectId;
  frequency: Frequency;
  everyDays: number;
  anchorDay: number;
  timeZone: string;
  state: "active" | "paused" | "cancelled";
  nextRunAt: Date;
  lastRunAt?: Date;
  lastStatus: string;
  retryCount: number;
  maxRetries: number;
  lastError: string;
  runningUntil?: Date | null;
  history: { scheduledFor: Date; at: Date; status: string; auditId?: Types.ObjectId; note: string; trigger: string }[];
};

const rule = (r: Row): Rule => ({ frequency: r.frequency, everyDays: r.everyDays, anchorDay: r.anchorDay, timeZone: r.timeZone });

export type ScheduleView = {
  id: string;
  auditId: string;
  businessName: string;
  url: string;
  frequency: Frequency;
  everyDays: number;
  timeZone: string;
  state: string;
  nextRunAt: string;
  lastRunAt: string | null;
  lastStatus: string;
  retryCount: number;
  maxRetries: number;
  lastError: string;
  due: boolean;
  running: boolean;
  history: { scheduledFor: string; at: string; status: string; auditId: string | null; note: string; trigger: string }[];
};

export async function listSchedules(now = new Date()): Promise<ScheduleView[]> {
  const rows = await ScheduledAudit.find({}).sort({ state: 1, nextRunAt: 1 }).limit(200).lean<Row[]>();
  const audits = await Audit.find({ _id: { $in: rows.map((r) => r.auditId) } }).select("businessName url").lean<{ _id: Types.ObjectId; businessName: string; url: string }[]>();
  return rows.map((r) => {
    const a = audits.find((x) => String(x._id) === String(r.auditId));
    return {
      id: String(r._id),
      auditId: String(r.auditId),
      businessName: a?.businessName ?? "Audit not found",
      url: a?.url ?? "",
      frequency: r.frequency,
      everyDays: r.frequency === "weekly" ? 7 : r.everyDays,
      timeZone: r.timeZone,
      state: r.state,
      nextRunAt: r.nextRunAt.toISOString(),
      lastRunAt: r.lastRunAt ? r.lastRunAt.toISOString() : null,
      lastStatus: r.lastStatus,
      retryCount: r.retryCount,
      maxRetries: r.maxRetries,
      lastError: r.lastError,
      due: r.state === "active" && r.nextRunAt.getTime() <= now.getTime(),
      running: !!r.runningUntil && r.runningUntil.getTime() > now.getTime(),
      history: [...r.history].reverse().map((h) => ({ scheduledFor: h.scheduledFor.toISOString(), at: h.at.toISOString(), status: h.status, auditId: h.auditId ? String(h.auditId) : null, note: h.note, trigger: h.trigger })),
    };
  });
}

export type CreateInput = { auditId: string; frequency: Frequency; everyDays?: number; timeZone?: string };
export type CreateOutcome = { ok: true; id: string } | { ok: false; status: 404 | 409; error: string };

export async function createSchedule(input: CreateInput, now = new Date()): Promise<CreateOutcome> {
  const audit = await Audit.findById(input.auditId).select("competitorOf archivedAt status").lean<{ competitorOf?: unknown; archivedAt?: Date | null; status: string } | null>();
  if (!audit) return { ok: false, status: 404, error: "Not found" };
  if (audit.competitorOf) return { ok: false, status: 409, error: "Competitor audits cannot be scheduled." };
  if (audit.archivedAt) return { ok: false, status: 409, error: "Restore the audit before scheduling it." };
  if (audit.status !== "complete") return { ok: false, status: 409, error: "The audit has not finished yet." };
  const tz = input.timeZone && isValidTimeZone(input.timeZone) ? input.timeZone : await getAgencyTimeZone();
  const everyDays = input.frequency === "custom" ? (input.everyDays ?? 14) : 7;
  const base = { frequency: input.frequency, everyDays, timeZone: tz, anchorDay: 1 };
  const first = firstSlot(now, base);
  const anchorDay = localDateParts(first, tz).d;
  try {
    const doc = await ScheduledAudit.create({ auditId: input.auditId, liveFor: input.auditId, frequency: input.frequency, everyDays, anchorDay, timeZone: tz, nextRunAt: first });
    await logActivity({ action: "schedule.created", targetType: "audit", targetId: input.auditId, summary: `Scheduled ${input.frequency} re-audit` });
    return { ok: true, id: String(doc._id) };
  } catch (e) {
    if ((e as { code?: number }).code === 11000) return { ok: false, status: 409, error: "This audit already has a schedule. Pause, edit or cancel it first." };
    throw e;
  }
}

export type ChangeOutcome = { ok: true } | { ok: false; status: 404 | 409; error: string };

export async function applyAction(id: string, action: Action, now = new Date()): Promise<ChangeOutcome> {
  const row = await ScheduledAudit.findById(id).lean<Row | null>();
  if (!row) return { ok: false, status: 404, error: "Not found" };
  const next = transition(row.state, action);
  if (!next) return { ok: false, status: 409, error: `A ${row.state} schedule cannot be ${action === "cancel" ? "cancelled" : action + "d"}.` };
  const set: Record<string, unknown> = { state: next };
  const unset: Record<string, 1> = {};
  // Resuming never fires a stale run at once: an overdue slot moves to the next future one.
  if (action === "resume" && row.nextRunAt.getTime() <= now.getTime()) set.nextRunAt = nextSlot(row.nextRunAt, now, rule(row));
  if (action === "cancel") unset.liveFor = 1;
  const res = await ScheduledAudit.updateOne({ _id: id, state: row.state }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) });
  if (res.matchedCount === 0) return { ok: false, status: 409, error: "The schedule changed. Reload and try again." };
  await logActivity({ action: `schedule.${action}`, targetType: "audit", targetId: String(row.auditId), summary: `Schedule ${action}` });
  return { ok: true };
}

export async function editSchedule(id: string, patch: { frequency: Frequency; everyDays?: number; timeZone?: string }, now = new Date()): Promise<ChangeOutcome> {
  const row = await ScheduledAudit.findById(id).lean<Row | null>();
  if (!row) return { ok: false, status: 404, error: "Not found" };
  if (row.state === "cancelled") return { ok: false, status: 409, error: "A cancelled schedule cannot be edited. Create a new one." };
  const tz = patch.timeZone && isValidTimeZone(patch.timeZone) ? patch.timeZone : row.timeZone;
  const everyDays = patch.frequency === "custom" ? (patch.everyDays ?? row.everyDays) : 7;
  const base = { frequency: patch.frequency, everyDays, timeZone: tz, anchorDay: 1 };
  // A changed rule restarts the period from today, one period ahead.
  const first = firstSlot(now, base);
  await ScheduledAudit.updateOne({ _id: id }, { $set: { frequency: patch.frequency, everyDays, timeZone: tz, anchorDay: localDateParts(first, tz).d, nextRunAt: first, retryCount: 0 } });
  await logActivity({ action: "schedule.edited", targetType: "audit", targetId: String(row.auditId), summary: `Schedule changed to ${patch.frequency}` });
  return { ok: true };
}

// ---- Running ----

export type AuditResult = Awaited<ReturnType<typeof runAuditWithEvents>>;
export type Deps = {
  /** The same audit pipeline as the dashboard (3 requests through the safe fetcher). */
  audit: (url: string) => Promise<AuditResult>;
  /** PageSpeed for a created audit. Called only when the quota guard allows. */
  speed: (auditId: string) => Promise<void>;
  /** PageSpeed calls recorded by this app in the last 24 hours. */
  psiUsed: (now: Date) => Promise<number>;
  psiBudget: () => number;
};

async function runSpeed(auditId: string): Promise<void> {
  const audit = await Audit.findById(auditId);
  if (!audit) return;
  const apiKey = getEnv().PAGESPEED_API_KEY;
  const psi = await fetchPsi(audit.finalUrl || audit.url, { apiKey });
  const check = checkSpeed(psi);
  const stored = psi.ok ? extractStoredPsi(psi.json) : null;
  const metrics = psi.ok ? extractPsiMetrics(psi.json, "mobile") : null;
  const speedState = psi.ok && check.status !== "unknown" ? "done" : "failed";
  const speedScore = psi.ok ? performanceScore(psi.json) : undefined;
  await recordApiEvent({ provider: "pagespeed", ok: speedState === "done", reason: speedState === "done" ? "" : psi.ok ? "unreadable result" : psi.reason, secrets: [apiKey] });
  await applySpeed(auditId, check, speedState, { speedScore, stored, metrics });
}

async function applySpeed(auditId: string, check: { id: string; status: string }, speedState: string, extra: { speedScore?: number; stored?: unknown; metrics?: unknown }) {
  const audit = await Audit.findById(auditId).select("checks").lean<{ checks: { id: string; status: string }[] } | null>();
  if (!audit) return;
  const checksNow = audit.checks.map((c) => (c.id === "speed" ? check : c));
  const count = (st: string) => checksNow.filter((c) => c.status === st).length;
  await Audit.updateOne(
    { _id: auditId },
    { $set: { "checks.$[c]": check, speedState, passCount: count("pass"), failCount: count("fail"), unknownCount: count("unknown"), ...(extra.speedScore !== undefined ? { speedScore: extra.speedScore } : {}), ...(extra.stored ? { psi: extra.stored } : {}), ...(extra.metrics ? { psiMetrics: extra.metrics } : {}) } },
    { arrayFilters: [{ "c.id": "speed" }] },
  );
}

export const realDeps: Deps = {
  audit: (url) => runAuditWithEvents(url),
  speed: runSpeed,
  psiUsed: (now) => ApiEvent.countDocuments({ provider: "pagespeed", createdAt: { $gte: new Date(now.getTime() - 24 * 3600_000) } }),
  psiBudget: () => Number(process.env.PSI_DAILY_BUDGET) || 0,
};

export type RunOutcome = "success" | "duplicate" | "retry" | "failed" | "not_claimed";
export type RunReport = { scheduleId: string; outcome: RunOutcome; auditId?: string; note?: string };

const dayKey = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Runs one schedule slot. Safe to call twice for the same slot: the claim lock stops overlap, and the unique index
 * {scheduleId, scheduledFor} on Audit stops a second audit for a slot that already has one.
 * onlyDue = true for the cron (never runs a schedule before its day); the manual button may run an active one early.
 */
export async function runSchedule(id: string, opts: { trigger: "cron" | "manual"; onlyDue: boolean }, deps: Deps = realDeps, now = new Date()): Promise<RunReport> {
  const claimed = await ScheduledAudit.findOneAndUpdate(
    { _id: id, state: "active", ...(opts.onlyDue ? { nextRunAt: { $lte: now } } : {}), $or: [{ runningUntil: { $exists: false } }, { runningUntil: null }, { runningUntil: { $lte: now } }] },
    { $set: { runningUntil: new Date(now.getTime() + LOCK_MS) } },
    { returnDocument: "after" },
  ).lean<Row | null>();
  if (!claimed) return { scheduleId: id, outcome: "not_claimed" };

  const slot = claimed.nextRunAt;
  const r = rule(claimed);
  const finish = async (set: Record<string, unknown>, entry: Row["history"][number]) =>
    ScheduledAudit.updateOne({ _id: id }, { $set: { ...set, runningUntil: null }, $push: { history: { $each: [entry], $slice: -MAX_SCHEDULE_HISTORY } } });

  try {
    // Idempotency: this slot may already have its audit (job ran twice, or a crash after creating it).
    const existing = await Audit.findOne({ scheduleId: id, scheduledFor: slot }).select("_id").lean<{ _id: Types.ObjectId } | null>();
    let auditId = existing ? String(existing._id) : "";
    let note = existing ? "This slot already had an audit; none was created." : "";
    if (!existing) {
      const root = await Audit.findById(claimed.auditId).select("url businessName vertical").lean<{ url: string; businessName: string; vertical: string } | null>();
      if (!root) {
        // The audit was deleted (older versions left the schedule behind). Retrying cannot help and a notification
        // every period would only be noise, so the schedule is cancelled and the reason stays in its history.
        const gone = "The scheduled audit no longer exists. The schedule was cancelled.";
        await ScheduledAudit.updateOne(
          { _id: id },
          { $set: { state: "cancelled", lastRunAt: now, lastStatus: "failed", lastError: gone, runningUntil: null }, $unset: { liveFor: 1 }, $push: { history: { $each: [{ scheduledFor: slot, at: now, status: "failed", note: gone, trigger: opts.trigger }], $slice: -MAX_SCHEDULE_HISTORY } } },
        );
        return { scheduleId: id, outcome: "failed", note: gone };
      }
      const result = await deps.audit(root.url);
      const lineage = await lineageFor(root.url);
      try {
        const created = await Audit.create({ url: root.url, businessName: root.businessName, vertical: root.vertical, ...lineage, scheduleId: id, scheduledFor: slot, finalUrl: result.finalUrl, checks: result.checks, aiCrawlers: result.aiCrawlers, speedState: "pending", status: "complete" });
        auditId = String(created._id);
      } catch (e) {
        if ((e as { code?: number }).code !== 11000) throw e;
        const again = await Audit.findOne({ scheduleId: id, scheduledFor: slot }).select("_id").lean<{ _id: Types.ObjectId }>();
        auditId = again ? String(again._id) : "";
        note = "This slot already had an audit; none was created.";
      }
      if (auditId && !note) {
        const used = await deps.psiUsed(now);
        const guard = psiGuard(used, deps.psiBudget());
        if (guard.allowed) await deps.speed(auditId);
        else {
          note = `PageSpeed skipped by the quota guard (${used} calls recorded in 24 hours, limit ${guard.limit}).`;
          await applySpeed(auditId, { id: "speed", status: "unknown", evidence: `Not run by the schedule: this app's PageSpeed guard stopped at ${guard.limit} calls in 24 hours. Run the speed test from the audit page.`, recommendation: "", service: "Web development" } as never, "failed", {});
        }
        await createNotification({ type: "audit_complete", title: `Scheduled audit completed: ${root.businessName}`, href: `/dashboard/audits/${auditId}`, dedupeKey: `audit_complete:${auditId}` });
      }
    }
    const missed = missedPeriods(slot, now, r);
    if (missed > 0) note = `${note} ${missed} missed ${missed === 1 ? "period was" : "periods were"} skipped, no catch-up runs.`.trim();
    await finish(
      { lastRunAt: now, lastStatus: "success", retryCount: 0, lastError: "", nextRunAt: nextSlot(slot, now, r) },
      { scheduledFor: slot, at: now, status: "success", ...(auditId ? { auditId: new Types.ObjectId(auditId) } : {}), note: note.slice(0, 200), trigger: opts.trigger },
    );
    await logActivity({ action: "schedule.ran", targetType: "audit", targetId: String(claimed.auditId), summary: `Scheduled re-audit ran (${opts.trigger})` });
    return { scheduleId: id, outcome: existing ? "duplicate" : "success", auditId: auditId || undefined, note: note || undefined };
  } catch (err) {
    const reason = redact(err instanceof Error ? err.message : "unexpected error", [getEnvSafe("PAGESPEED_API_KEY")]).slice(0, 200);
    const f = afterFailure(claimed.retryCount, claimed.maxRetries);
    if (!f.final) {
      await finish({ lastRunAt: now, lastStatus: "retrying", retryCount: f.retryCount, lastError: reason }, { scheduledFor: slot, at: now, status: "retry", note: `Attempt ${claimed.retryCount + 1} failed: ${reason}`.slice(0, 200), trigger: opts.trigger });
      return { scheduleId: id, outcome: "retry", note: reason };
    }
    // Final failure: give up on this slot, move to the next one, and tell the owner once.
    await finish({ lastRunAt: now, lastStatus: "failed", retryCount: 0, lastError: reason, nextRunAt: nextSlot(slot, now, r) }, { scheduledFor: slot, at: now, status: "failed", note: `Gave up after ${claimed.maxRetries + 1} attempts: ${reason}`.slice(0, 200), trigger: opts.trigger });
    await createNotification({ type: "audit_failed", title: "Scheduled re-audit failed", body: `Gave up on the ${dayKey(slot)} run after ${claimed.maxRetries + 1} attempts. ${reason}`.slice(0, 200), href: "/dashboard/schedules", dedupeKey: `scheduled_audit_failed:${id}:${dayKey(slot)}` });
    return { scheduleId: id, outcome: "failed", note: reason };
  }
}

const getEnvSafe = (k: string) => process.env[k];

export type DueSummary = { due: number; processed: number; succeeded: number; duplicates: number; retrying: number; failed: number; skippedByBudget: number; remainingDue: number };

/**
 * The daily job. Bounded: at most MAX_PER_INVOCATION schedules, oldest slot first, and no new schedule is started
 * after INVOCATION_BUDGET_MS. What is left stays due and is picked up by the next invocation or the Run button.
 */
export async function runDue(deps: Deps = realDeps, now = new Date(), clock: () => number = Date.now): Promise<DueSummary> {
  const started = clock();
  const dueFilter = { state: "active", nextRunAt: { $lte: now } };
  const due = await ScheduledAudit.find(dueFilter).sort({ nextRunAt: 1 }).limit(MAX_PER_INVOCATION).select("_id").lean<{ _id: Types.ObjectId }[]>();
  const s: DueSummary = { due: due.length, processed: 0, succeeded: 0, duplicates: 0, retrying: 0, failed: 0, skippedByBudget: 0, remainingDue: 0 };
  for (const d of due) {
    if (clock() - started > INVOCATION_BUDGET_MS) {
      s.skippedByBudget++;
      continue;
    }
    const r = await runSchedule(String(d._id), { trigger: "cron", onlyDue: true }, deps, now);
    if (r.outcome === "not_claimed") continue;
    s.processed++;
    if (r.outcome === "success") s.succeeded++;
    else if (r.outcome === "duplicate") s.duplicates++;
    else if (r.outcome === "retry") s.retrying++;
    else if (r.outcome === "failed") s.failed++;
  }
  // Still due after this invocation: left over by the cap or the time budget, or waiting for a retry.
  s.remainingDue = await ScheduledAudit.countDocuments(dueFilter);
  return s;
}
