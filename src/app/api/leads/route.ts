import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { leadsQuerySchema } from "@/lib/schemas";
import { leadCreateSchema } from "@/lib/schemas-crm";
import { createManualLead, listLeads } from "@/lib/services/leads";

export async function GET(req: Request) {
  const { denied } = await requireSession();
  if (denied) return denied;

  const q = leadsQuerySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!q.success) return NextResponse.json({ error: "Invalid query" }, { status: 400 });

  await connectDb();
  // Newest first. With a status filter this is served by the {status, createdAt:-1} index. The business
  // name and report slug are attached so the list needs no second round trip. Archived leads are hidden
  // unless asked for (?archived=archived|all).
  return NextResponse.json({ leads: await listLeads(q.data) });
}

// Manual lead (a business the owner met or was referred to). Enquiry leads are only created by the public form.
export async function POST(req: Request) {
  const { denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const body = leadCreateSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input", issues: body.error.issues.map((i) => i.message) }, { status: 400 });
  await connectDb();
  const res = await createManualLead(body.data);
  return res.ok ? NextResponse.json({ id: res.id }, { status: 201 }) : NextResponse.json({ error: res.error }, { status: res.status });
}
