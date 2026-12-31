import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { communicationCreateSchema, communicationQuerySchema } from "@/lib/schemas-crm";
import { listCommunications, logCommunication } from "@/lib/services/communications";

export async function GET(req: Request) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const q = communicationQuerySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!q.success) return NextResponse.json({ error: "Invalid query" }, { status: 400 });
  await connectDb();
  return NextResponse.json({ items: await listCommunications(q.data.entityType, q.data.entityId, q.data.limit) });
}

export async function POST(req: Request) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const body = communicationCreateSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input", issues: body.error.issues.map((i) => i.message) }, { status: 400 });
  await connectDb();
  const res = await logCommunication(body.data);
  return res.ok ? NextResponse.json({ id: res.id }, { status: 201 }) : NextResponse.json({ error: res.error }, { status: res.status });
}
