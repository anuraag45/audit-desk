import { logActivity } from "@/lib/activity";
import { Audit } from "@/models/Audit";
import { Communication } from "@/models/Communication";
import { FollowUp } from "@/models/FollowUp";
import { LEAD_STATUSES, STATUS_LABELS, statusLabel, type LeadStatus } from "@/lib/crm-constants";
import { Lead } from "@/models/Lead";
import { Prospect } from "@/models/Prospect";
import type { Outcome } from "./communications";
import { recomputeNextFollowUp } from "./followups";

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const HISTORY_CAP = 100;

export { STATUS_LABELS, statusLabel };

type LeanLead = Record<string, unknown> & { _id: unknown; createdAt: Date; updatedAt: Date };

// One shape for every view. Old documents lack the phase 2 fields; they read as an enquiry with no value.
export function presentLead(l: LeanLead, extra: { auditName?: string | null; slug?: string | null } = {}) {
  return {
    id: String(l._id),
    source: (l.source as string | undefined) ?? "enquiry",
    auditId: l.auditId ? String(l.auditId) : null,
    auditName: extra.auditName ?? null,
    slug: extra.slug ?? null,
    prospectId: l.prospectId ? String(l.prospectId) : null,
    businessName: (l.businessName as string | undefined) || extra.auditName || "",
    contactName: (l.contactName as string) ?? "",
    email: (l.email as string) ?? "",
    phone: (l.phone as string | undefined) ?? "",
    whatsapp: (l.whatsapp as string | undefined) ?? "",
    checkIds: (l.checkIds as string[]) ?? [],
    status: l.status as string,
    notes: (l.notes as string) ?? "",
    dealValue: (l.dealValue as number | undefined) ?? null,
    currency: (l.currency as string | undefined) ?? "",
    owner: (l.owner as string | undefined) ?? "",
    followUpAt: (l.followUpAt as Date | undefined) ?? null,
    lastContactedAt: (l.lastContactedAt as Date | undefined) ?? null,
    archived: !!l.archivedAt,
    mergedIntoId: l.mergedIntoId ? String(l.mergedIntoId) : null,
    createdAt: l.createdAt,
    updatedAt: l.updatedAt,
  };
}
export type PresentedLead = ReturnType<typeof presentLead>;

export type LeadListFilter = { status?: string; source?: string; archived: "active" | "archived" | "all"; hasValue?: "yes"; q: string; limit: number };

export async function listLeads(f: LeadListFilter) {
  const and: Record<string, unknown>[] = [];
  if (f.status) and.push({ status: f.status });
  if (f.source) and.push(f.source === "enquiry" ? { $or: [{ source: "enquiry" }, { source: { $exists: false } }] } : { source: f.source });
  if (f.archived === "active") and.push({ archivedAt: null });
  if (f.archived === "archived") and.push({ archivedAt: { $ne: null } });
  if (f.hasValue) and.push({ dealValue: { $gt: 0 } });
  if (f.q) {
    const re = new RegExp(escapeRegex(f.q), "i");
    and.push({ $or: ["businessName", "contactName", "email", "phone"].map((k) => ({ [k]: re })) });
  }
  const leads = await Lead.find(and.length ? { $and: and } : {}).sort({ createdAt: -1, _id: -1 }).limit(f.limit).lean();
  const audits = await Audit.find({ _id: { $in: leads.map((l) => l.auditId).filter(Boolean) } }).select("businessName slug").lean();
  const byId = new Map(audits.map((a) => [String(a._id), a]));
  return leads.map((l) => {
    const a = l.auditId ? byId.get(String(l.auditId)) : undefined;
    return presentLead(l, { auditName: (a?.businessName as string | undefined) ?? null, slug: (a?.slug as string | undefined) ?? null });
  });
}

export async function getLead(id: string) {
  const l = await Lead.findById(id).lean();
  if (!l) return null;
  const auditIds = [l.auditId, ...(l.linkedAuditIds ?? [])].filter(Boolean);
  const [audits, prospect] = await Promise.all([
    Audit.find({ _id: { $in: auditIds } }).select("businessName url slug createdAt").lean(),
    l.prospectId ? Prospect.findById(l.prospectId).select("businessName").lean() : null,
  ]);
  const main = audits.find((a) => String(a._id) === String(l.auditId));
  return {
    ...presentLead(l, { auditName: (main?.businessName as string | undefined) ?? null, slug: (main?.slug as string | undefined) ?? null }),
    prospectName: (prospect?.businessName as string | undefined) ?? null,
    audits: audits.map((a) => ({ id: String(a._id), businessName: a.businessName as string, url: a.url as string, slug: a.slug as string })),
    // History as stored. An older lead has none; the page then shows only its creation.
    statusHistory: ((l.statusHistory ?? []) as { status: string; at: Date; note?: string }[]).map((h) => ({ status: h.status, at: h.at, note: h.note ?? "" })),
  };
}

