import { NextResponse } from "next/server";
import { requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { objectIdSchema } from "@/lib/schemas";
import { compareAudits } from "@/lib/services/compare";

// GET /api/audits/[id]/compare?with=<id>. 409 {error:"incompatible"} when the audits are not of one business.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const id = objectIdSchema.safeParse((await params).id);
  const other = objectIdSchema.safeParse(new URL(req.url).searchParams.get("with"));
  if (!id.success || !other.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  await connectDb();
  const r = await compareAudits(id.data, other.data);
  if (!r.ok) return NextResponse.json({ error: r.error, ...(r.reasons ? { reasons: r.reasons } : {}) }, { status: r.status });
  return NextResponse.json({ comparison: r.comparison, history: r.history }, { headers: { "Cache-Control": "no-store" } });
}
