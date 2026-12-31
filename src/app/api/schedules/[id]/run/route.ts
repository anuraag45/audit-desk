import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession, tooMany } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { objectIdSchema } from "@/lib/schemas";
import { runSchedule } from "@/lib/services/schedules";

// One audit plus an optional PageSpeed call.
export const maxDuration = 120;

// The manual path: the same service as the daily cron. Works with no CRON_SECRET and no cron at all.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  await connectDb();
  // Same hourly cap as creating an audit: each run makes three requests to the audited site.
  const limit = await rateLimit(`audit:user:${session.userId}`, 20, 3600);
  if (!limit.allowed) return tooMany(limit.retryAfterSec);
  const r = await runSchedule(id.data, { trigger: "manual", onlyDue: false });
  if (r.outcome === "not_claimed") return NextResponse.json({ error: "This schedule is paused, cancelled, missing or already running." }, { status: 409 });
  return NextResponse.json(r, { status: r.outcome === "failed" || r.outcome === "retry" ? 502 : 200 });
}
