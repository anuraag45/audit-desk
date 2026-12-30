import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { connectDb } from "@/lib/db";
import { agencySettingsSchema } from "@/lib/schemas";
import { readAgency, saveAgency } from "@/lib/settings-store";

export async function GET() {
  const { denied } = await requireSession();
  if (denied) return denied;
  await connectDb();
  return NextResponse.json((await readAgency()).agency);
}

export async function PUT(req: Request) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const body = agencySettingsSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    const fields = Object.fromEntries(body.error.issues.map((i) => [String(i.path[0] ?? "form"), i.message]));
    return NextResponse.json({ error: "Check the highlighted fields.", fields }, { status: 400 });
  }
  await connectDb();
  await saveAgency(body.data);
  await logActivity({ action: "settings.agency_updated", targetType: "settings", summary: "Agency profile saved" });
  return NextResponse.json(body.data);
}
