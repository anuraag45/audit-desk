import { logActivity } from "@/lib/activity";
import { recordApiEvent } from "@/lib/api-events";
import { generateStructured, resolveModel } from "@/lib/gemini";
import { createNotification } from "@/lib/notifications";
import { assembleBody, OPT_OUT_LINE, type Length, type Sections, type ServiceFocus, type Tone } from "@/lib/outreach/constants";
import { verifiedFindings, type Finding } from "@/lib/outreach/findings";
import { buildFooter, defaultSignature, identityMessage, missingIdentity, type AgencyIdentity } from "@/lib/outreach/footer";
import { scanText, type GuardContext } from "@/lib/outreach/guard";
import { buildMailto } from "@/lib/outreach/mailto";
import { buildOutreachPrompt } from "@/lib/outreach/prompt";
import { buildTemplateDraft, greetingFor } from "@/lib/outreach/template-draft";
import { buildFollowUpTemplateDraft, hasOutbound, summariseHistory, type FollowUpHistory } from "@/lib/outreach/follow-up";
import { getAgencyTimeZone } from "@/lib/agency";
import { Communication } from "@/models/Communication";
import { validateModelOutput } from "@/lib/outreach/validate";
import { rateLimit } from "@/lib/rate-limit";
import { readOutreachSettings } from "@/lib/settings-store";
import type { DraftSaveInput, GenerateInput } from "@/lib/schemas-outreach";
import { isPubliclyVisible } from "@/lib/share";
import { bulletList, renderTemplate } from "@/lib/templates/render";
import { Audit } from "@/models/Audit";
import { EmailTemplate } from "@/models/EmailTemplate";
import { AgencySettings } from "@/models/AgencySettings";
import { Lead } from "@/models/Lead";
import { OutreachDraft } from "@/models/OutreachDraft";
import { Prospect } from "@/models/Prospect";
import { logCommunication } from "./communications";
import { listTemplates } from "./templates";
import { prospectFromAudit } from "./prospects";
import { outreachBlock, recentContact } from "./suppression";

// Outreach drafts. NOTHING in this file sends a message: it prepares text, the owner reviews it, and the only
// exits are the clipboard and a mailto: URL the owner's browser hands to the owner's own mail app.

export type Fail = { ok: false; status: number; error: string; code?: string; reasons?: string[]; retryAfterSec?: number; fallbackAvailable?: boolean; lastContactedAt?: Date };
type Ok<T> = { ok: true } & T;
export type Result<T> = Ok<T> | Fail;
const fail = (status: number, error: string, extra: Partial<Fail> = {}): Fail => ({ ok: false, status, error, ...extra });

export async function loadAgency(): Promise<AgencyIdentity> {
  const d = await AgencySettings.findOne({ key: "agency" }).select("name contactPerson email phone website address signature").lean();
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  return { name: s(d?.name), contactPerson: s(d?.contactPerson), email: s(d?.email), phone: s(d?.phone), website: s(d?.website), address: s(d?.address), signature: s(d?.signature) };
}

export type DraftView = {
  id?: string;
  recipientName: string;
  recipientEmail: string;
  subject: string;
  sections: Sections | null;
  footer: string;
  body: string;
  source: "gemini" | "template";
  model: string;
  guardFlags: string[];
  issueIds: string[];
  settings: { tone: Tone; length: Length; service: ServiceFocus; cta: string; includeLink: boolean; neutral: boolean; kind?: "outreach" | "follow_up"; templateId?: string };
  status?: string;
  createdAt?: Date;
  /** Template variables that had no value (shown as [name missing] in the text). */
  missing?: string[];
  linkOmitted?: boolean;
};

function guardContext(agency: AgencyIdentity, recipientEmail: string, reportUrl: string | null, ids: string[], neutral: boolean): GuardContext {
  return {
    allowedUrls: [reportUrl, agency.website].filter((u): u is string => !!u),
    allowedContacts: [agency.email, agency.phone, recipientEmail].filter(Boolean),
    verifiedIds: ids as GuardContext["verifiedIds"],
    neutral,
  };
}
// The editable text that is scanned. The signature, report link and footer are built from settings, not written.
const scanned = (s: Sections, subject: string) => [subject, s.greeting, s.introduction, ...s.issues, s.impact, s.improvements, s.cta].join("\n");
const stripFooter = (body: string, footer: string) => (footer && body.includes(footer) ? body.replace(footer, "") : body);

