import mongoose from "mongoose";
import { DEFAULT_TIME_ZONE, getAgencyTimeZone } from "@/lib/agency";
import { createNotification } from "@/lib/notifications";
import { addDays, formatDateKey, localDateParts, parseDateInput, parseTimeInput, startOfLocalDay, zonedTimeToUtc } from "@/lib/time-zone";
import { Audit } from "@/models/Audit";
import { FollowUp } from "@/models/FollowUp";
import { Lead } from "@/models/Lead";
import { Prospect } from "@/models/Prospect";
import { logCommunication, type Outcome } from "./communications";

const DAY = 86_400_000;
const oid = (v: unknown) => new mongoose.Types.ObjectId(String(v));

// "2026-03-08" + "09:30" + "America/New_York" -> the UTC instant. Null when the date or time is not real.
export function resolveWhen(date: string, time: string, timeZone: string): Date | null {
  const d = parseDateInput(date);
  const m = parseTimeInput(time);
  return d && m !== null ? zonedTimeToUtc(d, m, timeZone) : null;
}

// Keeps the denormalised "next follow-up" on the prospect and lead equal to the earliest open follow-up.
// Called by every function below that changes a follow-up, so the mirror cannot drift.
export async function recomputeNextFollowUp(links: { prospectId?: unknown; leadId?: unknown }) {
  for (const [key, Model, field] of [["prospectId", Prospect, "nextFollowUpAt"], ["leadId", Lead, "followUpAt"]] as const) {
    const id = links[key];
    if (!id) continue;
    const next = await FollowUp.findOne({ [key]: id, state: "open" }).sort({ effectiveDueAt: 1 }).select("effectiveDueAt").lean();
    await Model.updateOne({ _id: id }, next ? { $set: { [field]: next.effectiveDueAt } } : { $unset: { [field]: "" } });
  }
}

export type CreateFollowUp = { date: string; time: string; timeZone?: string; type: string; note: string; prospectId?: string; leadId?: string; auditId?: string };

export async function createFollowUp(input: CreateFollowUp): Promise<Outcome<{ id: string }>> {
  if (!input.prospectId && !input.leadId && !input.auditId) return { ok: false, status: 400, error: "Link the follow-up to a prospect, lead or audit." };
  const tz = input.timeZone ?? (await getAgencyTimeZone());
  const dueAt = resolveWhen(input.date, input.time, tz);
  if (!dueAt) return { ok: false, status: 400, error: "That date or time does not exist." };
  if (input.prospectId) {
    const p = await Prospect.findById(input.prospectId).select("status").lean();
    if (!p) return { ok: false, status: 404, error: "Prospect not found" };
    if (p.status === "do_not_contact") return { ok: false, status: 409, error: "This prospect is marked do not contact, so no follow-up can be scheduled." };
  }
  if (input.leadId && !(await Lead.exists({ _id: input.leadId }))) return { ok: false, status: 404, error: "Lead not found" };
  if (input.auditId && !(await Audit.exists({ _id: input.auditId }))) return { ok: false, status: 404, error: "Audit not found" };
  const doc = await FollowUp.create({
    dueAt,
    effectiveDueAt: dueAt,
    timeZone: tz,
    type: input.type,
    note: input.note,
    prospectId: input.prospectId,
    leadId: input.leadId,
    auditId: input.auditId,
  });
  await recomputeNextFollowUp(doc);
  return { ok: true, id: String(doc._id) };
}

export type FollowUpAction =
  | { action: "complete"; log?: string }
  | { action: "cancel" }
  | { action: "snooze"; days?: number; date?: string; time?: string; timeZone?: string }
  | { action: "reschedule"; date: string; time: string; timeZone?: string; note?: string; type?: string };

// The state machine. Only an open follow-up can change; done and cancelled are final (409).
export async function actOnFollowUp(id: string, act: FollowUpAction, now = new Date()): Promise<Outcome<{ state: string; effectiveDueAt: Date }>> {
  const fu = await FollowUp.findById(id).lean();
  if (!fu) return { ok: false, status: 404, error: "Not found" };
  if (fu.state !== "open") return { ok: false, status: 409, error: `This follow-up is already ${fu.state}.` };

  let set: Record<string, unknown>;
  let unset: Record<string, ""> | undefined;
  if (act.action === "complete") set = { state: "done", completedAt: now };
  else if (act.action === "cancel") set = { state: "cancelled" };
  else if (act.action === "snooze") {
    let until: Date | null;
    if (act.days) until = new Date(Math.max(now.getTime(), fu.effectiveDueAt.getTime()) + act.days * DAY);
    else until = resolveWhen(act.date ?? "", act.time ?? "", act.timeZone ?? fu.timeZone);
    if (!until) return { ok: false, status: 400, error: "That date or time does not exist." };
    if (until <= now || until <= fu.effectiveDueAt) return { ok: false, status: 400, error: "Snooze to a time later than it is now and later than the current due time." };
    set = { snoozedUntil: until, effectiveDueAt: until };
  } else {
    const tz = act.timeZone ?? fu.timeZone;
    const dueAt = resolveWhen(act.date, act.time, tz);
    if (!dueAt) return { ok: false, status: 400, error: "That date or time does not exist." };
    set = { dueAt, effectiveDueAt: dueAt, timeZone: tz, ...(act.note !== undefined ? { note: act.note } : {}), ...(act.type ? { type: act.type } : {}) };
    unset = { snoozedUntil: "" };
  }

  // The state filter makes two quick clicks safe: only one of them changes the record.
  const updated = await FollowUp.findOneAndUpdate({ _id: id, state: "open" }, { $set: set, ...(unset ? { $unset: unset } : {}) }, { returnDocument: "after" }).lean();
  if (!updated) return { ok: false, status: 409, error: "This follow-up was just changed. Reload and try again." };
  await recomputeNextFollowUp(updated);

  if (act.action === "complete" && act.log) {
    const target = updated.prospectId ? { entityType: "prospect" as const, entityId: String(updated.prospectId) } : updated.leadId ? { entityType: "lead" as const, entityId: String(updated.leadId) } : null;
    if (target) await logCommunication({ ...target, direction: "outbound", channel: "note", subject: `Follow-up done (${updated.type})`, body: act.log, at: now });
  }
  return { ok: true, state: updated.state as string, effectiveDueAt: updated.effectiveDueAt as Date };
}

