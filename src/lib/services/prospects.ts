import type { PipelineStage } from "mongoose";
import { logActivity } from "@/lib/activity";
import { normaliseUrl } from "@/lib/url-normalise";
import { Audit } from "@/models/Audit";
import { Communication } from "@/models/Communication";
import { FollowUp } from "@/models/FollowUp";
import { Lead } from "@/models/Lead";
import { Prospect } from "@/models/Prospect";
import type { ProspectListQuery } from "@/lib/schemas-crm";
import { cancelOpenFollowUps } from "./followups";
import type { Outcome } from "./communications";

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const digits = (s: string) => s.replace(/\D/g, "");

// Host of the normalised website, or "" when there is no usable website. Accepts "example.com" without a scheme.
export function domainOf(website: string | undefined): string {
  const w = (website ?? "").trim();
  if (!w) return "";
  const norm = normaliseUrl(/^[a-z][a-z0-9+.-]*:\/\//i.test(w) ? w : `https://${w}`);
  return norm ? new URL(norm).host : "";
}

export type Duplicate = { kind: "email" | "domain" | "phone"; existing: { id: string; businessName: string; archived: boolean } };

// Exact email or domain match, or the same last 9 digits of a phone number. Archived prospects count too,
// because creating a second record next to an archived one is how duplicates sneak in.
export async function findDuplicates(c: { email?: string; domain?: string; phone?: string }, excludeId?: string): Promise<Duplicate[]> {
  const out: Duplicate[] = [];
  const skip = excludeId ? { _id: { $ne: excludeId } } : {};
  const pick = (p: { _id: unknown; businessName?: unknown; archivedAt?: unknown }, kind: Duplicate["kind"]) =>
    out.push({ kind, existing: { id: String(p._id), businessName: p.businessName as string, archived: !!p.archivedAt } });
  if (c.email) {
    const p = await Prospect.findOne({ ...skip, email: c.email }).select("businessName archivedAt").lean();
    if (p) pick(p, "email");
  }
  if (c.domain) {
    const p = await Prospect.findOne({ ...skip, domain: c.domain }).select("businessName archivedAt").lean();
    if (p) pick(p, "domain");
  }
  const d = digits(c.phone ?? "");
  if (d.length >= 9) {
    const tail = d.slice(-9);
    // Phones are free text, so compare digits only. Bounded to prospects that have a phone at all.
    const candidates = await Prospect.find({ ...skip, phone: { $gt: "" } }).select("businessName archivedAt phone").limit(5000).lean();
    const hit = candidates.find((p) => digits(p.phone as string).slice(-9) === tail);
    if (hit) pick(hit, "phone");
  }
  return out;
}

export type ProspectInput = Partial<{
  businessName: string;
  website: string;
  contactName: string;
  email: string;
  phone: string;
  whatsapp: string;
  city: string;
  country: string;
  industry: string;
  source: string;
  status: string;
  priority: string;
  tags: string[];
  notes: string;
  estimatedValue: number | null;
  currency: string;
}>;

export async function createProspect(input: ProspectInput, opts: { confirmDuplicate?: boolean; auditId?: string } = {}): Promise<Outcome<{ id: string }> | { ok: false; status: 409; error: "duplicate"; duplicates: Duplicate[] }> {
  const domain = domainOf(input.website);
  if (input.website && !domain) return { ok: false, status: 400, error: "Enter a valid website address." };
  if (!opts.confirmDuplicate) {
    const duplicates = await findDuplicates({ email: input.email, domain, phone: input.phone });
    if (duplicates.length) return { ok: false, status: 409, error: "duplicate", duplicates };
  }
  const { estimatedValue, ...rest } = input;
  const doc = await Prospect.create({
    ...rest,
    domain,
    ...(estimatedValue != null ? { estimatedValue } : {}),
    ...(opts.auditId ? { auditIds: [opts.auditId] } : {}),
  });
  await logActivity({ action: "prospect.created", targetType: "prospect", targetId: String(doc._id), summary: `Added prospect ${doc.businessName}` });
  return { ok: true, id: String(doc._id) };
}

// "Save as prospect" from an audit. One prospect per domain: when one exists, the audit is linked to it
// and the existing prospect is returned (created: false). Contact details are never taken from the site.
export async function prospectFromAudit(auditId: string): Promise<Outcome<{ id: string; created: boolean }>> {
  const audit = await Audit.findById(auditId).select("businessName url normalizedUrl").lean();
  if (!audit) return { ok: false, status: 404, error: "Audit not found" };
  const domain = domainOf((audit.normalizedUrl as string | undefined) || (audit.url as string));
  const existing = domain ? await Prospect.findOne({ domain }).sort({ archivedAt: -1, createdAt: 1 }).select("auditIds").lean() : null;
  if (existing) {
    const ids = (existing.auditIds ?? []).map(String);
    if (!ids.includes(auditId) && ids.length < 50) await Prospect.updateOne({ _id: existing._id }, { $addToSet: { auditIds: auditId } });
    return { ok: true, id: String(existing._id), created: false };
  }
  const doc = await Prospect.create({ businessName: audit.businessName, website: audit.url, domain, source: "audit", status: "audited", auditIds: [auditId] });
  await logActivity({ action: "prospect.created", targetType: "prospect", targetId: String(doc._id), summary: `Saved ${doc.businessName} as a prospect from an audit` });
  return { ok: true, id: String(doc._id), created: true };
}

const SORT_FIELD: Record<ProspectListQuery["sort"], string> = {
  createdAt: "createdAt",
  businessName: "businessName",
  lastContactedAt: "lastContactedAt",
  nextFollowUpAt: "nextFollowUpAt",
  estimatedValue: "estimatedValue",
  priority: "priorityRank",
};

export async function listProspects(q: ProspectListQuery) {
  const and: Record<string, unknown>[] = [];
  if (q.archived === "active") and.push({ archivedAt: null });
  if (q.archived === "archived") and.push({ archivedAt: { $ne: null } });
  if (q.status) and.push({ status: q.status });
  if (q.priority) and.push({ priority: q.priority });
  if (q.source) and.push({ source: q.source });
  if (q.tag) and.push({ tags: q.tag });
  if (q.country) and.push({ country: new RegExp(`^${escapeRegex(q.country)}$`, "i") });
  if (q.hasFollowUp === "yes") and.push({ nextFollowUpAt: { $ne: null } });
  if (q.hasFollowUp === "no") and.push({ nextFollowUpAt: null });
  if (q.q) {
    const re = new RegExp(escapeRegex(q.q), "i");
    and.push({ $or: ["businessName", "website", "contactName", "email", "city", "tags"].map((f) => ({ [f]: re })) });
  }
  const match = and.length ? { $and: and } : {};
  const dir = q.order === "asc" ? 1 : -1;
  // Priority sorts by meaning (high > normal > low), not alphabetically.
  const pipeline: PipelineStage[] = [
    { $match: match },
    { $addFields: { priorityRank: { $switch: { branches: [{ case: { $eq: ["$priority", "high"] }, then: 3 }, { case: { $eq: ["$priority", "normal"] }, then: 2 }], default: 1 } } } },
    { $sort: { [SORT_FIELD[q.sort]]: dir, _id: dir } },
    { $skip: (q.page - 1) * q.pageSize },
    { $limit: q.pageSize },
  ];
  const [rows, total] = await Promise.all([Prospect.aggregate(pipeline), Prospect.countDocuments(match)]);
  const items = rows.map((r) => ({
    id: String(r._id),
    businessName: r.businessName as string,
    website: (r.website as string) ?? "",
    contactName: (r.contactName as string) ?? "",
    email: (r.email as string) ?? "",
    city: (r.city as string) ?? "",
    country: (r.country as string) ?? "",
    status: r.status as string,
    priority: r.priority as string,
    tags: (r.tags as string[]) ?? [],
    source: r.source as string,
    estimatedValue: (r.estimatedValue as number | undefined) ?? null,
    currency: (r.currency as string | undefined) ?? "",
    lastContactedAt: (r.lastContactedAt as Date | undefined) ?? null,
    nextFollowUpAt: (r.nextFollowUpAt as Date | undefined) ?? null,
    archived: !!r.archivedAt,
    leadId: r.leadId ? String(r.leadId) : null,
    createdAt: r.createdAt as Date,
  }));
  return { items, total, page: q.page, pageSize: q.pageSize };
}

export async function getProspect(id: string) {
  const p = await Prospect.findById(id).lean();
  if (!p) return null;
  const audits = await Audit.find({ _id: { $in: p.auditIds ?? [] } }).select("businessName url slug status createdAt").sort({ createdAt: -1 }).lean();
  return {
    id: String(p._id),
    businessName: p.businessName as string,
    website: (p.website as string) ?? "",
    domain: (p.domain as string) ?? "",
    contactName: (p.contactName as string) ?? "",
    email: (p.email as string) ?? "",
    phone: (p.phone as string) ?? "",
    whatsapp: (p.whatsapp as string) ?? "",
    city: (p.city as string) ?? "",
    country: (p.country as string) ?? "",
    industry: (p.industry as string) ?? "",
    source: p.source as string,
    status: p.status as string,
    priority: p.priority as string,
    tags: (p.tags as string[]) ?? [],
    notes: (p.notes as string) ?? "",
    estimatedValue: (p.estimatedValue as number | undefined) ?? null,
    currency: (p.currency as string | undefined) ?? "",
    lastContactedAt: (p.lastContactedAt as Date | undefined) ?? null,
    nextFollowUpAt: (p.nextFollowUpAt as Date | undefined) ?? null,
    archivedAt: (p.archivedAt as Date | undefined) ?? null,
    anonymised: !!p.anonymisedAt,
    leadId: p.leadId ? String(p.leadId) : null,
    createdAt: p.createdAt as Date,
    audits: audits.map((a) => ({ id: String(a._id), businessName: a.businessName as string, url: a.url as string, slug: a.slug as string, status: a.status as string, createdAt: a.createdAt as Date })),
  };
}

export async function updateProspect(id: string, patch: ProspectInput & { archived?: boolean; confirmDuplicate?: boolean }): Promise<Outcome<object> | { ok: false; status: 409; error: "duplicate"; duplicates: Duplicate[] }> {
  const current = await Prospect.findById(id).lean();
  if (!current) return { ok: false, status: 404, error: "Not found" };
  const { archived, confirmDuplicate, estimatedValue, ...fields } = patch;
  const set: Record<string, unknown> = { ...fields };
  const unset: Record<string, ""> = {};

  if (fields.status === "converted" && !current.leadId) return { ok: false, status: 409, error: "Use Convert to lead to mark a prospect as converted." };
  if (current.status === "converted" && fields.status && fields.status !== "converted") return { ok: false, status: 409, error: "A converted prospect keeps that status. Change the lead instead." };

  const websiteChanged = fields.website !== undefined && fields.website !== current.website;
  if (websiteChanged) {
    const domain = domainOf(fields.website);
    if (fields.website && !domain) return { ok: false, status: 400, error: "Enter a valid website address." };
    set.domain = domain;
  }
  if (!confirmDuplicate && (websiteChanged || (fields.email !== undefined && fields.email !== current.email) || (fields.phone !== undefined && fields.phone !== current.phone))) {
    const domain = websiteChanged ? (set.domain as string) : "";
    const email = fields.email !== undefined && fields.email !== current.email ? fields.email : undefined;
    const phone = fields.phone !== undefined && fields.phone !== current.phone ? fields.phone : undefined;
    const duplicates = await findDuplicates({ email, domain, phone }, id);
    if (duplicates.length) return { ok: false, status: 409, error: "duplicate", duplicates };
  }
  if (estimatedValue === null) unset.estimatedValue = "";
  else if (estimatedValue !== undefined) set.estimatedValue = estimatedValue;
  if (archived === true) set.archivedAt = new Date();
  if (archived === false) unset.archivedAt = "";

  await Prospect.updateOne({ _id: id }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { runValidators: true });
  if (fields.status === "do_not_contact" && current.status !== "do_not_contact") {
    const cancelled = await cancelOpenFollowUps({ prospectId: id });
    await logActivity({ action: "prospect.do_not_contact", targetType: "prospect", targetId: id, summary: `Marked ${current.businessName} do not contact (${cancelled} follow-up${cancelled === 1 ? "" : "s"} cancelled)` });
  } else if (archived !== undefined) {
    await logActivity({ action: archived ? "prospect.archived" : "prospect.restored", targetType: "prospect", targetId: id, summary: `${archived ? "Archived" : "Restored"} prospect ${current.businessName}` });
  }
  return { ok: true };
}

// Permanent delete: archived prospects only, with the business name typed. A prospect that still has
// communications or follow-ups is refused unless the owner explicitly chooses to delete its history too.
export async function deleteProspect(id: string, confirmName: string, cascade: boolean): Promise<Outcome<{ removed: { communications: number; followUps: number } }>> {
  const p = await Prospect.findById(id).select("businessName archivedAt leadId").lean();
  if (!p) return { ok: false, status: 404, error: "Not found" };
  if (!p.archivedAt) return { ok: false, status: 409, error: "Archive this prospect before deleting it permanently." };
  if (confirmName.trim() !== p.businessName) return { ok: false, status: 400, error: "The name you typed does not match." };
  const [comms, fus] = await Promise.all([Communication.countDocuments({ entityType: "prospect", entityId: id }), FollowUp.countDocuments({ prospectId: id })]);
  if ((comms > 0 || fus > 0) && !cascade) {
    return { ok: false, status: 409, error: `This prospect has ${comms} communication${comms === 1 ? "" : "s"} and ${fus} follow-up${fus === 1 ? "" : "s"}. Choose "Delete prospect and its history" to remove them too.` };
  }
  if (cascade) await Promise.all([Communication.deleteMany({ entityType: "prospect", entityId: id }), FollowUp.deleteMany({ prospectId: id })]);
  // A lead made from this prospect stays; it just loses the link.
  if (p.leadId) await Lead.updateOne({ _id: p.leadId }, { $unset: { prospectId: "" } });
  await Prospect.deleteOne({ _id: id });
  await logActivity({ action: "prospect.deleted", targetType: "prospect", targetId: id, summary: `Deleted prospect ${p.businessName} (${comms} communications, ${fus} follow-ups removed)` });
  return { ok: true, removed: { communications: cascade ? comms : 0, followUps: cascade ? fus : 0 } };
}

// Creates a Lead from a prospect and links them. Communications and follow-ups stay on the prospect
// (the lead page reads them through prospectId), so nothing is duplicated.
export async function convertProspect(id: string): Promise<Outcome<{ leadId: string }>> {
  const p = await Prospect.findById(id).lean();
  if (!p) return { ok: false, status: 404, error: "Not found" };
  if (p.status === "do_not_contact") return { ok: false, status: 409, error: "This prospect is marked do not contact and cannot be converted." };
  if (p.leadId && (await Lead.exists({ _id: p.leadId }))) return { ok: false, status: 409, error: "This prospect was already converted." };
  const at = new Date();
  const lead = await Lead.create({
    source: "prospect",
    prospectId: p._id,
    businessName: p.businessName,
    contactName: p.contactName || "",
    email: p.email || "",
    phone: p.phone || undefined,
    whatsapp: p.whatsapp || undefined,
    auditId: p.auditIds?.length ? p.auditIds[p.auditIds.length - 1] : undefined,
    dealValue: p.estimatedValue ?? undefined,
    currency: p.currency || undefined,
    notes: p.notes ? String(p.notes).slice(0, 2000) : "",
    status: "new",
    statusHistory: [{ status: "new", at, note: "Converted from a prospect" }],
  });
  // Claim the prospect only if nobody converted it meanwhile; otherwise undo the new lead.
  const claimed = await Prospect.updateOne({ _id: id, leadId: p.leadId ?? null }, { $set: { status: "converted", leadId: lead._id } });
  if (claimed.modifiedCount !== 1) {
    await Lead.deleteOne({ _id: lead._id });
    return { ok: false, status: 409, error: "This prospect was already converted." };
  }
  await logActivity({ action: "prospect.converted", targetType: "prospect", targetId: id, summary: `Converted prospect ${p.businessName} to a lead` });
  return { ok: true, leadId: String(lead._id) };
}
