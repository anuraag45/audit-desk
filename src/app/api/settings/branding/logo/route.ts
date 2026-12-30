import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { inspectLogo, LOGO_MAX_BYTES } from "@/lib/branding";
import { connectDb } from "@/lib/db";
import { AgencySettings } from "@/models/AgencySettings";

// Upload (multipart field "logo") and remove. The file type is decided from the first bytes of the
// file, never from its name or declared type. At most 200 KB, PNG/JPEG/WebP, up to 1024 x 1024.
export async function POST(req: Request) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;

  // Refuse oversized bodies before reading them (multipart overhead gets 50 KB of slack).
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > LOGO_MAX_BYTES + 50 * 1024) return NextResponse.json({ error: "The logo must be 200 KB or smaller." }, { status: 413 });

  const form = await req.formData().catch(() => null);
  const file = form?.get("logo");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose an image file." }, { status: 400 });
  if (file.size > LOGO_MAX_BYTES) return NextResponse.json({ error: "The logo must be 200 KB or smaller." }, { status: 413 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const check = inspectLogo(bytes);
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });

  await connectDb();
  await AgencySettings.updateOne(
    { key: "agency" },
    { $set: { logo: { mime: check.mime, dataBase64: Buffer.from(bytes).toString("base64"), bytes: bytes.length, updatedAt: new Date() } } },
    { upsert: true },
  );
  await logActivity({ action: "settings.logo_updated", targetType: "settings", summary: `Report logo uploaded (${check.mime}, ${bytes.length} bytes)` });
  return NextResponse.json({ mime: check.mime, bytes: bytes.length, width: check.width, height: check.height });
}

export async function DELETE(req: Request) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  await connectDb();
  await AgencySettings.updateOne({ key: "agency" }, { $unset: { logo: 1 } });
  await logActivity({ action: "settings.logo_removed", targetType: "settings", summary: "Report logo removed" });
  return NextResponse.json({ ok: true });
}
