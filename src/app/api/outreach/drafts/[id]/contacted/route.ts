import { NextResponse } from "next/server";
import { connectDb } from "@/lib/db";
import { authorise, failResponse, idParam, invalidId, invalidInput } from "@/lib/route-helpers";
import { draftContactedSchema } from "@/lib/schemas-outreach";
import { markContacted } from "@/lib/services/outreach";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { denied } = await authorise(req, true);
  if (denied) return denied;
  const id = await idParam(params);
  if (!id) return invalidId();
  const body = draftContactedSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return invalidInput(body.error.issues);
  await connectDb();
  const res = await markContacted(id);
  return res.ok ? NextResponse.json({ entityType: res.entityType, entityId: res.entityId, communicationId: res.communicationId }, { status: 201 }) : failResponse(res);
}
