import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { objectIdSchema } from "@/lib/schemas";
import { prospectDeleteSchema, prospectPatchSchema } from "@/lib/schemas-crm";
import { deleteProspect, getProspect, updateProspect } from "@/lib/services/prospects";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  await connectDb();
  const p = await getProspect(id.data);
  return p ? NextResponse.json(p) : NextResponse.json({ error: "Not found" }, { status: 404 });
}

export async function PATCH(req: Request, { params }: Ctx) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = prospectPatchSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input", issues: body.error.issues.map((i) => i.message) }, { status: 400 });

  await connectDb();
  const res = await updateProspect(id.data, body.data);
  if (!res.ok) return NextResponse.json(res.error === "duplicate" && "duplicates" in res ? { error: "duplicate", duplicates: res.duplicates } : { error: res.error }, { status: res.status });
  return NextResponse.json({ prospect: await getProspect(id.data) });
}

export async function DELETE(req: Request, { params }: Ctx) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = prospectDeleteSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Type the business name to confirm." }, { status: 400 });

  await connectDb();
  const res = await deleteProspect(id.data, body.data.confirmName, body.data.cascade === true);
  return res.ok ? new Response(null, { status: 204 }) : NextResponse.json({ error: res.error }, { status: res.status });
}
