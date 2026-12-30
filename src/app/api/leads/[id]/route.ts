import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { leadPatchSchema, objectIdSchema } from "@/lib/schemas";
import { Lead } from "@/models/Lead";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;

  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = leadPatchSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });

  await connectDb();
  // $set only the validated fields (strict schema rejects anything else).
  const lead = await Lead.findByIdAndUpdate(id.data, { $set: body.data }, { returnDocument: "after" }).lean();
  if (!lead) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ id: String(lead._id), status: lead.status, notes: lead.notes });
}
