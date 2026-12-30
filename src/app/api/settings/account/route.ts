import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { connectDb } from "@/lib/db";
import { accountPatchSchema } from "@/lib/schemas";
import { User } from "@/models/User";

export async function GET() {
  const { session, denied } = await requireSession();
  if (denied) return denied;
  await connectDb();
  const user = await User.findById(session.userId).select("displayName").lean();
  return NextResponse.json({ email: session.email, displayName: user?.displayName ?? "" });
}

export async function PATCH(req: Request) {
  const { session, denied } = await requireSession();
  if (denied) return denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  const body = accountPatchSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Use 60 characters or fewer for the display name." }, { status: 400 });
  await connectDb();
  const res = await User.updateOne({ _id: session.userId }, { $set: { displayName: body.data.displayName } });
  if (res.matchedCount === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await logActivity({ action: "account.updated", targetType: "user", targetId: session.userId, summary: "Display name changed" });
  return NextResponse.json({ displayName: body.data.displayName });
}