type Linked = { prospectId?: string; leadId?: string };
async function linkedExist(l: Linked): Promise<Fail | null> {
  if (l.prospectId && !(await Prospect.exists({ _id: l.prospectId }))) return fail(404, "Prospect not found");
  if (l.leadId && !(await Lead.exists({ _id: l.leadId }))) return fail(404, "Lead not found");
  return null;
}

/** What the owner recorded about a prospect or lead (and the prospect behind a lead): communications and notes. */
export async function followUpHistory(l: Linked): Promise<FollowUpHistory> {
  const prospects = new Set<string>();
  const leads = new Set<string>();
  const notes: string[] = [];
  if (l.prospectId) prospects.add(l.prospectId);
  if (l.leadId) {
    leads.add(l.leadId);
    const lead = await Lead.findById(l.leadId).select("prospectId notes").lean();
    if (lead?.prospectId) prospects.add(String(lead.prospectId));
    if (lead?.notes) notes.push(lead.notes as string);
  }
  if (prospects.size) for (const p of await Prospect.find({ _id: { $in: [...prospects] } }).select("notes").lean()) if (p.notes) notes.push(p.notes as string);
  const or = [...(prospects.size ? [{ entityType: "prospect", entityId: { $in: [...prospects] } }] : []), ...(leads.size ? [{ entityType: "lead", entityId: { $in: [...leads] } }] : [])];
  const rows = or.length ? await Communication.find({ $or: or }).sort({ at: -1, _id: -1 }).limit(6).select("at direction channel subject body").lean() : [];
  return summariseHistory(rows as { at: Date; direction: string; channel: string; subject?: string; body?: string }[], notes.join(" | "));
}

/** The audit a follow-up draft refers to: the newest completed audit linked to the prospect, or to the lead or its prospect. */
export async function latestAuditFor(l: Linked): Promise<string | null> {
  const ids: unknown[] = [];
  if (l.prospectId) ids.push(...(((await Prospect.findById(l.prospectId).select("auditIds").lean())?.auditIds as unknown[] | undefined) ?? []));
  if (l.leadId) {
    const lead = await Lead.findById(l.leadId).select("auditId linkedAuditIds prospectId").lean();
    if (lead?.auditId) ids.push(lead.auditId);
    ids.push(...((lead?.linkedAuditIds as unknown[] | undefined) ?? []));
    if (lead?.prospectId) ids.push(...(((await Prospect.findById(lead.prospectId).select("auditIds").lean())?.auditIds as unknown[] | undefined) ?? []));
  }
  if (!ids.length) return null;
  const a = await Audit.findOne({ _id: { $in: ids }, status: "complete" }).sort({ createdAt: -1 }).select("_id").lean();
  return a ? String(a._id) : null;
}

