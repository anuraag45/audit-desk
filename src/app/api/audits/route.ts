import { NextResponse } from "next/server";
import { requireSession, tooMany } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { createAuditSchema } from "@/lib/schemas";
import { runAudit } from "@/lib/audit-runner";
import { Audit } from "@/models/Audit";

// Three sequential fetches (up to 15 s each) plus DNS can exceed the default budget on some hosts.
export const maxDuration = 60;

// Create an audit: fetch the site, run the four fast checks, save. Speed is a separate request.
export async function POST(req: Request) {
  const { session, denied } = await requireSession();
  if (denied) return denied;

  const body = createAuditSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input", issues: body.error.issues.map((i) => i.message) }, { status: 400 });

  await connectDb();
  // Each audit makes 3 outbound requests, so cap per user: 20 per hour.
  const limit = await rateLimit(`audit:user:${session.userId}`, 20, 3600);
  if (!limit.allowed) return tooMany(limit.retryAfterSec);

  const result = await runAudit(body.data.url.href);
  const audit = await Audit.create({
    url: body.data.url.href,
    businessName: body.data.businessName,
    vertical: body.data.vertical,
    finalUrl: result.finalUrl,
    checks: result.checks,
    aiCrawlers: result.aiCrawlers,
    speedState: "pending",
    status: "complete",
  });
  return NextResponse.json({ id: String(audit._id), slug: audit.slug }, { status: 201 });
}
