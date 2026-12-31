import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { objectIdSchema } from "@/lib/schemas";
import { followUpActionSchema } from "@/lib/schemas-crm";
import { actOnFollowUp } from "@/lib/services/followups";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = followUpActionSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input", issues: body.error.issues.map((i) => i.message) }, { status: 400 });
  await connectDb();
  const res = await actOnFollowUp(id.data, body.data);
  return res.ok ? NextResponse.json({ state: res.state, effectiveDueAt: res.effectiveDueAt }) : NextResponse.json({ error: res.error }, { status: res.status });
}