export async function generateOutreach(input: GenerateInput, ctx: { origin: string; userId: string; geminiKey?: string; geminiModel?: string; now?: Date }): Promise<Result<{ draft: DraftView; warnings: { lastContactedAt: Date | null } }>> {
  const audit = await Audit.findById(input.auditId).select("businessName url slug status checks share").lean();
  if (!audit) return fail(404, "Audit not found");
  if (audit.status !== "complete") return fail(409, "Drafts are only available for completed audits.", { code: "audit_not_complete" });
  const missingLink = await linkedExist(input);
  if (missingLink) return missingLink;

  const block = await outreachBlock({ email: input.recipientEmail, auditId: input.auditId, prospectId: input.prospectId, leadId: input.leadId });
  if (block) return fail(block.code === "suppressed" ? 403 : 503, block.message, { code: block.code, reasons: block.reasons });

  const agency = await loadAgency();
  const senderName = input.senderName || agency.contactPerson;
  const agencyName = input.agencyName || agency.name;
  const missing = missingIdentity(senderName, agencyName, agency.address);
  if (missing.length) return fail(422, identityMessage(missing), { code: "missing_identity", reasons: missing });

  const cfg = await readOutreachSettings();
  const last = await recentContact({ prospectId: input.prospectId, leadId: input.leadId, email: input.recipientEmail }, ctx.now, cfg.recentContactDays);
  const isFollowUp = input.kind === "follow_up";
  if (last && !input.continueAnyway && !isFollowUp) return fail(409, "This contact was emailed recently. Confirm to continue anyway.", { code: "recently_contacted", lastContactedAt: last });

  const { findings } = verifiedFindings(audit.checks as { id: string; status: string; recommendation?: string; service?: string }[], input.service);
  let history: FollowUpHistory | undefined;
  if (isFollowUp) {
    if (!input.prospectId && !input.leadId) return fail(400, "A follow-up draft starts from a prospect or a lead.", { code: "follow_up_needs_record" });
    history = await followUpHistory(input);
    if (!hasOutbound(history)) return fail(409, "There is no recorded message to follow up on. Mark the first email as contacted, or log it on the record, then try again.", { code: "no_history" });
  }
  const neutral = input.neutral && !isFollowUp;
  if (!findings.length && !neutral && !isFollowUp) {
    return fail(409, "This audit has no verified issues. Drafting is not available unless you choose a neutral introduction.", { code: "no_verified_issues" });
  }
  const used: Finding[] = neutral ? [] : findings;
  const publicNow = isPubliclyVisible(audit.share);
  const wantsLink = input.includeLink && !neutral && used.length > 0;
  const reportUrl = wantsLink && publicNow ? `${ctx.origin}/r/${audit.slug}` : null;
  const linkOmitted = wantsLink && !publicNow;
  const signature = input.signature.trim() || defaultSignature(agency, senderName, agencyName);
  const footer = buildFooter(senderName, agencyName, agency.address, cfg.optOutLine);
  const settings = { tone: input.tone, length: input.length, service: input.service, cta: input.cta, includeLink: input.includeLink, neutral, kind: input.kind, ...(input.templateId ? { templateId: input.templateId } : {}) };
  const base = { recipientName: input.recipientName, recipientEmail: input.recipientEmail, footer, settings, issueIds: used.map((f) => f.id), linkOmitted };
  const gctx = guardContext(agency, input.recipientEmail, reportUrl, used.map((f) => f.id), neutral);
  const warnings = { lastContactedAt: last };

  // ---- a saved template ----
  if (input.templateId) {
    const t = await EmailTemplate.findById(input.templateId).lean();
    if (!t) return fail(404, "Template not found");
    const vars = {
      business_name: audit.businessName as string,
      contact_name: input.recipientName,
      website_url: audit.url as string,
      report_url: reportUrl ?? "",
      verified_issues: bulletList(used.map((f) => `${f.label}: ${f.recommendation}`)),
      agency_name: agencyName,
      sender_name: senderName,
      agency_email: agency.email,
      agency_phone: agency.phone,
      signature,
    };
    const subject = renderTemplate((t.subject as string) ?? "", vars);
    const body = renderTemplate((t.body as string) ?? "", vars);
    const text = `${body.text.trim()}\n\n--\n${footer}`;
    const flags = scanText(`${subject.text}\n${body.text}`, gctx);
    return { ok: true, warnings, draft: { ...base, subject: subject.text.trim(), sections: null, body: text, source: "template", model: "", guardFlags: flags, missing: [...new Set([...subject.missing, ...body.missing])] } };
  }

  // ---- Gemini ----
  if (input.mode === "gemini") {
    if (!ctx.geminiKey) return fail(503, "Drafting with Gemini is not configured on this server. Use a template draft.", { code: "not_configured", fallbackAvailable: true });
    const hour = await rateLimit(`outreach:user:${ctx.userId}`, 10, 3600);
    const day = hour.allowed ? await rateLimit(`outreach-day:user:${ctx.userId}`, 40, 86_400) : hour;
    if (!hour.allowed || !day.allowed) {
      const wait = !hour.allowed ? hour.retryAfterSec : day.retryAfterSec;
      return fail(429, "Too many Gemini drafts. Try later or use a template draft.", { code: "rate_limited", retryAfterSec: wait, fallbackAvailable: true });
    }
    const prompt = buildOutreachPrompt({ businessName: audit.businessName as string, recipientName: input.recipientName, tone: input.tone, length: input.length, serviceFocus: input.service, senderName, agencyName, reportUrl, cta: input.cta, findings: used, neutral, ...(history ? { followUp: history } : {}) });
    const res = await generateStructured({ apiKey: ctx.geminiKey, model: resolveModel(ctx.geminiModel), system: prompt.system, user: prompt.user });
    await recordApiEvent({ provider: "gemini", ok: res.state === "ok", reason: res.state === "ok" ? "" : res.state === "error" ? res.reason : res.state, httpStatus: res.state === "error" ? res.httpStatus : res.state === "quota" ? 429 : undefined, secrets: [ctx.geminiKey] });
    if (res.state === "quota") return fail(429, "The Gemini free quota is used up for now. Try later or use a template draft.", { code: "quota", fallbackAvailable: true });
    if (res.state === "timeout") return fail(504, "Gemini took too long to answer. Try again or use a template draft.", { code: "timeout", fallbackAvailable: true });
    if (res.state !== "ok") {
      if (res.state === "error")
        await createNotification({ type: "gemini_failed", title: "Gemini draft failed", body: res.reason, href: "/dashboard/settings/health", dedupeKey: `gemini_failed:${new Date().toISOString().slice(0, 13)}` });
      return fail(502, "Gemini could not write a draft. Nothing was saved. Try again or use a template draft.", { code: "gemini_error", fallbackAvailable: true });
    }
    const checked = validateModelOutput(res.json, used, gctx);
    if (!checked.ok) return fail(422, "The generated text was rejected and nothing was saved. Try again or use a template draft.", { code: "rejected", reasons: checked.reasons, fallbackAvailable: true });
    const o = checked.output;
    const sections: Sections = {
      greeting: greetingFor(input.recipientName),
      introduction: o.introduction,
      issues: o.issues.map((i) => i.text),
      impact: o.impact,
      improvements: o.improvements,
      reportLink: reportUrl ?? "",
      cta: o.cta || input.cta.trim(),
      signature,
    };
    return { ok: true, warnings, draft: { ...base, subject: o.subject, sections, body: assembleBody(sections, footer), source: "gemini", model: res.model, guardFlags: [], issueIds: o.issues.map((i) => i.id) } };
  }

  // ---- built-in template draft (no AI, works without a key) ----
  if (isFollowUp && history) {
    const f = buildFollowUpTemplateDraft({ recipientName: input.recipientName, tone: input.tone, length: input.length, reportUrl, cta: input.cta, signature, findings: used, history, timeZone: await getAgencyTimeZone() });
    return { ok: true, warnings, draft: { ...base, subject: f.subject, sections: f.sections, body: assembleBody(f.sections, footer), source: "template", model: "", guardFlags: scanText(scanned(f.sections, f.subject), gctx) } };
  }
  const t = buildTemplateDraft({ businessName: audit.businessName as string, recipientName: input.recipientName, tone: input.tone, length: input.length, senderName, agencyName, reportUrl, cta: input.cta, signature, findings: used, neutral });
  return { ok: true, warnings, draft: { ...base, subject: t.subject, sections: t.sections, body: assembleBody(t.sections, footer), source: "template", model: "", guardFlags: scanText(scanned(t.sections, t.subject), gctx) } };
}

