import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { connectDb } from "@/lib/db";
import { objectIdSchema, shareActionSchema, sharePatchSchema } from "@/lib/schemas";
import { regenerateShare, revokeShare, toShareView, updateShare, type ShareOutcome } from "@/lib/services/share";
import { Audit } from "@/models/Audit";

const respond = (r: ShareOutcome) => (r.ok ? NextResponse.json({ share: r.share }) : NextResponse.json({ error: r.error }, { status: r.status }));

type Guard = { fail: Response; id?: undefined } | { fail: null; id: string };
async function guard(req: Request | null, params: Promise<{ id: string }>): Promise<Guard> {
  const { denied } = await requireSession();
  if (denied) return { fail: denied };
  if (req) {
    const forbidden = requireSameOrigin(req);
    if (forbidden) return { fail: forbidden };
  }
  const id = objectIdSchema.safeParse((await params).id);
  if (!id.success) return { fail: NextResponse.json({ error: "Invalid id" }, { status: 400 }) };
  await connectDb();
  return { fail: null, id: id.data };
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard(null, params);
  if (g.fail) return g.fail;
  const audit = await Audit.findById(g.id).select("slug share").lean();
  return audit ? NextResponse.json({ share: toShareView(audit) }) : NextResponse.json({ error: "Not found" }, { status: 404 });
}

// Enable or disable, set or clear the expiry.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard(req, params);
  if (g.fail) return g.fail;
  const body = sharePatchSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input", issues: body.error.issues.map((i) => i.message) }, { status: 400 });
  return respond(await updateShare(g.id, body.data));
}

// Regenerate (new slug, old URL stops) or revoke (permanently off until regenerated).
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard(req, params);
  if (g.fail) return g.fail;
  const body = shareActionSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  return respond(body.data.action === "regenerate" ? await regenerateShare(g.id) : await revokeShare(g.id));
}
