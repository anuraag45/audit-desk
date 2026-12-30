import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { objectIdSchema } from "@/lib/schemas";
import { convertProspect } from "@/lib/services/prospects";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  await connectDb();
  const res = await convertProspect(id.data);
  return res.ok ? NextResponse.json({ leadId: res.leadId }, { status: 201 }) : NextResponse.json({ error: res.error }, { status: res.status });
}
