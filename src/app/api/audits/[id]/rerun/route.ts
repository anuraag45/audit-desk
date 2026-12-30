import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { objectIdSchema } from "@/lib/schemas";
import { createAuditResponse } from "@/lib/services/audit-create";
import { lineageFor } from "@/lib/services/audits";
import { Audit } from "@/models/Audit";

export const maxDuration = 60;

// Re-run: a NEW audit of the same URL, name and type, linked to the earlier ones. History is never overwritten.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;

  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  await connectDb();
  const audit = await Audit.findById(id.data).select("url businessName vertical").lean();
  if (!audit) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const lineage = await lineageFor(audit.url);
  return createAuditResponse(req, session.userId, { url: audit.url, businessName: audit.businessName, vertical: audit.vertical }, lineage);
}
