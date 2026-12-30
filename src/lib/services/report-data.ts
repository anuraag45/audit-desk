import { Types } from "mongoose";
import { readExtended } from "@/lib/audit-v2/types";
import { compareAudits } from "@/lib/services/compare";
import type { PageIn, ReportInput } from "@/lib/report/view-model";
import { isPubliclyVisible } from "@/lib/share";
import { Audit } from "@/models/Audit";
import { AuditPage } from "@/models/AuditPage";
import { BeforeAfterShare } from "@/models/BeforeAfterShare";
import { Lead } from "@/models/Lead";
import { Prospect } from "@/models/Prospect";

/** Pages of a multi-page audit (checks and titles only; bounded to 10 by the crawler). */
export async function loadReportPages(auditId: string): Promise<PageIn[]> {
  const rows = await AuditPage.find({ auditId: new Types.ObjectId(auditId) }).sort({ depth: 1, url: 1 }).limit(10).select("url state title checks").lean<{ url: string; state: string; title?: string; checks?: unknown }[]>();
  return rows.map((r) => ({ url: r.url, state: r.state, title: r.title, checks: readExtended(r.checks) }));
}

/**
 * The newest PUBLIC before/after link that ends at this audit, with change counts. Only links that are enabled,
 * not revoked and not expired are considered, so a private or dead link is never mentioned.
 */
export async function loadBeforeAfter(auditId: string, now = new Date()): Promise<ReportInput["beforeAfter"]> {
  const links = await BeforeAfterShare.find({ toAuditId: new Types.ObjectId(auditId) }).sort({ createdAt: -1 }).limit(5).select("slug fromAuditId toAuditId enabled expiresAt revokedAt").lean<{ slug: string; fromAuditId: Types.ObjectId; toAuditId: Types.ObjectId; enabled?: boolean; expiresAt?: Date; revokedAt?: Date }[]>();
  const link = links.find((l) => isPubliclyVisible(l, now));
  if (!link) return null;
  const r = await compareAudits(String(link.fromAuditId), String(link.toAuditId));
  if (!r.ok) return null;
  const c = r.comparison;
  return { href: `/r/compare/${link.slug}`, earlierDate: c.before.createdAt, resolved: c.checks.resolved.length, newProblems: c.checks.new.length, unchanged: c.checks.unchanged.length, compatible: c.countsComparable };
}

/** Owner-only: value recorded on prospects and leads linked to the audit. Used by the internal variant only. */
export async function loadInternal(auditId: string) {
  const id = new Types.ObjectId(auditId);
  const [a, prospects, leads] = await Promise.all([
    Audit.findById(id).select("privateNotes").lean<{ privateNotes?: string } | null>(),
    Prospect.find({ auditIds: id, estimatedValue: { $gt: 0 } }).limit(20).select("businessName estimatedValue currency").lean<{ businessName?: string; estimatedValue: number; currency?: string }[]>(),
    Lead.find({ auditId: id, dealValue: { $gt: 0 } }).limit(20).select("contactName dealValue currency status").lean<{ contactName?: string; dealValue: number; currency?: string; status: string }[]>(),
  ]);
  return {
    privateNotes: a?.privateNotes ?? "",
    estimates: [
      ...prospects.map((p) => ({ label: `Prospect ${p.businessName ?? ""}`.trim(), kind: "estimate" as const, amount: p.estimatedValue, currency: p.currency || "unspecified currency" })),
      ...leads.map((l) => ({ label: `Lead ${l.contactName ?? ""} (${l.status})`.trim(), kind: (l.status === "won" ? "recorded" : "estimate") as "recorded" | "estimate", amount: l.dealValue, currency: l.currency || "unspecified currency" })),
    ],
  };
}
