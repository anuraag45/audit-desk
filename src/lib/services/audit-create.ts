import { NextResponse } from "next/server";
import { tooMany } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { createNotification } from "@/lib/notifications";
import { runAuditWithEvents, type AuditEvent } from "@/lib/audit-runner";
import { rateLimit } from "@/lib/rate-limit";
import { createCompetitorAudit, CompetitorCapError } from "@/lib/services/competitor-slots";
import { Audit } from "@/models/Audit";

type Input = { url: string; businessName: string; vertical: string };
// competitorOf marks an audit made for the competitor table of another audit (phase 3); it is stored as given.
type Lineage = { previousAuditId?: unknown; rootAuditId?: unknown; competitorOf?: unknown };

// Shared by create and re-run: rate limit, run the real checks, save, answer as JSON (201) or as an
// NDJSON stream when the client asks for it. The stream's `done` event is unchanged.
export async function createAuditResponse(req: Request, userId: string, input: Input, lineage: Lineage): Promise<Response> {
  // Each audit makes 3 outbound requests, so cap per user: 20 per hour.
  const limit = await rateLimit(`audit:user:${userId}`, 20, 3600);
  if (!limit.allowed) return tooMany(limit.retryAfterSec);

  const save = async (emit: (e: AuditEvent) => void) => {
    const result = await runAuditWithEvents(input.url, emit);
    const doc = {
      ...input,
      ...lineage,
      finalUrl: result.finalUrl,
      checks: result.checks,
      aiCrawlers: result.aiCrawlers,
      speedState: "pending",
      status: "complete",
    };
    // A competitor takes one of the 3 slots atomically (unique index), so simultaneous adds cannot exceed the cap.
    const created = lineage.competitorOf ? await createCompetitorAudit(doc, String(lineage.competitorOf)) : await Audit.create(doc);
    await logActivity({ action: "audit.created", targetType: "audit", targetId: String(created._id), summary: `Audit created for ${created.businessName}` });
    await createNotification({
      type: "audit_complete",
      title: `Audit completed: ${created.businessName}`,
      href: `/dashboard/audits/${created._id}`,
      dedupeKey: `audit_complete:${created._id}`,
    });
    return created;
  };
  // One failure notice per site and hour, so a retry loop cannot flood the list.
  const notifyFailed = () =>
    createNotification({
      type: "audit_failed",
      title: `Audit failed: ${input.businessName}`,
      body: "The audit could not be saved. Try again from New audit.",
      href: "/dashboard/audits/new",
      dedupeKey: `audit_failed:${input.url.slice(0, 200)}:${new Date().toISOString().slice(0, 13)}`,
    });

  // Streaming mode: one JSON event per line, written as each real fetch/check starts and ends.
  if (req.headers.get("accept")?.includes("application/x-ndjson")) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let open = true;
        const send = (e: object) => {
          if (!open) return;
          try {
            controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
          } catch {
            open = false; // client went away; the audit is still saved
          }
        };
        try {
          const audit = await save(send);
          send({ type: "done", id: String(audit._id), slug: audit.slug });
        } catch (err) {
          if (err instanceof CompetitorCapError) {
            send({ type: "error", message: err.message });
            if (open) controller.close();
            return;
          }
          console.error("POST /api/audits (stream) failed", err);
          await notifyFailed();
          send({ type: "error", message: "Could not create the audit." });
        }
        if (open) controller.close();
      },
    });
    return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform" } });
  }

  let audit;
  try {
    audit = await save(() => {});
  } catch (err) {
    if (err instanceof CompetitorCapError) return NextResponse.json({ error: err.message }, { status: 409 });
    await notifyFailed();
    throw err;
  }
  return NextResponse.json({ id: String(audit._id), slug: audit.slug }, { status: 201 });
}