// ---------------------------------------------------------------- saved drafts

const view = (d: Record<string, unknown>): DraftView & { id: string; status: string; createdAt: Date } => {
  const s = (d.settings ?? {}) as DraftView["settings"] & { templateId?: unknown };
  return {
    id: String(d._id),
    recipientName: (d.recipientName as string) ?? "",
    recipientEmail: (d.recipientEmail as string) ?? "",
    subject: (d.subject as string) ?? "",
    sections: d.sections ? { ...(d.sections as Sections), issues: [...((d.sections as Sections).issues ?? [])] } : null,
    footer: (d.footer as string) ?? "",
    body: (d.body as string) ?? "",
    source: d.source as "gemini" | "template",
    model: (d.model as string) ?? "",
    guardFlags: [...((d.guardFlags as string[]) ?? [])],
    issueIds: [...((d.issueIds as string[]) ?? [])],
    settings: { tone: s.tone, length: s.length, service: s.service, cta: s.cta ?? "", includeLink: !!s.includeLink, neutral: !!s.neutral, kind: (s as { kind?: string }).kind === "follow_up" ? "follow_up" : "outreach", ...(s.templateId ? { templateId: String(s.templateId) } : {}) },
    status: d.status as string,
    createdAt: d.createdAt as Date,
  };
};

function finalBody(sections: Sections | null, body: string, footer: string): string {
  return sections ? assembleBody(sections, footer) : body;
}

// The footer must carry the opt-out line and a sender line and address; a draft without them is refused.
// Accepts the owner's current opt-out wording or the built-in one (a draft made before the wording was edited).
const footerOk = (footer: string, line: string) => (footer.includes(line) || footer.includes(OPT_OUT_LINE)) && footer.split("\n").filter((l) => l.trim()).length >= 3;

