import { NextResponse } from "next/server";
import { connectDb } from "@/lib/db";
import { authorise, failResponse, invalidInput } from "@/lib/route-helpers";
import { draftListQuery, draftSaveSchema } from "@/lib/schemas-outreach";
import { listDrafts, saveDraft } from "@/lib/services/outreach";

export async function GET(req: Request) {
  const { denied } = await authorise(req, false);
  if (denied) return denied;
  const q = draftListQuery.parse(Object.fromEntries(new URL(req.url).searchParams));
  await connectDb();
  return NextResponse.json(await listDrafts(q));
}

export async function POST(req: Request) {
  const { denied } = await authorise(req, true);
  if (denied) return denied;
  const body = draftSaveSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return invalidInput(body.error.issues);
  await connectDb();
  const res = await saveDraft(body.data);
  return res.ok ? NextResponse.json({ draft: res.draft }, { status: 201 }) : failResponse(res);
}
