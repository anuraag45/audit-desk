import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { scheduleBody } from "@/lib/schemas-schedule";
import { connectDb } from "@/lib/db";
import { objectIdSchema } from "@/lib/schemas";
import { createSchedule, listSchedules } from "@/lib/services/schedules";

export async function GET() {
  const { denied } = await requireSession();
  if (denied) return denied;
  await connectDb();
  return NextResponse.json({ schedules: await listSchedules(), cronConfigured: !!process.env.CRON_SECRET?.trim() }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const body = z.object({ auditId: objectIdSchema }).and(scheduleBody).safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input", issues: body.error.issues.map((i) => i.message) }, { status: 400 });
  await connectDb();
  const r = await createSchedule(body.data);
  return r.ok ? NextResponse.json({ id: r.id }, { status: 201 }) : NextResponse.json({ error: r.error }, { status: r.status });
}
