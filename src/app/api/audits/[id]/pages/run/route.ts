import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession, tooMany } from "@/lib/api";
import { processRun } from "@/lib/audit-v2/crawl";
import { connectDb } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { objectIdSchema } from "@/lib/schemas";
import { AuditRun } from "@/models/AuditRun";

// One call reads pages for up to about 35 s (see DEFAULT_BUDGET_MS) plus one page already in flight (15 s
// fetch limit), which stays inside this limit. The client calls again until done:true; it is safe to repeat.
export const maxDuration = 60;

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  await connectDb();
  // Each call can make up to 12 requests to the audited site, so 60 calls an hour is generous for one owner.
  const limit = await rateLimit(`pages:user:${session.userId}`, 60, 3600);
  if (!limit.allowed) return tooMany(limit.retryAfterSec);

  if (!(await AuditRun.exists({ auditId: id.data }))) return NextResponse.json({ error: "No page run exists for this audit. Start one first." }, { status: 404 });
  try {
    const r = await processRun(id.data);
    // Another request is working on it: tell the client to wait and ask again.
    if (r.locked) return NextResponse.json({ error: "locked", ...r }, { status: 409 });
    return NextResponse.json(r);
  } catch (err) {
    console.error("pages run failed", err);
    return NextResponse.json({ error: "The page run stopped unexpectedly. Continue it to try again." }, { status: 500 });
  }
}
