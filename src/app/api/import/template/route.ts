import { NextResponse } from "next/server";
import { templateCsv } from "@/lib/csv-import";
import { authorise, invalidInput } from "@/lib/route-helpers";
import { importTemplateQuery } from "@/lib/schemas-crm";

// Header row only. No example people, so nothing fake can be imported by accident.
export async function GET(req: Request) {
  const { denied } = await authorise(req, false);
  if (denied) return denied;
  const q = importTemplateQuery.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!q.success) return invalidInput(q.error.issues);
  return new NextResponse(templateCsv(q.data.target), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="audit-desk-${q.data.target}-template.csv"`, "Cache-Control": "no-store" },
  });
}
