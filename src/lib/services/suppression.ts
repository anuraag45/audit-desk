import crypto from "node:crypto";
import { logActivity } from "@/lib/activity";
import { RECENT_CONTACT_DAYS } from "@/lib/outreach/constants";
import { Audit } from "@/models/Audit";
import { Communication } from "@/models/Communication";
import { Lead } from "@/models/Lead";
import { Prospect } from "@/models/Prospect";
import { Suppression, SUPPRESSION_REASONS } from "@/models/Suppression";
import type { Outcome } from "./communications";
import { domainOf } from "./prospects";

// The do-not-contact list and the checks that enforce it. The server runs these at every enforcement point
// (composer page, generate, save, approve, mark contacted). The browser only displays the answer.

export const normaliseEmail = (e: string) => e.trim().toLowerCase();
/** "dana+offer@clinic.com" gives "dana@clinic.com". Used when checking, so a +tag cannot slip past a listed address. */
export const stripPlusTag = (e: string) => {
  const n = normaliseEmail(e);
  const at = n.lastIndexOf("@");
  if (at < 1) return n;
  const local = n.slice(0, at).split("+")[0];
  return local ? `${local}${n.slice(at)}` : n;
};
export const hashEmail = (e: string) => `sha256:${crypto.createHash("sha256").update(normaliseEmail(e)).digest("hex")}`;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isEmail = (e: string) => EMAIL.test(normaliseEmail(e)) && e.length <= 254;

/** "https://www.Clinic.com/x" or "clinic.com" gives "clinic.com". "" when it is not a host. */
export const normaliseDomain = (input: string): string => {
  const d = domainOf(input.trim().replace(/^@/, ""));
  return d.includes(".") ? d.replace(/:\d+$/, "") : "";
};

/** clinic.com and every parent that still has a dot: mail.clinic.com gives mail.clinic.com, clinic.com. */
export function domainCandidates(host: string): string[] {
  const labels = host.split(".").filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i <= labels.length - 2; i++) out.push(labels.slice(i).join("."));
  return out;
}

export async function addSuppression(input: { type: "email" | "domain"; value: string; reason?: (typeof SUPPRESSION_REASONS)[number]; source?: string; note?: string; hashed?: boolean }): Promise<Outcome<{ created: boolean }>> {
  let value: string;
  if (input.type === "email") {
    if (input.hashed) value = input.value;
    else if (isEmail(input.value)) value = normaliseEmail(input.value);
    else return { ok: false, status: 400, error: "Enter a valid email address." };
  } else {
    value = normaliseDomain(input.value);
    if (!value) return { ok: false, status: 400, error: "Enter a valid domain such as clinic.example." };
  }
  const res = await Suppression.updateOne(
    { type: input.type, value },
    { $setOnInsert: { type: input.type, value, reason: input.reason ?? "manual", source: input.source ?? "", note: (input.note ?? "").slice(0, 300), createdAt: new Date() } },
    { upsert: true },
  );
  return { ok: true, created: res.upsertedCount === 1 };
}

export async function listSuppression(limit = 200) {
  const [rows, total] = await Promise.all([Suppression.find().sort({ createdAt: -1, _id: -1 }).limit(limit).lean(), Suppression.countDocuments()]);
  return {
    total,
    items: rows.map((r) => ({
      id: String(r._id),
      type: r.type as "email" | "domain",
      // A hashed value is shown as a short fingerprint: the address itself is not kept.
      value: String(r.value).startsWith("sha256:") ? `Erased address (${String(r.value).slice(7, 15)}...)` : (r.value as string),
      reason: r.reason as string,
      source: (r.source as string) ?? "",
      note: (r.note as string) ?? "",
      createdAt: r.createdAt as Date,
    })),
  };
}

export async function removeSuppression(id: string): Promise<Outcome<object>> {
  const doc = await Suppression.findByIdAndDelete(id).lean();
  if (!doc) return { ok: false, status: 404, error: "Not found" };
  await logActivity({ action: "suppression.removed", targetType: "suppression", targetId: id, summary: `Removed a ${doc.type} from the do-not-contact list` });
  return { ok: true };
}

export type OutreachBlock = { code: "suppressed" | "check_failed"; message: string; reasons: string[] };
export type OutreachTarget = { email?: string; auditId?: string; prospectId?: string; leadId?: string };

const FAIL_CLOSED: OutreachBlock = { code: "check_failed", message: "Could not check the do-not-contact list. Nothing was drafted. Try again in a moment.", reasons: ["list check failed"] };

/**
 * null when contact is allowed, otherwise why not. Fails CLOSED: if any lookup throws, the answer is "blocked".
 * Looked at: the address and its domain on the list (plain or hashed), the website domain of the audit, and any
 * prospect marked do not contact that is the given prospect, the prospect behind the lead, linked to the audit,
 * on the same website domain, or with the same email.
 */
