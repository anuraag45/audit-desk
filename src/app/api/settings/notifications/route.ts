import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { connectDb } from "@/lib/db";
import { notificationPrefs } from "@/lib/notifications";
import { notificationPrefsSchema } from "@/lib/schemas";
import { AgencySettings } from "@/models/AgencySettings";

export async function GET() {
  const { denied } = await requireSession();
  if (denied) return denied;
  await connectDb();
  return NextResponse.json(await notificationPrefs());
}

export async function PUT(req: Request) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const body = notificationPrefsSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  await connectDb();
  await AgencySettings.updateOne({ key: "agency" }, { $set: { notificationPrefs: body.data } }, { upsert: true });
  await logActivity({ action: "settings.notifications_updated", targetType: "settings", summary: "Notification preferences saved" });
  return NextResponse.json(body.data);
}