export type FollowUpView = "overdue" | "today" | "upcoming" | "completed";

// Windows are disjoint so a follow-up appears in exactly one open view:
//  overdue   open, effective due before now
//  today     open, due from now to the end of today in the agency zone
//  upcoming  open, from the start of tomorrow to 30 days ahead
//  completed done within the last 90 days
export function viewFilter(view: FollowUpView, tz: string, now: Date): { filter: Record<string, unknown>; sort: 1 | -1 } {
  const today = localDateParts(now, tz);
  const tomorrow = startOfLocalDay(addDays(today, 1), tz);
  switch (view) {
    case "overdue":
      return { filter: { state: "open", effectiveDueAt: { $lt: now } }, sort: 1 };
    case "today":
      return { filter: { state: "open", effectiveDueAt: { $gte: now, $lt: tomorrow } }, sort: 1 };
    case "upcoming":
      return { filter: { state: "open", effectiveDueAt: { $gte: tomorrow, $lt: new Date(tomorrow.getTime() + 30 * DAY) } }, sort: 1 };
    case "completed":
      return { filter: { state: "done", completedAt: { $gte: new Date(now.getTime() - 90 * DAY) } }, sort: -1 };
  }
}

export type FollowUpRow = {
  id: string;
  type: string;
  note: string;
  state: string;
  effectiveDueAt: Date;
  dueAt: Date;
  snoozed: boolean;
  timeZone: string;
  completedAt: Date | null;
  link: { kind: "prospect" | "lead" | "audit"; id: string; label: string; href: string } | null;
};

async function describeLinks(rows: { prospectId?: unknown; leadId?: unknown; auditId?: unknown }[]) {
  const ids = (k: "prospectId" | "leadId" | "auditId") => [...new Set(rows.map((r) => r[k]).filter(Boolean).map(String))];
  const [prospects, leads, audits] = await Promise.all([
    Prospect.find({ _id: { $in: ids("prospectId") } }).select("businessName").lean(),
    Lead.find({ _id: { $in: ids("leadId") } }).select("businessName contactName").lean(),
    Audit.find({ _id: { $in: ids("auditId") } }).select("businessName").lean(),
  ]);
  return {
    prospect: new Map(prospects.map((p) => [String(p._id), p.businessName as string])),
    lead: new Map(leads.map((l) => [String(l._id), ((l.businessName || l.contactName) as string) || "Lead"])),
    audit: new Map(audits.map((a) => [String(a._id), a.businessName as string])),
  };
}

export async function listFollowUps(view: FollowUpView, page: number, pageSize: number, now = new Date(), tzOverride?: string) {
  const tz = tzOverride ?? (await getAgencyTimeZone());
  const { filter, sort } = viewFilter(view, tz, now);
  const order: Record<string, 1 | -1> = view === "completed" ? { completedAt: sort, _id: -1 } : { effectiveDueAt: sort, _id: 1 };
  const [docs, total] = await Promise.all([FollowUp.find(filter).sort(order).skip((page - 1) * pageSize).limit(pageSize).lean(), FollowUp.countDocuments(filter)]);
  const names = await describeLinks(docs);
  const items: FollowUpRow[] = docs.map((d) => {
    let link: FollowUpRow["link"] = null;
    if (d.prospectId) link = { kind: "prospect", id: String(d.prospectId), label: names.prospect.get(String(d.prospectId)) ?? "Prospect", href: `/dashboard/prospects/${d.prospectId}` };
    else if (d.leadId) link = { kind: "lead", id: String(d.leadId), label: names.lead.get(String(d.leadId)) ?? "Lead", href: `/dashboard/leads/${d.leadId}` };
    else if (d.auditId) link = { kind: "audit", id: String(d.auditId), label: names.audit.get(String(d.auditId)) ?? "Audit", href: `/dashboard/audits/${d.auditId}` };
    return {
      id: String(d._id),
      type: d.type as string,
      note: (d.note as string) ?? "",
      state: d.state as string,
      effectiveDueAt: d.effectiveDueAt as Date,
      dueAt: d.dueAt as Date,
      snoozed: !!d.snoozedUntil,
      timeZone: d.timeZone as string,
      completedAt: (d.completedAt as Date | undefined) ?? null,
      link,
    };
  });
  return { items, total, page, pageSize, tz };
}

