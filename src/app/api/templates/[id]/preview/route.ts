import { NextResponse } from "next/server";
import { connectDb } from "@/lib/db";
import { authorise, idParam, invalidId } from "@/lib/route-helpers";
import { previewTemplate } from "@/lib/services/templates";

// Renders the saved template with labelled SAMPLE values. Nothing is stored or sent.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { denied } = await authorise(req, true);
  if (denied) return denied;
  const id = await idParam(params);
  if (!id) return invalidId();
  await connectDb();
  const p = await previewTemplate(id);
  return p ? NextResponse.json(p) : NextResponse.json({ error: "Not found" }, { status: 404 });
}
