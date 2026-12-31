import { NextResponse } from "next/server";
import { connectDb } from "@/lib/db";
import { authorise, failResponse, idParam, invalidId, invalidInput } from "@/lib/route-helpers";
import { draftPatchSchema } from "@/lib/schemas-outreach";
import { deleteDraft, patchDraft } from "@/lib/services/outreach";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const { denied } = await authorise(req, true);
  if (denied) return denied;
  const id = await idParam(params);
  if (!id) return invalidId();
  const body = draftPatchSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return invalidInput(body.error.issues);
  await connectDb();
  const res = await patchDraft(id, body.data);
  return res.ok ? NextResponse.json({ draft: res.draft }) : failResponse(res);
}

export async function DELETE(req: Request, { params }: Ctx) {
  const { denied } = await authorise(req, true);
  if (denied) return denied;
  const id = await idParam(params);
  if (!id) return invalidId();
  await connectDb();
  const res = await deleteDraft(id);
  return res.ok ? new Response(null, { status: 204 }) : failResponse(res);
}
