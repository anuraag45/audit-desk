import { NextResponse } from "next/server";
import { requireSameOrigin, requireSession } from "@/lib/api";
import { logActivity } from "@/lib/activity";
import { SESSION_COOKIE, sessionCookieOptions, signSession } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { isFormPost, seeOther } from "@/lib/form-redirect";
import { User } from "@/models/User";

// "Log out other sessions": bump the session version, keep this browser signed in with a fresh cookie.
export async function POST(req: Request) {
  const { session, denied } = await requireSession();
  if (denied) return isFormPost(req) ? seeOther("/login") : denied;
  const forbidden = requireSameOrigin(req);
  if (forbidden) return forbidden;
  await connectDb();
  const user = await User.findOneAndUpdate({ _id: session.userId }, { $inc: { sessionVersion: 1 } }, { returnDocument: "after" });
  if (!user) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await logActivity({ action: "account.sessions_revoked", targetType: "user", targetId: session.userId, summary: "Signed out all other sessions" });
  const token = await signSession(session.userId, session.email, user.sessionVersion ?? 0);
  const res = isFormPost(req) ? seeOther("/dashboard/settings/account?sessions=ok") : NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  return res;
}
