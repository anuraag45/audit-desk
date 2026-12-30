import { NextResponse } from "next/server";
import { isCronAuthorised } from "@/lib/cron-auth";
import { connectDb } from "@/lib/db";
import { runDue } from "@/lib/services/schedules";

// The one daily job (vercel.json). Vercel Hobby allows a cron job once per day with "within the scheduled UTC hour"
// precision, and caps a function at 300 s: https://vercel.com/docs/cron-jobs/usage-and-pricing and
// https://vercel.com/docs/functions/configuring-functions/duration (read 2026-12-31).
export const maxDuration = 300;

// No session, no cookie, no query secret: only the bearer token. Nothing is revealed to a caller without it.
export async function GET(req: Request) {
  if (!isCronAuthorised(req.headers.get("authorization"))) return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  await connectDb();
  const summary = await runDue();
  // Counts only. Never audit data, URLs or secrets.
  return NextResponse.json(summary, { headers: { "Cache-Control": "no-store" } });
}
