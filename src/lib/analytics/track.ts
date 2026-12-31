import { cookies, headers } from "next/headers";
import { after } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth";
import { recordView } from "./record-view";

// Called by the public report page after it decided the report is visible. Schedules the write with after(), so it
// runs once the response is sent. Every failure (no request scope, no cookie access, scheduling) is swallowed: the
// page must render exactly the same whatever happens here.
// The client address is the last x-forwarded-for entry, the one our own proxy appended (see src/lib/api.ts).
export async function trackReportView(auditId: string): Promise<void> {
  try {
    const [h, c] = await Promise.all([headers(), cookies()]);
    const ip = h.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
    const userAgent = h.get("user-agent");
    // A valid signed session cookie means the owner is previewing. Signature check only, no database read.
    const isOwner = !!(await verifySession(c.get(SESSION_COOKIE)?.value));
    after(() => recordView({ auditId, ip, userAgent, isOwner }));
  } catch {
    /* ignored on purpose */
  }
}