export async function saveDraft(input: DraftSaveInput): Promise<Result<{ draft: DraftView & { id: string } }>> {
  const audit = await Audit.findById(input.auditId).select("status").lean();
  if (!audit) return fail(404, "Audit not found");
  if (audit.status !== "complete") return fail(409, "Drafts are only available for completed audits.", { code: "audit_not_complete" });
  const missingLink = await linkedExist(input);
  if (missingLink) return missingLink;
  const block = await outreachBlock({ email: input.recipientEmail, auditId: input.auditId, prospectId: input.prospectId, leadId: input.leadId });
  if (block) return fail(block.code === "suppressed" ? 403 : 503, block.message, { code: block.code, reasons: block.reasons });
  const agency = await loadAgency();
  if (!agency.address.trim()) return fail(422, identityMessage(["postal address"]), { code: "missing_identity" });
  if (!footerOk(input.footer, (await readOutreachSettings()).optOutLine)) return fail(422, "The footer with your name, postal address and opt-out line is required.", { code: "footer_missing" });
  const body = finalBody(input.sections, input.body, input.footer);
  if (!input.sections && !body.includes(input.footer.trim())) return fail(422, "The footer with your name, postal address and opt-out line must stay at the end of the message.", { code: "footer_missing" });
  if (body.length > 5000) return fail(400, "The message is longer than 5000 characters.");
  const doc = await OutreachDraft.create({
    auditId: input.auditId,
    prospectId: input.prospectId,
    leadId: input.leadId,
    recipientName: input.recipientName,
    recipientEmail: input.recipientEmail,
    settings: input.settings,
    subject: input.subject,
    sections: input.sections,
    footer: input.footer,
    body,
    source: input.source,
    model: input.model,
    issueIds: input.issueIds,
  });
  if (input.prospectId) await Prospect.updateOne({ _id: input.prospectId, status: { $in: ["new", "audited"] } }, { $set: { status: "draft_prepared" } });
  await logActivity({ action: "outreach.draft_saved", targetType: "audit", targetId: input.auditId, summary: `Saved an outreach draft (${input.source})` });
  return { ok: true, draft: view(doc.toObject()) };
}

export async function listDrafts(q: { auditId?: string; prospectId?: string; leadId?: string }, limit = 20) {
  const filter = q.auditId ? { auditId: q.auditId } : q.prospectId ? { prospectId: q.prospectId } : q.leadId ? { leadId: q.leadId } : null;
  if (!filter) return { items: [], total: 0 };
  const [rows, total] = await Promise.all([OutreachDraft.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit).lean(), OutreachDraft.countDocuments(filter)]);
  return { items: rows.map(view), total };
}

export async function getDraft(id: string) {
  const d = await OutreachDraft.findById(id).lean();
  return d ? { raw: d, view: view(d) } : null;
}

export async function patchDraft(id: string, patch: { recipientName?: string; recipientEmail?: string; subject?: string; sections?: Sections | null; body?: string }): Promise<Result<{ draft: DraftView & { id: string } }>> {
  const d = await OutreachDraft.findById(id).lean();
  if (!d) return fail(404, "Not found");
  if (d.status === "contacted") return fail(409, "This draft was marked as contacted and can no longer be edited. Start a new draft.");
  const block = await outreachBlock({ email: patch.recipientEmail ?? (d.recipientEmail as string), auditId: String(d.auditId), prospectId: d.prospectId ? String(d.prospectId) : undefined, leadId: d.leadId ? String(d.leadId) : undefined });
  if (block) return fail(block.code === "suppressed" ? 403 : 503, block.message, { code: block.code, reasons: block.reasons });
  const sections = patch.sections !== undefined ? patch.sections : ((d.sections as Sections | null) ?? null);
  const bodyIn = patch.body ?? (d.body as string);
  if (!sections && !bodyIn.includes((d.footer as string).trim())) return fail(422, "The footer with your name, postal address and opt-out line must stay at the end of the message.", { code: "footer_missing" });
  const body = finalBody(sections, bodyIn, d.footer as string);
  if (body.length > 5000) return fail(400, "The message is longer than 5000 characters.");
  // Any edit needs a fresh review.
  await OutreachDraft.updateOne({ _id: id }, { $set: { ...patch, sections, body, status: "draft" } }, { runValidators: true });
  return { ok: true, draft: view((await OutreachDraft.findById(id).lean())!) };
}

