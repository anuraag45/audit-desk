import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSameOrigin, requireSession, tooMany } from "@/lib/api";
import { recordApiEvent } from "@/lib/api-events";
import { extractPsiMetrics } from "@/lib/audit-v2/psi-metrics";
import { connectDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { fetchPsi } from "@/lib/psi";
import { rateLimit } from "@/lib/rate-limit";
import { objectIdSchema } from "@/lib/schemas";
import { Audit } from "@/models/Audit";

export const maxDuration = 60;

const bodySchema = z.object({ strategy: z.enum(["mobile", "desktop"]) }).strict();

// Extra PageSpeed run for an existing audit: performance, accessibility and best-practices categories.
// Mobile fills Audit.psiMetrics (so the Lighthouse accessibility, contrast and tap target checks can be
// measured on the next extended run), desktop fills Audit.psiMetricsDesktop. The legacy speed check,
// speedState, speedScore and stored screenshots are not touched. Shares the PSI hourly limit with the speed route.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;

  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });

  await connectDb();
  const limit = await rateLimit(`speed:user:${session.userId}`, 30, 3600);
  if (!limit.allowed) return tooMany(limit.retryAfterSec);

  const audit = await Audit.findById(id.data).select("url finalUrl status");
  if (!audit) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (audit.status !== "complete") return NextResponse.json({ error: "The audit has not finished yet" }, { status: 409 });

  const apiKey = getEnv().PAGESPEED_API_KEY;
  const psi = await fetchPsi(audit.finalUrl || audit.url, { apiKey, strategy: body.data.strategy, categories: ["performance", "accessibility", "best-practices"] });
  const metrics = psi.ok ? extractPsiMetrics(psi.json, body.data.strategy) : null;
  const ok = !!metrics;
  await recordApiEvent({ provider: "pagespeed", ok, reason: ok ? "" : psi.ok ? "unreadable result" : psi.reason, secrets: [apiKey] });
  if (!metrics) {
    // Unavailable stays unavailable: nothing is stored and nothing is replaced by another run's numbers.
    return NextResponse.json({ error: `PageSpeed could not measure this page (${psi.ok ? "unreadable result" : psi.reason}).` }, { status: 502 });
  }
  const field = body.data.strategy === "desktop" ? "psiMetricsDesktop" : "psiMetrics";
  await Audit.updateOne({ _id: audit._id }, { $set: { [field]: metrics } });
  return NextResponse.json({ strategy: body.data.strategy, metrics });
}
