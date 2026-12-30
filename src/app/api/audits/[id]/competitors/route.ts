import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { urlSchema } from "@/lib/fetcher/validate-url";
import { objectIdSchema } from "@/lib/schemas";
import { createAuditResponse } from "@/lib/services/audit-create";
import { canAddCompetitor, competitorView } from "@/lib/services/competitors";

// Creating a competitor audit runs the standard audit (three requests to the competitor's site through the
// safe fetcher), so it has the same duration limit as POST /api/audits.
export const maxDuration = 60;

const bodySchema = z.object({ url: urlSchema, businessName: z.string().trim().min(1).max(120) }).strict();

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  await connectDb();
  const view = await competitorView(id.data);
  return view ? NextResponse.json(view, { headers: { "Cache-Control": "no-store" } }) : NextResponse.json({ error: "Not found" }, { status: 404 });
}

// Adds a competitor (maximum 3 per audit). The competitor is a normal audit, created through the same
// pipeline and the same hourly audit limit, and marked with competitorOf. Its PageSpeed and extended checks are
// then run with the existing /speed, /lighthouse and /extended routes.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { session, denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input", issues: body.error.issues.map((i) => i.message) }, { status: 400 });

  await connectDb();
  const ok = await canAddCompetitor(id.data, body.data.url.href);
  if (!ok.ok) return NextResponse.json({ error: ok.error }, { status: ok.status });
  return createAuditResponse(req, session.userId, { url: body.data.url.href, businessName: body.data.businessName, vertical: ok.vertical }, { competitorOf: id.data });
}