export async function deleteDraft(id: string): Promise<Result<object>> {
  const d = await OutreachDraft.findByIdAndDelete(id).lean();
  return d ? { ok: true } : fail(404, "Not found");
}

export async function approveDraft(id: string, acknowledgeFlags: boolean): Promise<Result<{ draft: DraftView & { id: string }; mailto: string | null; mailtoReason: string | null }>> {
  const d = await OutreachDraft.findById(id).lean();
  if (!d) return fail(404, "Not found");
  if (d.status === "contacted") return fail(409, "This draft was already marked as contacted.");
  const email = d.recipientEmail as string;
  const block = await outreachBlock({ email, auditId: String(d.auditId), prospectId: d.prospectId ? String(d.prospectId) : undefined, leadId: d.leadId ? String(d.leadId) : undefined });
  if (block) return fail(block.code === "suppressed" ? 403 : 503, block.message, { code: block.code, reasons: block.reasons });
  const agency = await loadAgency();
  if (!agency.address.trim() || !footerOk(d.footer as string, (await readOutreachSettings()).optOutLine) || !(d.body as string).includes((d.footer as string).trim())) {
    return fail(422, agency.address.trim() ? "The footer with your name, postal address and opt-out line is missing from this draft." : identityMessage(["postal address"]), { code: "missing_identity" });
  }
  const sections = (d.sections as Sections | null) ?? null;
  const reportUrl = sections?.reportLink || null;
  const ids = (d.issueIds as string[]) ?? [];
  const text = sections ? scanned(sections, d.subject as string) : `${d.subject}\n${stripFooter(d.body as string, d.footer as string)}`;
  const flags = scanText(text, guardContext(agency, email, reportUrl, ids, !!(d.settings as { neutral?: boolean })?.neutral));
  if (flags.length && !acknowledgeFlags) return fail(409, "Some text needs your attention before you approve.", { code: "guard_flags", reasons: flags });
  await OutreachDraft.updateOne({ _id: id }, { $set: { status: "approved", guardFlags: flags } });
  const m = buildMailto({ to: email, subject: d.subject as string, body: d.body as string });
  return { ok: true, draft: view((await OutreachDraft.findById(id).lean())!), mailto: m.ok ? m.url : null, mailtoReason: m.ok ? null : m.reason };
}

// The owner says "I sent this myself". Records an outbound Communication and updates the prospect or lead.
export async function markContacted(id: string): Promise<Result<{ entityType: "prospect" | "lead"; entityId: string; communicationId: string }>> {
  const d = await OutreachDraft.findById(id).lean();
  if (!d) return fail(404, "Not found");
  if (d.status === "contacted") return fail(409, "This draft is already marked as contacted.");
  if (d.status !== "approved") return fail(409, "Approve the draft first, then mark it as contacted after you have sent it.");
  const block = await outreachBlock({ email: d.recipientEmail as string, auditId: String(d.auditId), prospectId: d.prospectId ? String(d.prospectId) : undefined, leadId: d.leadId ? String(d.leadId) : undefined });
  if (block) return fail(block.code === "suppressed" ? 403 : 503, block.message, { code: block.code, reasons: block.reasons });

  let entityType: "prospect" | "lead";
  let entityId: string;
  if (d.prospectId) {
    entityType = "prospect";
    entityId = String(d.prospectId);
  } else if (d.leadId) {
    entityType = "lead";
    entityId = String(d.leadId);
  } else {
    // No record yet: save the audit as a prospect so the contact has a timeline. Contact details are the owner's own entries.
    const p = await prospectFromAudit(String(d.auditId));
    if (!p.ok) return fail(p.status, p.error);
    entityType = "prospect";
    entityId = p.id;
    const cur = await Prospect.findById(entityId).select("contactName email").lean();
    const set: Record<string, string> = {};
    if (!cur?.contactName && d.recipientName) set.contactName = d.recipientName as string;
    if (!cur?.email && d.recipientEmail) set.email = d.recipientEmail as string;
    if (Object.keys(set).length) await Prospect.updateOne({ _id: entityId }, { $set: set });
    await OutreachDraft.updateOne({ _id: id }, { $set: { prospectId: entityId } });
  }
  const at = new Date();
  const logged = await logCommunication({ entityType, entityId, direction: "outbound", channel: "email", subject: d.subject as string, body: d.body as string, at });
  if (!logged.ok) return fail(logged.status, logged.error);
  if (entityType === "prospect") {
    await Prospect.updateOne({ _id: entityId, status: { $in: ["new", "audited", "draft_prepared"] } }, { $set: { status: "contacted" } });
  } else {
    const lead = await Lead.findById(entityId).select("status prospectId").lean();
    if (lead?.status === "new") await Lead.updateOne({ _id: entityId }, { $set: { status: "contacted" }, $push: { statusHistory: { $each: [{ status: "contacted", at, note: "Outreach marked as sent" }], $slice: -100 } } });
    if (lead?.prospectId) await Prospect.updateOne({ _id: lead.prospectId }, { $max: { lastContactedAt: at } });
  }
  await OutreachDraft.updateOne({ _id: id }, { $set: { status: "contacted", contactedAt: at, communicationId: logged.id } });
  await logActivity({ action: "outreach.contacted", targetType: entityType, targetId: entityId, summary: "Marked an outreach email as sent by the owner" });
  return { ok: true, entityType, entityId, communicationId: logged.id };
}

