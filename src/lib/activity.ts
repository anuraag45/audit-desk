import { redactSecrets } from "@/lib/api-events";
import { ActivityLog } from "@/models/ActivityLog";

// Best-effort: an activity entry must never fail the request that caused it.
export async function logActivity(entry: { action: string; targetType?: string; targetId?: string; summary: string }) {
  try {
    await ActivityLog.create({ ...entry, summary: redactSecrets(entry.summary).slice(0, 200) });
  } catch (err) {
    console.error("logActivity failed", err);
  }
}
