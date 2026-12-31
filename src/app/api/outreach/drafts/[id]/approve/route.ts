import { NextResponse } from "next/server";
import { connectDb } from "@/lib/db";
import { authorise, failResponse, idParam, invalidId, invalidInput } from "@/lib/route-helpers";
import { draftApproveSchema } from "@/lib/schemas-outreach";
import { approveDraft } from "@/lib/services/outreach";

// Approving only marks the draft reviewed and returns a mailto: URL. The browser opens it when the owner clicks.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { denied } = await authorise(req, true);
  if (denied) return denied;
  const id = await idParam(params);
  if (!id) return invalidId();
  const body = draftApproveSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return invalidInput(body.error.issues);
  await connectDb();
  const res = await approveDraft(id, body.data.acknowledgeFlags);
  return res.ok ? NextResponse.json({ draft: res.draft, mailto: res.mailto, mailtoReason: res.mailtoReason }) : failResponse(res);
}
