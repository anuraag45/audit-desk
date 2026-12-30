import { NextResponse } from "next/server";
import { requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { duplicateQuerySchema } from "@/lib/schemas";
import { findDuplicate } from "@/lib/services/audits";
import { urlSchema } from "@/lib/fetcher/validate-url";

// GET /api/audits/duplicate?url=... : the most recent active audit of the same site, or null.
export async function GET(req: Request) {
  const { denied } = await requireSession();
  if (denied) return denied;

  const q = duplicateQuerySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  const url = q.success ? urlSchema.safeParse(q.data.url) : null;
  if (!url?.success) return NextResponse.json({ error: "Invalid url" }, { status: 400 });

  await connectDb();
  return NextResponse.json({ existing: await findDuplicate(url.data.href) }, { headers: { "Cache-Control": "no-store" } });
}
