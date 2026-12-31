import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { fromAuditSchema } from "@/lib/schemas-crm";
import { prospectFromAudit } from "@/lib/services/prospects";

export async function POST(req: Request) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const body = fromAuditSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  await connectDb();
  const res = await prospectFromAudit(body.data.auditId);
  return res.ok ? NextResponse.json({ id: res.id, created: res.created }, { status: res.created ? 201 : 200 }) : NextResponse.json({ error: res.error }, { status: res.status });
}
