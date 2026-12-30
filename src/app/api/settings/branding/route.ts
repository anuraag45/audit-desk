import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { hasEnoughContrast } from "@/lib/branding";
import { connectDb } from "@/lib/db";
import { brandingSettingsSchema } from "@/lib/schemas";
import { readAgency, saveBranding } from "@/lib/settings-store";

export async function GET() {
  const { denied } = await requireSession();
  if (denied) return denied;
  await connectDb();
  const { branding, logo } = await readAgency();
  return NextResponse.json({ branding, logo });
}

export async function PUT(req: Request) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const body = brandingSettingsSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    const fields = Object.fromEntries(body.error.issues.map((i) => [String(i.path[0] ?? "form"), i.message]));
    return NextResponse.json({ error: "Check the highlighted fields.", fields }, { status: 400 });
  }
  // Primary colour is used for text and lines on a white report: it needs 4.5:1 against white (WCAG AA).
  if (body.data.primaryColor && !hasEnoughContrast(body.data.primaryColor)) {
    return NextResponse.json(
      { error: "Check the highlighted fields.", fields: { primaryColor: "This colour is too light to read on white (contrast below 4.5 to 1). Pick a darker one." } },
      { status: 400 },
    );
  }
  await connectDb();
  await saveBranding({ ...body.data, contactLines: body.data.contactLines.filter(Boolean) });
  await logActivity({ action: "settings.branding_updated", targetType: "settings", summary: "Report branding saved" });
  return NextResponse.json(body.data);
}
