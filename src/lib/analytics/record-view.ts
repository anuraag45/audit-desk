import { connectDb } from "@/lib/db";
import { ReportView } from "@/models/ReportView";
import { isBot } from "./bots";
import { utcDay, visitorHash } from "./visitor-hash";

export type ViewRequest = { auditId: string; ip: string; userAgent: string | null; isOwner: boolean; now?: Date };

/**
 * Counts one report page load. One upsert, no read. Returns what happened so tests can check it; callers ignore the
 * result. NEVER throws: a failing write is logged and swallowed so the public page is never affected.
 */
export async function recordView(v: ViewRequest): Promise<"recorded" | "owner" | "bot" | "error"> {
  try {
    if (v.isOwner) return "owner";
    if (isBot(v.userAgent)) return "bot";
    const now = v.now ?? new Date();
    const day = utcDay(now);
    const key = { auditId: v.auditId, day, visitorHash: visitorHash(v.ip, v.userAgent ?? "", day) };
    await connectDb();
    const run = () => ReportView.updateOne(key, { $inc: { views: 1 }, $set: { lastAt: now }, $setOnInsert: { at: now } }, { upsert: true });
    try {
      await run();
    } catch (err) {
      if ((err as { code?: number }).code === 11000) await run(); // two first loads raced on the unique key
      else throw err;
    }
    return "recorded";
  } catch (err) {
    console.error("recordView failed", err instanceof Error ? err.message : "unknown error");
    return "error";
  }
}
