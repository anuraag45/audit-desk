import { NextResponse } from "next/server";
import { requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { leadsQuerySchema } from "@/lib/schemas";
import { Audit } from "@/models/Audit";
import { Lead } from "@/models/Lead";

export async function GET(req: Request) {
  const { denied } = await requireSession();
  if (denied) return denied;

  const q = leadsQuerySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!q.success) return NextResponse.json({ error: "Invalid query" }, { status: 400 });

  await connectDb();
  // With a status filter this is served by the {status, createdAt:-1} index; newest first.
  const leads = await Lead.find(q.data.status ? { status: q.data.status } : {})
    .sort({ createdAt: -1 })
    .limit(q.data.limit)
    .lean();
  // Attach the business name and report slug so the list needs no second round trip.
  const audits = await Audit.find({ _id: { $in: leads.map((l) => l.auditId) } })
    .select("businessName slug")
    .lean();
  const byId = new Map(audits.map((a) => [String(a._id), a]));
  return NextResponse.json({
    leads: leads.map((l) => ({
      id: String(l._id),
      auditId: String(l.auditId),
      businessName: byId.get(String(l.auditId))?.businessName ?? null,
      slug: byId.get(String(l.auditId))?.slug ?? null,
      contactName: l.contactName,
      email: l.email,
      checkIds: l.checkIds,
      status: l.status,
      notes: l.notes,
      createdAt: l.createdAt,
    })),
  });
}
