import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession, tooMany } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { recordApiEvent } from "@/lib/api-events";
import { createNotification } from "@/lib/notifications";
import { buildPrompt, generateDraft } from "@/lib/gemini";
import { rateLimit } from "@/lib/rate-limit";
import { objectIdSchema } from "@/lib/schemas";
import { Audit } from "@/models/Audit";
import { Lead } from "@/models/Lead";

export const maxDuration = 60;

// Returns DRAFT TEXT ONLY. Nothing is sent: a staff user reviews, edits and sends it themselves.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;

  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  const apiKey = getEnv().GEMINI_API_KEY;
  // Clear state for the UI; no database work and no request to Google without a key.
  if (!apiKey) return NextResponse.json({ state: "not_configured", error: "Draft generation is not configured (GEMINI_API_KEY is not set)." }, { status: 503 });

  await connectDb();
  const limit = await rateLimit(`draft:user:${session.userId}`, 20, 3600);
  if (!limit.allowed) return tooMany(limit.retryAfterSec);

  const lead = await Lead.findById(id.data).lean();
  if (!lead) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const audit = await Audit.findById(lead.auditId).select("businessName checks").lean();
  if (!audit) return NextResponse.json({ error: "Audit not found" }, { status: 404 });

  // buildPrompt keeps failed checks only. With none, there is nothing true to write about.
  if (!audit.checks.some((c: { status: string }) => c.status === "fail")) {
    return NextResponse.json({ error: "No failed checks to write about" }, { status: 409 });
  }
  const prompt = buildPrompt({ businessName: audit.businessName, contactName: lead.contactName, checks: audit.checks, requestedIds: lead.checkIds });

  const result = await generateDraft(prompt, { apiKey });
  await recordApiEvent({ provider: "gemini", ok: result.state === "ok", reason: result.state === "error" ? result.reason : "", secrets: [apiKey] });
  if (result.state === "error")
    await createNotification({
      type: "gemini_failed",
      title: "Gemini draft failed",
      body: result.reason,
      href: "/dashboard/settings/health",
      dedupeKey: `gemini_failed:${new Date().toISOString().slice(0, 13)}`,
    });
  if (result.state === "ok") return NextResponse.json({ state: "ok", draft: result.draft });
  return NextResponse.json({ state: "error", error: result.state === "error" ? result.reason : "Draft failed" }, { status: 502 });
}