// ---------------------------------------------------------------- composer page data

export type ComposerData =
  | { kind: "not_found" }
  | { kind: "not_complete"; auditId: string; businessName: string }
  | {
      kind: "ready";
      audit: { id: string; businessName: string; url: string; publicLink: boolean };
      links: { prospectId?: string; leadId?: string; prospectName?: string };
      prefill: { recipientName: string; recipientEmail: string; senderName: string; agencyName: string; signature: string };
      identityMissing: string[];
      findings: Finding[];
      unknownCount: number;
      block: { code: string; message: string } | null;
      recent: Date | null;
      geminiConfigured: boolean;
      templates: { id: string; name: string; category: string }[];
      drafts: { items: (DraftView & { id: string; status: string; createdAt: Date })[]; total: number };
    };

export async function composerData(q: { auditId: string; prospectId?: string; leadId?: string }, geminiConfigured: boolean): Promise<ComposerData> {
  const audit = await Audit.findById(q.auditId).select("businessName url status checks share").lean();
  if (!audit) return { kind: "not_found" };
  if (audit.status !== "complete") return { kind: "not_complete", auditId: q.auditId, businessName: audit.businessName as string };
  const [prospect, lead, agency] = await Promise.all([q.prospectId ? Prospect.findById(q.prospectId).select("businessName contactName email").lean() : null, q.leadId ? Lead.findById(q.leadId).select("contactName email prospectId businessName").lean() : null, loadAgency()]);
  if ((q.prospectId && !prospect) || (q.leadId && !lead)) return { kind: "not_found" };
  const recipientName = ((prospect?.contactName ?? lead?.contactName) as string | undefined) ?? "";
  const recipientEmail = ((prospect?.email ?? lead?.email) as string | undefined) ?? "";
  const senderName = agency.contactPerson;
  const [block, recent, drafts, templates] = await Promise.all([
    outreachBlock({ email: recipientEmail, auditId: q.auditId, prospectId: q.prospectId, leadId: q.leadId }),
    readOutreachSettings().then((c) => recentContact({ prospectId: q.prospectId, leadId: q.leadId, email: recipientEmail }, new Date(), c.recentContactDays)),
    listDrafts({ auditId: q.auditId }),
    listTemplates(),
  ]);
  const { findings, unknownCount } = verifiedFindings(audit.checks as { id: string; status: string; recommendation?: string; service?: string }[]);
  return {
    kind: "ready",
    audit: { id: q.auditId, businessName: audit.businessName as string, url: audit.url as string, publicLink: isPubliclyVisible(audit.share) },
    links: { prospectId: q.prospectId, leadId: q.leadId, prospectName: (prospect?.businessName as string | undefined) ?? undefined },
    prefill: { recipientName, recipientEmail, senderName, agencyName: agency.name, signature: agency.signature },
    identityMissing: missingIdentity(senderName, agency.name, agency.address),
    findings,
    unknownCount,
    block: block ? { code: block.code, message: block.message } : null,
    recent,
    geminiConfigured,
    templates: templates.map((t) => ({ id: t.id, name: t.name, category: t.category })),
    drafts,
  };
}
