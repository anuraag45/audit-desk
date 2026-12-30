import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession, tooMany } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { objectIdSchema } from "@/lib/schemas";
import { runPageSpeed } from "@/lib/services/speed";
import { Audit } from "@/models/Audit";

// PageSpeed takes 10 to 30 s, longer than a normal request budget on some hosts.
export const maxDuration = 60;

// Runs PageSpeed Insights (mobile) for an existing audit and fills in the speed check.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;

  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  await connectDb();
  // PSI quota is shared and small: 30 runs per hour per user.
  const limit = await rateLimit(`speed:user:${session.userId}`, 30, 3600);
  if (!limit.allowed) return tooMany(limit.retryAfterSec);

  const audit = await Audit.findById(id.data);
  if (!audit) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (audit.speedState === "done") return NextResponse.json({ error: "Speed test already done" }, { status: 409 });

  const { speedState, check } = await runPageSpeed(audit);
  return NextResponse.json({ speedState, check });
}
