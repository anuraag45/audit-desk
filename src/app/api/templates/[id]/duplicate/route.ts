import { NextResponse } from "next/server";
import { connectDb } from "@/lib/db";
import { authorise, idParam, invalidId } from "@/lib/route-helpers";
import { duplicateTemplate } from "@/lib/services/templates";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { denied } = await authorise(req, true);
  if (denied) return denied;
  const id = await idParam(params);
  if (!id) return invalidId();
  await connectDb();
  const res = await duplicateTemplate(id);
  return res.ok ? NextResponse.json({ template: res.template }, { status: 201 }) : NextResponse.json({ error: res.error }, { status: res.status });
}
