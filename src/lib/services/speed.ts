import { recordApiEvent } from "@/lib/api-events";
import { extractPsiMetrics } from "@/lib/audit-v2/psi-metrics";
import { checkSpeed } from "@/lib/checks/speed";
import { getEnv } from "@/lib/env";
import { createNotification } from "@/lib/notifications";
import { extractStoredPsi, fetchPsi } from "@/lib/psi";
import { performanceScore } from "@/lib/speed-score";
import { Audit } from "@/models/Audit";

// The one place that turns a PageSpeed call into stored audit fields. The speed route and the scheduled
// re-audit both use it, so a new stored metric or notification reaches both.

type Check = { id: string; status: string };
export type SpeedExtra = { speedScore?: number; stored?: unknown; metrics?: unknown };

/** Writes the speed check, the state, the recomputed pass/fail/unknown counts and any PageSpeed fields. */
export async function storeSpeedResult(auditId: unknown, check: Check, speedState: string, extra: SpeedExtra = {}) {
  const audit = await Audit.findById(auditId).select("checks").lean<{ checks: Check[] } | null>();
  if (!audit) return;
  // Counts are recomputed here because updateOne skips the model's save hook.
  const checksNow = audit.checks.map((c) => (c.id === "speed" ? check : c));
  const count = (st: string) => checksNow.filter((c) => c.status === st).length;
  await Audit.updateOne(
    { _id: auditId },
    {
      $set: {
        "checks.$[c]": check,
        speedState,
        passCount: count("pass"),
        failCount: count("fail"),
        unknownCount: count("unknown"),
        ...(extra.speedScore !== undefined ? { speedScore: extra.speedScore } : {}),
        ...(extra.stored ? { psi: extra.stored } : {}),
        ...(extra.metrics ? { psiMetrics: extra.metrics } : {}),
      },
    },
    { arrayFilters: [{ "c.id": "speed" }] },
  );
}

/** Runs PageSpeed (mobile) for an audit, records the health event, stores the result and notifies on failure. */
export async function runPageSpeed(audit: { _id: unknown; url: string; finalUrl?: string | null; businessName: string }) {
  const apiKey = getEnv().PAGESPEED_API_KEY;
  const psi = await fetchPsi(audit.finalUrl || audit.url, { apiKey });
  // checkSpeed returns "unknown" (never "fail") when PSI failed, with the reason as evidence.
  const check = checkSpeed(psi);
  const stored = psi.ok ? extractStoredPsi(psi.json) : null;
  // Lab and field numbers for the phase 3 performance checks. Additive: null when PSI gave no Lighthouse result.
  const metrics = psi.ok ? extractPsiMetrics(psi.json, "mobile") : null;
  const speedState = psi.ok && check.status !== "unknown" ? "done" : "failed";
  const speedScore = psi.ok ? performanceScore(psi.json) : undefined;
  await recordApiEvent({ provider: "pagespeed", ok: speedState === "done", reason: speedState === "done" ? "" : psi.ok ? "unreadable result" : psi.reason, secrets: [apiKey] });
  if (speedState !== "done")
    await createNotification({
      type: "speed_failed",
      title: `PageSpeed test failed: ${audit.businessName}`,
      body: "The speed result is shown as could not verify, not as a failure.",
      href: `/dashboard/audits/${audit._id}`,
      dedupeKey: `speed_failed:${audit._id}:${new Date().toISOString().slice(0, 10)}`,
    });
  await storeSpeedResult(audit._id, check, speedState, { speedScore, stored, metrics });
  return { speedState, check };
}
