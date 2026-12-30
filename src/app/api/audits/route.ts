import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { getAgencyTimeZone } from "@/lib/agency";
import { connectDb } from "@/lib/db";
import { auditListQuerySchema, createAuditSchema } from "@/lib/schemas";
import { createAuditResponse } from "@/lib/services/audit-create";
import { findDuplicate, lineageFor } from "@/lib/services/audits";
import { listAudits } from "@/lib/queries/audits";

// Three sequential fetches (up to 15 s each) plus DNS can exceed the default budget on some hosts.
export const maxDuration = 60;

// Paginated, filtered list for the audits page. Never returns psi, private notes or check evidence.
export async function GET(req: Request) {
  const { denied } = await requireSession();
  if (denied) return denied;

  const params = Object.fromEntries(new URL(req.url).searchParams);
  const query = auditListQuerySchema.parse(params);
  await connectDb();
  return NextResponse.json(await listAudits(query, await getAgencyTimeZone()), { headers: { "Cache-Control": "no-store" } });
}

// Create an audit: fetch the site, run the four fast checks, save. Speed is a separate request.
export async function POST(req: Request) {
  const { session, denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;

  const body = createAuditSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input", issues: body.error.issues.map((i) => i.message) }, { status: 400 });

  await connectDb();
  // Duplicate check runs before any fetch. If it cannot run, fail closed rather than create a silent duplicate.
  let lineage = {};
  try {
    if (!body.data.allowDuplicate) {
      const existing = await findDuplicate(body.data.url.href);
      if (existing) return NextResponse.json({ error: "duplicate", existing }, { status: 409 });
    }
    lineage = await lineageFor(body.data.url.href);
  } catch (err) {
    console.error("POST /api/audits duplicate check failed", err);
    return NextResponse.json({ error: "Could not check for an earlier audit of this site. Try again." }, { status: 500 });
  }

  return createAuditResponse(req, session.userId, { url: body.data.url.href, businessName: body.data.businessName, vertical: body.data.vertical }, lineage);
}
