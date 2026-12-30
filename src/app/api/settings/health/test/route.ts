import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession, tooMany } from "@/lib/api";
import { recordApiEvent } from "@/lib/api-events";
import { connectDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { generateDraft } from "@/lib/gemini";
import { fetchPsi } from "@/lib/psi";
import { rateLimit } from "@/lib/rate-limit";
import { healthTestSchema } from "@/lib/schemas";

export const maxDuration = 60;

// Explicit owner action. Each test is one real provider call, so it uses free quota and is limited to
// 3 per hour per provider. The result text never contains a key.
export async function POST(req: Request) {
  const { session, denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const body = healthTestSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });

  const env = getEnv();
  const { provider } = body.data;
  const apiKey = provider === "pagespeed" ? env.PAGESPEED_API_KEY : env.GEMINI_API_KEY;
  if (!apiKey) return NextResponse.json({ ok: false, state: "not_configured", message: "No key is set for this provider on the server." }, { status: 200 });

  await connectDb();
  const limit = await rateLimit(`settings:health:${provider}:user:${session.userId}`, 3, 3600);
  if (!limit.allowed) return tooMany(limit.retryAfterSec);

  if (provider === "pagespeed") {
    const r = await fetchPsi("https://example.com/", { apiKey });
    await recordApiEvent({ provider, ok: r.ok, reason: r.ok ? "" : r.reason, secrets: [apiKey] });
    return NextResponse.json({ ok: r.ok, message: r.ok ? "PageSpeed answered." : `PageSpeed failed: ${r.reason}` });
  }
  const r = await generateDraft("Reply with the single word: ok", { apiKey });
  const ok = r.state === "ok";
  await recordApiEvent({ provider, ok, reason: r.state === "error" ? r.reason : "", secrets: [apiKey] });
  return NextResponse.json({ ok, message: ok ? "Gemini answered." : `Gemini failed: ${r.state === "error" ? r.reason : "not configured"}` });
}