export async function createManualLead(input: {
  businessName?: string; contactName?: string; email?: string; phone?: string; whatsapp?: string; notes?: string;
  dealValue?: number; currency?: string; owner?: string; auditId?: string; status?: LeadStatus;
}): Promise<Outcome<{ id: string }>> {
  if (input.auditId && !(await Audit.exists({ _id: input.auditId }))) return { ok: false, status: 404, error: "Audit not found" };
  const status = input.status ?? "new";
  const lead = await Lead.create({ ...input, source: "manual", status, statusHistory: [{ status, at: new Date(), note: "Added manually" }] });
  await logActivity({ action: "lead.created", targetType: "lead", targetId: String(lead._id), summary: `Added lead ${input.businessName || input.contactName} manually` });
  return { ok: true, id: String(lead._id) };
}

export type LeadPatch = Partial<{
  status: LeadStatus; statusNote: string; notes: string; businessName: string; contactName: string; email: string; phone: string; whatsapp: string;
  dealValue: number | null; currency: string; owner: string; archived: boolean;
}>;

// Updates a lead. A status change appends to statusHistory (newest last, capped) and sets lastContactedAt
// when the lead moves to contacted. A lead saved before phase 2 has no history; its first change creates it.
export async function updateLead(id: string, patch: LeadPatch): Promise<Outcome<{ lead: PresentedLead }>> {
  const cur = await Lead.findById(id).lean();
  if (!cur) return { ok: false, status: 404, error: "Not found" };
  if (cur.mergedIntoId && patch.archived === false) return { ok: false, status: 409, error: "This lead was merged into another lead and cannot be restored." };
  // The name and email of an enquiry are what the visitor typed in the public form; they stay as submitted.
  if ((cur.source ?? "enquiry") === "enquiry" && (patch.email !== undefined || patch.contactName !== undefined)) {
    return { ok: false, status: 400, error: "The name and email of an enquiry cannot be edited." };
  }
  const { status, statusNote, archived, dealValue, ...rest } = patch;
  const set: Record<string, unknown> = { ...rest };
  const unset: Record<string, ""> = {};
  const update: Record<string, unknown> = {};
  const now = new Date();

  if (dealValue === null) unset.dealValue = "";
  else if (dealValue !== undefined) set.dealValue = dealValue;
  const nextCurrency = patch.currency !== undefined ? patch.currency : cur.currency;
  const nextValue = dealValue === undefined ? cur.dealValue : dealValue;
  if (nextValue != null && !nextCurrency) return { ok: false, status: 400, error: "Choose a currency for the deal value." };
  if (patch.currency === "") {
    delete set.currency;
    unset.currency = "";
  }
  if (archived === true) set.archivedAt = now;
  if (archived === false) unset.archivedAt = "";
  if (status && status !== cur.status) {
    set.status = status;
    if (status === "contacted") set.lastContactedAt = now;
    update.$push = { statusHistory: { $each: [{ status, at: now, note: statusNote ?? "" }], $slice: -HISTORY_CAP } };
  } else if (status) {
    set.status = status; // same value: harmless, keeps the legacy PATCH behaviour of echoing the status
  }
  update.$set = set;
  if (Object.keys(unset).length) update.$unset = unset;
  const lead = await Lead.findByIdAndUpdate(id, update, { returnDocument: "after", runValidators: true }).lean();
  if (!lead) return { ok: false, status: 404, error: "Not found" };
  if (archived !== undefined) await logActivity({ action: archived ? "lead.archived" : "lead.restored", targetType: "lead", targetId: id, summary: `${archived ? "Archived" : "Restored"} lead ${lead.businessName || lead.contactName}` });
  if (status && status !== cur.status) await logActivity({ action: "lead.status", targetType: "lead", targetId: id, summary: `Lead ${lead.businessName || lead.contactName}: ${statusLabel(cur.status as string)} to ${statusLabel(status)}` });
  return { ok: true, lead: presentLead(lead) };
}

