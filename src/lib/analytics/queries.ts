import mongoose from "mongoose";
import { Lead } from "@/models/Lead";
import { ReportView } from "@/models/ReportView";

export type AuditAnalytics = {
  totalViews: number;
  /** Approximate: distinct daily visitor tokens summed over days. The same person on two days counts twice. */
  approxUniqueViews: number;
  firstViewAt: Date | null;
  lastViewAt: Date | null;
  enquiries: number;
  selectedFixes: number;
  /** enquiries / approxUniqueViews, null when there are no counted views. */
  conversion: number | null;
};

export async function auditAnalytics(auditId: string): Promise<AuditAnalytics> {
  const id = new mongoose.Types.ObjectId(auditId);
  const [views, leads] = await Promise.all([
    ReportView.aggregate([{ $match: { auditId: id } }, { $group: { _id: null, total: { $sum: "$views" }, unique: { $sum: 1 }, first: { $min: "$at" }, last: { $max: "$lastAt" } } }]),
    // Enquiries are leads that came from the report's form (source "enquiry", or missing on pre-phase-2 documents).
    Lead.aggregate([
      { $match: { auditId: id, $or: [{ source: "enquiry" }, { source: { $exists: false } }] } },
      { $group: { _id: null, n: { $sum: 1 }, fixes: { $sum: { $size: { $ifNull: ["$checkIds", []] } } } } },
    ]),
  ]);
  const v = views[0];
  const l = leads[0];
  const unique = (v?.unique as number | undefined) ?? 0;
  const enquiries = (l?.n as number | undefined) ?? 0;
  return {
    totalViews: (v?.total as number | undefined) ?? 0,
    approxUniqueViews: unique,
    firstViewAt: (v?.first as Date | undefined) ?? null,
    lastViewAt: (v?.last as Date | undefined) ?? null,
    enquiries,
    selectedFixes: (l?.fixes as number | undefined) ?? 0,
    conversion: unique > 0 ? enquiries / unique : null,
  };
}

export type SiteAnalytics = { totalViews: number; approxUniqueViews: number; enquiries: number; conversion: number | null };

// All public reports together, for the Overview. Views are filtered by the day of the first view of each row, enquiries
// by the lead's creation time, both against the same range. Every figure is an estimate (bots and owner previews are
// excluded on a best-effort basis, and the unique count is per day, not per person).
export async function siteAnalytics(from?: Date, to?: Date): Promise<SiteAnalytics> {
  const viewMatch = from && to ? { at: { $gte: from, $lt: to } } : {};
  const leadMatch = { $or: [{ source: "enquiry" }, { source: { $exists: false } }], ...(from && to ? { createdAt: { $gte: from, $lt: to } } : {}) };
  const [views, enquiries] = await Promise.all([
    ReportView.aggregate([{ $match: viewMatch }, { $group: { _id: null, total: { $sum: "$views" }, unique: { $sum: 1 } } }]),
    Lead.countDocuments(leadMatch),
  ]);
  const unique = (views[0]?.unique as number | undefined) ?? 0;
  return { totalViews: (views[0]?.total as number | undefined) ?? 0, approxUniqueViews: unique, enquiries, conversion: unique > 0 ? enquiries / unique : null };
}
