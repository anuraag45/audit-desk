import { NextResponse } from "next/server";
import { requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { parseImageDataUrl } from "@/lib/report/xray";
import { objectIdSchema } from "@/lib/schemas";
import { Audit } from "@/models/Audit";

// Private screenshot of one audit for the internal report. Works even when the public link is revoked,
// because it needs the owner's session instead of the share gate. Only jpeg, png and webp are served.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  await connectDb();
  const a = await Audit.findById(id.data).select("psi.finalScreenshot").lean<{ psi?: { finalScreenshot?: unknown } | null } | null>();
  const image = parseImageDataUrl(a?.psi?.finalScreenshot);
  if (!image) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return new Response(Buffer.from(image.base64, "base64"), {
    headers: { "Content-Type": image.mime, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store", "Content-Security-Policy": "default-src 'none'; sandbox" },
  });
}
