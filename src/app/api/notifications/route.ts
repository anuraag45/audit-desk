import { NextResponse } from "next/server";
import { requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { unreadNotificationCount } from "@/lib/notifications";

// Polled by the app shell for the bell badge. Count only; the list and mark-read arrive with the notifications page.
export async function GET() {
  const { denied } = await requireSession();
  if (denied) return denied;
  await connectDb();
  return NextResponse.json({ unreadCount: await unreadNotificationCount() }, { headers: { "Cache-Control": "no-store" } });
}
