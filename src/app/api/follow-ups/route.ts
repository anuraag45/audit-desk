import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { followUpCreateSchema, followUpListQuerySchema } from "@/lib/schemas-crm";
import { createFollowUp, followUpCounts, listFollowUps, syncFollowUpNotifications } from "@/lib/services/followups";

export async function GET(req: Request) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const q = followUpListQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams));
  await connectDb();
  await syncFollowUpNotifications().catch((err) => console.error("syncFollowUpNotifications failed", err));
  const [list, counts] = await Promise.all([listFollowUps(q.view, q.page, q.pageSize), followUpCounts()]);
  return NextResponse.json({ ...list, counts });
}

export async function POST(req: Request) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const body = followUpCreateSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input", issues: body.error.issues.map((i) => i.message) }, { status: 400 });
  await connectDb();
  const res = await createFollowUp(body.data);
  return res.ok ? NextResponse.json({ id: res.id }, { status: 201 }) : NextResponse.json({ error: res.error }, { status: res.status });
}
