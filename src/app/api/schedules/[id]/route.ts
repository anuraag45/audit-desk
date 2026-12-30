import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { objectIdSchema } from "@/lib/schemas";
import { applyAction, editSchedule } from "@/lib/services/schedules";
import { scheduleBody } from "@/lib/schemas-schedule";

const patch = z.union([z.object({ action: z.enum(["pause", "resume", "cancel"]) }).strict(), z.object({ edit: scheduleBody }).strict()]);

// Pause, resume, cancel (final) or change the frequency. Cancelling keeps the history; the audits it created stay.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = patch.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  await connectDb();
  const r = "action" in body.data ? await applyAction(id.data, body.data.action) : await editSchedule(id.data, body.data.edit);
  return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.status });
}
