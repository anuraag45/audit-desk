import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { markRead, unreadNotificationCount } from "@/lib/notifications";
import { notificationReadSchema } from "@/lib/schemas";

// { id } marks one notification read, { all: true } marks every unread one read.
export async function POST(req: Request) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const body = notificationReadSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  await connectDb();
  const changed = await markRead("all" in body.data ? "all" : body.data.id);
  return NextResponse.json({ changed, unreadCount: await unreadNotificationCount() });
}
