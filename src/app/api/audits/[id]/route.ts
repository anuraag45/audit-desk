import { NextResponse } from "next/server";
import { requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { objectIdSchema } from "@/lib/schemas";
import { Audit } from "@/models/Audit";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { denied } = await requireSession();
  if (denied) return denied;

  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  await connectDb();
  // Screenshots are large, so the PSI blob is only sent when asked for (?psi=1).
  const withPsi = new URL(req.url).searchParams.get("psi") === "1";
  const audit = await Audit.findById(id.data).select(withPsi ? "" : "-psi").lean();
  if (!audit) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(audit);
}
