import { NextResponse } from "next/server";
import { connectDb } from "@/lib/db";
import { authorise, invalidInput } from "@/lib/route-helpers";
import { templateCategoryQuery, templateInputSchema } from "@/lib/schemas-outreach";
import { createTemplate, listTemplates } from "@/lib/services/templates";

export async function GET(req: Request) {
  const { denied } = await authorise(req, false);
  if (denied) return denied;
  const q = templateCategoryQuery.parse(Object.fromEntries(new URL(req.url).searchParams));
  await connectDb();
  return NextResponse.json({ items: await listTemplates(q.category) });
}

export async function POST(req: Request) {
  const { denied } = await authorise(req, true);
  if (denied) return denied;
  const body = templateInputSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return invalidInput(body.error.issues);
  await connectDb();
  return NextResponse.json({ template: await createTemplate(body.data) }, { status: 201 });
}
