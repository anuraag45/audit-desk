import { NextResponse } from "next/server";
import { connectDb } from "@/lib/db";
import { authorise, idParam, invalidId, invalidInput } from "@/lib/route-helpers";
import { templatePatchSchema } from "@/lib/schemas-outreach";
import { deleteTemplate, getTemplate, updateTemplate } from "@/lib/services/templates";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const { denied } = await authorise(req, false);
  if (denied) return denied;
  const id = await idParam(params);
  if (!id) return invalidId();
  await connectDb();
  const t = await getTemplate(id);
  return t ? NextResponse.json({ template: t }) : NextResponse.json({ error: "Not found" }, { status: 404 });
}

export async function PATCH(req: Request, { params }: Ctx) {
  const { denied } = await authorise(req, true);
  if (denied) return denied;
  const id = await idParam(params);
  if (!id) return invalidId();
  const body = templatePatchSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return invalidInput(body.error.issues);
  await connectDb();
  const res = await updateTemplate(id, body.data);
  return res.ok ? NextResponse.json({ template: res.template }) : NextResponse.json({ error: res.error }, { status: res.status });
}

export async function DELETE(req: Request, { params }: Ctx) {
  const { denied } = await authorise(req, true);
  if (denied) return denied;
  const id = await idParam(params);
  if (!id) return invalidId();
  await connectDb();
  const res = await deleteTemplate(id);
  return res.ok ? new Response(null, { status: 204 }) : NextResponse.json({ error: res.error }, { status: res.status });
}
