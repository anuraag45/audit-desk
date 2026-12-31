import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { prospectCreateSchema, prospectListQuerySchema } from "@/lib/schemas-crm";
import { createProspect, listProspects } from "@/lib/services/prospects";

export async function GET(req: Request) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const q = prospectListQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams));
  await connectDb();
  return NextResponse.json(await listProspects(q));
}

export async function POST(req: Request) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const body = prospectCreateSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input", issues: body.error.issues.map((i) => i.message) }, { status: 400 });

  await connectDb();
  const { confirmDuplicate, estimatedValue, ...fields } = body.data;
  const res = await createProspect({ ...fields, estimatedValue: estimatedValue ?? undefined }, { confirmDuplicate });
  if (!res.ok) return NextResponse.json(res.error === "duplicate" && "duplicates" in res ? { error: "duplicate", duplicates: res.duplicates } : { error: res.error }, { status: res.status });
  return NextResponse.json({ id: res.id }, { status: 201 });
}