export async function deleteLead(id: string, confirmName: string): Promise<Outcome<object>> {
  const l = await Lead.findById(id).select("businessName contactName archivedAt prospectId").lean();
  if (!l) return { ok: false, status: 404, error: "Not found" };
  if (!l.archivedAt) return { ok: false, status: 409, error: "Archive this lead before deleting it permanently." };
  const name = ((l.businessName || l.contactName) as string) || "";
  if (!name || confirmName.trim() !== name) return { ok: false, status: 400, error: "The name you typed does not match." };
  const [comms, fus, merged] = await Promise.all([
    Communication.countDocuments({ entityType: "lead", entityId: id }),
    FollowUp.countDocuments({ leadId: id }),
    Lead.countDocuments({ mergedIntoId: id }),
  ]);
  if (comms > 0 || fus > 0 || merged > 0) {
    return { ok: false, status: 409, error: `This lead still has ${comms} communication${comms === 1 ? "" : "s"}, ${fus} follow-up${fus === 1 ? "" : "s"} and ${merged} merged lead${merged === 1 ? "" : "s"}. Keep it archived to preserve the history.` };
  }
  // The prospect it came from becomes convertible again.
  if (l.prospectId) await Prospect.updateOne({ _id: l.prospectId, leadId: l._id }, { $unset: { leadId: "" }, $set: { status: "interested" } });
  await Lead.deleteOne({ _id: id });
  await logActivity({ action: "lead.deleted", targetType: "lead", targetId: id, summary: `Deleted lead ${name}` });
  return { ok: true };
}

// ---- summaries (never add values of different currencies together) ----
export const OPEN_STATUSES: LeadStatus[] = ["new", "contacted", "replied", "qualified", "proposal_sent", "negotiation"];

export async function leadSummary() {
  const rows = await Lead.aggregate<{ _id: { status: string; currency: string | null }; n: number; value: number }>([
    { $match: { archivedAt: null } },
    { $group: { _id: { status: "$status", currency: { $ifNull: ["$currency", null] } }, n: { $sum: 1 }, value: { $sum: { $ifNull: ["$dealValue", 0] } } } },
  ]);
  const counts: Record<string, number> = Object.fromEntries(LEAD_STATUSES.map((s) => [s, 0]));
  const open = new Map<string, number>();
  const won = new Map<string, number>();
  for (const r of rows) {
    counts[r._id.status] = (counts[r._id.status] ?? 0) + r.n;
    const cur = r._id.currency;
    if (!cur || !r.value) continue;
    if (r._id.status === "won") won.set(cur, (won.get(cur) ?? 0) + r.value);
    else if ((OPEN_STATUSES as string[]).includes(r._id.status)) open.set(cur, (open.get(cur) ?? 0) + r.value);
  }
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const denominator = total - (counts.new ?? 0);
  return {
    counts,
    total,
    openValue: [...open].map(([currency, value]) => ({ currency, value })),
    wonValue: [...won].map(([currency, value]) => ({ currency, value })),
    conversion: { won: counts.won ?? 0, denominator },
  };
}

// ---- merge ----
type MergeField = { field: string; target: unknown; source: unknown; result: unknown };

