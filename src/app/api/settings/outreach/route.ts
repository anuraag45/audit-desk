import { NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { connectDb } from "@/lib/db";
import { authorise } from "@/lib/route-helpers";
import { outreachSettingsSchema } from "@/lib/schemas-outreach";
import { readOutreachSettings, saveOutreachSettings } from "@/lib/settings-store";

export async function GET(req: Request) {
  const { denied } = await authorise(req, false);
  if (denied) return denied;
  await connectDb();
  return NextResponse.json(await readOutreachSettings());
}

export async function PUT(req: Request) {
  const { denied } = await authorise(req, true);
  if (denied) return denied;
  const body = outreachSettingsSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    const fields = Object.fromEntries(body.error.issues.map((i) => [String(i.path[0] ?? "form"), i.message]));
    return NextResponse.json({ error: "Check the highlighted fields.", fields }, { status: 400 });
  }
  await connectDb();
  await saveOutreachSettings(body.data);
  await logActivity({ action: "settings.outreach_updated", targetType: "settings", summary: "Outreach settings saved" });
  return NextResponse.json(body.data);
}
