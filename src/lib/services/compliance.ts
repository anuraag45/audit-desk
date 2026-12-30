import { logActivity } from "@/lib/activity";
import { Audit } from "@/models/Audit";
import { Communication } from "@/models/Communication";
import { FollowUp } from "@/models/FollowUp";
import { Lead } from "@/models/Lead";
import { OutreachDraft } from "@/models/OutreachDraft";
import { Prospect } from "@/models/Prospect";
import { Suppression } from "@/models/Suppression";
import type { Outcome } from "./communications";
import { cancelOpenFollowUps } from "./followups";
import { addSuppression, hashEmail, isEmail, normaliseEmail } from "./suppression";

// Opt-out and data deletion for a prospect or lead. The app has no public unsubscribe page because it sends no
// mail: the owner records an opt-out when someone replies STOP. Logged without personal data (ids and counts).

type Kind = "prospect" | "lead";

export async function recordOptOut(kind: Kind, id: string, opts: { includeDomain: boolean }): Promise<Outcome<{ cancelledFollowUps: number }>> {
  const now = new Date();
  if (kind === "prospect") {
    const p = await Prospect.findById(id).lean();
    if (!p) return { ok: false, status: 404, error: "Not found" };
    if (p.email && isEmail(p.email as string)) await addSuppression({ type: "email", value: p.email as string, reason: "opted_out", source: "prospect" });
    if (opts.includeDomain && p.domain) await addSuppression({ type: "domain", value: p.domain as string, reason: "opted_out", source: "prospect" });
    await Prospect.updateOne({ _id: id }, { $set: { status: "do_not_contact" } });
    let cancelled = await cancelOpenFollowUps({ prospectId: id });
    if (p.leadId) cancelled += await cancelOpenFollowUps({ leadId: p.leadId });
    await Communication.create({ entityType: "prospect", entityId: id, direction: "inbound", channel: "note", subject: "Opt-out", body: "Opt-out recorded by owner", at: now });
    await logActivity({ action: "prospect.opt_out", targetType: "prospect", targetId: id, summary: `Recorded an opt-out (${cancelled} follow-up${cancelled === 1 ? "" : "s"} cancelled)` });
    return { ok: true, cancelledFollowUps: cancelled };
  }
  const l = await Lead.findById(id).lean();
  if (!l) return { ok: false, status: 404, error: "Not found" };
  const prospect = l.prospectId ? await Prospect.findById(l.prospectId).select("domain").lean() : null;
  if (l.email && isEmail(l.email as string)) await addSuppression({ type: "email", value: l.email as string, reason: "opted_out", source: "lead" });
  if (opts.includeDomain && prospect?.domain) await addSuppression({ type: "domain", value: prospect.domain as string, reason: "opted_out", source: "lead" });
  if (prospect) await Prospect.updateOne({ _id: l.prospectId }, { $set: { status: "do_not_contact" } });
  let cancelled = await cancelOpenFollowUps({ leadId: id });
  if (l.prospectId) cancelled += await cancelOpenFollowUps({ prospectId: l.prospectId });
  await Communication.create({ entityType: "lead", entityId: id, direction: "inbound", channel: "note", subject: "Opt-out", body: "Opt-out recorded by owner", at: now });
  await logActivity({ action: "lead.opt_out", targetType: "lead", targetId: id, summary: `Recorded an opt-out (${cancelled} follow-up${cancelled === 1 ? "" : "s"} cancelled)` });
  return { ok: true, cancelledFollowUps: cancelled };
}

type Removed = { communications: number; followUps: number; drafts: number };

async function wipeHistory(links: { prospectId?: string; leadId?: string }, email: string): Promise<Removed> {
  const comms = [...(links.prospectId ? [{ entityType: "prospect", entityId: links.prospectId }] : []), ...(links.leadId ? [{ entityType: "lead", entityId: links.leadId }] : [])];
  const fu = [...(links.prospectId ? [{ prospectId: links.prospectId }] : []), ...(links.leadId ? [{ leadId: links.leadId }] : [])];
  const dr = [...fu, ...(email ? [{ recipientEmail: email.toLowerCase() }] : [])];
  const [c, f, d] = await Promise.all([Communication.deleteMany({ $or: comms }), FollowUp.deleteMany({ $or: fu }), OutreachDraft.deleteMany({ $or: dr })]);
  return { communications: c.deletedCount, followUps: f.deletedCount, drafts: d.deletedCount };
}