export async function mergeLeads(input: { targetId: string; sourceId: string; keepValueFrom?: "target" | "source"; preview: boolean }): Promise<Outcome<{ fields: MergeField[]; moves: { communications: number; followUps: number; audits: number }; needsValueChoice: boolean }>> {
  const [t, s] = await Promise.all([Lead.findById(input.targetId).lean(), Lead.findById(input.sourceId).lean()]);
  if (!t || !s) return { ok: false, status: 404, error: "Lead not found" };
  if (t.mergedIntoId || s.mergedIntoId) return { ok: false, status: 409, error: "A lead that was already merged cannot be merged again." };
  if (t.archivedAt) return { ok: false, status: 409, error: "Restore the target lead before merging into it." };

  const tVal = t.dealValue as number | undefined;
  const sVal = s.dealValue as number | undefined;
  const sameCurrency = (t.currency ?? "") === (s.currency ?? "");
  const conflict = tVal != null && sVal != null && !sameCurrency;
  if (conflict && !input.keepValueFrom && !input.preview) {
    return { ok: false, status: 409, error: `The leads have deal values in different currencies (${t.currency} and ${s.currency}). Choose which value to keep.` };
  }
  const takeSourceValue = conflict ? input.keepValueFrom === "source" : tVal == null && sVal != null;
  const fill = (k: string) => ((t as Record<string, unknown>)[k] ? (t as Record<string, unknown>)[k] : (s as Record<string, unknown>)[k]);
  const fields: MergeField[] = [
    ...(["businessName", "contactName", "email", "phone", "whatsapp", "owner"] as const).map((k) => ({ field: k, target: t[k] ?? "", source: s[k] ?? "", result: fill(k) ?? "" })),
    { field: "dealValue", target: tVal != null ? `${tVal} ${t.currency ?? ""}`.trim() : "", source: sVal != null ? `${sVal} ${s.currency ?? ""}`.trim() : "", result: takeSourceValue ? `${sVal} ${s.currency ?? ""}`.trim() : tVal != null ? `${tVal} ${t.currency ?? ""}`.trim() : "" },
    { field: "status", target: t.status, source: s.status, result: t.status },
  ];

  const [communications, followUps] = await Promise.all([
    Communication.countDocuments({ entityType: "lead", entityId: s._id }),
    FollowUp.countDocuments({ leadId: s._id }),
  ]);
  const extraAudits = [s.auditId, ...(s.linkedAuditIds ?? [])].filter((a) => a && String(a) !== String(t.auditId) && !(t.linkedAuditIds ?? []).some((x: unknown) => String(x) === String(a)));
  const moves = { communications, followUps, audits: extraAudits.length };
  // A preview still works when the currencies differ; it tells the owner a choice is needed before merging.
  if (input.preview) return { ok: true, fields, moves, needsValueChoice: conflict && !input.keepValueFrom };
  if ((t.linkedAuditIds?.length ?? 0) + extraAudits.length > 20) return { ok: false, status: 409, error: "The merged lead would link more than 20 audits." };

  // Claim the source first (only if nobody merged it meanwhile), then move its records. Nothing is deleted.
  const claim = await Lead.updateOne({ _id: s._id, mergedIntoId: { $exists: false } }, { $set: { mergedIntoId: t._id, archivedAt: new Date() } });
  if (claim.modifiedCount !== 1) return { ok: false, status: 409, error: "This lead was just merged. Reload and try again." };

  const day = new Date().toISOString().slice(0, 10);
  const mergedNotes = s.notes ? `${t.notes ? `${t.notes}\n\n` : ""}Merged from ${(s.businessName || s.contactName || "another lead") as string} on ${day}:\n${s.notes}` : (t.notes ?? "");
  const set: Record<string, unknown> = { notes: String(mergedNotes).slice(0, 2000) };
  for (const k of ["businessName", "contactName", "email", "phone", "whatsapp", "owner"]) {
    if (!(t as Record<string, unknown>)[k] && (s as Record<string, unknown>)[k]) set[k] = (s as Record<string, unknown>)[k];
  }
  if (takeSourceValue) {
    set.dealValue = sVal;
    set.currency = s.currency;
  }
  if (!t.prospectId && s.prospectId) set.prospectId = s.prospectId;
  if (s.lastContactedAt && (!t.lastContactedAt || s.lastContactedAt > t.lastContactedAt)) set.lastContactedAt = s.lastContactedAt;
  await Lead.updateOne({ _id: t._id }, { $set: set, ...(extraAudits.length ? { $addToSet: { linkedAuditIds: { $each: extraAudits } } } : {}) });
  await Promise.all([
    Communication.updateMany({ entityType: "lead", entityId: s._id }, { $set: { entityId: t._id } }),
    FollowUp.updateMany({ leadId: s._id }, { $set: { leadId: t._id } }),
    // A prospect that pointed at the source now points at the target.
    s.prospectId ? Prospect.updateOne({ _id: s.prospectId, leadId: s._id }, { $set: { leadId: t._id } }) : Promise.resolve(),
  ]);
  await Lead.updateOne({ _id: s._id }, { $unset: { followUpAt: "" } });
  await recomputeNextFollowUp({ leadId: t._id });
  await logActivity({ action: "lead.merged", targetType: "lead", targetId: String(t._id), summary: `Merged lead ${(s.businessName || s.contactName) as string} into ${(t.businessName || t.contactName) as string}` });
  return { ok: true, fields, moves, needsValueChoice: false };
}
