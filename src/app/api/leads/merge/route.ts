import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { leadMergeSchema } from "@/lib/schemas-crm";
import { mergeLeads } from "@/lib/services/leads";

// POST /api/leads/merge?preview=1 shows the field-by-field result and what moves, and changes nothing.
export async function POST(req: Request) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const body = leadMergeSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input", issues: body.error.issues.map((i) => i.message) }, { status: 400 });
  await connectDb();
  const preview = new URL(req.url).searchParams.get("preview") === "1";
  const res = await mergeLeads({ ...body.data, preview });
  return res.ok ? NextResponse.json({ preview, fields: res.fields, moves: res.moves, needsValueChoice: res.needsValueChoice }) : NextResponse.json({ error: res.error }, { status: res.status });
}
