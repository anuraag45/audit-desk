import { NextResponse } from "next/server";
import { connectDb } from "@/lib/db";
import { authorise, idParam, invalidId, invalidInput } from "@/lib/route-helpers";
import { optOutSchema } from "@/lib/schemas-outreach";
import { recordOptOut } from "@/lib/services/compliance";

// "They replied STOP": adds the do-not-contact entries, cancels follow-ups and logs it. Nothing is sent.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { denied } = await authorise(req, true);
  if (denied) return denied;
  const id = await idParam(params);
  if (!id) return invalidId();
  const body = optOutSchema.safeParse((await req.json().catch(() => null)) ?? {});
  if (!body.success) return invalidInput(body.error.issues);
  await connectDb();
  const res = await recordOptOut("prospect", id, body.data);
  return res.ok ? NextResponse.json({ cancelledFollowUps: res.cancelledFollowUps }) : NextResponse.json({ error: res.error }, { status: res.status });
}
