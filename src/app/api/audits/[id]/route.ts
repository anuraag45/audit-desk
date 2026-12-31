import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { auditDeleteSchema, auditPatchSchema, objectIdSchema } from "@/lib/schemas";
import { deleteAudit, setArchived } from "@/lib/services/audits";
import { Audit } from "@/models/Audit";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { denied } = await requireSession();
  if (denied) return denied;

  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });

  await connectDb();
  // Screenshots are large, so the PSI blob is only sent when asked for (?psi=1).
  const withPsi = new URL(req.url).searchParams.get("psi") === "1";
  const audit = await Audit.findById(id.data).select(withPsi ? "" : "-psi").lean();
  if (!audit) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(audit);
}

const bad = (body: { error: string; issues?: string[] }, status: number) => NextResponse.json(body, { status });

// Edit name, type and private notes; archive or restore. Archive keeps the public link unless alsoRevoke is set.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;

  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return bad({ error: "Invalid id" }, 400);
  const body = auditPatchSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return bad({ error: "Invalid input", issues: body.error.issues.map((i) => i.message) }, 400);

  await connectDb();
  const { archived, alsoRevoke, ...fields } = body.data;
  const exists = await Audit.exists({ _id: id.data });
  if (!exists) return bad({ error: "Not found" }, 404);
  if (Object.keys(fields).length > 0) await Audit.updateOne({ _id: id.data }, { $set: fields });
  try {
    if (archived !== undefined) await setArchived([id.data], archived, alsoRevoke);
  } catch {
    return NextResponse.json({ error: "The archive update did not finish. Check the audit and its public links, then retry." }, { status: 503 });
  }

  const audit = await Audit.findById(id.data).select("-psi").lean();
  return NextResponse.json({ audit });
}

// Permanent delete: archived audits only, name typed, refused while leads or later audits refer to it.
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;

  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return bad({ error: "Invalid id" }, 400);
  const body = auditDeleteSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return bad({ error: "Type the business name to confirm." }, 400);

  await connectDb();
  const outcome = await deleteAudit(id.data, body.data.confirmName);
  if (!outcome.ok) return bad({ error: outcome.error }, outcome.status);
  return new Response(null, { status: 204 });
}
