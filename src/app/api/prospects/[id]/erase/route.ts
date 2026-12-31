import { NextResponse } from "next/server";
import { connectDb } from "@/lib/db";
import { authorise, idParam, invalidId, invalidInput } from "@/lib/route-helpers";
import { eraseSchema } from "@/lib/schemas-outreach";
import { erasePersonalData } from "@/lib/services/compliance";

// Removes personal data and history, keeps a minimal shell and a do-not-contact entry. Typed confirmation required.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { denied } = await authorise(req, true);
  if (denied) return denied;
  const id = await idParam(params);
  if (!id) return invalidId();
  const body = eraseSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return invalidInput(body.error.issues);
  await connectDb();
  const res = await erasePersonalData("prospect", id, body.data.confirmName, { includeDomain: body.data.includeDomain });
  return res.ok ? NextResponse.json({ removed: res.removed }) : NextResponse.json({ error: res.error }, { status: res.status });
}
