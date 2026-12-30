import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { objectIdSchema } from "@/lib/schemas";
import { createComparisonShare } from "@/lib/services/comparison-share";

const bodySchema = z.object({ a: objectIdSchema, b: objectIdSchema }).strict();

// Creates the public before/after link for two audits of one business (off the same-business gate).
export async function POST(req: Request) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  await connectDb();
  const r = await createComparisonShare(body.data.a, body.data.b);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json({ id: r.id, share: r.share }, { status: r.existing ? 200 : 201 });
}
