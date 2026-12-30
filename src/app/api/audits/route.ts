import { NextResponse } from "next/server";
import { requireSession, tooMany } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { createAuditSchema } from "@/lib/schemas";
import { runAuditWithEvents, type AuditEvent } from "@/lib/audit-runner";
import { logActivity } from "@/lib/activity";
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

  const save = async (emit: (e: AuditEvent) => void) => {
    const result = await runAuditWithEvents(body.data.url.href, emit);
    const created = await Audit.create({
      url: body.data.url.href,
      businessName: body.data.businessName,
      vertical: body.data.vertical,
      finalUrl: result.finalUrl,
      checks: result.checks,
      aiCrawlers: result.aiCrawlers,
      speedState: "pending",
      status: "complete",
    });
    await logActivity({ action: "audit.created", targetType: "audit", targetId: String(created._id), summary: `Audit created for ${created.businessName}` });
    return created;
  };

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
          console.error("POST /api/audits (stream) failed", err);
          send({ type: "error", message: "Could not create the audit." });
        }
        if (open) controller.close();
      },
    });
    return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform" } });
  }

  const audit = await save(() => {});
  return NextResponse.json({ id: String(audit._id), slug: audit.slug }, { status: 201 });
}
