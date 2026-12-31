import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { auditBulkSchema } from "@/lib/schemas";
import { setArchived } from "@/lib/services/audits";

// Bulk archive and restore only. Nothing here deletes data.
export async function POST(req: Request) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;

  const body = auditBulkSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input", issues: body.error.issues.map((i) => i.message) }, { status: 400 });

  await connectDb();
  try {
    const updated = await setArchived([...new Set(body.data.ids)], body.data.action === "archive", body.data.alsoRevoke);
    return NextResponse.json({ updated });
  } catch {
    return NextResponse.json({ error: "The archive update did not finish. Check the audit and its public links, then retry." }, { status: 503 });
  }
}