// Keeps a minimal shell (id, website domain, status, audit links) so the person is not added again.
async function erase(prospectId: string, includeDomain: boolean): Promise<Removed> {
  const p = await Prospect.findById(prospectId).lean();
  if (!p) return { communications: 0, followUps: 0, drafts: 0 };
  if (p.email && isEmail(p.email as string)) await addSuppression({ type: "email", value: hashEmail(p.email as string), hashed: true, reason: "requested_deletion", source: "erase" });
  if (p.email) await Suppression.deleteOne({ type: "email", value: normaliseEmail(p.email as string) }); // an earlier opt-out kept the plain address: replace it by the hash
  if (includeDomain && p.domain) await addSuppression({ type: "domain", value: p.domain as string, reason: "requested_deletion", source: "erase" });
  const removed = await wipeHistory({ prospectId, leadId: p.leadId ? String(p.leadId) : undefined }, (p.email as string) ?? "");
  await Prospect.updateOne(
    { _id: prospectId },
    {
      $set: { businessName: "Erased prospect", website: "", contactName: "", email: "", phone: "", whatsapp: "", city: "", country: "", industry: "", tags: [], notes: "", status: "do_not_contact", anonymisedAt: new Date() },
      $unset: { estimatedValue: "", currency: "", nextFollowUpAt: "", lastContactedAt: "" },
    },
  );
  return removed;
}

export async function erasePersonalData(kind: Kind, id: string, confirmName: string, opts: { includeDomain: boolean }): Promise<Outcome<{ removed: Removed }>> {
  if (kind === "prospect") {
    const p = await Prospect.findById(id).select("businessName anonymisedAt").lean();
    if (!p) return { ok: false, status: 404, error: "Not found" };
    if (p.anonymisedAt) return { ok: false, status: 409, error: "This prospect was already erased." };
    if (confirmName.trim() !== p.businessName) return { ok: false, status: 400, error: "The name you typed does not match." };
    const removed = await erase(id, opts.includeDomain);
    await logActivity({ action: "prospect.erased", targetType: "prospect", targetId: id, summary: `Erased personal data (${removed.communications} communications, ${removed.followUps} follow-ups, ${removed.drafts} drafts removed)` });
    return { ok: true, removed };
  }
  const l = await Lead.findById(id).lean();
  if (!l) return { ok: false, status: 404, error: "Not found" };
  if (l.erasedAt) return { ok: false, status: 409, error: "This lead was already erased." };
  // The page shows the stored business name, else the contact name, else the name of the audit it came from.
  const audit = l.auditId ? await Audit.findById(l.auditId).select("businessName").lean() : null;
  const accepted = [l.businessName, l.contactName, audit?.businessName].filter((n): n is string => typeof n === "string" && n.trim() !== "");
  if (!accepted.includes(confirmName.trim())) return { ok: false, status: 400, error: "The name you typed does not match." };
  if (l.email && isEmail(l.email as string)) await addSuppression({ type: "email", value: hashEmail(l.email as string), hashed: true, reason: "requested_deletion", source: "erase" });
  if (l.email) await Suppression.deleteOne({ type: "email", value: normaliseEmail(l.email as string) });
  let removed = await wipeHistory({ leadId: id }, (l.email as string) ?? "");
  if (l.prospectId) {
    const r = await erase(String(l.prospectId), opts.includeDomain);
    removed = { communications: removed.communications + r.communications, followUps: removed.followUps + r.followUps, drafts: removed.drafts + r.drafts };
  }
  // updateOne skips the "required" validators on purpose: an enquiry lead must keep a (placeholder) name.
  await Lead.updateOne(
    { _id: id },
    { $set: { businessName: "Erased lead", contactName: "Erased contact", email: "", notes: "", erasedAt: new Date() }, $unset: { phone: "", whatsapp: "", owner: "", followUpAt: "", lastContactedAt: "" } },
  );
  await logActivity({ action: "lead.erased", targetType: "lead", targetId: id, summary: `Erased personal data (${removed.communications} communications, ${removed.followUps} follow-ups, ${removed.drafts} drafts removed)` });
  return { ok: true, removed };
}
