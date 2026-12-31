import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession, tooMany } from "@/lib/api";
import { toRichChecks } from "@/lib/audit-v2/adapter";
import { runExtendedChecks, scoreAudit } from "@/lib/audit-v2/run";
import { connectDb } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { objectIdSchema } from "@/lib/schemas";
import { Audit } from "@/models/Audit";

// Up to two page requests (homepage, http:// form) through the safe fetcher, each limited to 15 s.
export const maxDuration = 60;

// Runs the phase 3 extended checks for an existing audit and stores them in Audit.extended, not in
// checks[]. The legacy checks, counts and report are not touched. Costs one unit of an hourly limit.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;

  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  await connectDb();
  const limit = await rateLimit(`extended:user:${session.userId}`, 30, 3600);
  if (!limit.allowed) return tooMany(limit.retryAfterSec);

  const audit = await Audit.findById(id.data).select("url finalUrl status checks createdAt psiMetrics psi.fetchedAt");
  if (!audit) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (audit.status !== "complete") return NextResponse.json({ error: "The audit has not finished yet" }, { status: 409 });

  const run = await runExtendedChecks({ url: audit.finalUrl || audit.url, psiMetrics: audit.psiMetrics ?? null });
  const score = scoreAudit({ checks: audit.checks, createdAt: audit.createdAt, psi: audit.psi }, run.checks);
  await Audit.updateOne(
    { _id: audit._id },
    { $set: { extended: run.checks, extendedAt: new Date(), scoreVersion: score.version, coverage: score.coverage, ...(score.value !== null ? { auditScore: score.value } : {}) }, ...(score.value === null ? { $unset: { auditScore: "" } } : {}) },
  );
  return NextResponse.json({ extended: run.checks, score, requests: run.requests, legacy: toRichChecks({ checks: audit.checks, createdAt: audit.createdAt, psi: audit.psi }).length });
}
