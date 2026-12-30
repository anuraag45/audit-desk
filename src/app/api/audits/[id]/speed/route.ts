import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession, tooMany } from "@/lib/api";
import { checkSpeed } from "@/lib/checks/speed";
import { connectDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { recordApiEvent } from "@/lib/api-events";
import { createNotification } from "@/lib/notifications";
import { extractPsiMetrics } from "@/lib/audit-v2/psi-metrics";
import { fetchPsi, extractStoredPsi } from "@/lib/psi";
import { performanceScore } from "@/lib/speed-score";
import { rateLimit } from "@/lib/rate-limit";
import { objectIdSchema } from "@/lib/schemas";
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

  const psi = await fetchPsi(audit.finalUrl || audit.url, { apiKey: getEnv().PAGESPEED_API_KEY });
  // checkSpeed returns "unknown" (never "fail") when PSI failed, with the reason as evidence.
  const check = checkSpeed(psi);
  const stored = psi.ok ? extractStoredPsi(psi.json) : null;
  // Lab and field numbers for the phase 3 performance checks. Additive: null when PSI gave no Lighthouse result.
  const metrics = psi.ok ? extractPsiMetrics(psi.json, "mobile") : null;
  const speedState = psi.ok && check.status !== "unknown" ? "done" : "failed";

  const speedScore = psi.ok ? performanceScore(psi.json) : undefined;
  const apiKey = getEnv().PAGESPEED_API_KEY;
  await recordApiEvent({ provider: "pagespeed", ok: speedState === "done", reason: speedState === "done" ? "" : psi.ok ? "unreadable result" : psi.reason, secrets: [apiKey] });

  if (speedState !== "done")
    await createNotification({
      type: "speed_failed",
      title: `PageSpeed test failed: ${audit.businessName}`,
      body: "The speed result is shown as could not verify, not as a failure.",
      href: `/dashboard/audits/${audit._id}`,
      dedupeKey: `speed_failed:${audit._id}:${new Date().toISOString().slice(0, 10)}`,
    });

  // Counts are recomputed here because updateOne skips the model's save hook.
  const checksNow = audit.checks.map((c: { id: string; status: string }) => (c.id === "speed" ? check : c));
  const count = (st: string) => checksNow.filter((c: { status: string }) => c.status === st).length;
  await Audit.updateOne(
    { _id: audit._id },
    {
      $set: {
        "checks.$[c]": check,
        speedState,
        passCount: count("pass"),
        failCount: count("fail"),
        unknownCount: count("unknown"),
        ...(speedScore !== undefined ? { speedScore } : {}),
        ...(stored ? { psi: stored } : {}),
        ...(metrics ? { psiMetrics: metrics } : {}),
      },
    },
    { arrayFilters: [{ "c.id": "speed" }] },
  );
  return NextResponse.json({ speedState, check });
}
