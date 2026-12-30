import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { objectIdSchema } from "@/lib/schemas";
import { leadDeleteSchema, leadPatchFullSchema } from "@/lib/schemas-crm";
import { deleteLead, getLead, updateLead } from "@/lib/services/leads";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  await connectDb();
  const lead = await getLead(id.data);
  return lead ? NextResponse.json(lead) : NextResponse.json({ error: "Not found" }, { status: 404 });
}

export async function PATCH(req: Request, { params }: Ctx) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;

  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = leadPatchFullSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });

  await connectDb();
  const res = await updateLead(id.data, body.data);
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  const { lead } = res;
  // id, status and notes are what the original endpoint returned; the rest is additive.
  return NextResponse.json({ id: lead.id, status: lead.status, notes: lead.notes, lead });
}

// Permanent delete: archived leads only, name typed, refused while communications or follow-ups remain.
export async function DELETE(req: Request, { params }: Ctx) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const body = leadDeleteSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Type the name to confirm." }, { status: 400 });
  await connectDb();
  const res = await deleteLead(id.data, body.data.confirmName);
  return res.ok ? new Response(null, { status: 204 }) : NextResponse.json({ error: res.error }, { status: res.status });
}
