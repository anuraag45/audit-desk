import { NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { objectIdSchema } from "@/lib/schemas";
import { Audit } from "@/models/Audit";

// Removes a competitor from the table. The competitor audit is archived, not deleted (soft delete, like any audit),
// so no data is lost, and it stops counting toward the limit of 3.
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string; cid: string }> }) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const p = await params;
  const id = objectIdSchema.safeParse(p.id);
  const cid = objectIdSchema.safeParse(p.cid);
  if (!id.success || !cid.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  await connectDb();
  const r = await Audit.updateOne({ _id: cid.data, competitorOf: id.data, archivedAt: null }, { $set: { archivedAt: new Date() }, $unset: { competitorSlot: 1 } });
  if (r.matchedCount === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await logActivity({ action: "competitor.removed", targetType: "audit", targetId: id.data, summary: "Removed a competitor from the table (archived its audit)" });
  return NextResponse.json({ ok: true });
}
