import { NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { connectDb } from "@/lib/db";
import { authorise, invalidInput } from "@/lib/route-helpers";
import { suppressionCreateSchema, suppressionDeleteSchema } from "@/lib/schemas-outreach";
import { addSuppression, listSuppression, removeSuppression } from "@/lib/services/suppression";

export async function GET(req: Request) {
  const { denied } = await authorise(req, false);
  if (denied) return denied;
  await connectDb();
  return NextResponse.json(await listSuppression());
}

export async function POST(req: Request) {
  const { denied } = await authorise(req, true);
  if (denied) return denied;
  const body = suppressionCreateSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return invalidInput(body.error.issues);
  await connectDb();
  const res = await addSuppression({ ...body.data, reason: "manual", source: "owner" });
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  await logActivity({ action: "suppression.added", targetType: "suppression", summary: `Added a ${body.data.type} to the do-not-contact list` });
  return NextResponse.json({ created: res.created }, { status: res.created ? 201 : 200 });
}

export async function DELETE(req: Request) {
  const { denied } = await authorise(req, true);
  if (denied) return denied;
  const body = suppressionDeleteSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return invalidInput(body.error.issues);
  await connectDb();
  const res = await removeSuppression(body.data.id);
  return res.ok ? new Response(null, { status: 204 }) : NextResponse.json({ error: res.error }, { status: res.status });
}