export async function outreachBlock(t: OutreachTarget): Promise<OutreachBlock | null> {
  try {
    const emails = new Set<string>();
    const websiteDomains = new Set<string>();
    const prospectIds = new Set<string>();
    if (t.email && isEmail(t.email)) emails.add(normaliseEmail(t.email));
    if (t.prospectId) prospectIds.add(t.prospectId);
    if (t.leadId) {
      const lead = await Lead.findById(t.leadId).select("email prospectId").lean();
      if (lead?.email) emails.add(normaliseEmail(lead.email as string));
      if (lead?.prospectId) prospectIds.add(String(lead.prospectId));
    }
    if (prospectIds.size) {
      const ps = await Prospect.find({ _id: { $in: [...prospectIds] } }).select("email domain").lean();
      for (const p of ps) {
        if (p.email) emails.add(normaliseEmail(p.email as string));
        if (p.domain) websiteDomains.add(p.domain as string);
      }
    }
    if (t.auditId) {
      const a = await Audit.findById(t.auditId).select("normalizedUrl url").lean();
      const d = a ? domainOf((a.normalizedUrl as string | undefined) || (a.url as string)) : "";
      if (d) websiteDomains.add(d);
    }
    // A +tag must not slip past a listed address: check the plain form of every address as well.
    for (const e of [...emails]) emails.add(stripPlusTag(e));
    const domains = new Set<string>();
    for (const w of websiteDomains) for (const c of domainCandidates(w)) domains.add(c);
    for (const e of emails) for (const c of domainCandidates(e.split("@")[1] ?? "")) domains.add(c);

    const reasons: string[] = [];
    const listed = await Suppression.find({
      $or: [
        { type: "email", value: { $in: [...emails, ...[...emails].map(hashEmail)] } },
        ...(domains.size ? [{ type: "domain", value: { $in: [...domains] } }] : []),
      ],
    })
      .select("type reason")
      .lean();
    for (const s of listed) reasons.push(`${s.type === "email" ? "email address" : "domain"} is on the do-not-contact list (${String(s.reason).replace(/_/g, " ")})`);

    const or: Record<string, unknown>[] = [];
    if (prospectIds.size) or.push({ _id: { $in: [...prospectIds] } });
    if (t.auditId) or.push({ auditIds: t.auditId });
    if (websiteDomains.size) or.push({ domain: { $in: [...websiteDomains] } });
    if (emails.size) or.push({ email: { $in: [...emails] } });
    if (or.length && (await Prospect.exists({ status: "do_not_contact", $or: or }))) reasons.push("a prospect for this business is marked do not contact");

    if (!reasons.length) return null;
    return { code: "suppressed", message: `Outreach is blocked: ${reasons.join("; ")}. Nothing can be drafted or marked as contacted until you remove it from the list or change the prospect status.`, reasons };
  } catch (err) {
    console.error("outreachBlock failed", err);
    return FAIL_CLOSED;
  }
}

/** Latest outbound contact (not a private note) within `days` for the prospect, the lead, the lead's prospect, or anyone with this email. */
export async function recentContact(t: { prospectId?: string; leadId?: string; email?: string }, now = new Date(), days = RECENT_CONTACT_DAYS): Promise<Date | null> {
  const since = new Date(now.getTime() - days * 86_400_000);
  const prospects = new Set<string>();
  const leads = new Set<string>();
  if (t.prospectId) prospects.add(t.prospectId);
  if (t.leadId) {
    leads.add(t.leadId);
    const l = await Lead.findById(t.leadId).select("prospectId").lean();
    if (l?.prospectId) prospects.add(String(l.prospectId));
  }
  const email = t.email && isEmail(t.email) ? normaliseEmail(t.email) : "";
  if (email) {
    const [ps, ls] = await Promise.all([Prospect.find({ email }).select("_id").limit(20).lean(), Lead.find({ email }).select("_id").limit(20).lean()]);
    ps.forEach((p) => prospects.add(String(p._id)));
    ls.forEach((l) => leads.add(String(l._id)));
  }
  const or = [
    ...(prospects.size ? [{ entityType: "prospect", entityId: { $in: [...prospects] } }] : []),
    ...(leads.size ? [{ entityType: "lead", entityId: { $in: [...leads] } }] : []),
  ];
  if (!or.length) return null;
  const c = await Communication.findOne({ direction: "outbound", channel: { $ne: "note" }, at: { $gte: since }, $or: or }).sort({ at: -1 }).select("at").lean();
  return c ? (c.at as Date) : null;
}