export async function followUpCounts(now = new Date(), tzOverride?: string) {
  const tz = tzOverride ?? (await getAgencyTimeZone());
  const c = (v: FollowUpView) => FollowUp.countDocuments(viewFilter(v, tz, now).filter);
  const [overdue, today, upcoming, completed] = await Promise.all([c("overdue"), c("today"), c("upcoming"), c("completed")]);
  return { overdue, today, upcoming, completed };
}

// Count for the sidebar badge: open follow-ups that are overdue or due today (two cheap indexed counts).
export async function followUpBadgeCount(now = new Date(), tzOverride?: string): Promise<number> {
  const tz = tzOverride ?? (await getAgencyTimeZone());
  const c = (v: FollowUpView) => FollowUp.countDocuments(viewFilter(v, tz, now).filter);
  const [overdue, today] = await Promise.all([c("overdue"), c("today")]);
  return overdue + today;
}

// Next open follow-ups at or after now, for the Overview.
export async function nextFollowUps(limit: number, now = new Date()) {
  const docs = await FollowUp.find({ state: "open", effectiveDueAt: { $gte: now } }).sort({ effectiveDueAt: 1 }).limit(limit).lean();
  const names = await describeLinks(docs);
  return docs.map((d) => {
    const label = (d.prospectId && names.prospect.get(String(d.prospectId))) || (d.leadId && names.lead.get(String(d.leadId))) || (d.auditId && names.audit.get(String(d.auditId))) || "Follow-up";
    const href = d.prospectId ? `/dashboard/prospects/${d.prospectId}` : d.leadId ? `/dashboard/leads/${d.leadId}` : "/dashboard/follow-ups?view=upcoming";
    return { id: String(d._id), type: d.type as string, label, href, effectiveDueAt: d.effectiveDueAt as Date, timeZone: d.timeZone as string };
  });
}

// Lazy and bounded (50 per kind), called when the owner loads the follow-ups page or the shell polls.
//  follow_up_due      once per follow-up and due time: open and due within the next 24 h
//  follow_up_overdue  once per follow-up per UTC day while it stays overdue
// The unique dedupeKey in createNotification makes repeated calls harmless; a snooze or reschedule changes
// the due time, so it earns a fresh "due" notification.
export async function syncFollowUpNotifications(now = new Date()): Promise<number> {
  const soon = new Date(now.getTime() + DAY);
  const [due, overdue] = await Promise.all([
    FollowUp.find({ state: "open", effectiveDueAt: { $gte: now, $lte: soon } }).sort({ effectiveDueAt: 1 }).limit(50).lean(),
    FollowUp.find({ state: "open", effectiveDueAt: { $lt: now } }).sort({ effectiveDueAt: 1 }).limit(50).lean(),
  ]);
  const names = await describeLinks([...due, ...overdue]);
  const label = (d: (typeof due)[number]) => (d.prospectId && names.prospect.get(String(d.prospectId))) || (d.leadId && names.lead.get(String(d.leadId))) || (d.auditId && names.audit.get(String(d.auditId))) || "a record";
  const stamp = (d: Date, tz: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: tz }).format(d);
  let created = 0;
  for (const d of due) {
    const ok = await createNotification({
      type: "follow_up_due",
      title: `Follow-up due soon: ${label(d)}`,
      body: `Due ${stamp(d.effectiveDueAt as Date, d.timeZone as string)} (${d.timeZone}).`,
      href: "/dashboard/follow-ups?view=today",
      dedupeKey: `follow_up_due:${d._id}:${(d.effectiveDueAt as Date).toISOString()}`,
    });
    if (ok) created++;
  }
  const dayKey = formatDateKey(localDateParts(now, DEFAULT_TIME_ZONE));
  for (const d of overdue) {
    const ok = await createNotification({
      type: "follow_up_overdue",
      title: `Follow-up overdue: ${label(d)}`,
      body: `It was due ${stamp(d.effectiveDueAt as Date, d.timeZone as string)} (${d.timeZone}).`,
      href: "/dashboard/follow-ups?view=overdue",
      dedupeKey: `follow_up_overdue:${d._id}:${dayKey}`,
    });
    if (ok) created++;
  }
  return created;
}

// Cancel every open follow-up of a record (used when a prospect becomes do not contact).
export async function cancelOpenFollowUps(links: { prospectId?: unknown; leadId?: unknown }): Promise<number> {
  const key = links.prospectId ? { prospectId: oid(links.prospectId) } : links.leadId ? { leadId: oid(links.leadId) } : null;
  if (!key) return 0;
  const res = await FollowUp.updateMany({ ...key, state: "open" }, { $set: { state: "cancelled" } });
  await recomputeNextFollowUp(links);
  return res.modifiedCount;
}
