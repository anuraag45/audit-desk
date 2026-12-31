import { NextResponse } from "next/server";
import { requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { syncFollowUpNotifications } from "@/lib/services/followups";
import { listNotifications, syncExpiryNotifications, unreadNotificationCount } from "@/lib/notifications";
import { notificationListQuerySchema } from "@/lib/schemas";

// Polled by the app shell (count only). With ?list=1 it also returns a page of history, newest first.
export async function GET(req?: Request) {
  const { denied } = await requireSession();
  if (denied) return denied;
  await connectDb();
  // Lazy and bounded: creates "report expiring" notifications for links ending within 48 hours.
  await syncExpiryNotifications().catch((err) => console.error("syncExpiryNotifications failed", err));
  // Same idea for follow-ups that are due within 24 hours or overdue (deduplicated per follow-up).
  await syncFollowUpNotifications().catch((err) => console.error("syncFollowUpNotifications failed", err));
  const params = new URL(req?.url ?? "http://localhost/").searchParams;
  const headers = { "Cache-Control": "no-store" };
  if (params.get("list") !== "1") return NextResponse.json({ unreadCount: await unreadNotificationCount() }, { headers });
  const q = notificationListQuerySchema.parse(Object.fromEntries(params));
  const r = await listNotifications({ page: q.page, pageSize: q.pageSize, unreadOnly: q.unread === "1" });
  return NextResponse.json({ unreadCount: r.unread, items: r.items, total: r.total, page: r.page, pageSize: r.pageSize }, { headers });
}
